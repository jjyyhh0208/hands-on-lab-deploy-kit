import { html, raw, sanitizeHtml } from '../js/shared/dom.js';
import { icon } from '../js/shared/icons.js';
import { formatDuration } from '../js/shared/format.js';
import { blocks } from './blocks.js';

const COLORS = ['var(--hl-grad-blue)', 'var(--hl-grad-violet)', 'var(--hl-grad-pink)', 'var(--hl-success)', '#f5b64a'];

function confetti() {
  const bits = Array.from({ length: 28 }, (_, i) => {
    const x = ((i * 37) % 100) + (i % 3);
    const delay = (i % 7) * 70;
    const rot = (i * 53) % 360;
    return html`<i style="--x:${x}%;--d:${delay}ms;--r:${rot}deg;--c:${COLORS[i % COLORS.length]}"></i>`;
  });
  return html`<div class="pl-confetti" aria-hidden="true">${bits}</div>`;
}

const statTile = (label, value, tone = '') => html`<div class="pl-stat ${tone}"><div class="pl-stat__value hl-nums">${value}</div><div class="pl-stat__label">${label}</div></div>`;

function statRow(stats) {
  return html`<div class="pl-stats">
    ${statTile('걸린 시간', stats.ms > 0 ? formatDuration(stats.ms) : '-')}
    ${statTile('힌트', `${stats.hints}번`)}
    ${statTile('오답', `${stats.misses}번`)}
  </div>`;
}

const art = (name, tone = 'blue') => html`<div class="pl-screen__art pl-screen__art--${tone}">${raw(icon(name))}</div>`;
const waitingDots = html`<span class="pl-busy__dots" aria-hidden="true"><i></i><i></i><i></i></span>`;
/** The player fills this in (class mode only): raise-hand button + its state. */
const helpSlot = html`<div class="pl-helpslot" data-pl="help-slot"></div>`;

/** Each screen: { html } — buttons use data-act so the player can delegate clicks. */
export const screens = {
  /** Section start screen (section.intro): one message, big title, one-line lead, visual blocks, one big start button. review = read-only revisit. */
  intro({ section, no, total, intro, review, nav }) {
    const actions = review
      ? html`<button type="button" class="hl-btn hl-btn--secondary" data-act="review-prev" ${nav.canPrev ? '' : raw('disabled')}>${raw(icon('arrow-left'))}이전 단계</button>
          ${nav.nextIsLive ? '' : html`<button type="button" class="hl-btn hl-btn--secondary" data-act="review-next">다음 단계${raw(icon('arrow-right'))}</button>`}
          <button type="button" class="hl-btn hl-btn--primary" data-act="resume-live">${raw(icon('play'))}지금 단계로 돌아가기</button>`
      : html`<button type="button" class="hl-btn hl-btn--primary hl-btn--lg hl-btn--glow" data-act="start-section">${raw(icon('play'))}${intro.startLabel || '시작하기'}</button>
          ${nav.canPrev ? html`<button type="button" class="hl-btn hl-btn--ghost" data-act="go-prev">${raw(icon('arrow-left'))}이전 단계 다시 보기</button>` : ''}`;
    return html`<div class="pl-intro" data-section="${section.id}">
      <div class="pl-intro__head">
        <span class="hl-chip hl-chip--blue">섹션 ${no} / ${total} · 약 ${section.estMinutes}분</span>
        ${review ? html`<span class="hl-chip hl-chip--amber">${raw(icon('clock'))}복습 중이에요 · 읽기 전용</span>` : ''}
        <h2 class="pl-screen__title pl-intro__title">${intro.title}</h2>
        ${intro.lead ? html`<p class="pl-screen__text pl-intro__lead">${raw(sanitizeHtml(intro.lead))}</p>` : ''}
      </div>
      <div class="pl-intro__blocks">${blocks(intro.blocks)}</div>
      <div class="pl-intro__actions">${actions}</div>
      ${helpSlot}
    </div>`;
  },

  resume({ lab, percent, stepTitle }) {
    return html`${art('play')}
      <h2 class="pl-screen__title">이어서 할까요?</h2>
      <p class="pl-screen__text">지난번에 <b>${percent}%</b>까지 했어요.${stepTitle ? html` 다음은 <b>‘${stepTitle}’</b> 단계예요.` : ''}</p>
      <div class="pl-screen__actions">
        <button type="button" class="hl-btn hl-btn--primary hl-btn--lg hl-btn--glow" data-act="continue">${raw(icon('play'))}이어서 하기</button>
        <button type="button" class="hl-btn hl-btn--ghost" data-act="restart">처음부터 다시 하기</button>
      </div>
      <p class="hl-hint">${lab.title}</p>`;
  },

  sectionDone({ section, stats, next, nextOpen, classMode }) {
    const waiting = classMode && !nextOpen;
    return html`${confetti()}${art('check-circle', 'green')}
      <span class="hl-chip hl-chip--green">섹션 ${section.id} 완료</span>
      <h2 class="pl-screen__title">‘${section.title}’ 끝! 잘했어요</h2>
      ${statRow(stats)}
      ${waiting
        ? html`<div class="pl-waitbox" data-pl="waitbox" role="status"><div class="pl-orb" aria-hidden="true"></div>
            <div><b>강사가 다음 섹션을 열 때까지 잠깐만 기다려 주세요</b><p class="hl-hint">다음은 ‘${next.title}’ 이에요. 열리면 이 화면에 바로 알려 드릴게요 ${waitingDots}</p></div></div>`
        : html`<div class="pl-waitbox pl-waitbox--ready" data-pl="waitbox" role="status"><span class="pl-waitbox__ok">${raw(icon('unlock'))}</span>
            <div><b>다음 섹션이 열려 있어요</b><p class="hl-hint">‘${next.title}’ · 약 ${next.estMinutes}분</p></div></div>`}
      <div class="pl-screen__actions">
        <button type="button" class="hl-btn hl-btn--primary hl-btn--lg hl-btn--glow" data-act="continue" ${waiting ? raw('disabled') : ''}>${raw(icon('arrow-right'))}다음 섹션 시작하기</button>
        <button type="button" class="hl-btn hl-btn--ghost" data-act="review-section">방금 한 섹션 다시 보기</button>
      </div>
      ${helpSlot}`;
  },

  labDone({ lab, sections, stats, canRestart }) {
    return html`${confetti()}${art('sparkle', 'violet')}
      <span class="hl-chip hl-chip--violet">전체 완료</span>
      <h2 class="pl-screen__title">모든 실습을 마쳤어요!</h2>
      <p class="pl-screen__text">‘${lab.title}’ 를 처음부터 끝까지 직접 해냈어요.</p>
      ${statRow(stats)}
      <ul class="pl-donelist">
        ${sections.map(
          (s) => html`<li><span class="pl-outline__dot">${raw(icon('check'))}</span><span class="pl-donelist__title">${s.title}</span><span class="hl-hint hl-nums">${s.ms > 0 ? formatDuration(s.ms) : '-'} · 힌트 ${s.hints} · 오답 ${s.misses}</span></li>`,
        )}
      </ul>
      <div class="pl-screen__actions">
        <button type="button" class="hl-btn hl-btn--primary hl-btn--lg" data-act="review-lab">${raw(icon('layers'))}처음부터 다시 보기</button>
        ${canRestart ? html`<button type="button" class="hl-btn hl-btn--ghost" data-act="restart">${raw(icon('refresh'))}다시 도전하기</button>` : ''}
      </div>`;
  },

  /**
   * Challenge mode's completion card. outcome (from the host, which read the server's `completion` / snapshot):
   *   { kind: 'first',   points, total }  first completion: + points (counts up) and the new total
   *   { kind: 'repeat',  total }          already completed earlier: points are given once
   *   { kind: 'tooFast', total? }         finished faster than a person can: nothing awarded, try again
   *   { kind: 'done',    pointsAwarded?, total? } the run was already over when the page opened (e.g. after a reload)
   */
  challengeDone({ lab, outcome, stats, canRestart, hubUrl }) {
    const o = outcome ?? { kind: 'done' };
    const hub = hubUrl || '../challenges/';
    const total = Number.isFinite(o.total) ? o.total : null;
    const backLabel = '챌린지 목록으로';
    const again = (label, variant = 'ghost') => (canRestart ? html`<button type="button" class="hl-btn hl-btn--${variant}" data-act="challenge-again">${raw(icon('refresh'))}${label}</button>` : '');
    const back = (variant = 'primary') => html`<a class="hl-btn hl-btn--${variant} ${variant === 'primary' ? 'hl-btn--lg' : ''}" data-act="challenge-hub" href="${hub}">${raw(icon('arrow-left'))}${backLabel}</a>`;
    const review = html`<button type="button" class="hl-btn hl-btn--ghost hl-btn--sm" data-act="review-lab">${raw(icon('layers'))}처음부터 다시 보기</button>`;
    const totalLine = (verb = '내 포인트') => (total == null ? '' : html`<p class="pl-award__total">${verb} <b class="hl-nums" data-pl="total-points">${total}</b>점</p>`);

    if (o.kind === 'first') {
      return html`${confetti()}
        <span class="hl-chip hl-chip--green">${raw(icon('check-circle'))}챌린지 완료</span>
        <h2 class="pl-screen__title pl-challenge__title">‘${lab.title}’ 해냈어요!</h2>
        <div class="pl-award" data-pl="award" data-kind="first" role="group" aria-label="${o.points}점을 받았어요">
          <span class="pl-award__plus" aria-hidden="true">+</span><span class="pl-award__num hl-nums" aria-hidden="true" data-pl="award-points" data-count-to="${o.points}">${o.points}</span><span class="pl-award__unit" aria-hidden="true">점</span>
        </div>
        ${total == null ? '' : html`<p class="pl-award__total">내 포인트 <b class="hl-nums" data-pl="total-points" data-count-to="${total}" data-count-from="${Math.max(0, total - o.points)}">${total}</b>점</p>`}
        ${statRow(stats)}
        <div class="pl-screen__actions pl-screen__actions--challenge">${back()}${again('다시 해 보기')}${review}</div>
        <p class="hl-hint">포인트는 챌린지마다 처음 완료할 때 한 번만 받아요.</p>`;
    }
    if (o.kind === 'tooFast') {
      return html`${art('clock', 'amber')}
        <span class="hl-chip hl-chip--amber">이번에는 포인트를 받지 못했어요</span>
        <h2 class="pl-screen__title pl-challenge__title">너무 빨라서 인정되지 않았어요</h2>
        <p class="pl-screen__text">사람이 따라 하기에는 조금 빠른 속도였어요. 화면을 읽으면서 천천히 다시 해 보면 포인트를 받을 수 있어요.</p>
        ${totalLine()}
        <div class="pl-screen__actions pl-screen__actions--challenge">
          ${canRestart ? html`<button type="button" class="hl-btn hl-btn--primary hl-btn--lg hl-btn--glow" data-act="challenge-again">${raw(icon('refresh'))}다시 해 보기</button>` : ''}
          ${back('secondary')}
        </div>`;
    }
    if (o.kind === 'repeat') {
      return html`${art('check-circle', 'green')}
        <span class="hl-chip hl-chip--green">이미 완료한 챌린지예요</span>
        <h2 class="pl-screen__title pl-challenge__title">다시 해도 멋져요</h2>
        <p class="pl-screen__text">포인트는 챌린지를 처음 완료할 때 한 번만 받아요. 이번에는 연습으로 끝냈어요.</p>
        ${totalLine()}
        ${statRow(stats)}
        <div class="pl-screen__actions pl-screen__actions--challenge">${back()}${again('한 번 더 해 보기')}${review}</div>`;
    }
    return html`${art('sparkle', 'violet')}
      <span class="hl-chip hl-chip--green">완료한 챌린지</span>
      <h2 class="pl-screen__title pl-challenge__title">‘${lab.title}’ 를 끝냈어요</h2>
      <p class="pl-screen__text">${Number.isFinite(o.pointsAwarded) && o.pointsAwarded > 0 ? html`받은 포인트 <b>${o.pointsAwarded}점</b> · ` : ''}다시 해도 포인트는 없어요.</p>
      ${totalLine()}
      <div class="pl-screen__actions pl-screen__actions--challenge">${back()}${again('다시 해 보기')}${review}</div>`;
  },

  ready({ section, open, lab }) {
    return open
      ? html`${art('unlock', 'green')}
          <span class="hl-chip hl-chip--green">섹션이 열렸어요</span>
          <h2 class="pl-screen__title">이제 시작할 수 있어요!</h2>
          <p class="pl-screen__text">강사가 ‘${section.title}’ 를 열었어요.</p>
          <div class="pl-screen__actions"><button type="button" class="hl-btn hl-btn--primary hl-btn--lg hl-btn--glow" data-act="continue">${raw(icon('play'))}시작하기</button></div>${helpSlot}`
      : html`${art('clock')}
          <span class="hl-chip hl-chip--blue">준비 완료</span>
          <h2 class="pl-screen__title">강사가 첫 섹션을 열면 바로 시작해요</h2>
          <p class="pl-screen__text">아직 시작 전이에요. 이 화면을 그대로 두면 열리는 순간 알려 드릴게요 ${waitingDots}</p>
          <div class="pl-waitbox" data-pl="waitbox" role="status"><div class="pl-orb" aria-hidden="true"></div><div><b>${lab.title}</b><p class="hl-hint">첫 섹션 · ${section.title}</p></div></div>${helpSlot}`;
  },

  paused({ section, open }) {
    return open
      ? html`${art('unlock', 'green')}
          <h2 class="pl-screen__title">섹션이 다시 열렸어요</h2>
          <p class="pl-screen__text">‘${section.title}’ 를 이어서 할 수 있어요.</p>
          <div class="pl-screen__actions"><button type="button" class="hl-btn hl-btn--primary hl-btn--lg hl-btn--glow" data-act="continue">${raw(icon('play'))}이어서 하기</button></div>${helpSlot}`
      : html`${art('lock', 'amber')}
          <h2 class="pl-screen__title">강사가 이 섹션을 잠시 닫았어요</h2>
          <p class="pl-screen__text">다시 열리면 하던 곳에서 이어서 할 수 있어요 ${waitingDots}</p>
          <div class="pl-waitbox" data-pl="waitbox" role="status"><div class="pl-orb" aria-hidden="true"></div><div><b>${section.title}</b><p class="hl-hint">진행 상황은 그대로 저장돼 있어요.</p></div></div>${helpSlot}`;
  },

  archived({ stats }) {
    return html`${art('archive', 'amber')}
      <h2 class="pl-screen__title">종료된 클래스예요</h2>
      <p class="pl-screen__text">강사가 이 클래스를 마쳤어요. 더 이상 진행 상황이 저장되지 않아요.</p>
      ${statRow(stats)}
      <div class="pl-screen__actions"><a class="hl-btn hl-btn--secondary" href="../">처음으로</a></div>`;
  },
};
