export type ErrorCode =
  | 'bad_request'
  | 'invalid_key'
  | 'unauthorized'
  | 'token_expired'
  | 'forbidden'
  | 'enrollment_closed'
  | 'gate_closed'
  | 'class_archived'
  | 'not_found'
  | 'accounts_disabled'
  | 'account_delete_disabled'
  | 'auth_unavailable'
  | 'nickname_taken'
  | 'cursor_mismatch'
  | 'attempt_invalid'
  | 'attempt_expired'
  | 'question_mismatch'
  | 'round_invalid'
  | 'judge_required'
  | 'exam_submit_required'
  | 'attempt_used'
  | 'game_unavailable'
  | 'section_incomplete'
  | 'rate_limited'
  | 'server_error';

export interface ApiRequest {
  method: string;
  /** Full path including the /api prefix, e.g. /api/me/progress */
  path: string;
  query: Record<string, string>;
  /** Header names are lower-cased. */
  headers: Record<string, string>;
  body: string | null;
  /** Set by adapters that stopped reading the body because it exceeded the limit. */
  bodyTooLarge?: boolean;
  ip: string;
}

export interface ApiResponse {
  status: number;
  headers: Record<string, string>;
  body?: string;
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly extra: Record<string, unknown> = {},
    readonly headers: Record<string, string> = {},
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const badRequest = (message: string, extra?: Record<string, unknown>) => new HttpError(400, 'bad_request', message, extra);
export const unauthorized = (message = '로그인이 필요해요.') => new HttpError(401, 'unauthorized', message);
export const forbidden = (message = '이 작업을 할 수 있는 권한이 없어요.') => new HttpError(403, 'forbidden', message);
export const notFound = (message = '찾을 수 없어요.') => new HttpError(404, 'not_found', message);
export const accountsDisabled = () => new HttpError(404, 'accounts_disabled', '아직 계정 기능이 준비되지 않았어요.');
export const authUnavailable = () =>
  new HttpError(503, 'auth_unavailable', '로그인 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.', {}, { 'Retry-After': '5' });

export interface Reply {
  status: number;
  body?: unknown;
}

export const reply = (status: number, body?: unknown): Reply => ({ status, body });

export const nowIso = (ms: number): string => new Date(ms).toISOString();

export interface ByteStream {
  getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }>; cancel(): Promise<unknown> };
}

/** Reads a request body but gives up as soon as it exceeds `max` bytes (declared or actual). */
export async function readLimitedBody(
  stream: ByteStream | null | undefined,
  declaredLength: number,
  max: number,
): Promise<{ text: string | null; tooLarge: boolean }> {
  if (declaredLength > max) return { text: null, tooLarge: true };
  if (!stream) return { text: null, tooLarge: false };
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    size += value.length;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      return { text: null, tooLarge: true };
    }
    chunks.push(value);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return { text: text === '' ? null : text, tooLarge: false };
}

/**
 * Picks the client address from X-Forwarded-For, counting `hops` trusted proxies from the right
 * (Azure's front end appends the real client address, so the right-most entry is not client-controlled).
 */
export function clientIp(headers: Record<string, string>, remoteAddress: string | undefined, hops: number): string {
  const forwarded = headers['x-forwarded-for'];
  if (hops > 0 && forwarded) {
    const parts = forwarded.split(',').map((p) => p.trim()).filter(Boolean);
    const picked = parts[Math.max(0, parts.length - hops)];
    if (picked) return stripPort(picked);
  }
  return remoteAddress ? stripPort(remoteAddress) : 'unknown';
}

function stripPort(address: string): string {
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(address);
  if (bracketed?.[1]) return bracketed[1].toLowerCase();
  if ((address.match(/:/g) ?? []).length === 1) return address.replace(/:\d+$/, '');
  return address.toLowerCase();
}
