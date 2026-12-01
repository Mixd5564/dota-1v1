import { ITEMS } from '../engine/items.js';
import { normalizeWinCondition, WIN_CONDITIONS } from '../engine/config.js';
import { STRUCTURE_LABELS } from '../engine/structures.js';
import { getMatchDuration, getMatchStats } from '../engine/matchStats.js';
import { getItemIcon, iconMarkup } from './icons.js';
import { UI_LABELS, escapeLabel } from './labels.js';
import { formatMatchClock } from './matchClock.js';

const DIFFICULTY = { easy: 'лёгкий', medium: 'средний', hard: 'сложный' };
const ROLE = { player: 'Игрок', bot: 'Бот' };
const EVENTS = {
  first_blood: 'Первая кровь', hero_kill: 'Убийство героя',
  tower_destroyed: 'Разрушена постройка', level_6: 'Достигнут 6-й уровень',
};
const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format;

export const MATCH_RESULTS_MARKUP = `
  <div class="match-end" hidden>
    <section role="dialog" aria-modal="true" aria-labelledby="match-title">
      <header class="match-results-header">
        <p id="match-title">Итоги матча</p>
        <h2 data-field="resultTitle"></h2>
        <p data-field="resultReason"></p>
        <p data-field="resultScore"></p>
        <small data-field="resultCondition"></small>
      </header>
      <div class="match-results-body">
        <table class="match-stats" aria-label="Статистика сторон">
          <thead><tr><th scope="col">Показатель</th>
            ${['Игрок', 'Бот'].map((label) => `<th scope="col"><span data-field="role-${label}">${label}</span><small>${escapeLabel(UI_LABELS.heroName)}</small></th>`).join('')}
          </tr></thead>
          <tbody data-field="resultStats"></tbody>
        </table>
        <section class="match-timeline" aria-labelledby="match-timeline-title">
          <h3 id="match-timeline-title">Хронология матча</h3>
          <ol data-field="resultTimeline" tabindex="0"></ol>
        </section>
      </div>
      <footer class="match-results-actions">
        <label class="swap-rematch" hidden><input type="checkbox"> Поменяться сторонами</label>
        <button type="button" class="rematch match-menu">В главное меню</button>
        <button type="button" class="rematch match-replay">Реванш</button>
      </footer>
    </section>
  </div>`;

function itemIcons(inventory) {
  return `<div class="result-items">${inventory.map((item) => item
    ? `<span data-tread-attr="${item.treadAttr ?? ''}" title="${escapeLabel(ITEMS[item.id].name)}">${iconMarkup(getItemIcon(item))}</span>`
    : '<span class="empty" aria-hidden="true"></span>').join('')}</div>`;
}

function tableRows(left, right) {
  const rows = [];
  const better = (value, other, lower) => (lower ? value < other : value > other) ? ' class="best"' : '';
  function row(label, key, format = number) {
    rows.push(`<tr><th scope="row">${label}</th>
      <td${better(left[key], right[key])}>${format(left[key], left)}</td>
      <td${better(right[key], left[key])}>${format(right[key], right)}</td></tr>`);
  }
  function pair(label, first, second, lowerSecond = false) {
    const cell = (self, other) => `<td><span${better(self[first], other[first])}>${number(self[first])}</span>
      <span class="match-stat-divider">/</span><span${better(self[second], other[second], lowerSecond)}>${number(self[second])}</span></td>`;
    rows.push(`<tr><th scope="row">${label}</th>${cell(left, right)}${cell(right, left)}</tr>`);
  }
  row('Уровень', 'level');
  pair('K / D', 'kills', 'deaths', true);
  pair('LH / DN', 'lastHits', 'denies');
  row('Net Worth', 'netWorth');
  pair('GPM / XPM', 'gpm', 'xpm');
  row('Урон по герою', 'heroDamage');
  row('Урон по постройкам', 'towerDamage');
  row(escapeLabel(UI_LABELS.razeQ.replace(/\s*\([^()]*\)\s*$/u, '')) + ' / AoE', 'razeAccuracy',
    (accuracy, stats) => `${number(accuracy)}% <small>(${stats.razeHits}/${stats.razeCasts})</small>`);
  row('Подобранные руны', 'runesPicked');
  row('Души', 'souls');
  rows.push(`<tr><th scope="row">Инвентарь</th><td>${itemIcons(left.inventory)}</td><td>${itemIcons(right.inventory)}</td></tr>`);
  for (const [storage, label] of [['backpack', 'Рюкзак'], ['stash', 'Стеш']]) {
    if (left[storage].some(Boolean) || right[storage].some(Boolean)) {
      rows.push(`<tr><th scope="row">${label}</th><td>${itemIcons(left[storage])}</td><td>${itemIcons(right[storage])}</td></tr>`);
    }
  }
  return rows.join('');
}

export function renderMatchResults(fields, state) {
  const { matchResult } = state;
  const victory = matchResult.winner === state.hero.team;
  fields.resultTitle.textContent = victory ? 'ПОБЕДА' : 'ПОРАЖЕНИЕ';
  fields.resultTitle.classList.toggle('victory', victory);
  const network = state.mode === 'multiplayer';
  const role = network ? {player:'Свет',bot:'Тьма'} : ROLE;
  if (fields['role-Игрок']) fields['role-Игрок'].textContent = role.player;
  if (fields['role-Бот']) fields['role-Бот'].textContent = role.bot;
  const rule = WIN_CONDITIONS[normalizeWinCondition(state.winCondition)];
  if (fields.resultCondition) fields.resultCondition.textContent = rule.label;
  fields.resultReason.textContent = matchResult.reason === 'disconnect' ? 'Соперник покинул матч'
    : matchResult.reason === 'kills' ? (rule.kills === 1 ? '1 убийство' : '2 убийства')
      : matchResult.reason === 'ancient' ? 'Трон разрушен' : 'Башня T1 разрушена';
  fields.resultScore.textContent = network ? `Дуэль · ${state.score.radiant} — ${state.score.dire}` : `${formatMatchClock(getMatchDuration(state))} · Дуэль · Бот: ${DIFFICULTY[state.botDifficulty]}`;
  fields.resultStats.innerHTML = tableRows(state.resultStats?.radiant ?? getMatchStats(state, 'radiant'), state.resultStats?.dire ?? getMatchStats(state, 'dire'));
  fields.resultTimeline.innerHTML = state.matchStats.timeline.map(({ time: seconds, type, actor, target }) => {
    const opponent = target?.startsWith('radiant') ? role.player : role.bot;
    const detail = type === 'level_6' ? role[actor] : `${role[actor]} → ${opponent}`;
    const name = type === 'tower_destroyed' ? STRUCTURE_LABELS[target?.replace(/^(radiant|dire)/, '')] : null;
    return `<li><time>${formatMatchClock(seconds)}</time><div><strong>${name ? `${name} · разрушение` : EVENTS[type]}</strong><small>${detail}</small></div></li>`;
  }).join('') || '<li class="match-timeline-empty">Ключевых событий нет</li>';
  fields.resultTimeline.scrollTop = 0;
}
