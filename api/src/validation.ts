import { badRequest } from './http';

export const NICKNAME_MAX = 20;
export const TITLE_MAX = 60;

const FORBIDDEN_CHARS = /[\p{Cc}\p{Cf}\u2028\u2029<>]/u;
// Zero-width joiner/non-joiner stay allowed for emoji and some scripts.
const ALLOWED_FORMAT = /[\u200C\u200D]/g;

function cleanText(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  return raw.normalize('NFC').trim().replace(/\s+/g, ' ');
}

const hasForbidden = (value: string) => FORBIDDEN_CHARS.test(value.replace(ALLOWED_FORMAT, ''));
const length = (value: string) => [...value].length;

export function parseNickname(raw: unknown): { nickname: string; key: string } {
  const nickname = cleanText(raw);
  if (!nickname || length(nickname) > NICKNAME_MAX) throw badRequest(`닉네임은 1~${NICKNAME_MAX}자로 입력해 주세요.`);
  if (hasForbidden(nickname)) throw badRequest('닉네임에 사용할 수 없는 문자(< > 또는 제어 문자)가 있어요.');
  return { nickname, key: nickname.normalize('NFKC').toLowerCase() };
}

export function parseTitle(raw: unknown): string {
  const title = cleanText(raw);
  if (!title || length(title) > TITLE_MAX) throw badRequest(`클래스 이름은 1~${TITLE_MAX}자로 입력해 주세요.`);
  if (hasForbidden(title)) throw badRequest('클래스 이름에 사용할 수 없는 문자(< > 또는 제어 문자)가 있어요.');
  return title;
}

export function parseBool(value: unknown, name: string): boolean {
  if (typeof value !== 'boolean') throw badRequest(`${name} 는 true/false 여야 해요.`);
  return value;
}

export const PRIZE_NOTE_MAX = 500;
const NOTE_FORBIDDEN = /[\p{Cc}\p{Cf}\u2028\u2029]/u;

/** Instructor memo: line breaks and tabs stay, other control characters are refused. Error messages never echo the text (it may hold personal data). */
export function parsePrizeNote(raw: unknown): string {
  if (typeof raw !== 'string') throw badRequest('note 는 문자열이어야 해요.');
  const note = raw.normalize('NFC').replace(/\r\n?/g, '\n').trim();
  if (length(note) > PRIZE_NOTE_MAX) throw badRequest(`메모는 ${PRIZE_NOTE_MAX}자 이하로 입력해 주세요.`);
  if (NOTE_FORBIDDEN.test(note.replace(/[\n\t\u200C\u200D]/g, ''))) throw badRequest('메모에 사용할 수 없는 문자(제어 문자)가 있어요.');
  return note;
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function parseBody(text: string | null): Record<string, unknown> {
  if (text === null || text.trim() === '') throw badRequest('요청 본문이 필요해요.');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw badRequest('JSON 형식이 올바르지 않아요.');
  }
  if (!isPlainObject(parsed)) throw badRequest('JSON 객체를 보내 주세요.');
  return parsed;
}

const ID_LIKE = /^[A-Za-z0-9._-]{1,64}$/;

export function isSectionIdLike(value: unknown): value is string {
  return typeof value === 'string' && ID_LIKE.test(value);
}

export function isStepIdLike(value: unknown): value is string {
  return typeof value === 'string' && ID_LIKE.test(value);
}
