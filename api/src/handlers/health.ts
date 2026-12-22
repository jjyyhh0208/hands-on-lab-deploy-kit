import type { Ctx } from '../context';
import { HttpError, nowIso, reply, type Reply } from '../http';

export async function health(ctx: Ctx): Promise<Reply> {
  const checks = { storage: 'ok', labs: 'ok' };
  try {
    await ctx.store.ping();
  } catch (error) {
    checks.storage = 'error';
    ctx.log('health: storage check failed', describe(error));
  }
  try {
    if ((await ctx.catalog.count()) === 0) checks.labs = 'error';
  } catch (error) {
    checks.labs = 'error';
    ctx.log('health: lab manifest check failed', describe(error));
  }
  if (checks.storage !== 'ok' || checks.labs !== 'ok') {
    throw new HttpError(503, 'server_error', '서버 구성요소에 문제가 있어요.', { status: 'degraded', checks, accounts: ctx.config.authMode, time: nowIso(ctx.now()) });
  }
  return reply(200, { status: 'ok', checks, accounts: ctx.config.authMode, time: nowIso(ctx.now()) });
}

export const describe = (error: unknown) => (error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error');
