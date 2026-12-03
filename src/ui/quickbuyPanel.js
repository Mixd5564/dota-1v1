import { ITEMS, UPGRADE_COMPONENTS, canBuyItem, getAvailableItems } from '../engine/items.js';
import { getQuickbuyComponents, getQuickbuyPrice, isQuickbuyStepReady } from '../engine/quickbuy.js';
import { TP_SCROLL } from '../engine/tp.js';
import { formatBindLabel } from '../settings/settingsStore.js';
import { getItemIcon, iconMarkup, setIcon } from './icons.js';

const SLOT_COUNT = Math.max(...Object.keys(UPGRADE_COMPONENTS).map((id) => getQuickbuyComponents(id).length));

export const QUICKBUY_MARKUP = `
  <section class="quickbuy" aria-label="Быстрая покупка">
    <div class="quickbuy-main">
      <div class="quickbuy-head">
        <strong>Быстрая покупка</strong><kbd class="quickbuy-bind"></kbd>
        <button type="button" class="quickbuy-clear" title="Снять закрепление" aria-label="Снять закрепление" hidden>×</button>
      </div>
      <div class="quickbuy-components">
        ${iconMarkup(null, 'quickbuy-target')}
        <small class="quickbuy-hint">Shift + ЛКМ в магазине</small>
        ${Array.from({ length: SLOT_COUNT }, (_, index) => `
          <button type="button" class="quickbuy-item" data-quickbuy-slot="${index}" hidden>
            ${iconMarkup(null)}<small></small>
          </button>`).join('')}
      </div>
    </div>
    <button type="button" class="quickbuy-item quickbuy-tp">
      ${iconMarkup(getItemIcon({ id: TP_SCROLL }))}<kbd></kbd><small>${ITEMS[TP_SCROLL].cost}</small>
    </button>
  </section>`;

export function createQuickbuyPanel(root, engine, settings) {
  const panel = root.querySelector('.quickbuy');
  const clear = root.querySelector('.quickbuy-clear');
  const sticky = root.querySelector('.quickbuy-tp');
  const hint = root.querySelector('.quickbuy-hint');
  const targetIcon = root.querySelector('.quickbuy-target');
  const shortcut = root.querySelector('.quickbuy-bind');
  const stickyKey = sticky.querySelector('kbd');
  const slots = Array.from({ length: SLOT_COUNT }, (_, index) => {
    const button = root.querySelector(`[data-quickbuy-slot="${index}"]`);
    const slot = { button, icon: button.querySelector('img'), price: button.querySelector('small'), id: null };
    let lastBought;
    button.addEventListener('click', (event) => {
      if (!slot.id || (event.detail > 1 && slot.id === lastBought)) return;
      if (engine.buyQuickbuy(slot.id)) lastBought = slot.id;
    });
    return slot;
  });

  clear.addEventListener('click', engine.clearQuickbuy);
  panel.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    engine.clearQuickbuy();
  });
  sticky.addEventListener('click', () => engine.buyShopItem(engine.state.hero.id, TP_SCROLL));

  function updateBinds({ binds }) {
    shortcut.textContent = formatBindLabel(binds.quickbuy);
    stickyKey.textContent = formatBindLabel(binds.buyTp);
    sticky.title = sticky.ariaLabel = `Купить Town Portal Scroll · ${ITEMS[TP_SCROLL].cost} · ${stickyKey.textContent}`;
  }
  settings.subscribe(updateBinds);
  updateBinds(settings.getSettings());

  return function draw(hero) {
    const state = engine.state;
    const target = hero.quickbuyTarget;
    const components = target ? getQuickbuyComponents(target, getAvailableItems(hero, state)) : [];
    const blocked = engine.paused || Boolean(state.matchResult);
    const showTarget = target && components.length > 0 && !components.includes(target);
    setIcon(targetIcon, showTarget ? getItemIcon({ id: target }) : null);
    targetIcon.title = targetIcon.alt = showTarget ? ITEMS[target].name : '';
    hint.hidden = components.length > 0;
    clear.hidden = !target;
    sticky.disabled = blocked || !canBuyItem(hero, TP_SCROLL, state);
    sticky.classList.toggle('affordable', !sticky.disabled);
    slots.forEach((slot, index) => {
      const id = components[index];
      const { button } = slot;
      button.hidden = !id;
      if (!id) return;
      if (slot.id !== id) {
        slot.id = id;
        setIcon(slot.icon, getItemIcon({ id }));
      }
      const price = getQuickbuyPrice(target, id);
      slot.price.textContent = price;
      button.title = button.ariaLabel = `${ITEMS[id].name} · ${price}`;
      button.disabled = blocked || !isQuickbuyStepReady(target, id, components) || !canBuyItem(hero, id, state);
      button.classList.toggle('affordable', !button.disabled);
    });
  };
}
