import type { Ctx } from './context';
import { HttpError, nowIso } from './http';
import { ConflictError, type NicknameClaim, type Store, type UserRecord } from './store/types';

/**
 * Account nicknames are unique (events hand out prizes by nickname).
 *
 * - `users` rows are the truth for who has a nickname. Rows saved before this index existed have no claim, so `claim` also scans `users`.
 * - The claim row (table `nicknames`, its own partition, one row per folded nickname) only makes two simultaneous saves of the same name
 *   safe: the conditional insert lets exactly one of them through.
 * - A claim is given back when the nickname changes, when the save fails, and when the user is deleted. A claim that nobody holds any more
 *   (a crash between two steps) is taken over once it is older than STALE_CLAIM_MS.
 * - Users who already share a nickname are left alone; only a new or changed nickname is checked.
 */
const STALE_CLAIM_MS = 60_000;

/** Same folding as the admin search (NFKC + lower-case) plus single spaces and no zero-width joiners, so look-alikes are the same name. */
export function nicknameKeyOf(nickname: string): string {
  const folded = nickname.normalize('NFKC').toLowerCase();
  return folded.replace(/[\u200C\u200D]/g, '').replace(/\s+/g, ' ').trim() || folded.trim();
}

export const nicknameTaken = () => new HttpError(409, 'nickname_taken', '이미 다른 분이 쓰고 있는 닉네임이에요. 다른 닉네임을 입력해 주세요.');

async function stillHeld(ctx: Ctx, holder: NicknameClaim, key: string): Promise<boolean> {
  const row = await ctx.store.getUser(holder.userId);
  if (row?.value.nickname && nicknameKeyOf(row.value.nickname) === key) return true;
  return ctx.now() - Date.parse(holder.claimedAt) < STALE_CLAIM_MS;
}

async function claim(ctx: Ctx, userId: string, key: string): Promise<void> {
  for (const other of await ctx.store.listUsers()) {
    if (other.id !== userId && other.nickname && nicknameKeyOf(other.nickname) === key) throw nicknameTaken();
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    let holder: NicknameClaim | null;
    try {
      holder = await ctx.store.claimNickname(key, userId, nowIso(ctx.now()));
    } catch (error) {
      if (error instanceof ConflictError) throw nicknameTaken();
      throw error;
    }
    if (!holder) return;
    if (await stillHeld(ctx, holder, key)) throw nicknameTaken();
    await ctx.store.releaseNickname(key, holder.userId);
  }
  throw nicknameTaken();
}

/**
 * Runs `save` (the users-row update) for a new or changed nickname: claims the new name first (409 nickname_taken when someone else has it),
 * gives it back when `save` fails, and gives the old name back after `save` succeeded. The same name again (only the case changed) needs no claim.
 */
export async function saveNickname(ctx: Ctx, user: UserRecord, nickname: string, save: () => Promise<unknown>): Promise<void> {
  const next = nicknameKeyOf(nickname);
  const previous = user.nickname ? nicknameKeyOf(user.nickname) : '';
  if (next === previous) {
    await save();
    return;
  }
  await claim(ctx, user.id, next);
  try {
    await save();
  } catch (error) {
    await ctx.store.releaseNickname(next, user.id).catch(() => undefined);
    throw error;
  }
  if (previous) await ctx.store.releaseNickname(previous, user.id).catch(() => ctx.log('account: nickname claim release failed'));
}

/** deleteUserData hook: gives back the claim of the nickname this user holds (idempotent; a row that is already gone does nothing). */
export async function releaseNicknameOf(store: Pick<Store, 'getUser' | 'releaseNickname'>, userId: string): Promise<void> {
  const row = await store.getUser(userId);
  if (row?.value.nickname) await store.releaseNickname(nicknameKeyOf(row.value.nickname), userId);
}
