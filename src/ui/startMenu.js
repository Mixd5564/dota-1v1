import { GAME_VERSION } from '../engine/config.js';
import { createChangelog } from './changelog.js';

import { bindBotDifficulty, botDifficultyMarkup } from './botDifficultyMeta.js';

export function createStartMenu(root, { onStart, onSettings }) {
  root.insertAdjacentHTML('beforeend', `
    <div class="start-menu" hidden>
      <form role="dialog" aria-modal="true" aria-labelledby="start-title">
        <header><h1 id="start-title">1v1 Mid</h1><small>v${GAME_VERSION}</small></header>
        <fieldset>
          <legend>Режим</legend>
          <div class="start-options">
            <label><input type="radio" name="mode" value="duel" checked><span>Дуэль 1v1</span></label>
            <label><input type="radio" name="mode" value="sandbox"><span>Песочница (Тренировка)</span></label>
          </div>
          <label class="start-prematch"><input type="checkbox" name="skipPrematch"> Пропустить прематч</label>
        </fieldset>
        ${botDifficultyMarkup('botDifficulty')}
        <footer>
          <button type="button" class="start-updates" aria-haspopup="dialog" aria-controls="game-changelog">Обновления · v${GAME_VERSION}</button>
          <button type="button" class="start-settings">Настройки</button>
          <button type="submit" class="start-match">Начать матч</button>
        </footer>
      </form>
    </div>`);
  const changelog = createChangelog(root);
  const overlay = root.querySelector('.start-menu');
  const form = overlay.querySelector('form');
  bindBotDifficulty(form, 'botDifficulty');
  const start = form.querySelector('.start-match');
  const skip = form.querySelector('input[name="skipPrematch"]');
  const skipLabel = form.querySelector('.start-prematch');
  const selected = () => Object.fromEntries(new FormData(form));
  const describe = () => {
    const { mode } = selected();
    skipLabel.hidden = skip.disabled = mode !== 'duel';
  };
  describe();
  form.addEventListener('change', describe);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!start.disabled && !changelog.open) onStart({ ...selected(), skipPrematch: !skip.disabled && skip.checked });
  });
  form.querySelector('.start-settings').addEventListener('click', onSettings);
  form.querySelector('.start-updates').addEventListener('click', changelog.show);
  return {
    get open() { return !overlay.hidden; },
    setLoading(loading) { start.disabled = loading; },
    setOpen(open) {
      if (!open && changelog.open) changelog.close();
      overlay.hidden = !open;
      if (open) start.focus();
    },
    setSettingsOpen(open) {
      overlay.inert = open;
      if (!open && !overlay.hidden) start.focus();
    },
  };
}
