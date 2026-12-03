import { GAME_VERSION } from '../engine/config.js';
import { CHANGELOG, hasReleaseDetails, RELEASE_DETAILS } from './changelogData.js';
import { escapeLabel } from './labels.js';
import { bindPress } from './mobileInput.js';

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
            ${hasReleaseDetails(version) ? `<details class="changelog-details">
              <summary>Подробнее</summary>
              <ul>${RELEASE_DETAILS[version].map((item) => `<li>${escapeLabel(item)}</li>`).join('')}</ul>
            </details>` : ''}
          </article>
        `).join('')}
      </div>
    </dialog>`);
  const dialog = root.querySelector('#game-changelog');
  const list = dialog.querySelector('.changelog-list');
  bindPress(dialog.querySelector('.changelog-close'), () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const { left, top, right, bottom } = dialog.getBoundingClientRect();
    if (event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom) {
      dialog.close();
    }
  });
  return {
    get open() { return dialog.open; },
    show() {
      if (dialog.open) return;
      dialog.showModal();
      list.scrollTop = 0;
    },
    close() { dialog.close(); },
  };
}
