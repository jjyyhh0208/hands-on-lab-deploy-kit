/*
 * Mock API: two tabs of one browser share one localStorage DB and every handler is read-modify-write. A student tab's FIRST
 * request fetches labs/index.json between its read and its write; without the Web Lock (mock-api.js, DB_LOCK) the instructor's write
 * made inside that gap was silently undone (seen as a flaky "로그인이 필요해요" right after an admin login). Deterministic version:
 * the manifest fetch is held for 400ms while the instructor tab writes.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startEnv } from './lib/env.mjs';
import { sleep } from './lib/ui.mjs';

describe('mock API: 탭 사이 쓰기 경합', { concurrency: false }, () => {
  let env;
  before(async () => {
    env = await startEnv({ mode: 'mock' });
  });
  after(async () => env?.close());

  it('다른 탭의 요청이 처리되는 동안 한 강사 탭의 쓰기가 사라지지 않아요', async () => {
    const context = await env.newContext();
    const teacher = await env.newPage(context, { name: 'teacher' });
    const student = await env.newPage(context, { name: 'student' });
    const url = `${env.base}/docs/design-system.html`; // no API calls of its own
    await teacher.goto(url);
    await student.goto(url);

    const call = (page, fn, arg) =>
      page.evaluate(
        async ({ src, arg }) => {
          const { api } = await import('/assets/js/shared/api-client.js');
          // eslint-disable-next-line no-new-func
          return new Function('api', 'arg', `return (${src})(api, arg)`)(api, arg);
        },
        { src: fn.toString(), arg },
      );

    const classId = await call(teacher, async (api) => {
      await api.admin.login('demo');
      const { class: cls } = await api.admin.createClass({ title: '처음 이름', labId: '_example' });
      await api.admin.updateClass(cls.id, { enrollmentOpen: true });
      await api.classes.join(cls.id, '경합');
      return cls.id;
    });

    // the student token is per tab (sessionStorage): hand the one the join produced to the student tab
    const studentToken = await teacher.evaluate(() => sessionStorage.getItem('hl.student.token'));
    await student.evaluate((value) => sessionStorage.setItem('hl.student.token', value), studentToken);

    // the student tab is cold (its mock has not fetched the manifest yet) and its fetch is held back
    await student.route('**/labs/index.json', async (route) => {
      await sleep(400);
      await route.continue();
    });
    const slow = call(student, (api) => api.me.get());
    await sleep(120);
    await call(teacher, (api, id) => api.admin.updateClass(id, { title: '바뀐 이름' }), classId);
    await slow;

    const title = await call(teacher, async (api, id) => (await api.admin.getClass(id)).class.title, classId);
    assert.equal(title, '바뀐 이름', '학생 탭이 오래된 DB 사본을 다시 저장해서 강사의 변경을 되돌리면 안 돼요');
    await context.close();
  });
});
