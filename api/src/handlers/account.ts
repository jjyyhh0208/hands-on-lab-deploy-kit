import { ensureUser, limitUser, pointsView, requireUser, searchKey, userView } from '../accounts';
import { completedRows } from '../challenges';
import type { Ctx } from '../context';
import { badRequest, HttpError, notFound, nowIso, reply, type ApiRequest, type Reply } from '../http';
import { saveNickname } from '../nickname-index';
import { MissingError } from '../store/types';
import { parseBody, parseNickname } from '../validation';

async function accountResponse(ctx: Ctx, user: Parameters<typeof userView>[0]) {
  const ledger = await ctx.store.listLedger(user.id);
  return { user: userView(user), points: pointsView(ledger, await completedRows(ctx, ledger)), serverTime: nowIso(ctx.now()) };
}

export async function get(ctx: Ctx, req: ApiRequest): Promise<Reply> {
  const claims = await requireUser(ctx, req);
  await limitUser(ctx, claims.userId, 'read');
  const user = await ensureUser(ctx, claims, { login: true });
  return reply(200, await accountResponse(ctx, user));
}

export async function patch(ctx: Ctx, req: ApiRequest): Promise<Reply> {
  const claims = await requireUser(ctx, req);
  await limitUser(ctx, claims.userId, 'account');
  const body = parseBody(req.body);
  const unknown = Object.keys(body).find((key) => key !== 'nickname');
  if (unknown) throw badRequest(`바꿀 수 없는 필드예요: ${unknown.slice(0, 40)}`);
  if (!('nickname' in body)) throw badRequest('nickname 이 필요해요.');
  const { nickname } = parseNickname(body.nickname);

  for (let attempt = 0; attempt < 3; attempt++) {
    const user = await ensureUser(ctx, claims);
    if (user.nickname === nickname) return reply(200, await accountResponse(ctx, user));
    // Nicknames are unique (api/src/nickname-index.ts): the new name is claimed before the save, the old one is given back after it.
    const changes = { nickname, nicknameKey: searchKey(nickname) };
    try {
      await saveNickname(ctx, user, nickname, () => ctx.store.updateUser(user.id, changes, '*'));
    } catch (error) {
      if (error instanceof MissingError) continue;
      throw error;
    }
    return reply(200, await accountResponse(ctx, { ...user, ...changes }));
  }
  throw notFound('계정을 찾을 수 없어요.');
}

/** Learners cannot delete their own account (operators delete users after the event, see admin DELETE /api/admin/users/{id}). Only authenticates: never reads, creates, or deletes rows. */
export async function remove(ctx: Ctx, req: ApiRequest): Promise<Reply> {
  await requireUser(ctx, req);
  throw new HttpError(403, 'account_delete_disabled', '계정 삭제는 운영자가 도와드려요.');
}
