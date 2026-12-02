import { escapeLabel } from './labels.js';
import { RULES } from './rulesData.js';

export function createRules(root) {
  root.insertAdjacentHTML('beforeend', `<dialog class="rules-dialog" aria-labelledby="rules-title">
    <header><h2 id="rules-title">Правила</h2><button type="button" class="rules-close" aria-label="Закрыть правила">✕</button></header>
    <nav role="tablist" aria-label="Категории правил">
      ${RULES.map(({ title }, index) => `<button type="button" role="tab" id="rules-tab-${index}"
        aria-controls="rules-panel-${index}" aria-selected="false" tabindex="-1">${escapeLabel(title)}</button>`).join('')}
    </nav>
    ${RULES.map(({ entries }, index) => `<section class="rules-panel" id="rules-panel-${index}" role="tabpanel"
      aria-labelledby="rules-tab-${index}" tabindex="0" hidden>
      ${entries.map(([title, text]) => `<article><h3>${escapeLabel(title)}</h3><p>${escapeLabel(text)}</p></article>`).join('')}
    </section>`).join('')}
  </dialog>`);
  const dialog = root.querySelector('.rules-dialog');
  const tabs = [...dialog.querySelectorAll('[role=tab]')];
  const panels = [...dialog.querySelectorAll('[role=tabpanel]')];
  const close = () => dialog.close();
  function select(index, focus = false) {
    tabs.forEach((tab, current) => {
      const active = current === index;
      tab.tabIndex = active ? 0 : -1;
      tab.setAttribute('aria-selected', String(active));
      panels[current].hidden = !active;
    });
    panels[index].scrollTop = 0;
    if (focus) tabs[index].focus();
  }
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => select(index));
    tab.addEventListener('keydown', (event) => {
      const count = tabs.length;
      const target = { ArrowRight: (index + 1) % count, ArrowLeft: (index + count - 1) % count,
        Home: 0, End: count - 1 }[event.key];
      if (target === undefined) return;
      event.preventDefault();
      tabs[target].click();
      tabs[target].focus();
    });
  });
  dialog.querySelector('.rules-close').addEventListener('click', close);
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const { left, top, right, bottom } = dialog.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) close();
  });
  return {
    show() {
      if (dialog.open) return;
      dialog.showModal();
      select(0, true);
    },
    close,
  };
}
