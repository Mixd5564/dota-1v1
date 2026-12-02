import { GAME_VERSION } from '../engine/config.js';
import { createChangelog } from './changelog.js';

const DIFFICULTY = {
  easy: ['Лёгкий', 'Реагирует медленнее, ошибается при добивании и реже атакует способностями.'],
  medium: ['Средний', 'Добивает крипов, подбирает видимые руны и использует предметы.'],
  hard: ['Сложный', 'Учитывает снаряды при добивании, ставит варды и заранее выходит к рунам.'],
  unfair: ['Нечестный', 'Реагирует быстрее, активнее уклоняется и сочетает Blink, Cyclone и Requiem.'],
};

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
        <fieldset>
          <legend>Сложность бота</legend>
          <div class="start-options">
            ${Object.entries(DIFFICULTY).map(([id, [label]]) => `
              <label><input type="radio" name="botDifficulty" value="${id}" ${id === 'medium' ? 'checked' : ''}>
                <span>${label}</span></label>`).join('')}
          </div>
          <p class="difficulty-description" aria-live="polite"></p>
        </fieldset>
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
  const description = form.querySelector('.difficulty-description');
  const start = form.querySelector('.start-match');
  const skip = form.querySelector('input[name="skipPrematch"]');
  const skipLabel = form.querySelector('.start-prematch');
  const selected = () => Object.fromEntries(new FormData(form));
  const describe = () => {
    const { mode, botDifficulty } = selected();
    skipLabel.hidden = skip.disabled = mode !== 'duel';
    description.textContent = DIFFICULTY[botDifficulty][1];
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
