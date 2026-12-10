import { STRUCTURE_LABELS } from '../engine/structures.js';
import { isPudge } from '../engine/heroes/pudge.js';
import { MOBILE_ICONS } from './mobileIcons.js';
import { map } from '../engine/map.js';

const ACTIONS = {
  sandboxAddLevel: '+1 LVL',
  sandboxMaxLevel: 'Уровень 30',
  sandboxAddGold: '+1000 Gold',
  sandboxMaxSouls: 'Макс. душ',
  sandboxRefresh: 'Сброс КД',
  sandboxToggleWtf: '-WTF',
  sandboxSpawnRune: 'Руна усиления',
  sandboxSpawnWaterRunes: 'Руны воды',
  sandboxSpawnNeutrals: 'Спавн нейтралов',
  sandboxSkipPrematch: 'Пропустить прематч',
  sandboxToggleDayNight: 'День / Ночь',
  sandboxRespawnBot: 'Респавн бота',
  sandboxToggleFreezeBot: 'Заморозить бота',
};

export const SANDBOX_MARKUP = `
  <details class="sandbox-panel" hidden open>
    <summary><span class="sandbox-mobile-icon mobile-only">${MOBILE_ICONS.tools}</span>Песочница<span class="sandbox-mobile-arrow mobile-only">${MOBILE_ICONS.expand}</span></summary>
    <div>
      <header class="sandbox-drawer-heading mobile-only"><strong>Песочница</strong>
        <button type="button" class="sandbox-close" aria-label="Закрыть панель Песочницы">✕</button>
      </header>
      ${Object.entries(ACTIONS).map(([action, label]) =>
        `<button type="button" data-sandbox="${action}">${label}</button>`).join('')}
      <button type="button" class="sandbox-reset">Сбросить сцену</button>
      <label class="sandbox-travel">Переход по карте
        <select class="sandbox-location">
          <optgroup label="Река и лес">
            <option value="riverNorth">Северная руна</option><option value="riverSouth">Южная руна</option>
            ${map.camps.map(({ id, faction, tier }) => `<option value="${id}">${faction === 'radiant' ? 'Свет' : 'Тьма'} · ${tier === 'medium' ? 'средний' : 'лёгкий'} лагерь</option>`).join('')}
          </optgroup>
          ${['radiant', 'dire'].map((side) => `<optgroup label="${side === 'radiant' ? 'Свет' : 'Тьма'}">
            ${Object.entries(STRUCTURE_LABELS).map(([id, label]) => `<option value="${side + id}">${label}</option>`).join('')}
          </optgroup>`).join('')}
        </select>
      </label>
      <button type="button" class="sandbox-jump">Перейти</button>
    </div>
  </details>`;

export function createSandboxPanel(root, engine, onReset, isMobile = () => false, onExpand = () => {}, onTravel = onReset) {
  const panel = root.querySelector('.sandbox-panel');
  const summary = panel.querySelector('summary');
  const location = root.querySelector('.sandbox-location');
  let mobileLayout = false;
  panel.addEventListener('toggle', () => { if (panel.open && isMobile()) onExpand(); });
  root.querySelector('.sandbox-close').addEventListener('click', () => {
    panel.open = false;
    summary.focus();
  });
  root.querySelector('.sandbox-jump').addEventListener('click', () => {
    if (engine.sandboxJumpTo(location.value)) onTravel(engine.state.hero);
  });
  const buttons = Object.fromEntries(Object.keys(ACTIONS).map((action) => {
    const button = root.querySelector(`[data-sandbox="${action}"]`);
    button.addEventListener('click', () => action === 'sandboxSpawnWaterRunes' ? engine.sandboxSpawnRune('water') : engine[action]());
    return [action, button];
  }));
  panel.addEventListener('pointerdown', (event) => event.stopPropagation());
  root.querySelector('.sandbox-reset').addEventListener('click', () => {
    engine.resetMatch();
    onReset(engine.state.hero);
  });
  return {
    hide() {
      panel.hidden = true;
      panel.open = false;
    },
    setInert(inert) {
      panel.inert = inert;
      if (inert && isMobile()) panel.open = false;
    },
    draw(menuOpen) {
      const mobile = isMobile();
      const hidden = menuOpen || engine.state.mode !== 'sandbox';
      if (!hidden && (panel.hidden || mobile !== mobileLayout)) {
        mobileLayout = mobile;
        panel.open = !mobile;
      }
      panel.hidden = hidden;
      if (panel.hidden) {
        if (mobile) panel.open = false;
        return;
      }
      const { wtfMode, botFrozen } = engine.state.sandbox;
      const stackLabel = isPudge(engine.state.hero) ? '+10 Graft Flesh' : ACTIONS.sandboxMaxSouls;
      if (buttons.sandboxMaxSouls.textContent !== stackLabel) buttons.sandboxMaxSouls.textContent = stackLabel;
      const prematch = engine.state.matchTime < 0;
      buttons.sandboxSkipPrematch.hidden = !prematch;
      buttons.sandboxSpawnRune.disabled = buttons.sandboxSpawnWaterRunes.disabled = buttons.sandboxToggleDayNight.disabled = prematch;
      buttons.sandboxToggleDayNight.setAttribute('aria-pressed', String(engine.state.dayNight.phase === 'night'));
      buttons.sandboxToggleWtf.textContent = `-WTF · ${wtfMode ? 'Вкл' : 'Выкл'}`;
      buttons.sandboxToggleFreezeBot.textContent = botFrozen ? 'Разморозить бота' : ACTIONS.sandboxToggleFreezeBot;
      buttons.sandboxToggleWtf.setAttribute('aria-pressed', String(wtfMode));
      buttons.sandboxToggleFreezeBot.setAttribute('aria-pressed', String(botFrozen));
    },
  };
}
