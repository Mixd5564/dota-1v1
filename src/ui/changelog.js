import { GAME_VERSION } from '../engine/config.js';
import { CHANGELOG, hasReleaseDetails, RELEASE_DETAILS } from './changelogData.js';
import { escapeLabel } from './labels.js';

function closeOnBackdrop(dialog, close) {
  const outside = (event) => {
    if (event.target !== dialog) return false;
    const { left, top, right, bottom } = dialog.getBoundingClientRect();
    return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom;
  };
  let pressed;
  dialog.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !outside(event)) return;
    pressed = event.pointerId;
    event.preventDefault();
  });
  dialog.addEventListener('pointerup', (event) => {
    if (pressed !== event.pointerId) return;
    pressed = undefined;
    if (outside(event)) close();
  });
  dialog.addEventListener('pointercancel', () => { pressed = undefined; });
}

export function createChangelog(root) {
  root.insertAdjacentHTML('beforeend', `
    <dialog class="changelog" id="game-changelog" aria-labelledby="changelog-title">
      <header class="changelog-header">
        <div>
          <h2 id="changelog-title">История обновлений</h2>
          <span>Версия игры v${GAME_VERSION}</span>
        </div>
        <button type="button" class="changelog-close" aria-label="Закрыть историю обновлений" autofocus>✕</button>
      </header>
      <div class="changelog-list" tabindex="0" aria-label="Список версий">
        ${CHANGELOG.map(({ version, title, type, items }, index) => `
          <article class="changelog-entry changelog-${type}">
            <header>
              <span class="changelog-version">v${escapeLabel(version)}</span>
              ${type === 'major' ? '<span class="changelog-major-badge">Крупное обновление</span>' : ''}
              ${index === 0 ? '<span class="changelog-current">Текущая</span>' : ''}
              <h3>${escapeLabel(title)}</h3>
            </header>
            <ul>${items.map((item) => `<li>${escapeLabel(item)}</li>`).join('')}</ul>
            ${hasReleaseDetails(version) ? `<button type="button" class="changelog-details"
              data-release="${escapeLabel(version)}" aria-haspopup="dialog">Подробнее</button>` : ''}
          </article>
        `).join('')}
      </div>
    </dialog>
    <dialog class="changelog release-details" id="release-details" aria-labelledby="release-details-title">
      <header class="changelog-header">
        <div>
          <span class="release-version"></span>
          <h2 id="release-details-title"></h2>
        </div>
        <button type="button" class="changelog-close" aria-label="Закрыть описание релиза" autofocus>✕</button>
      </header>
      <div class="changelog-list release-category-list" tabindex="0" aria-label="Изменения по категориям"></div>
    </dialog>`);
  const dialog = root.querySelector('#game-changelog');
  const list = dialog.querySelector('.changelog-list');
  const details = root.querySelector('#release-details');
  const categories = details.querySelector('.release-category-list');
  let trigger, historyScroll;
  function closeDetails() {
    details.close();
    if (dialog.open) {
      trigger?.focus({ preventScroll: true });
      list.scrollTop = historyScroll;
    }
    trigger = null;
  }
  dialog.querySelector('.changelog-close').addEventListener('click', () => dialog.close());
  details.querySelector('.changelog-close').addEventListener('click', closeDetails);
  closeOnBackdrop(dialog, () => dialog.close());
  closeOnBackdrop(details, closeDetails);
  list.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-release]');
    if (!button || details.open) return;
    const { release } = button.dataset;
    const entry = CHANGELOG.find(({ version }) => version === release);
    if (!entry || !hasReleaseDetails(release)) return;
    trigger = button;
    historyScroll = list.scrollTop;
    details.querySelector('.release-version').textContent = `v${release}`;
    details.querySelector('h2').textContent = entry.title;
    categories.innerHTML = RELEASE_DETAILS[release].categories.map(({ title, items }) => `
      <section class="release-category">
        <h3>${escapeLabel(title)}</h3>
        <ul>${items.map((item) => `<li>${escapeLabel(item)}</li>`).join('')}</ul>
      </section>`).join('');
    details.showModal();
    categories.scrollTop = 0;
  });
  details.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeDetails();
  });
  return {
    get open() { return dialog.open; },
    show() {
      if (dialog.open) return;
      dialog.showModal();
      list.scrollTop = 0;
    },
    close() {
      if (details.open) details.close();
      trigger = null;
      dialog.close();
    },
  };
}
