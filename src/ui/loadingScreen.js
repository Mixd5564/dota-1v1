import { CLIENT_VERSION } from '../net/clientInfo.js';
import { getHeroDef } from '../engine/heroes/index.js';
import { BOT_DIFFICULTY_META } from './botDifficultyMeta.js';

const stages = [
  [8, 'Загрузка карты…'],
  [26, 'Подготовка моделей…'],
  [48, 'Сборка декора…'],
  [68, 'Компиляция шейдеров…'],
  [88, 'Прогрев аудио…'],
  [100, 'Готово'],
];

export const LOADING_FADE_MS = 350;
export const MOBILE_LOAD_MIN_MS = 2250;

export async function revealLoadedMatch({ game, mobile, shownAt, now, delay, signal, fade, enter, hide }) {
  if (game) {
    game.markLoaded();
    if (!await game.whenLive || signal.aborted) return false;
  } else if (mobile) {
    await delay(Math.max(0, MOBILE_LOAD_MIN_MS - (now() - shownAt)));
  }
  if (signal.aborted) return false;
  if (mobile) {
    fade();
    await delay(LOADING_FADE_MS);
    if (signal.aborted) return false;
    hide();
    enter();
  } else {
    enter();
    fade();
    await delay(180);
    if (!signal.aborted) hide();
  }
  return !signal.aborted;
}

export function createLoadingScreen(root) {
  root.insertAdjacentHTML('beforeend', `<section class="loading-screen" aria-label="Загрузка игры" hidden>
    <span class="loading-version">v${CLIENT_VERSION}</span>
    <div class="loading-card">
      <header><strong>1v1 Mid</strong><span class="loading-mode"></span></header>
      <div class="loading-matchup"></div>
      <div class="loading-track" role="progressbar" aria-label="Прогресс загрузки" aria-valuemin="0" aria-valuemax="100">
        <i></i>
      </div>
      <div class="loading-progress"><p role="status"></p><span class="loading-percent"></span></div>
      <p class="loading-tip">С реки не видно верхнюю ступень. Поднимитесь по лестнице или поставьте вард на возвышении.</p>
    </div>
  </section>`);
  const screen = root.querySelector('.loading-screen');
  const progress = screen.querySelector('.loading-track');
  const fill = progress.querySelector('i');
  const status = screen.querySelector('[role="status"]');
  const percent = screen.querySelector('.loading-percent');
  const cards = screen.querySelector('.loading-matchup');
  const modeName = screen.querySelector('.loading-mode');
  let phase;
  function stage(index) {
    if (screen.hidden || index <= phase || !stages[index]) return;
    phase = index;
    const [value, message] = stages[index];
    progress.setAttribute('aria-valuenow', value);
    fill.style.transform = `scaleX(${value / 100})`;
    status.textContent = message;
    percent.textContent = `${value}%`;
  }
  return {
    stage,
    show(mode, matchup) {
      phase = -1;
      modeName.textContent = matchup?.mode === 'multiplayer' ? 'Онлайн-дуэль'
        : matchup?.mode === 'sandbox' ? 'Песочница'
          : matchup ? `Дуэль с ботом · ${BOT_DIFFICULTY_META[matchup.botDifficulty]?.label ?? 'Средний'}` : '';
      cards.innerHTML = matchup ? ['radiant', 'dire'].map((team) => {
        const { name, portrait } = getHeroDef(matchup[team + 'HeroId']);
        return `<article data-team="${team}"><img src="${portrait}" alt=""><div><small>${team === 'radiant' ? 'Свет' : 'Тьма'}</small><b>${name}</b></div></article>`;
      }).join('<b class="loading-versus">VS</b>') : '';
      screen.dataset.loading = mode;
      screen.classList.remove('fade-out');
      screen.hidden = false;
      stage(0);
    },
    fade() { screen.classList.add('fade-out'); },
    hide() { screen.hidden = true; },
  };
}
