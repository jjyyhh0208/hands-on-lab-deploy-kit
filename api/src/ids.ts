import { randomBytes } from 'node:crypto';

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

export function newId(prefix: 'c' | 'p'): string {
  const bytes = randomBytes(10);
  let out = '';
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return `${prefix}_${out}`;
}

export const isValidId = (value: unknown, prefix: 'c' | 'p'): value is string =>
  typeof value === 'string' && new RegExp(`^${prefix}_[a-z0-9]{4,32}$`).test(value);
