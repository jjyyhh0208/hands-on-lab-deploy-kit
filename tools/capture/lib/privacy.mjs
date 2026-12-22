// 스크린샷 직전에 페이지에 개인정보 가리기(blur)와 방해 요소 숨기기를 적용합니다.
// 기본 방침: **Microsoft 365 데모 테넌트의 데이터(데모 사용자 이름·프로필 사진·계정 표시·파일/사이트 이름·사이드바 목록·메일 주소)는 가리지 않아요.**
// 가리는 것은 "진짜 신원"뿐이에요 — 테넌트 밖의 이메일(예: 조직 계정 @회사도메인)과, 로컬 `out/privacy.json` 의 names(실명 등)가 들어간 요소.
//   (조직 계정이 화면에 섞이는지는 스크립트에서 따로 감지해 캡처를 멈추는 게 안전해요 — 예: ch-agent-builder-onboarding.mjs 의 guardIdentity)
// - 추가로 가릴 것은 스크립트가 `rec.privacyExtra`(names/selectors/itemMasks/textMasks/maskNth/hideTexts)로 그 스텝에서만 지정해요.
// - 토스트/스낵바, 텍스트 커서 숨김
// 화면(React 등)이 다시 그리면 속성이 사라질 수 있으니, 캡처 직전에 매번 `applyPrivacy(page)` 를 호출하세요.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR } from './config.mjs';

const PRIVACY_FILE = join(OUT_DIR, 'privacy.json'); // 로컬 전용(.gitignore) — 실제 사용자 이름 등을 추가로 넣어 두는 곳 ({ names, selectors, itemMasks, textMasks, blurPhotos })

const DEFAULTS = {
  names: [],
  selectors: [],
  itemMasks: [],
  textMasks: [],
  blurPhotos: false, // 프로필 사진: 데모 사용자 사진은 그대로 보여요(진짜 사람 사진이 나올 때만 privacy.json 에 blurPhotos:true)
  blur: 7,
};

export function loadPrivacy() {
  let local = {};
  if (existsSync(PRIVACY_FILE)) {
    try {
      local = JSON.parse(readFileSync(PRIVACY_FILE, 'utf8'));
    } catch {}
  }
  return {
    names: [...DEFAULTS.names, ...(local.names ?? [])],
    selectors: [...DEFAULTS.selectors, ...(local.selectors ?? [])],
    itemMasks: [...DEFAULTS.itemMasks, ...(local.itemMasks ?? [])],
    textMasks: [...DEFAULTS.textMasks, ...(local.textMasks ?? [])],
    blurPhotos: local.blurPhotos ?? DEFAULTS.blurPhotos,
    blur: local.blur ?? DEFAULTS.blur,
  };
}

const STYLE_ID = '__hol_capture_style';

const CSS = (blur) => `
  [data-hol-mask] { filter: blur(${blur}px) !important; user-select: none !important; }
  * { caret-color: transparent !important; }
  [data-hol-hide] { visibility: hidden !important; }
`;

/** 가릴 요소에 data-hol-mask 를 붙이고(텍스트/아바타), 토스트는 data-hol-hide 로 숨깁니다. */
export async function applyPrivacy(page, extra = {}) {
  const base = loadPrivacy();
  const cfg = {
    ...base,
    names: [...base.names, ...(extra.names ?? [])],
    selectors: [...base.selectors, ...(extra.selectors ?? [])],
    itemMasks: [...base.itemMasks, ...(extra.itemMasks ?? [])],
    textMasks: [...(base.textMasks ?? []), ...(extra.textMasks ?? [])],
  };
  await page.evaluate(
    ({ cfg, STYLE_ID, css }) => {
      let style = document.getElementById(STYLE_ID);
      if (!style) {
        style = document.createElement('style');
        style.id = STYLE_ID;
        document.documentElement.appendChild(style);
      }
      style.textContent = css;

      document.querySelectorAll('[data-hol-mask]').forEach((el) => el.removeAttribute('data-hol-mask'));
      document.querySelectorAll('[data-hol-hide]').forEach((el) => el.removeAttribute('data-hol-hide'));

      const needles = (cfg.names || []).filter(Boolean).map((n) => {
        const s = String(n);
        // 영문/숫자 이름은 단어 경계로(예: 'MOD' 가 'model' 에 걸리지 않게), 한글 등은 부분 일치
        return /^[\w .-]+$/.test(s) ? new RegExp(`(^|[^\\w])${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\w])`, 'i') : new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      });
      const emailRe = /[\w.+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})\b/g;
      // Microsoft 365 데모 테넌트(…onmicrosoft.com) 안의 메일 주소는 데모 데이터라 그대로 보여요. 그 밖의 도메인(조직 계정 등)만 진짜 신원으로 보고 가려요.
      // (Teams 대화 ID 의 "…@thread.v2" 같은 내부 값은 메일이 아니라서 TLD 가 글자로만 된 것만 메일로 봐요)
      const realEmail = (text) => [...text.matchAll(emailRe)].some((m) => !/\.onmicrosoft\.com$/i.test(m[1]));
      const hit = (text) => {
        if (!text) return false;
        return realEmail(text) || needles.some((re) => re.test(text));
      };

      // 1) 텍스트 노드: 가장 가까운 "글자만 가진" 요소를 blur
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const targets = new Set();
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const text = n.nodeValue;
        if (text && text.trim() && hit(text) && n.parentElement) targets.add(n.parentElement);
      }
      // 2) 보이는 속성(aria-label/alt/placeholder)과 입력칸의 값에 개인정보가 있는 요소 — 툴팁(title) 은 화면에 안 보이므로 제외.
      //    value 는 입력칸(input/textarea)만 봐요: 단추(<button value="nav-project:…@thread.v2">)의 value 는 화면에 안 보이는 내부 ID 예요.
      document.querySelectorAll('[aria-label],[alt],input,textarea').forEach((el) => {
        const isField = el.matches('input,textarea');
        const attrs = [el.getAttribute('aria-label'), el.getAttribute('alt'), isField ? el.value : null, el.getAttribute('placeholder')];
        if (attrs.some((a) => hit(a))) targets.add(el);
      });
      // 3) 프로필 사진: 기본은 그대로(데모 사용자 사진). 진짜 사람 사진이 나올 때만 privacy.json 의 blurPhotos:true
      if (cfg.blurPhotos) document.querySelectorAll('img[src*="photo" i], img[src*="profile" i], img[src*="userphoto" i]').forEach((el) => targets.add(el));
      // 4) 호출자가 지정한 추가 선택자
      for (const sel of cfg.selectors || []) {
        try {
          document.querySelectorAll(sel).forEach((el) => targets.add(el));
        } catch {}
      }
      // 5) 항목 목록: 허용 문구(이 실습의 데모 항목)가 없는 항목만 blur
      for (const m of cfg.itemMasks || []) {
        const allow = new RegExp(m.allow, 'i');
        const deny = m.deny ? new RegExp(m.deny, 'i') : null;
        try {
          document.querySelectorAll(m.items).forEach((el) => {
            const text = `${el.textContent || ''} ${el.getAttribute('aria-label') || ''}`;
            if (!allow.test(text) || (deny && deny.test(text))) targets.add(el);
          });
        } catch {}
      }
      // 입력 중인 프롬프트 칸은 가리지 않음
      for (const el of targets) if (!el.closest('[data-hol-keep]')) el.setAttribute('data-hol-mask', '');

      // 토스트/스낵바
      document.querySelectorAll('[role="alert"][class*="toast" i], [class*="toast" i], [class*="snackbar" i], [data-testid*="toast" i]').forEach((el) => el.setAttribute('data-hol-hide', ''));
    },
    { cfg, STYLE_ID, css: CSS(cfg.blur ?? 7) },
  );

  // Shadow DOM 안(예: Code 의 세션 목록)은 document.querySelectorAll 이 닿지 않아요. Playwright 텍스트 로케이터는 shadow 를 뚫으니 인라인 blur 로 가려요.
  for (const pattern of cfg.textMasks ?? []) {
    try {
      const loc = page.getByText(new RegExp(pattern, 'i'));
      const n = await loc.count();
      for (let i = 0; i < n; i++) {
        await loc.nth(i).evaluate((el, px) => el.style.setProperty('filter', `blur(${px}px)`, 'important'), cfg.blur ?? 7, { timeout: 1500 }).catch(() => {});
      }
    } catch {}
  }

  // 같은 이름의 항목이 이전 캡처로 여러 개 남아 있을 때(프로젝트·자동화 등): 화면 위쪽(첫 번째) 것만 두고 나머지 줄은 가려요.
  //   { pattern, scope?: CSS (기본 body), keep?: 남길 개수(기본 1), row?: 줄 전체로 볼 가장 가까운 조상 CSS }
  for (const m of extra.maskNth ?? []) {
    try {
      const loc = page.locator(m.scope ?? 'body').getByText(new RegExp(m.pattern));
      const n = await loc.count();
      for (let i = m.keep ?? 1; i < n; i++) {
        await loc
          .nth(i)
          .evaluate(
            (el, { row, px }) => {
              const target = (row && el.closest(row)) || el;
              target.style.setProperty('filter', `blur(${px}px)`, 'important');
            },
            { row: m.row, px: cfg.blur ?? 7 },
            { timeout: 1500 },
          )
          .catch(() => {});
      }
    } catch {}
  }

  // 일시적인 서버 오류 안내 줄처럼 학습 화면에 남기지 않을 문구: 그 줄(글자+다시 시도 버튼)을 투명하게 만들어요. 레이아웃은 그대로 두고 어떤 화면에 썼는지 스크립트에 남겨요.
  for (const pattern of extra.hideTexts ?? []) {
    try {
      const loc = page.getByText(new RegExp(pattern));
      const n = await loc.count();
      for (let i = 0; i < n; i++) {
        await loc
          .nth(i)
          .evaluate((el) => {
            let row = el;
            while (row.parentElement && row.parentElement !== document.body && (row.parentElement.innerText || '').trim().length < 40 && !row.parentElement.querySelector('[role="tab"],[role="tablist"],textarea,[role="textbox"]')) row = row.parentElement;
            row.style.setProperty('visibility', 'hidden', 'important');
          }, undefined, { timeout: 1500 })
          .catch(() => {});
      }
    } catch {}
  }
}

export async function clearPrivacy(page) {
  await page.evaluate((STYLE_ID) => {
    document.getElementById(STYLE_ID)?.remove();
    document.querySelectorAll('[data-hol-mask],[data-hol-hide]').forEach((el) => {
      el.removeAttribute('data-hol-mask');
      el.removeAttribute('data-hol-hide');
    });
  }, STYLE_ID);
}

/** DOM 이 잠잠해질 때까지 기다림 (웹소켓/폴링 때문에 networkidle 은 못 써요). */
export async function settle(page, { quietMs = 700, timeoutMs = 10000 } = {}) {
  await page
    .evaluate(
      ({ quietMs, timeoutMs }) =>
        new Promise((resolve) => {
          let timer;
          const done = () => {
            obs.disconnect();
            clearTimeout(timer);
            clearTimeout(hard);
            resolve();
          };
          const arm = () => {
            clearTimeout(timer);
            timer = setTimeout(done, quietMs);
          };
          const obs = new MutationObserver(arm);
          obs.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
          const hard = setTimeout(done, timeoutMs);
          Promise.resolve(document.fonts?.ready).then(arm);
        }),
      { quietMs, timeoutMs },
    )
    .catch(() => {});
  await page.waitForTimeout(150);
}
