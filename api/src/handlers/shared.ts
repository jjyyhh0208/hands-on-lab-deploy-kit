import type { Ctx } from '../context';
import { buildOutline, type Outline } from '../domain';
import { HttpError, nowIso, notFound } from '../http';
import { isValidId } from '../ids';
import type { ClassRecord, Versioned } from '../store/types';

export const MAX_RETRIES = 8;

export const backoff = (attempt: number) => new Promise<void>((resolve) => setTimeout(resolve, Math.random() * 8 * (attempt + 1)));

export const busy = () => new HttpError(503, 'server_error', '요청이 몰려 처리하지 못했어요. 잠시 후 다시 시도해 주세요.', {}, { 'Retry-After': '1' });

export function classIdParam(value: string | undefined): string {
  if (!isValidId(value, 'c')) throw notFound('클래스를 찾을 수 없어요.');
  return value;
}

export function participantIdParam(value: string | undefined): string {
  if (!isValidId(value, 'p')) throw notFound('참여자를 찾을 수 없어요.');
  return value;
}

export async function loadClass(ctx: Ctx, id: string): Promise<Versioned<ClassRecord> & { outline: Outline }> {
  const found = await ctx.store.getClass(id);
  if (!found) throw notFound('클래스를 찾을 수 없어요.');
  return { ...found, outline: buildOutline(found.value.outline) };
}

export const stamp = (ctx: Ctx) => nowIso(ctx.now());
