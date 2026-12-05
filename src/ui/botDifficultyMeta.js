export const BOT_DIFFICULTY_META = {
  easy: {
    label: 'Лёгкий',
    description: 'Поздно начинает добивание, редко денаит и не предугадывает движение. Покупает простые предметы и лечится расходниками.',
  },
  medium: {
    label: 'Средний',
    description: 'Добивает с учётом летящих снарядов, иногда денаит. Ходит за рунами и заказывает Bottle, ботинки и реген курьером.',
  },
  hard: {
    label: 'Сложный',
    description: 'Блокирует первую волну, перетягивает крипов на хайграунд и встречает руны. Собирает предметы под соперника и целится с упреждением.',
  },
  unfair: {
    label: 'Нечестный',
    description: 'Быстрее рассчитывает добивания и денаи, ускоряет доставку и уклоняется от хуков и койлов. Ищет серию Shadowraze или Hook → Rot → Dismember.',
  },
};

const defaultDifficulty = 'medium';

export function botDifficultyMarkup(name) {
  const entries = Object.entries(BOT_DIFFICULTY_META);
  return `<fieldset class="bot-difficulty"><legend>Сложность бота</legend>
    <div class="start-options">${entries.map(([id, { label }]) =>
      `<label><input type="radio" name="${name}" value="${id}" ${id === defaultDifficulty ? 'checked' : ''}><span>${label}</span></label>`
    ).join('')}</div>
    <div class="difficulty-description">
      ${entries.map(([, { description }]) => `<p aria-hidden="true">${description}</p>`).join('')}
      <p data-difficulty-description aria-live="polite" aria-atomic="true">${BOT_DIFFICULTY_META[defaultDifficulty].description}</p>
    </div>
  </fieldset>`;
}

export function bindBotDifficulty(form, name) {
  const group = form.querySelector('.bot-difficulty');
  const description = group.querySelector('[data-difficulty-description]');
  group.addEventListener('change', ({ target }) => {
    if (target.name === name && target.checked) description.textContent = BOT_DIFFICULTY_META[target.value].description;
  });
}
