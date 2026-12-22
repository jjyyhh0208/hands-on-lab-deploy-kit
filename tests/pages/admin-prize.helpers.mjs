import { contractStats, contractUser, json } from './admin-challenges.helpers.mjs';

/*
 * A stub of the instructor API for the prize hand-out (docs/api-contract.md 5절), for page.route: it answers the list, the detail and
 * PATCH /prize from an in-memory map, can fail the next saves (`failNext`) and can hold a list answer back (`gate`) after taking its snapshot,
 * which reproduces "a poll that was requested before a save finished".
 */
export function prizeServer({ users, challenges = [] }) {
  const state = { prizes: new Map(), patches: [], failNext: 0, gate: null, listCalls: 0 };
  const iso = () => new Date().toISOString();
  const prizeOf = (id) => state.prizes.get(id) ?? { received: false, receivedAt: null, note: '', updatedAt: null };
  const counts = () => ({ received: users.filter((u) => prizeOf(u.id).received).length, pending: users.filter((u) => !prizeOf(u.id).received).length });
  const handler = async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const method = request.method();
    const m = pathname.match(/^\/api\/admin\/users\/([^/]+)(\/prize)?$/);
    if (m?.[2] && method === 'PATCH') {
      const body = JSON.parse(request.postData() ?? '{}');
      state.patches.push(body);
      if (state.failNext > 0) {
        state.failNext -= 1;
        return json(route, 500, { error: '서버에 문제가 생겼어요. 잠시 후 다시 시도해 주세요.', code: 'server_error' });
      }
      const was = prizeOf(m[1]);
      const next = { ...was, ...('note' in body ? { note: body.note } : {}), updatedAt: iso() };
      if ('received' in body) Object.assign(next, { received: body.received, receivedAt: body.received ? was.receivedAt ?? iso() : null });
      state.prizes.set(m[1], next);
      return json(route, 200, { prize: next, serverTime: iso() });
    }
    if (m && !m[2] && method === 'GET') {
      const user = users.find((u) => u.id === m[1]);
      if (!user) return json(route, 404, { error: '사용자를 찾을 수 없어요.', code: 'not_found' });
      const snapshot = { ...prizeOf(user.id) };
      return json(route, 200, { user: { id: user.id, email: user.email, nickname: user.nickname, createdAt: user.createdAt, lastLoginAt: user.lastSeenAt, lastSeenAt: user.lastSeenAt }, points: { total: user.totalPoints, challengesCompleted: 0 }, challenges, prize: snapshot, serverTime: iso() });
    }
    if (pathname === '/api/admin/users' && method === 'GET') {
      state.listCalls += 1;
      const snapshot = users.map((u) => ({ ...u, prize: { ...prizeOf(u.id) } })); // the answer describes the moment the request arrived
      const answerCounts = counts();
      if (state.gate) await state.gate;
      return json(route, 200, { users: snapshot, matched: snapshot.length, prizeCounts: answerCounts, nextCursor: null, serverTime: iso() });
    }
    return route.fallback();
  };
  return { state, routes: { '**/api/admin/challenges/stats': (route) => json(route, 200, contractStats()), '**/api/admin/users**': handler } };
}

export const liveUsers = () => [contractUser(1, { nickname: '민지' }), contractUser(2, { nickname: '준호' }), contractUser(3, { nickname: '서연' })];
