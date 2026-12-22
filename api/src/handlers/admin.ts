import { createHash } from 'node:crypto';
import { keysEqual } from '../auth';
import type { Ctx } from '../context';
import { buildOutline, classAdmin, participantView, serializeOutline } from '../domain';
import { isRaised, LOWERED, NO_HELP } from '../help';
import { badRequest, HttpError, notFound, reply, type ApiRequest, type Reply } from '../http';
import { newId } from '../ids';
import { adminKeyFingerprint, issueToken } from '../tokens';
import { isPlainObject, parseBody, parseBool, parseTitle } from '../validation';
import { ConflictError, MissingError, type ClassRecord, type ParticipantPatch } from '../store/types';
import { backoff, busy, classIdParam, loadClass, MAX_RETRIES, participantIdParam, stamp } from './shared';

const ipKey = (ip: string) => createHash('sha256').update(ip, 'utf8').digest('hex').slice(0, 32);

export async function login(ctx: Ctx, req: ApiRequest): Promise<Reply> {
  const { config, store } = ctx;
  const now = ctx.now();

  // Reserve an attempt before checking the key so parallel guesses cannot slip past the limit.
  const record = await store.mutateRate(ipKey(req.ip), (current) =>
    current && now - current.windowStart < config.loginWindowMs
      ? { count: current.count + 1, windowStart: current.windowStart }
      : { count: 1, windowStart: now },
  );
  if (record && record.count > config.loginMaxAttempts) {
    const retryAfterSec = Math.max(1, Math.ceil((record.windowStart + config.loginWindowMs - now) / 1000));
    throw new HttpError(429, 'rate_limited', '로그인 시도가 너무 많아요. 잠시 후 다시 시도해 주세요.', { retryAfterSec }, { 'Retry-After': String(retryAfterSec) });
  }

  const body = parseBody(req.body);
  if (typeof body.key !== 'string' || body.key.length === 0 || body.key.length > 256) throw badRequest('key 가 필요해요.');
  if (!keysEqual(body.key, config.adminKey)) throw new HttpError(401, 'invalid_key', '강사 키가 올바르지 않아요.');

  await store.mutateRate(ipKey(req.ip), () => null);
  const { token, expiresAt } = issueToken(
    { role: 'admin', sub: 'admin', kf: adminKeyFingerprint(config.tokenSecret, config.adminKey) },
    config.adminTtlMs,
    config.tokenSecret,
    now,
  );
  return reply(200, { token, expiresAt });
}

const parseArchivedFlag = (raw: string | undefined): boolean => {
  if (raw === undefined || raw === '' || raw === 'false' || raw === '0') return false;
  if (raw === 'true' || raw === '1') return true;
  throw badRequest('archived 는 true/false 여야 해요.');
};

export async function listClasses(ctx: Ctx, req: ApiRequest): Promise<Reply> {
  const wantArchived = parseArchivedFlag(req.query.archived);
  const classes = (await ctx.store.listClasses())
    .filter((c) => c.archived === wantArchived)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  const rows = await Promise.all(
    classes.map(async (cls) => {
      const loaded = await loadClass(ctx, cls.id).catch(() => null);
      if (!loaded) return null;
      return classAdmin(cls, loaded.outline, await ctx.store.listParticipants(cls.id));
    }),
  );
  return reply(200, { classes: rows.filter((row) => row !== null) });
}

export async function createClass(ctx: Ctx, req: ApiRequest): Promise<Reply> {
  const body = parseBody(req.body);
  const title = parseTitle(body.title);
  const lab = typeof body.labId === 'string' ? await ctx.catalog.find(body.labId) : null;
  if (!lab) throw badRequest('존재하지 않는 랩이에요.');
  if (lab.kind === 'challenge') throw badRequest('챌린지는 클래스로 만들 수 없어요.');

  const stampNow = stamp(ctx);
  const record: ClassRecord = {
    id: newId('c'),
    title,
    labId: lab.id,
    labTitle: lab.title,
    labVersion: lab.version,
    enrollmentOpen: false,
    archived: false,
    gates: Object.fromEntries(lab.outline.sections.map((s) => [s.id, false])),
    outline: lab.outline,
    createdAt: stampNow,
    updatedAt: stampNow,
  };
  serializeOutline(record.outline);
  await ctx.store.insertClass(record);
  return reply(201, { class: classAdmin(record, buildOutline(record.outline), []) });
}

export async function getClass(ctx: Ctx, _req: ApiRequest, params: string[]): Promise<Reply> {
  const loaded = await loadClass(ctx, classIdParam(params[0]));
  const members = (await ctx.store.listParticipants(loaded.value.id)).sort(
    (a, b) => a.joinedAt.localeCompare(b.joinedAt) || a.id.localeCompare(b.id),
  );
  return reply(200, {
    class: classAdmin(loaded.value, loaded.outline, members),
    roster: members.map((p) => participantView(p, loaded.value, loaded.outline)),
    serverTime: stamp(ctx),
  });
}

const PATCH_FIELDS = new Set(['title', 'enrollmentOpen', 'archived', 'gates']);

export async function patchClass(ctx: Ctx, req: ApiRequest, params: string[]): Promise<Reply> {
  const id = classIdParam(params[0]);
  const body = parseBody(req.body);
  const unknownField = Object.keys(body).find((key) => !PATCH_FIELDS.has(key));
  if (unknownField) throw badRequest(`알 수 없는 필드예요: ${unknownField.slice(0, 40)}`);

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const loaded = await loadClass(ctx, id);
    const next: ClassRecord = { ...loaded.value, gates: { ...loaded.value.gates } };

    if ('title' in body) next.title = parseTitle(body.title);
    if ('enrollmentOpen' in body) next.enrollmentOpen = parseBool(body.enrollmentOpen, 'enrollmentOpen');
    if ('archived' in body) next.archived = parseBool(body.archived, 'archived');
    if ('gates' in body) {
      if (!isPlainObject(body.gates)) throw badRequest('gates 형식이 올바르지 않아요.');
      for (const [sectionId, open] of Object.entries(body.gates)) {
        if (!loaded.outline.sections.some((s) => s.id === sectionId)) throw badRequest(`알 수 없는 섹션이에요: ${sectionId.slice(0, 40)}`);
        next.gates[sectionId] = parseBool(open, `gates.${sectionId.slice(0, 40)}`);
      }
    }
    if (next.archived) next.enrollmentOpen = false;
    next.updatedAt = stamp(ctx);

    try {
      await ctx.store.replaceClass(next, loaded.etag);
    } catch (error) {
      if (error instanceof ConflictError) {
        await backoff(attempt);
        continue;
      }
      throw error;
    }
    return reply(200, { class: classAdmin(next, loaded.outline, await ctx.store.listParticipants(id)) });
  }
  throw busy();
}

export async function deleteParticipant(ctx: Ctx, _req: ApiRequest, params: string[]): Promise<Reply> {
  const loaded = await loadClass(ctx, classIdParam(params[0]));
  const removed = await ctx.store.deleteParticipant(loaded.value.id, participantIdParam(params[1]));
  if (!removed) throw notFound('참여자를 찾을 수 없어요.');
  return reply(204);
}

export async function resetParticipant(ctx: Ctx, _req: ApiRequest, params: string[]): Promise<Reply> {
  const loaded = await loadClass(ctx, classIdParam(params[0]));
  const pid = participantIdParam(params[1]);
  const existing = await ctx.store.getParticipant(loaded.value.id, pid);
  if (!existing) throw notFound('참여자를 찾을 수 없어요.');
  const patch = { done: 0, misses: 0, hints: 0, ...NO_HELP };
  await ctx.store.updateParticipant(loaded.value.id, pid, patch, '*').catch((error) => {
    if (error instanceof MissingError) throw notFound('참여자를 찾을 수 없어요.');
    throw error;
  });
  return reply(200, { participant: participantView({ ...existing.value, ...patch }, loaded.value, loaded.outline) });
}

/** Lowers a student's raised hand and records when the instructor handled it. Idempotent. */
export async function resolveHelp(ctx: Ctx, _req: ApiRequest, params: string[]): Promise<Reply> {
  const loaded = await loadClass(ctx, classIdParam(params[0]));
  const pid = participantIdParam(params[1]);

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const found = await ctx.store.getParticipant(loaded.value.id, pid);
    if (!found) throw notFound('참여자를 찾을 수 없어요.');
    if (!isRaised(found.value)) return reply(200, { participant: participantView(found.value, loaded.value, loaded.outline) });

    const patch: ParticipantPatch = { ...LOWERED, helpResolvedAt: stamp(ctx) };
    try {
      await ctx.store.updateParticipant(loaded.value.id, pid, patch, found.etag);
    } catch (error) {
      if (error instanceof ConflictError) {
        await backoff(attempt);
        continue;
      }
      if (error instanceof MissingError) throw notFound('참여자를 찾을 수 없어요.');
      throw error;
    }
    return reply(200, { participant: participantView({ ...found.value, ...patch }, loaded.value, loaded.outline) });
  }
  throw busy();
}
