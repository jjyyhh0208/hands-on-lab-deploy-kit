import { describe, expect, it, vi } from 'vitest';
import { loadConfig, ConfigError } from '../src/config';
import { buildOutline, cursorOf, participantView, parseStoredOutline, serializeOutline } from '../src/domain';
import { clientIp, readLimitedBody } from '../src/http';
import { NO_HELP } from '../src/help';
import { LayeredLabCatalog, loadManifestFile, defaultManifestPath, parseManifest } from '../src/labs';
import { adminKeyFingerprint, issueToken, signToken, verifyToken } from '../src/tokens';
import { parseNickname, parseTitle } from '../src/validation';
import type { ClassRecord, ParticipantRecord } from '../src/store/types';
import { ADMIN_KEY, baseEnv, TOKEN_SECRET } from './helpers';

describe('loadConfig', () => {
  const SHORT = 'shortk8y';
  const problems = (env: Record<string, string | undefined>) => {
    try {
      loadConfig(env);
      return [];
    } catch (error) {
      return error instanceof ConfigError ? error.problems : [String(error)];
    }
  };

  it('accepts a complete, valid configuration', () => {
    const config = loadConfig(baseEnv());
    expect(config.allowedOrigins).toEqual(['https://pages.example.github.io']);
    expect(config.adminTtlMs).toBe(8 * 3600_000);
    expect(config.studentTtlMs).toBe(7 * 24 * 3600_000);
  });

  it('enforces secret minimum lengths and rejects placeholders', () => {
    expect(problems({ ...baseEnv(), LAB_ADMIN_KEY: 'short' }).join()).toContain('LAB_ADMIN_KEY: 12자');
    expect(problems({ ...baseEnv(), TOKEN_SECRET: 'x'.repeat(31) }).join()).toContain('TOKEN_SECRET: 32자');
    expect(problems({ ...baseEnv(), LAB_ADMIN_KEY: '<강사 시크릿 키: 12자 이상>' }).join()).toContain('예시 값');
    expect(problems({ ...baseEnv(), TOKEN_SECRET: ADMIN_KEY.padEnd(40, 'x'), LAB_ADMIN_KEY: ADMIN_KEY.padEnd(40, 'x') }).join()).toContain('달라야');
    expect(problems({ ...baseEnv(), LAB_ADMIN_KEY: undefined, TOKEN_SECRET: undefined })).toHaveLength(2);
  });

  it('problem messages never echo secret values', () => {
    const text = problems({ ...baseEnv(), LAB_ADMIN_KEY: 'tiny-secret', TOKEN_SECRET: 'tiny-token' }).join();
    expect(text).not.toContain('tiny-secret');
    expect(text).not.toContain('tiny-token');
  });

  it('LAB_ADMIN_KEY_MIN_LENGTH defaults to 12, so shorter keys are still refused (regression)', () => {
    expect(problems({ ...baseEnv(), LAB_ADMIN_KEY: SHORT }).join()).toContain('LAB_ADMIN_KEY: 12자');
    expect(problems({ ...baseEnv(), LAB_ADMIN_KEY: SHORT, LAB_ADMIN_KEY_MIN_LENGTH: '' })).toHaveLength(1);
    expect(problems({ ...baseEnv(), LAB_ADMIN_KEY: 'x'.repeat(11) }).join()).toContain('12자');
    expect(loadConfig({ ...baseEnv(), LAB_ADMIN_KEY: 'x'.repeat(12) }).adminKey).toHaveLength(12);
  });

  it('LAB_ADMIN_KEY_MIN_LENGTH=8 accepts an 8-character key and still refuses 7', () => {
    const env = { ...baseEnv(), LAB_ADMIN_KEY_MIN_LENGTH: '8' };
    expect(loadConfig({ ...env, LAB_ADMIN_KEY: SHORT }).adminKey).toBe(SHORT);
    expect(problems({ ...env, LAB_ADMIN_KEY: SHORT.slice(0, 7) }).join()).toContain('LAB_ADMIN_KEY: 8자');
    expect(loadConfig({ ...env, LAB_ADMIN_KEY: 'a-much-longer-admin-key' }).adminKey).toBe('a-much-longer-admin-key');
    expect(loadConfig({ ...env, LAB_ADMIN_KEY: undefined, ADMIN_KEY: SHORT }).adminKey).toBe(SHORT);
    expect(loadConfig({ ...env, LAB_ADMIN_KEY: `  ${SHORT}  ` }).adminKey).toBe(SHORT);
  });

  it('a larger LAB_ADMIN_KEY_MIN_LENGTH is honoured too', () => {
    expect(problems({ ...baseEnv(), LAB_ADMIN_KEY_MIN_LENGTH: '30' }).join()).toContain('LAB_ADMIN_KEY: 30자');
    expect(loadConfig({ ...baseEnv(), LAB_ADMIN_KEY: 'k'.repeat(30), LAB_ADMIN_KEY_MIN_LENGTH: '30' }).adminKey).toHaveLength(30);
  });

  it.each(['7', '0', '-8', '65', '1000', 'eight', '8.5', '0x10', '1e1', '8 9'])('LAB_ADMIN_KEY_MIN_LENGTH=%s is a configuration error', (value) => {
    const found = problems({ ...baseEnv(), LAB_ADMIN_KEY: SHORT, LAB_ADMIN_KEY_MIN_LENGTH: value });
    expect(found).toEqual(['LAB_ADMIN_KEY_MIN_LENGTH: 8~64 사이의 정수여야 해요']);
  });

  it('LAB_ADMIN_KEY_MIN_LENGTH accepts its bounds', () => {
    expect(loadConfig({ ...baseEnv(), LAB_ADMIN_KEY: 'k'.repeat(64), LAB_ADMIN_KEY_MIN_LENGTH: '64' }).adminKey).toHaveLength(64);
    expect(loadConfig({ ...baseEnv(), LAB_ADMIN_KEY: 'k'.repeat(8), LAB_ADMIN_KEY_MIN_LENGTH: '8' }).adminKey).toHaveLength(8);
  });

  it('a short key does not weaken the other rules (placeholder, TOKEN_SECRET)', () => {
    const env = { ...baseEnv(), LAB_ADMIN_KEY_MIN_LENGTH: '8' };
    expect(problems({ ...env, LAB_ADMIN_KEY: '<change-me>' }).join()).toContain('예시 값');
    expect(problems({ ...env, LAB_ADMIN_KEY: SHORT, TOKEN_SECRET: SHORT }).join()).toContain('TOKEN_SECRET: 32자');
    expect(problems({ ...env, LAB_ADMIN_KEY: SHORT, TOKEN_SECRET: 'x'.repeat(31) }).join()).toContain('TOKEN_SECRET: 32자');
    expect(problems({ ...env, LAB_ADMIN_KEY: SHORT, TOKEN_SECRET: '<placeholder-placeholder-placeholder-32>' }).join()).toContain('예시 값');
    expect(problems({ ...env, LAB_ADMIN_KEY: undefined })).toEqual(['LAB_ADMIN_KEY: 필요해요']);
  });

  it('config errors never echo the key', () => {
    const tooShort = SHORT.slice(0, 7);
    const text = problems({ ...baseEnv(), LAB_ADMIN_KEY: tooShort, LAB_ADMIN_KEY_MIN_LENGTH: '8' }).join();
    expect(text).not.toContain(tooShort);
  });

  it('accepts ADMIN_KEY as a fallback name for the instructor key', () => {
    expect(loadConfig({ ...baseEnv(), LAB_ADMIN_KEY: undefined, ADMIN_KEY: ADMIN_KEY }).adminKey).toBe(ADMIN_KEY);
  });

  it('parses ALLOWED_ORIGIN strictly', () => {
    expect(loadConfig({ ...baseEnv(), ALLOWED_ORIGIN: 'https://a.github.io/, https://b.example.com ,https://a.github.io' }).allowedOrigins).toEqual([
      'https://a.github.io',
      'https://b.example.com',
    ]);
    for (const bad of ['*', 'https://*.github.io', 'https://a.github.io/lab', 'http://a.github.io', 'not a url', 'https://u:p@a.github.io']) {
      expect(problems({ ...baseEnv(), ALLOWED_ORIGIN: bad }).join(), bad).toContain('ALLOWED_ORIGIN');
    }
    expect(problems({ ...baseEnv(), ALLOWED_ORIGIN: undefined }).join()).toContain('ALLOWED_ORIGIN');
    expect(loadConfig({ ...baseEnv(), ALLOWED_ORIGIN: undefined, ALLOW_LOCALHOST: 'true' }).allowedOrigins).toEqual(['http://localhost:8080']);
    expect(loadConfig({ ...baseEnv(), ALLOW_LOCALHOST: 'false' }).allowedOrigins).toEqual(['https://pages.example.github.io']);
  });

  it('resolves the storage source in documented order', () => {
    const base = { ...baseEnv(), HL_STORE: undefined };
    expect(problems(base).join()).toContain('저장소');
    expect(loadConfig({ ...base, AzureWebJobsStorage: 'UseDevelopmentStorage=true' }).storage).toEqual({ kind: 'connection', connectionString: 'UseDevelopmentStorage=true' });
    expect(loadConfig({ ...base, AzureWebJobsStorage__accountName: 'myacct' }).storage).toEqual({ kind: 'identity', endpoint: 'https://myacct.table.core.windows.net' });
    expect(loadConfig({ ...base, TABLES_ENDPOINT: 'https://x.table.core.windows.net', AzureWebJobsStorage: 'a=b' }).storage).toEqual({ kind: 'identity', endpoint: 'https://x.table.core.windows.net' });
    expect(loadConfig({ ...base, TABLES_CONNECTION: 'c=d', TABLES_ENDPOINT: 'https://x', AzureWebJobsStorage: 'a=b' }).storage).toEqual({ kind: 'connection', connectionString: 'c=d' });
  });

  it('validates numeric overrides', () => {
    expect(problems({ ...baseEnv(), LOGIN_MAX_ATTEMPTS: '0' }).join()).toContain('LOGIN_MAX_ATTEMPTS');
    expect(problems({ ...baseEnv(), MAX_BODY_BYTES: 'big' }).join()).toContain('MAX_BODY_BYTES');
    expect(loadConfig({ ...baseEnv(), LOGIN_MAX_ATTEMPTS: '3', LOGIN_WINDOW_SEC: '30' })).toMatchObject({ loginMaxAttempts: 3, loginWindowMs: 30_000 });
  });
});

describe('tokens', () => {
  it('round-trips claims and is URL-safe', () => {
    const { token, expiresAt } = issueToken({ role: 'student', sub: 'p_abc', cid: 'c_def' }, 7 * 24 * 3600_000, TOKEN_SECRET, 1_700_000_000_000);
    expect(token).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(verifyToken(token, TOKEN_SECRET, 1_700_000_001_000)).toMatchObject({ role: 'student', sub: 'p_abc', cid: 'c_def', iat: 1_700_000_000 });
    expect(expiresAt).toBe(new Date(1_700_000_000_000 + 7 * 24 * 3600_000).toISOString());
  });

  it('rejects wrong secret, bad shape, oversize and expiry', () => {
    const { token } = issueToken({ role: 'admin', sub: 'admin' }, 1000, TOKEN_SECRET, 1_700_000_000_000);
    expect(() => verifyToken(token, 'another-secret-another-secret-12345678', 1_700_000_000_000)).toThrow(/로그인/);
    expect(() => verifyToken('a.b', TOKEN_SECRET, 0)).toThrow();
    expect(() => verifyToken('x'.repeat(5000), TOKEN_SECRET, 0)).toThrow();
    expect(() => verifyToken(signToken({ role: 'root' as never, sub: 'x', iat: 1, exp: 2 }, TOKEN_SECRET), TOKEN_SECRET, 0)).toThrow();
    expect(() => verifyToken(token, TOKEN_SECRET, 1_700_000_002_000)).toThrow(expect.objectContaining({ code: 'token_expired' }));
  });

  it('admin key fingerprint changes with the key and never contains it', () => {
    const a = adminKeyFingerprint(TOKEN_SECRET, ADMIN_KEY);
    expect(a).toHaveLength(16);
    expect(a).not.toBe(adminKeyFingerprint(TOKEN_SECRET, `${ADMIN_KEY}2`));
    expect(a).not.toBe(adminKeyFingerprint('another-secret-another-secret-12345678', ADMIN_KEY));
  });
});

describe('domain', () => {
  const snapshot = {
    sections: [
      { id: 'a', title: 'A', steps: [{ id: 'a1', actions: 2 }, { id: 'a2', actions: 1 }] },
      { id: 'b', title: 'B', steps: [{ id: 'b1', actions: 1 }] },
    ],
  };
  const outline = buildOutline(snapshot);
  const cls = (gates: Record<string, boolean>): ClassRecord => ({
    id: 'c_x', title: 't', labId: 'l', labTitle: 'L', labVersion: '1', enrollmentOpen: true, archived: false,
    gates, outline: snapshot, createdAt: '', updatedAt: '',
  });
  const person = (done: number): ParticipantRecord => ({
    classId: 'c_x', id: 'p_x', nickname: 'n', nicknameKey: 'n', joinedAt: '', lastSeenAt: '', done, misses: 0, hints: 0, ...NO_HELP,
  });

  it('flattens the lab into an ordered action list', () => {
    expect(outline.flat.map((c) => `${c.stepId}.${c.actionIndex}`)).toEqual(['a1.0', 'a1.1', 'a2.0', 'b1.0']);
    expect(outline.sections).toEqual([{ id: 'a', title: 'A', start: 0, total: 3 }, { id: 'b', title: 'B', start: 3, total: 1 }]);
    expect(cursorOf(4, outline)).toBeNull();
    expect(cursorOf(1, outline)).toEqual({ sectionId: 'a', stepId: 'a1', actionIndex: 1 });
  });

  it.each([
    [0, { a: false, b: false }, 'waiting_gate'],
    [0, { a: true, b: false }, 'not_started'],
    [1, { a: true, b: false }, 'working'],
    [3, { a: true, b: false }, 'waiting_gate'],
    [3, { a: true, b: true }, 'ready'],
    [4, { a: false, b: false }, 'finished'],
    [99, { a: true, b: true }, 'finished'],
  ])('done=%i gates=%j → %s', (done, gates, status) => {
    expect(participantView(person(done), cls(gates), outline).status).toBe(status);
  });

  it('derives progress, section completion and percent', () => {
    const view = participantView(person(3), cls({ a: true, b: true }), outline);
    expect(view.progress).toEqual({
      doneActions: 3,
      totalActions: 4,
      percent: 75,
      sections: { a: { doneActions: 3, totalActions: 3, completed: true }, b: { doneActions: 0, totalActions: 1, completed: false } },
    });
    expect(view.metrics).toMatchObject({ completedSections: ['a'], currentSectionId: 'b', currentStepId: 'b1' });
  });

  it('stores the outline compactly and restores it', () => {
    const json = serializeOutline(snapshot);
    expect(json.length).toBeLessThan(120);
    expect(parseStoredOutline(json)).toEqual(snapshot);
    const huge = { sections: Array.from({ length: 800 }, (_, i) => ({ id: `s${i}`, title: 'x'.repeat(40), steps: [{ id: `s${i}-1`, actions: 1 }] })) };
    expect(() => serializeOutline(huge)).toThrow(/too large/);
  });
});

describe('validation helpers', () => {
  it('nickname normalisation yields a stable uniqueness key', () => {
    expect(parseNickname('  Ｍｉｎｊｉ ').key).toBe('minji');
    expect(parseNickname('e\u0301').nickname).toBe('\u00e9');
    expect(parseTitle(' 11월   교육 ')).toBe('11월 교육');
  });

  it('keeps zero-width joiners usable for emoji sequences', () => {
    expect(() => parseNickname('👩\u200D💻')).not.toThrow();
  });
});

describe('clientIp', () => {
  it('uses the right-most forwarded entry by default and strips ports', () => {
    expect(clientIp({ 'x-forwarded-for': '6.6.6.6, 203.0.113.9:51234' }, '10.0.0.1', 1)).toBe('203.0.113.9');
    expect(clientIp({ 'x-forwarded-for': '6.6.6.6, 203.0.113.9, 10.1.1.1' }, undefined, 2)).toBe('203.0.113.9');
    expect(clientIp({ 'x-forwarded-for': '[2001:DB8::1]:443' }, undefined, 1)).toBe('2001:db8::1');
    expect(clientIp({}, '::ffff:127.0.0.1', 1)).toBe('::ffff:127.0.0.1');
    expect(clientIp({ 'x-forwarded-for': '6.6.6.6' }, '10.0.0.1', 0)).toBe('10.0.0.1');
    expect(clientIp({}, undefined, 1)).toBe('unknown');
  });
});

describe('readLimitedBody', () => {
  const stream = (...parts: string[]) =>
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const part of parts) controller.enqueue(new TextEncoder().encode(part));
        controller.close();
      },
    });

  it('reads small bodies, treats empty as null, and stops early on oversized ones', async () => {
    expect(await readLimitedBody(stream('{"a":', '1}'), 7, 100)).toEqual({ text: '{"a":1}', tooLarge: false });
    expect(await readLimitedBody(stream(), 0, 100)).toEqual({ text: null, tooLarge: false });
    expect(await readLimitedBody(null, 0, 100)).toEqual({ text: null, tooLarge: false });
    expect((await readLimitedBody(stream('x'.repeat(60), 'y'.repeat(60)), 0, 100)).tooLarge).toBe(true);
    expect((await readLimitedBody(stream('tiny'), 5000, 100)).tooLarge).toBe(true);
  });
});

describe('lab manifest', () => {
  const lab = (extra: Record<string, unknown> = {}) => ({
    id: 'x', title: 'X', version: '1.0.0',
    sections: [{ id: '1-1', title: 'S', steps: [{ id: '1-1-01', actions: 2 }] }],
    ...extra,
  });

  it('parses the real labs/index.json bundled by `npm run sync-labs`', async () => {
    const entries = await loadManifestFile(defaultManifestPath());
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      const flat = buildOutline(entry.outline).flat;
      expect(flat.length, entry.id).toBeGreaterThan(0);
    }
  });

  it('rejects malformed manifests', () => {
    expect(() => parseManifest({})).toThrow();
    expect(() => parseManifest({ labs: [lab({ id: '../x' })] })).toThrow();
    expect(() => parseManifest({ labs: [lab({ sections: [{ id: '__proto__', title: 'S', steps: [{ id: 's', actions: 1 }] }] })] })).toThrow();
    expect(() => parseManifest({ labs: [lab(), lab()] })).toThrow(/중복/);
    expect(() => parseManifest({ labs: [lab({ sections: [] })] })).toThrow();
    expect(() => parseManifest({ labs: [lab({ sections: [{ id: '1-1', title: 'S', steps: [{ id: 's', actions: 0 }] }] })] })).toThrow();
    expect(() => parseManifest({ labs: [lab({ sections: [{ id: '1-1', title: 'S', steps: [{ id: 's', actions: 1 }, { id: 's', actions: 1 }] }] })] })).toThrow();
    expect(parseManifest({ labs: [lab()] })[0]?.outline.sections[0]?.steps).toEqual([{ id: '1-1-01', actions: 2 }]);
  });

  it('layers a cached remote manifest over the bundled one and survives fetch failures', async () => {
    let t = 0;
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ labs: [lab({ id: 'remote-lab', title: 'Remote' })] }), { status: 200 }));
    const catalog = new LayeredLabCatalog(defaultManifestPath(), 'https://pages.example.com/labs/index.json', { fetchImpl: fetchImpl as unknown as typeof fetch, now: () => t });

    expect((await catalog.find('remote-lab'))?.title).toBe('Remote');
    expect(await catalog.find('_example')).not.toBeNull();
    expect(await catalog.find('nope')).toBeNull();
    t += 60_000;
    await catalog.find('remote-lab');
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    t += 5 * 60_000;
    fetchImpl.mockRejectedValueOnce(new Error('offline'));
    expect((await catalog.find('remote-lab'))?.title).toBe('Remote');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('works with the bundled file alone when no remote URL is configured', async () => {
    const catalog = new LayeredLabCatalog(defaultManifestPath(), null);
    expect(await catalog.count()).toBeGreaterThan(0);
    await expect(new LayeredLabCatalog('/definitely/missing.json', null).find('x')).rejects.toThrow();
  });
});
