import type { Ctx } from '../context';
import { buildOutline, participantView } from '../domain';
import { NO_HELP } from '../help';
import { HttpError, notFound, reply, type ApiRequest, type Reply } from '../http';
import { newId } from '../ids';
import { issueToken } from '../tokens';
import { NicknameTakenError, type ParticipantRecord } from '../store/types';
import { parseBody, parseNickname } from '../validation';
import { classIdParam, stamp } from './shared';

export async function listOpen(ctx: Ctx): Promise<Reply> {
  const classes = (await ctx.store.listClasses())
    .filter((c) => c.enrollmentOpen && !c.archived)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
    .map((c) => ({ id: c.id, title: c.title, labId: c.labId, labTitle: c.labTitle }));
  return reply(200, { classes });
}

export async function join(ctx: Ctx, req: ApiRequest, params: string[]): Promise<Reply> {
  const found = await ctx.store.getClass(classIdParam(params[0]));
  if (!found) throw notFound('클래스를 찾을 수 없어요.');
  const cls = found.value;
  if (cls.archived || !cls.enrollmentOpen) throw new HttpError(403, 'enrollment_closed', '지금은 참여를 받지 않는 클래스예요.');

  const { nickname, key } = parseNickname(parseBody(req.body).nickname);
  const roster = await ctx.store.listParticipants(cls.id);
  if (roster.length >= ctx.config.maxParticipantsPerClass) {
    throw new HttpError(403, 'enrollment_closed', '이 클래스는 정원이 가득 찼어요.');
  }

  const now = stamp(ctx);
  const record: ParticipantRecord = {
    classId: cls.id,
    id: newId('p'),
    nickname,
    nicknameKey: key,
    joinedAt: now,
    lastSeenAt: now,
    done: 0,
    misses: 0,
    hints: 0,
    ...NO_HELP,
  };
  try {
    await ctx.store.insertParticipant(record);
  } catch (error) {
    if (error instanceof NicknameTakenError) throw new HttpError(409, 'nickname_taken', '이미 사용 중인 닉네임이에요.');
    throw error;
  }

  const { token, expiresAt } = issueToken({ role: 'student', sub: record.id, cid: cls.id }, ctx.config.studentTtlMs, ctx.config.tokenSecret, ctx.now());
  return reply(201, { token, expiresAt, participant: participantView(record, cls, buildOutline(cls.outline)) });
}
