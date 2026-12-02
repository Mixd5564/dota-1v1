import { getHeroDef } from '../engine/heroes/index.js';
import { preloadHeroModel } from '../render3d/glbHeroLoader.js';
import './matchLoading.css';

const stages = [
  [10, 'Подготовка арены…'],
  [34, 'Загрузка моделей и текстур…'],
  [66, 'Прогрев шейдеров…'],
  [100, 'Вход в матч…'],
];

export function createMatchLoading(root) {
  root.insertAdjacentHTML('beforeend', `<section class="match-loading" aria-label="Загрузка матча" hidden>
    <div class="vs-matchup"></div>
    <div class="vs-progress"><progress max="100" aria-label="Прогресс загрузки"></progress><p role="status"></p></div>
  </section>`);
  const screen = root.querySelector('.match-loading');
  const matchup = screen.querySelector('.vs-matchup');
  const progress = screen.querySelector('progress');
  const status = screen.querySelector('[role="status"]');

  function stage(index) {
    const [value, text] = stages[index];
    progress.value = value;
    status.textContent = text;
  }
  function show({ radiantHeroId, direHeroId, mirrorOnly, drawnHeroId, side = 'radiant', mode }) {
    const card = (team, heroId) => {
      const { name, portrait } = getHeroDef(heroId);
      return `<article class="vs-card ${team}"><img src="${portrait}" alt="">
        <h2>${name}</h2><p>${team === 'radiant' ? 'Свет' : 'Тьма'} · ${team === side ? 'Вы' : mode === 'multiplayer' ? 'Соперник' : 'Бот'}</p></article>`;
    };
    matchup.innerHTML = `${card('radiant', radiantHeroId)}<div class="vs-emblem">
      <strong>VS</strong><span>${mirrorOnly ? 'Зеркальная дуэль 1v1' : 'Свободный пик 1v1'}</span>
      ${drawnHeroId ? `<small>Жребий: ${getHeroDef(drawnHeroId).name}</small>` : ''}
    </div>${card('dire', direHeroId)}`;
    screen.hidden = false;
    screen.classList.remove('fade-out');
    stage(0);
  }
  async function loadAssets({ radiantHeroId, direHeroId }) {
    const heroIds = new Set([radiantHeroId, direHeroId]);
    const icons = new Set();
    for (const id of heroIds) {
      const hero = getHeroDef(id);
      icons.add(hero.portrait);
      for (const ability of [hero.innate, ...Object.values(hero.abilities)]) icons.add(ability.icon);
    }
    const images = [...icons].map(async (url) => {
      const image = new Image();
      image.src = url;
      await image.decode();
    });
    await Promise.all([...images, ...[...heroIds].map(preloadHeroModel)]);
  }
  return {
    show, stage, loadAssets,
    fade: () => screen.classList.add('fade-out'),
    hide: () => { screen.hidden = true; },
  };
}
