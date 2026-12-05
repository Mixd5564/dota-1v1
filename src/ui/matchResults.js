import { ITEMS } from '../engine/items.js';
import { AGHANIM, normalizeWinCondition, WIN_CONDITIONS } from '../engine/config.js';
import { getHeroDef } from '../engine/heroes/index.js';
import { STRUCTURE_LABELS } from '../engine/structures.js';
import { getMatchDuration, getMatchStats } from '../engine/matchStats.js';
import { getItemIcon, iconMarkup } from './icons.js';
import { UI_LABELS, escapeLabel } from './labels.js';
import { formatMatchClock } from './matchClock.js';

const DIFFICULTY = { easy: 'лёгкий', medium: 'средний', hard: 'сложный', unfair: 'нечестный' };
const ROLE = { player: 'Свет', bot: 'Тьма' };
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
            <th scope="col">Свет<small data-field="resultRadiantHero"></small></th>
            <th scope="col">Тьма<small data-field="resultDireHero"></small></th>
          </tr></thead>
          <tbody data-field="resultStats"></tbody>
        </table>
        <div class="match-results-detail">
          <section class="match-timeline" aria-labelledby="match-timeline-title">
            <h3 id="match-timeline-title">Хронология матча</h3>
            <ol data-field="resultTimeline" tabindex="0"></ol>
          </section>
          <section class="match-inventories" aria-labelledby="match-inventories-title">
            <h3 id="match-inventories-title">Инвентарь</h3>
            <div data-field="resultInventories"></div>
          </section>
        </div>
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
    ? `<span data-tread-attr="${item.treadAttr ?? ''}" title="${escapeLabel(ITEMS[item.id].name)}">${iconMarkup(getItemIcon(item))}
        ${item.charges > 0 ? `<small>${number(item.charges)}</small>` : ''}</span>`
    : '<span class="empty" aria-hidden="true"></span>').join('')}</div>`;
}

function inventoryColumn(side, stats) {
  const extra = [
    ['Рюкзак', stats.backpack], ['Тайник', stats.stash], ['Курьер', stats.cargo],
    ['Прочее', [stats.tpSlot?.charges > 0 ? stats.tpSlot : null, stats.hasAghsShard ? { id: AGHANIM.shard.id } : null]],
  ];
  return `<div><h4>${side}</h4>${itemIcons(stats.inventory)}${extra.map(([label, slots]) => {
    const items = slots?.filter(Boolean);
    return items?.length ? `<div class="result-item-group"><small>${label}</small>${itemIcons(items)}</div>` : '';
  }).join('')}</div>`;
}

function tableRows(left, right) {
  const rows = [];
  const better = (value, other, lower) => (lower ? value < other : value > other) ? ' class="best"' : '';
  function row(label, key, format = number, compare = true) {
    rows.push(`<tr><th scope="row">${label}</th>
      <td${compare ? better(left[key], right[key]) : ''}>${format(left[key], left)}</td>
      <td${compare ? better(right[key], left[key]) : ''}>${format(right[key], right)}</td></tr>`);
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
  row('Точность Shadowraze', 'razeAccuracy',
    (accuracy, { razeHits, razeCasts }) => razeCasts ? `${number(accuracy)}% <small>(${razeHits}/${razeCasts})</small>` : '—',
    left.razeCasts > 0 && right.razeCasts > 0);
  if (left.hookCasts || right.hookCasts) row('Точность Meat Hook', 'hookAccuracy',
    (accuracy, { hookHits, hookCasts }) => hookCasts ? `${number(accuracy)}% <small>(${hookHits}/${hookCasts})</small>` : '—',
    left.hookCasts > 0 && right.hookCasts > 0);
  row('Подобранные руны', 'runesPicked');
  row('Души', 'souls');
  return rows.join('');
}

export function renderMatchResults(fields, state) {
  const { matchResult } = state;
  const victory = matchResult.winner === state.hero.team;
  fields.resultTitle.textContent = victory ? 'ПОБЕДА' : 'ПОРАЖЕНИЕ';
  fields.resultTitle.classList.toggle('victory', victory);
  const network = state.mode === 'multiplayer';
  const rule = WIN_CONDITIONS[normalizeWinCondition(state.winCondition)];
  if (fields.resultCondition) fields.resultCondition.textContent = rule.label;
  fields.resultReason.textContent = matchResult.reason === 'disconnect' ? 'Соперник покинул матч'
    : matchResult.reason === 'kills' ? (rule.kills === 1 ? '1 убийство' : '2 убийства')
      : matchResult.reason === 'ancient' ? 'Трон разрушен' : 'Башня T1 разрушена';
  fields.resultScore.textContent = network ? `Дуэль · ${state.score.radiant} — ${state.score.dire}` : `${formatMatchClock(getMatchDuration(state))} · Дуэль · Бот: ${DIFFICULTY[state.botDifficulty]}`;
  const left = state.resultStats?.radiant ?? getMatchStats(state, 'radiant');
  const right = state.resultStats?.dire ?? getMatchStats(state, 'dire');
  fields.resultStats.innerHTML = tableRows(left, right);
  if (fields.resultRadiantHero) fields.resultRadiantHero.textContent = getHeroDef(state.radiantHeroId)?.name ?? UI_LABELS.heroName;
  if (fields.resultDireHero) fields.resultDireHero.textContent = getHeroDef(state.direHeroId)?.name ?? UI_LABELS.heroName;
  if (fields.resultInventories) fields.resultInventories.innerHTML = inventoryColumn(ROLE.player, left) + inventoryColumn(ROLE.bot, right);
  fields.resultTimeline.innerHTML = state.matchStats.timeline.map(({ time: seconds, type, actor, target }) => {
    const opponent = target?.startsWith('radiant') ? ROLE.player : ROLE.bot;
    const detail = type === 'level_6' ? ROLE[actor] : `${ROLE[actor]} → ${opponent}`;
    const name = type === 'tower_destroyed' ? STRUCTURE_LABELS[target?.replace(/^(radiant|dire)/, '')] : null;
    return `<li><time>${formatMatchClock(seconds)}</time><div><strong>${name ? `${name} · разрушение` : EVENTS[type]}</strong><small>${detail}</small></div></li>`;
  }).join('') || '<li class="match-timeline-empty">Ключевых событий нет</li>';
  fields.resultTimeline.scrollTop = 0;
}
