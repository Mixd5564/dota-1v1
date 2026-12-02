export const BOT_DIFFICULTY_META = {
  easy: {
    label: 'Лёгкий',
    description: 'Реже смещается между атаками и оценивает добивания по текущему здоровью крипа. Использует стартовые расходники.',
  },
  medium: {
    label: 'Средний',
    description: 'Учитывает летящие снаряды при добиваниях и пытается уклоняться от Shadowraze. Подбирает руны и заказывает расходники и сапоги курьером.',
  },
  hard: {
    label: 'Сложный',
    description: "Учитывает замахи крипов, раньше выходит к рунам и перетягивает крипов на свою сторону. Ставит варды, использует активные предметы и сочетает Eul's Scepter с Requiem.",
  },
  unfair: {
    label: 'Нечестный',
    description: 'Быстрее всех реагирует на Shadowraze и чаще смещается между атаками. Может уйти из зоны удара с Blink или начать комбинацию Blink → Eul → Requiem.',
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
