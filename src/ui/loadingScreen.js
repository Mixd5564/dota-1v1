import { CLIENT_VERSION } from '../net/clientInfo.js';

const stages = [
  [10, 'Загрузка интерфейса…'],
  [34, 'Загрузка 3D-моделей…'],
  [70, 'Компиляция шейдеров…'],
  [100, 'Готово'],
];

export const LOADING_FADE_MS = 275;

export function createLoadingScreen(root) {
  root.insertAdjacentHTML('beforeend', `<section class="loading-screen" aria-label="Загрузка игры" hidden>
    <span class="loading-version">v${CLIENT_VERSION}</span>
    <div class="loading-card">
      <strong>1v1 Mid</strong>
      <div class="loading-track" role="progressbar" aria-label="Прогресс загрузки" aria-valuemin="0" aria-valuemax="100">
        <i></i>
      </div>
      <p role="status"></p>
    </div>
  </section>`);
  const screen = root.querySelector('.loading-screen');
  const progress = screen.querySelector('.loading-track');
  const fill = progress.querySelector('i');
  const status = screen.querySelector('[role="status"]');
  let phase;
  function stage(index) {
    if (screen.hidden || index <= phase) return;
    phase = index;
    const [value, message] = stages[index];
    progress.setAttribute('aria-valuenow', value);
    fill.style.transform = `scaleX(${value / 100})`;
    status.textContent = message;
  }
  return {
    stage,
    show(mode) {
      phase = -1;
      screen.dataset.loading = mode;
      screen.classList.remove('fade-out');
      screen.hidden = false;
      stage(0);
    },
    fade() { screen.classList.add('fade-out'); },
    hide() { screen.hidden = true; },
  };
}
