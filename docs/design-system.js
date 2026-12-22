import { brandMark, icon } from '../assets/js/shared/icons.js';
import { mountThemeToggle } from '../assets/js/shared/theme.js';
import { toast, openModal, copyText } from '../assets/js/shared/ui.js';

document.getElementById('brandMark').innerHTML = brandMark();
mountThemeToggle('#themeToggle');

document.querySelectorAll('[data-icon]').forEach((node) => {
  node.outerHTML = icon(node.dataset.icon);
});

// Render every demo twice: light + dark, side by side.
document.querySelectorAll('.ds-demo').forEach((demo) => {
  const pair = document.createElement('div');
  pair.className = 'ds-pair';
  for (const theme of ['light', 'dark']) {
    const scope = document.createElement('div');
    scope.className = 'ds-scope';
    scope.dataset.theme = theme;
    scope.innerHTML = `<span class="ds-scope__tag">${theme === 'light' ? 'LIGHT' : 'DARK'}</span><div class="ds-body">${demo.innerHTML}</div>`;
    pair.append(scope);
  }
  demo.replaceWith(pair);
});

document.addEventListener('click', async (event) => {
  const tab = event.target.closest('[data-ds="tabs"] .hl-tab');
  if (tab) {
    tab.parentElement.querySelectorAll('.hl-tab').forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
    return;
  }
  const trigger = event.target.closest('[data-ds]');
  if (!trigger) return;
  const kind = trigger.dataset.ds;
  if (kind === 'toast') toast(trigger.dataset.tone === 'error' ? '닉네임이 이미 사용 중이에요' : '복사했어요', { tone: trigger.dataset.tone });
  if (kind === 'copy') toast((await copyText('사내 매출 데이터를 연결해서 대시보드를 만들어 줘')) ? '복사했어요' : '복사하지 못했어요', { tone: 'success' });
  if (kind === 'modal') {
    openModal({
      title: '처음부터 다시 할까요?',
      body: '지금까지의 진행 상황이 모두 지워져요.',
      actions: [
        { label: '취소', value: false },
        { label: '다시 시작', value: true, variant: 'danger' },
      ],
    });
  }
  if (kind === 'sheet') {
    openModal({ title: '힌트', body: '왼쪽 아래에 있는 파란색 큰 버튼이에요.', sheet: true, actions: [{ label: '알겠어요', value: true, variant: 'primary' }] });
  }
});
