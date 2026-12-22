// Microsoft Graph 관리 호출용 헬퍼 (스파이크 전용).
// - 공개 클라이언트 "Microsoft Graph Command Line Tools"로 device code 로그인 (사용자가 직접 코드 입력/MFA).
// - 토큰은 이 프로세스 메모리에만 존재한다. 파일/로그에 쓰지 않는다.
import { setTimeout as sleep } from 'node:timers/promises';

export const GRAPH_CLI_CLIENT_ID = '14d82eec-204b-4c2f-b7e8-296a70dab67e';
export const GRAPH = 'https://graph.microsoft.com/v1.0';

export async function deviceLogin({ tenantId, scopes, clientId = GRAPH_CLI_CLIENT_ID, resource = 'https://graph.microsoft.com' }) {
  const base = `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0`;
  const scope = [...scopes.map((s) => `${resource}/${s}`), 'offline_access'].join(' ');
  const start = await (await fetch(`${base}/devicecode`, { method: 'POST', body: new URLSearchParams({ client_id: clientId, scope }) })).json();
  if (!start.device_code) throw new Error(`device code 발급 실패: ${start.error_description ?? JSON.stringify(start)}`);
  console.log(`\n>>> ${start.verification_uri} 에서 코드 ${start.user_code} 를 입력하고 관리자 계정으로 로그인하세요 (유효 ${Math.round(start.expires_in / 60)}분).\n`);
  const deadline = Date.now() + start.expires_in * 1000;
  while (Date.now() < deadline) {
    await sleep((start.interval ?? 5) * 1000);
    const res = await (
      await fetch(`${base}/token`, {
        method: 'POST',
        body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: clientId, device_code: start.device_code }),
      })
    ).json();
    if (res.access_token) return res.access_token;
    if (res.error && res.error !== 'authorization_pending') throw new Error(`로그인 실패: ${res.error} ${res.error_description?.split('\r')[0] ?? ''}`);
  }
  throw new Error('device code 만료');
}

export function graphClient(token) {
  const call = async (method, path, body, { allow = [], headers = {} } = {}) => {
    const url = path.startsWith('http') ? path : `${GRAPH}${path}`;
    for (let attempt = 0; attempt < 6; attempt++) {
      const res = await fetch(url, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(body !== undefined && !(body instanceof Uint8Array) ? { 'content-type': 'application/json' } : {}), ...headers },
        body: body === undefined ? undefined : body instanceof Uint8Array ? body : JSON.stringify(body),
      });
      const text = await res.text();
      const json = text ? safeJson(text) : null;
      if (res.ok) return json;
      if (allow.includes(res.status)) return { __status: res.status, ...json };
      // 서비스 주체/동의가 전파되기 전에는 400/404 가 잠깐 난다.
      if ([400, 404, 409].includes(res.status) && attempt < 5 && /does not exist|not found|ResourceNotFound|Request_ResourceNotFound|propagat/i.test(text)) {
        await sleep(3000);
        continue;
      }
      throw new Error(`${method} ${path} → ${res.status} ${json?.error?.code ?? ''} ${json?.error?.message ?? text.slice(0, 200)}`);
    }
  };
  return {
    get: (p, o) => call('GET', p, undefined, o),
    post: (p, b, o) => call('POST', p, b, o),
    patch: (p, b, o) => call('PATCH', p, b, o),
    put: (p, b, o) => call('PUT', p, b, o),
    del: (p, o) => call('DELETE', p, undefined, o),
  };
}

const safeJson = (t) => {
  try {
    return JSON.parse(t);
  } catch {
    return { raw: t.slice(0, 200) };
  }
};
