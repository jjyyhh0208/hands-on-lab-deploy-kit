import { requireRole } from '../auth';
import type { Ctx } from '../context';
import { cursorOf, snapshotOf, type Outline } from '../domain';
import { helpView, isRaised, LOWERED, lowerPatch, raisePatch } from '../help';
import { badRequest, HttpError, reply, unauthorized, type ApiRequest, type Reply } from '../http';
import { ConflictError, MissingError, type ClassRecord, type ParticipantPatch, type ParticipantRecord } from '../store/types';
import { isSectionIdLike, isStepIdLike, parseBody } from '../validation';
import { backoff, busy, loadClass, MAX_RETRIES, stamp } from './shared';

const EVENTS = ['action', 'miss', 'hint', 'sectionComplete'] as const;
type ProgressEvent = (typeof EVENTS)[number];

interface StudentContext {
  cls: ClassRecord;
  outline: Outline;
  participant: ParticipantRecord;
  etag: string;
}

async function studentContext(ctx: Ctx, req: ApiRequest): Promise<StudentContext> {
  const token = requireRole(req, ctx.config, 'student', ctx.now());
  const [cls, found] = await Promise.all([loadClass(ctx, token.cid ?? '').catch(() => null), ctx.store.getParticipant(token.cid ?? '', token.sub)]);
  if (!cls || !found) throw unauthorized('참여 정보가 없어요. 다시 참여해 주세요.');
  return { cls: cls.value, outline: cls.outline, participant: found.value, etag: found.etag };
}

/** Refreshes lastSeenAt (persisted at most every LAST_SEEN_MIN_INTERVAL_MS) and returns the participant as the student sees it. */
async function touch(ctx: Ctx, sc: StudentContext): Promise<ParticipantRecord> {
  const now = ctx.now();
  const stale = now - Date.parse(sc.participant.lastSeenAt) >= ctx.config.lastSeenMinIntervalMs;
  const lastSeenAt = stamp(ctx);
  if (stale) {
    try {
      await ctx.store.updateParticipant(sc.participant.classId, sc.participant.id, { lastSeenAt }, '*');
    } catch (error) {
      if (error instanceof MissingError) throw unauthorized('참여 정보가 없어요. 다시 참여해 주세요.');
      throw error;
    }
  }
  return { ...sc.participant, lastSeenAt };
}

const snapshot = (ctx: Ctx, sc: StudentContext, participant: ParticipantRecord) => snapshotOf(sc.cls, sc.outline, participant, ctx.now());

export async function me(ctx: Ctx, req: ApiRequest): Promise<Reply> {
  const sc = await studentContext(ctx, req);
  return reply(200, snapshot(ctx, sc, await touch(ctx, sc)));
}

export async function progress(ctx: Ctx, req: ApiRequest): Promise<Reply> {
  requireRole(req, ctx.config, 'student', ctx.now());
  const body = parseBody(req.body);
  if (!EVENTS.includes(body.event as ProgressEvent)) throw badRequest('event 값이 올바르지 않아요.');
  const event = body.event as ProgressEvent;
  if (!isSectionIdLike(body.sectionId)) throw badRequest('sectionId 가 필요해요.');
  const sectionId = body.sectionId;

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const sc = await studentContext(ctx, req);
    const { cls, outline, participant } = sc;
    if (cls.archived) throw new HttpError(403, 'class_archived', '종료된 클래스예요.');
    const section = outline.sections.find((s) => s.id === sectionId);
    if (!section) throw badRequest('알 수 없는 sectionId 예요.');

    if (event === 'sectionComplete') {
      if (participant.done < section.start + section.total) {
        throw new HttpError(409, 'section_incomplete', '아직 끝나지 않은 단계가 있어요.', {
          expected: cursorOf(participant.done, outline),
          snapshot: snapshot(ctx, sc, await touch(ctx, sc)),
        });
      }
      return reply(200, snapshot(ctx, sc, await touch(ctx, sc)));
    }

    if (!isStepIdLike(body.stepId) || typeof body.actionIndex !== 'number' || !Number.isInteger(body.actionIndex) || body.actionIndex < 0) {
      throw badRequest('stepId, actionIndex 가 필요해요.');
    }
    const expected = cursorOf(participant.done, outline);
    if (!expected || expected.sectionId !== sectionId || expected.stepId !== body.stepId || expected.actionIndex !== body.actionIndex) {
      throw new HttpError(409, 'cursor_mismatch', '진행 상태가 서버와 달라요.', { expected, snapshot: snapshot(ctx, sc, await touch(ctx, sc)) });
    }
    if (!cls.gates[expected.sectionId]) {
      throw new HttpError(403, 'gate_closed', '강사가 아직 이 섹션을 열지 않았어요.', { sectionId: expected.sectionId });
    }

    const next: ParticipantRecord = { ...participant, lastSeenAt: stamp(ctx) };
    if (event === 'action') next.done += 1;
    else if (event === 'miss') next.misses += 1;
    else next.hints += 1;

    try {
      await ctx.store.updateParticipant(
        participant.classId,
        participant.id,
        { done: next.done, misses: next.misses, hints: next.hints, lastSeenAt: next.lastSeenAt },
        sc.etag,
      );
    } catch (error) {
      if (error instanceof ConflictError) {
        await backoff(attempt);
        continue;
      }
      if (error instanceof MissingError) throw unauthorized('참여 정보가 없어요. 다시 참여해 주세요.');
      throw error;
    }
    return reply(200, snapshot(ctx, sc, next));
  }
  throw busy();
}

export async function restart(ctx: Ctx, req: ApiRequest): Promise<Reply> {
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const sc = await studentContext(ctx, req);
    if (sc.cls.archived) throw new HttpError(403, 'class_archived', '종료된 클래스예요.');
    const patch: ParticipantPatch = { done: 0, misses: 0, hints: 0, ...LOWERED, lastSeenAt: stamp(ctx) };
    const next: ParticipantRecord = { ...sc.participant, ...patch };
    try {
      await ctx.store.updateParticipant(next.classId, next.id, patch, sc.etag);
    } catch (error) {
      if (error instanceof ConflictError) {
        await backoff(attempt);
        continue;
      }
      if (error instanceof MissingError) throw unauthorized('참여 정보가 없어요. 다시 참여해 주세요.');
      throw error;
    }
    return reply(200, snapshot(ctx, sc, next));
  }
  throw busy();
}

/** Raise or lower the student's hand. Never touches progress; idempotent; at most one change per HELP_MIN_INTERVAL_MS. */
export async function help(ctx: Ctx, req: ApiRequest): Promise<Reply> {
  requireRole(req, ctx.config, 'student', ctx.now());
  const body = parseBody(req.body);
  if (typeof body.raised !== 'boolean') throw badRequest('raised 는 true/false 여야 해요.');
  const raised = body.raised;

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const sc = await studentContext(ctx, req);
    if (sc.cls.archived) throw new HttpError(403, 'class_archived', '종료된 클래스예요.');
    const { participant } = sc;

    if (isRaised(participant) === raised) {
      const touched = await touch(ctx, sc);
      return reply(200, { help: helpView(touched), serverTime: stamp(ctx) });
    }

    const now = ctx.now();
    const lastChange = participant.helpChangedAt ? Date.parse(participant.helpChangedAt) : Number.NaN;
    const interval = ctx.config.helpMinIntervalMs;
    if (Number.isFinite(lastChange) && now - lastChange < interval) {
      const retryAfterSec = Math.max(1, Math.ceil((lastChange + interval - now) / 1000));
      throw new HttpError(429, 'rate_limited', '도움 요청을 너무 자주 바꾸고 있어요. 잠시 후 다시 시도해 주세요.', { retryAfterSec }, { 'Retry-After': String(retryAfterSec) });
    }

    const at = stamp(ctx);
    const patch = raised ? raisePatch(participant, cursorOf(participant.done, sc.outline), at) : lowerPatch(at);
    try {
      await ctx.store.updateParticipant(participant.classId, participant.id, patch, sc.etag);
    } catch (error) {
      if (error instanceof ConflictError) {
        await backoff(attempt);
        continue;
      }
      if (error instanceof MissingError) throw unauthorized('참여 정보가 없어요. 다시 참여해 주세요.');
      throw error;
    }
    return reply(200, { help: helpView({ ...participant, ...patch }), serverTime: at });
  }
  throw busy();
}
