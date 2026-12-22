import { ApiError, api, hasToken } from '../assets/js/shared/api-client.js';
import { authLinks } from '../assets/js/shared/auth.js';
import { classModeOn } from '../assets/js/shared/features.js';
import { $, html, raw, render, param } from '../assets/js/shared/dom.js';
import { brandMark, icon } from '../assets/js/shared/icons.js';
import { findLabMeta, labLinks, loadIndex, loadLab, pageLinks, siteUrl } from '../assets/js/shared/registry.js';
import { mountThemeToggle } from '../assets/js/shared/theme.js';
import { ClassMismatchError, LabError, buildModel, createPlayer, loadSolo, saveSolo, startChallengeSession, startClassSession, startExamSession, startGameSession } from '../assets/player/index.js';
import { fitGameHeader, gameHeaderChips } from '../assets/player/game-header.js';

$('#brandMark').innerHTML = brandMark();
mountThemeToggle('#themeToggle');

const root = $('#player');
const home = { label: '처음으로', href: '../' };
const setTitle = (text, extra = '') => {
  document.title = `${text} · 핸즈온 랩`;
  $('#topTitle').innerHTML = html`<b title="${text}">${text}</b>${extra ? raw(extra) : ''}`.toString();
};

function errorCard({ title, desc, problems = [], actions = [home], iconName = 'alert' }) {
  render(
    root,
    html`<div class="hl-card pl-error" role="alert">
      <div class="hl-empty__art">${raw(icon(iconName))}</div>
      <h2>${title}</h2>
      <p class="hl-text-muted">${desc}</p>
      ${problems.length ? html`<ul class="pl-error__list">${problems.slice(0, 8).map((p) => html`<li>${p}</li>`)}</ul>` : ''}
      <div class="hl-cluster" style="justify-content: center">
        ${actions.map((a) => (a.reload ? html`<button type="button" class="hl-btn hl-btn--primary" data-reload>${a.label}</button>` : html`<a class="hl-btn hl-btn--${a.variant || 'secondary'}" href="${a.href}">${a.label}</a>`))}
      </div>
    </div>`,
  );
  root.querySelector('[data-reload]')?.addEventListener('click', () => location.reload());
}

async function picker() {
  setTitle('실습 고르기');
  let labs = [];
  try {
    labs = (await loadIndex()).labs;
  } catch {}
  if (!labs.length) return errorCard({ title: '아직 열린 실습이 없어요', desc: '실습 목록을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.', actions: [{ label: '다시 시도', reload: true }, home] });
  render(
    root,
    html`<div class="pl-error hl-stack hl-gap-4" style="text-align: left">
      <h2>어떤 실습을 해볼까요?</h2>
      <div class="hl-list">
        ${labs.map(
          (lab) => html`<a class="hl-row" href="${labLinks(lab.id).solo}">
            <span class="hl-row__lead">${raw(icon('play'))}</span>
            <span class="hl-row__body"><span class="hl-row__title" style="display:block">${lab.title}</span><span class="hl-row__sub" style="display:block">${lab.subtitle || ''}</span></span>
            <span class="hl-row__trail">${raw(icon('chevron-right'))}</span>
          </a>`,
        )}
      </div>
    </div>`,
  );
}

function labProblem(error) {
  if (error instanceof LabError) {
    return errorCard({ title: '이 실습 파일에 문제가 있어요', desc: '강사에게 아래 내용을 알려 주세요.', problems: error.problems });
  }
  const notFound = /^404/.test(error?.message || '');
  errorCard({
    title: notFound ? '실습을 찾을 수 없어요' : '실습을 불러오지 못했어요',
    desc: notFound ? '주소가 맞는지 확인하거나 다른 실습을 골라 보세요.' : '네트워크 상태를 확인하고 다시 시도해 주세요.',
    actions: notFound ? [{ label: '실습 고르기', href: './', variant: 'primary' }, home] : [{ label: '다시 시도', reload: true }, home],
  });
}

async function startSolo(labId) {
  const lab = await loadLab(labId);
  if (lab.game) {
    return errorCard({ title: '게임 챌린지는 챌린지 목록에서 시작해요', desc: '이 챌린지는 게임이라서 혼자 해보기로는 열 수 없어요. 챌린지 목록에서 도전해 주세요.', actions: [{ label: '챌린지 목록', href: pageLinks.hub(), variant: 'primary' }, home] });
  }
  const model = buildModel(lab);
  setTitle(lab.title);
  const saved = loadSolo(model);
  const player = createPlayer(root, {
    lab,
    mode: 'solo',
    startCursor: saved?.done ?? 0,
    stats: saved?.stats,
    onPersist: (state) => saveSolo(model, state),
  });
  window.hlPlayer = player;
}

async function startClass(classId) {
  try {
    const session = await startClassSession(root, { classId, labHint: param('lab') });
    const { snapshot } = session;
    const { title } = snapshot.class;
    const { labTitle } = snapshot.class;
    const nick = snapshot.participant.nickname;
    // the text sits in its own span so it can shrink with an ellipsis; the full value stays in the DOM (screen readers) and in title=
    setTitle(
      labTitle || title,
      html`<span class="hl-chip hl-chip--blue" title="${title}"><span class="pl-chip__text">${title}</span></span><span class="hl-chip hl-chip--outline" title="${nick}">${raw(icon('users'))}<span class="pl-chip__text">${nick}</span></span>`.toString(),
    );
    window.hlPlayer = session.player;
  } catch (error) {
    if (error instanceof ClassMismatchError) {
      const mine = error.snapshot.class;
      setTitle('다른 클래스에 참여 중이에요');
      return errorCard({
        title: '다른 클래스에 참여 중이에요',
        desc: `지금은 ‘${mine.title}’ 클래스에 참여하고 있어요. 이 링크의 클래스로 참여하려면 다시 참여해 주세요.`,
        actions: [
          { label: `‘${mine.title}’ 로 이동`, href: `?class=${encodeURIComponent(mine.id)}`, variant: 'primary' },
          { label: '이 클래스로 참여하기', href: `${labLinks(mine.labId).join}&class=${encodeURIComponent(classId)}` },
        ],
      });
    }
    if (error instanceof ApiError && error.status === 401) {
      return errorCard({ title: '참여 화면으로 이동 중이에요', desc: '먼저 닉네임으로 클래스에 참여해야 해요.', actions: [{ label: '참여하러 가기', href: siteUrl('join/'), variant: 'primary' }] });
    }
    if (error instanceof ApiError && error.code === 'not_found') {
      return errorCard({ title: '클래스를 찾을 수 없어요', desc: '강사가 클래스를 삭제했거나 주소가 잘못됐어요.', actions: [{ label: '다시 참여하기', href: siteUrl('join/'), variant: 'primary' }, home] });
    }
    if (error instanceof ApiError) {
      return errorCard({ title: '서버에 연결하지 못했어요', desc: error.message, actions: [{ label: '다시 시도', reload: true }, home] });
    }
    labProblem(error);
  }
}

/** Challenge mode (lab/?challenge=<id>): login required; the header shows the challenge, my points so far and whether it is already mine. */
function setChallengeHeader(status) {
  // a game challenge keeps the best score: "최대 150점 · 최고 90점", a full score is "만점" — its chips come in steps so none is cut off on a phone (assets/player/game-header.js)
  if (Number.isFinite(status.bestPoints)) return setGameHeader(status);
  const extra = status.completed
    ? html`<span class="hl-chip hl-chip--green" title="완료한 챌린지"><span class="pl-chip__text">완료</span></span>`
    : html`<span class="hl-chip hl-chip--outline pl-chip--reward" title="처음 완료하면 ${status.points}점"><span class="pl-chip__text">${status.points}점 획득 가능</span></span>`;
  setTitle(
    status.title,
    html`${extra}<span class="hl-chip hl-chip--violet" title="내 포인트 ${status.totalPoints}점"><span class="pl-chip__text">내 포인트 <span class="hl-nums" data-pl="my-points">${status.totalPoints}</span>점</span></span>`.toString(),
  );
}

let gameHeaderStatus = null;
function setGameHeader(status) {
  gameHeaderStatus = status;
  const host = $('#topTitle');
  // the strip next to the brand is as wide as the screen leaves it: take the first step of the chips that fits (and again whenever the window changes)
  fitGameHeader(host, (step) => setTitle(status.title, gameHeaderChips(status, step).toString()));
}
let headerFrame = 0;
window.addEventListener('resize', () => {
  if (!gameHeaderStatus || headerFrame) return;
  headerFrame = requestAnimationFrame(() => {
    headerFrame = 0;
    setGameHeader(gameHeaderStatus);
  });
});

async function startChallenge(challengeId) {
  const hub = { label: '챌린지 목록', href: pageLinks.hub() };
  setTitle('챌린지');
  try {
    // a challenge with `game` in the manifest opens as a game (docs/game-challenge.md); a manifest that cannot be read falls through to the normal player, which reports it
    const meta = await findLabMeta(challengeId).catch(() => null);
    if (meta?.game?.kind === 'exam') {
      // an exam challenge opens as the paper of the original test (docs/exam-challenge.md), not as a game in an iframe
      window.hlExam = await startExamSession(root, { challengeId, onStatus: setChallengeHeader });
      return;
    }
    if (meta?.game) {
      window.hlGame = await startGameSession(root, { challengeId, onStatus: setChallengeHeader });
      return;
    }
    const session = await startChallengeSession(root, { challengeId, onStatus: setChallengeHeader });
    window.hlPlayer = session.player;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      return errorCard({
        title: '로그인 화면으로 이동 중이에요',
        desc: '챌린지는 로그인한 뒤에 할 수 있어요. 자동으로 넘어가지 않으면 아래 버튼을 눌러 주세요.',
        actions: [{ label: '로그인하기', href: authLinks.login(labLinks(challengeId).challenge), variant: 'primary' }, hub],
      });
    }
    if (error instanceof ApiError && error.code === 'accounts_disabled') {
      return errorCard({ title: '아직 챌린지를 열지 않았어요', desc: error.message, actions: [{ label: '처음으로', href: '../', variant: 'primary' }] });
    }
    if (error instanceof ApiError && error.code === 'not_found') {
      return errorCard({ title: '챌린지를 찾을 수 없어요', desc: '주소가 맞는지 확인하거나 목록에서 다른 챌린지를 골라 보세요. 아직 공개되지 않은 챌린지일 수도 있어요.', actions: [{ ...hub, variant: 'primary' }, home] });
    }
    if (error instanceof ApiError) {
      return errorCard({ title: '서버에 연결하지 못했어요', desc: error.message, actions: [{ label: '다시 시도', reload: true }, hub] });
    }
    console.error(error);
    labProblem(error);
  }
}

/** Class mode hidden (HL_CONFIG.features.classMode off): class and solo lab addresses (lab/?class=, lab/?lab=, the picker) point to the challenge hub. */
function classClosed() {
  setTitle('챌린지 안내');
  errorCard({
    title: '지금은 챌린지만 열려 있어요',
    desc: '클래스와 혼자 해보기 실습은 지금 열려 있지 않아요. 챌린지 목록에서 도전해 보세요.',
    actions: [{ label: '챌린지 보러 가기', href: pageLinks.hub(), variant: 'primary' }, home],
    iconName: 'sparkle',
  });
}

async function main() {
  const classId = param('class');
  const challengeId = param('challenge');
  const labId = param('lab');
  if (!classModeOn() && (classId || challengeId === null)) return classClosed();
  if (classId) return startClass(classId);
  if (challengeId !== null) {
    if (challengeId) return startChallenge(challengeId);
    setTitle('챌린지');
    return errorCard({ title: '어떤 챌린지인지 알 수 없어요', desc: '목록에서 도전할 챌린지를 골라 주세요.', actions: [{ label: '챌린지 목록', href: pageLinks.hub(), variant: 'primary' }, home] });
  }
  if (labId) {
    try {
      return await startSolo(labId);
    } catch (error) {
      console.error(error);
      return labProblem(error);
    }
  }
  if (hasToken('student')) {
    try {
      const snap = await api.me.get();
      location.replace(`?class=${encodeURIComponent(snap.class.id)}`);
      return;
    } catch {}
  }
  return picker();
}

main().catch((error) => {
  console.error(error);
  labProblem(error);
});
