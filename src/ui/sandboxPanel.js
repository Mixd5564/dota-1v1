const ACTIONS = {
  sandboxAddLevel: '+1 LVL',
  sandboxMaxLevel: 'Уровень 30',
  sandboxAddGold: '+1000 Gold',
  sandboxMaxSouls: '+20 душ',
  sandboxRefresh: 'Сброс КД',
  sandboxToggleWtf: '-WTF',
  sandboxSpawnRune: 'Спавн руны',
  sandboxSkipPrematch: 'Пропустить прематч',
  sandboxToggleDayNight: 'День / Ночь',
  sandboxRespawnBot: 'Респавн бота',
  sandboxToggleFreezeBot: 'Заморозить бота',
};

export const SANDBOX_MARKUP = `
  <details class="sandbox-panel" hidden open>
    <summary>Песочница</summary>
    <div>
      ${Object.entries(ACTIONS).map(([action, label]) =>
        `<button type="button" data-sandbox="${action}">${label}</button>`).join('')}
      <button type="button" class="sandbox-reset">Сбросить сцену</button>
    </div>
  </details>`;

export function createSandboxPanel(root, engine, onReset) {
  const panel = root.querySelector('.sandbox-panel');
  const buttons = Object.fromEntries(Object.keys(ACTIONS).map((action) => {
    const button = root.querySelector(`[data-sandbox="${action}"]`);
    button.addEventListener('click', () => engine[action]());
    return [action, button];
  }));
  panel.addEventListener('pointerdown', (event) => event.stopPropagation());
  root.querySelector('.sandbox-reset').addEventListener('click', () => {
    engine.resetMatch();
    onReset(engine.state.hero);
  });
  return {
    setInert(inert) { panel.inert = inert; },
    draw(menuOpen) {
      panel.hidden = menuOpen || engine.state.mode !== 'sandbox';
      if (panel.hidden) return;
      const { wtfMode, botFrozen } = engine.state.sandbox;
      const prematch = engine.state.matchTime < 0;
      buttons.sandboxSkipPrematch.hidden = !prematch;
      buttons.sandboxSpawnRune.disabled = buttons.sandboxToggleDayNight.disabled = prematch;
      buttons.sandboxToggleDayNight.setAttribute('aria-pressed', String(engine.state.dayNight.phase === 'night'));
      buttons.sandboxToggleWtf.textContent = `-WTF · ${wtfMode ? 'Вкл' : 'Выкл'}`;
      buttons.sandboxToggleFreezeBot.textContent = botFrozen ? 'Разморозить бота' : ACTIONS.sandboxToggleFreezeBot;
      buttons.sandboxToggleWtf.setAttribute('aria-pressed', String(wtfMode));
      buttons.sandboxToggleFreezeBot.setAttribute('aria-pressed', String(botFrozen));
    },
  };
}
