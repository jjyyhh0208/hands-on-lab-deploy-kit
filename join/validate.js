export const NICKNAME_MAX = 20;

export const normalizeNickname = (raw) => String(raw ?? '').trim().replace(/\s+/g, ' ');

/** Mirrors the API rule (docs/api-contract.md): 1~20 code points, no control characters. */
export function validateNickname(raw) {
  const value = normalizeNickname(raw);
  const length = [...value].length;
  if (!length) return { value, length, error: { code: 'empty', message: '닉네임을 입력해 주세요.' } };
  if (length > NICKNAME_MAX) return { value, length, error: { code: 'too_long', message: `${NICKNAME_MAX}자 이하로 줄여 주세요. (지금 ${length}자)` } };
  if (/[\u0000-\u001f\u007f]/.test(String(raw))) return { value, length, error: { code: 'control', message: '쓸 수 없는 문자가 들어 있어요.' } };
  return { value, length, error: null };
}

/** Friendly alternatives when a nickname is already taken (kept within the length limit). */
export function nicknameSuggestions(value) {
  const base = [...value].slice(0, NICKNAME_MAX - 2).join('');
  return [`${base}2`, `${base}3`].filter((s) => [...s].length <= NICKNAME_MAX && s !== value);
}

export const JOIN_ERRORS = {
  enrollment_closed: '방금 이 클래스의 참여가 닫혔어요. 강사에게 확인해 주세요.',
  not_found: '클래스를 찾을 수 없어요. 목록을 새로 불러올게요.',
  class_archived: '이미 종료된 클래스예요.',
  rate_limited: '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.',
  network: '인터넷 연결을 확인하고 다시 시도해 주세요.',
  timeout: '서버 응답이 늦어요. 잠시 후 다시 시도해 주세요.',
  server_error: '서버에 문제가 생겼어요. 잠시 후 다시 시도해 주세요.',
};
