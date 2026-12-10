import { BIND_GROUPS, CAMERA_SPEED, MASTER_VOLUME, formatBindLabel, keyboardBind, mouseBind } from '../settings/settingsStore.js';
import { GRAPHICS_OPTIONS } from '../settings/graphicsPresets.js';
import { bindFullscreenButton, setSkipFullscreenPrompt, skipsFullscreenPrompt } from './fullscreen.js';
import { CLIENT_PLATFORM } from '../net/clientInfo.js';
import { ABILITY_LABELS, escapeLabel } from './labels.js';

const TOGGLES = {
  edgePanEnabled: 'Edge Pan (Прокрутка у края экрана)',
  directionalMove: 'Направленное движение (Alt + ПКМ)',
  autoRepeatRightClick: 'Автоповтор ПКМ при удержании',
  rightClickDeny: 'Денай правым кликом (как в Dota 2)',
  quickcastHook: 'Быстрый каст Meat Hook (Q)',
  showEnemyTowerRange: 'Показывать радиус вражеской башни T1',
  showDebugPanel: 'Показывать Debug (версия, FPS, пинг)',
  showFpsCounter: 'Счётчик FPS',
};
const AUDIO_LEVELS = {
  masterVolume: ['master-volume', 'Общая громкость'],
  musicVolume: ['music-volume', 'Музыка'],
  sfxVolume: ['sfx-volume', 'Эффекты'],
};
const ACTION_LABELS = Object.fromEntries(BIND_GROUPS.flatMap(({ actions }) =>
  actions.map(([id, label]) => [id, label ?? ABILITY_LABELS[id.at(-1)]])));

const TABS = { game: 'Игра', keys: 'Клавиши', graphics: 'Графика' };
const DESKTOP_OPTIONS = new Set(['edgePanEnabled', 'cameraSpeed', 'rightClickDeny', 'directionalMove', 'autoRepeatRightClick', 'quickcastHook']);
const GRAPHICS_FIELDS = {
  preset: ['Качество графики', { auto: 'Авто', low: 'Низкое', medium: 'Среднее', high: 'Высокое', custom: 'Пользовательское' }],
  shadows: ['Тени', { 0: 'Выкл', 512: '512', 1024: '1024', 2048: '2048' }],
  renderScale: ['Масштаб рендера', { 75: '75%', 100: '100%', native1: '1x', cap125: 'До 1,25x', cap150: 'До 1,5x', max: 'До 2x' }],
  particleDensity: ['Плотность частиц и VFX', { 40: '40%', 70: '70%', 100: '100%', 150: '150%' }],
  environmentDetail: ['Детализация окружения', { minimal: 'Минимум', full: 'Полная' }],
};

function graphicsSelect(id, [label, choices]) {
  return `<label class="settings-toggle"><span>${label}</span><select data-graphics="${id}">
    ${Object.entries(choices).map(([value, name]) => `<option value="${value}"${value === 'custom' ? ' disabled' : ''}>${name}</option>`).join('')}
  </select></label>`;
}

function checkbox(id) {
  return `<label class="settings-toggle"${DESKTOP_OPTIONS.has(id) ? ' data-desktop-option' : ''}><span>${TOGGLES[id]}</span><input type="checkbox" data-option="${id}"></label>`;
}

export const SETTINGS_MARKUP = `
  <div class="settings-backdrop" hidden>
    <section class="settings-modal" id="game-settings" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <header>
        <h2 id="settings-title">Настройки</h2>
        <button type="button" class="settings-close" aria-label="Закрыть настройки">×</button>
      </header>
      <nav class="settings-tabs" role="tablist" aria-label="Разделы настроек">
        ${Object.entries(TABS).map(([id, label]) => `<button type="button" role="tab" id="settings-tab-${id}"
          aria-controls="settings-panel-${id}" aria-selected="${id === 'game'}" tabindex="${id === 'game' ? 0 : -1}">${label}</button>`).join('')}
      </nav>
      <div class="settings-content">
        <section class="settings-options" id="settings-panel-game" role="tabpanel" aria-labelledby="settings-tab-game">
          ${checkbox('edgePanEnabled')}
          <label class="settings-slider" data-desktop-option>
            <span>Скорость камеры <output for="camera-speed"></output></span>
            <input id="camera-speed" data-option="cameraSpeed" type="range"
              min="${CAMERA_SPEED.min}" max="${CAMERA_SPEED.max}" step="${CAMERA_SPEED.step}">
          </label>
          ${['rightClickDeny', 'directionalMove', 'autoRepeatRightClick', 'quickcastHook', 'showEnemyTowerRange', 'showDebugPanel'].map(checkbox).join('')}
          <label class="settings-toggle"><span>Режим интерфейса</span>
            <select data-option="interfaceMode"><option value="auto">Авто</option>
              <option value="desktop">ПК</option><option value="mobile">Мобильный</option></select></label>
          <label class="settings-toggle"><span>Размер боевых кнопок (сенсорное управление)</span>
            <select data-option="combatScale"><option value="compact">Компактный</option>
              <option value="normal">Обычный</option><option value="large">Крупный</option></select></label>
          ${CLIENT_PLATFORM === 'android' ? '' : `<label class="settings-toggle"><span>Предлагать полноэкранный режим перед матчем</span>
            <input type="checkbox" class="settings-fullscreen-prompt"></label>
          <button type="button" class="settings-fullscreen-toggle">Переключить полноэкранный режим</button>`}
          <section class="settings-audio" aria-labelledby="settings-audio">
            <h3 id="settings-audio">Звук</h3>
            <div class="settings-audio-levels">
              ${Object.entries(AUDIO_LEVELS).map(([name, [id, label]]) => `
              <label class="settings-slider">
                <span>${label} <output for="${id}"></output></span>
                <input id="${id}" data-option="${name}" type="range"
                  min="${MASTER_VOLUME.min}" max="${MASTER_VOLUME.max}" step="${MASTER_VOLUME.step}">
              </label>`).join('')}
            </div>
            <div class="settings-audio-actions">
              <button type="button" class="settings-mute" data-option="soundEnabled" aria-pressed="false">Без звука</button>
              <button type="button" class="settings-sound-test">Тест</button>
            </div>
          </section>
        </section>
        <section class="settings-keys" id="settings-panel-keys" role="tabpanel" aria-labelledby="settings-tab-keys" hidden>
          <p class="settings-key-hint">Прокачивайте способности через Alt + Q/W/E/D/R. В полном экране доступно Ctrl + Q/W/E/D/R.</p>
          <div class="settings-key-groups">
          ${BIND_GROUPS.map(({ label, actions }) => `
            <fieldset class="settings-bindings">
              <legend>${label}</legend>
              ${actions.map(([id]) => `
                <div class="settings-bind-row">
                  <span>${escapeLabel(ACTION_LABELS[id])}</span><button type="button" data-bind="${id}"></button>
                </div>`).join('')}
            </fieldset>`).join('')}
          </div>
          <button type="button" class="settings-reset">Сбросить клавиши</button>
        </section>
        <section class="settings-options" id="settings-panel-graphics" role="tabpanel" aria-labelledby="settings-tab-graphics" hidden>
          ${Object.entries(GRAPHICS_FIELDS).map(([id, field]) => graphicsSelect(id, field)).join('')}
          <label class="settings-toggle"><span>Частота кадров</span><select data-option="frameLimit">
            <option value="auto">По умолчанию</option><option value="60">60 FPS</option>
            <option value="unlimited">Без лимита (частота экрана)</option>
          </select></label>
          ${checkbox('showFpsCounter')}
        </section>
      </div>
      <footer>
        <p class="settings-status" role="status"></p>
        <div class="settings-footer-actions">
          <button type="button" class="settings-menu" hidden>В главное меню</button>
          <button type="button" class="settings-resume">Продолжить игру</button>
        </div>
      </footer>
    </section>
  </div>`;

export function createSettingsModal(root, store, onOpenChange, onSoundTest, onMenu = () => {}, isMenuOpen = () => false) {
  const backdrop = root.querySelector('.settings-backdrop');
  const close = root.querySelector('.settings-close');
  const status = root.querySelector('.settings-status');
  const resume = root.querySelector('.settings-resume');
  const menu = root.querySelector('.settings-menu');
  const fullscreenPrompt = root.querySelector('.settings-fullscreen-prompt');
  const speed = root.querySelector('[data-option="cameraSpeed"]');
  const speedLabel = root.querySelector('[for="camera-speed"]');
  const volumes = Object.entries(AUDIO_LEVELS).map(([name, [id]]) => ({
    name, input: root.querySelector(`[data-option="${name}"]`), label: root.querySelector(`[for="${id}"]`),
  }));
  const mute = root.querySelector('.settings-mute');
  const bindButtons = Object.entries(ACTION_LABELS).map(([id, label]) => ({
    id, label, button: root.querySelector(`[data-bind="${id}"]`),
  }));
  const toggles = Object.keys(TOGGLES).map((id) => ({ id, input: root.querySelector(`[data-option="${id}"]`) }));
  const graphicsFields = Object.keys(GRAPHICS_FIELDS).map((id) => ({
    id, select: root.querySelector(`[data-graphics="${id}"]`),
  }));
  const interfaceMode = root.querySelector('[data-option="interfaceMode"]');
  interfaceMode.addEventListener('change', () => store.setOption('interfaceMode', interfaceMode.value));
  const combatScale = root.querySelector('[data-option="combatScale"]');
  combatScale.addEventListener('change', () => store.setOption('combatScale', combatScale.value));
  const frameLimit = root.querySelector('[data-option="frameLimit"]');
  frameLimit.addEventListener('change', () => store.setOption('frameLimit', frameLimit.value));
  const tabs = Object.keys(TABS).map((id) => ({
    id, button: root.querySelector(`#settings-tab-${id}`), panel: root.querySelector(`#settings-panel-${id}`),
  }));
  const keysTab = tabs.find(({ id }) => id === 'keys');
  const desktopOptions = [...DESKTOP_OPTIONS].map((id) => root.querySelector(`[data-option="${id}"]`).closest?.('label')).filter(Boolean);
  let open = false;
  let recording = null;
  let activeTab = 'game', mobile = false;

  function setMobile(active) {
    if (mobile === active) return;
    mobile = active;
    keysTab.button.hidden = mobile;
    for (const option of desktopOptions) option.hidden = mobile;
    if (mobile && activeTab === 'keys') selectTab('game', true);
  }

  function render(settings) {
    for (const { id, label, button } of bindButtons) {
      const waiting = id === recording;
      const bind = formatBindLabel(settings.binds[id]);
      button.textContent = waiting ? '…' : bind;
      button.classList.toggle('recording', waiting);
      button.setAttribute('aria-pressed', String(waiting));
      button.setAttribute('aria-label', `${label} · ${waiting ? 'ожидание ввода' : bind}`);
    }
    for (const { id, input } of toggles) input.checked = settings[id];
    if (fullscreenPrompt) fullscreenPrompt.checked = !skipsFullscreenPrompt(root.ownerDocument);
    for (const { id, select } of graphicsFields) select.value = String(settings.graphics[id]);
    interfaceMode.value = settings.interfaceMode;
    combatScale.value = settings.combatScale;
    frameLimit.value = settings.frameLimit;
    speed.value = settings.cameraSpeed;
    speedLabel.textContent = `${settings.cameraSpeed} px/s`;
    for (const { name, input, label } of volumes) {
      input.value = settings[name];
      label.textContent = `${settings[name]}%`;
    }
    mute.setAttribute('aria-pressed', String(!settings.soundEnabled));
  }

  function setOpen(active) {
    if (open === active) return;
    open = active;
    recording = null;
    if (active) {
      const inMenu = isMenuOpen();
      menu.hidden = inMenu;
      resume.textContent = inMenu ? 'Закрыть настройки' : 'Продолжить игру';
      selectTab('game');
    } else status.textContent = '';
    backdrop.hidden = !active;
    render(store.getSettings());
    onOpenChange(active);
    if (active) close.focus();
  }

  function selectTab(id, focus = false) {
    if (mobile && id === 'keys') id = 'game';
    activeTab = id;
    recording = null;
    status.textContent = '';
    for (const tab of tabs) {
      const selected = tab.id === id;
      tab.button.setAttribute('aria-selected', String(selected));
      tab.button.tabIndex = selected ? 0 : -1;
      tab.panel.hidden = !selected;
      if (selected && focus) tab.button.focus();
    }
    render(store.getSettings());
  }

  for (const { id, button } of tabs) {
    button.addEventListener('click', () => selectTab(id));
    button.addEventListener('keydown', (event) => {
      const offset = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (!offset) return;
      event.preventDefault();
      const visible = tabs.filter(({ button }) => !button.hidden);
      const index = visible.findIndex((tab) => tab.id === id);
      selectTab(visible[(index + offset + visible.length) % visible.length].id, true);
    });
  }

  for (const { id, select } of graphicsFields) {
    select.addEventListener('change', () => {
      const value = id === 'preset' ? select.value : GRAPHICS_OPTIONS[id].find((choice) => String(choice) === select.value);
      store.setGraphics(id, value);
    });
  }

  function finishRecording(bind) {
    const action = recording;
    recording = null;
    const conflict = store.setBind(action, bind);
    status.textContent = conflict ? `Бинд ${formatBindLabel(bind)} снят с «${ACTION_LABELS[conflict]}».`
      : bind ? `«${ACTION_LABELS[action]}» · ${formatBindLabel(bind)}` : `Бинд «${ACTION_LABELS[action]}» очищен.`;
    render(store.getSettings());
  }

  for (const { id, button } of bindButtons) {
    button.addEventListener('click', () => {
      recording = id;
      status.textContent = 'Нажмите клавишу или кнопку мыши. Esc — отмена, Backspace/Delete — очистить.';
      render(store.getSettings());
    });
  }
  for (const { id, input } of toggles) {
    input.addEventListener('change', () => store.setOption(id, input.checked));
  }
  speed.addEventListener('input', () => store.setOption('cameraSpeed', Number(speed.value)));
  for (const { name, input } of volumes) input.addEventListener('input', () => store.setOption(name, Number(input.value)));
  mute.addEventListener('click', () => store.setOption('soundEnabled', !store.getSettings().soundEnabled));
  fullscreenPrompt?.addEventListener('change', () => setSkipFullscreenPrompt(root.ownerDocument, !fullscreenPrompt.checked));
  bindFullscreenButton(root.querySelector('.settings-fullscreen-toggle'));
  root.querySelector('.settings-sound-test').addEventListener('click', onSoundTest);
  close.addEventListener('click', () => setOpen(false));
  resume.addEventListener('click', () => setOpen(false));
  menu.addEventListener('click', () => {
    if (menu.hidden) return;
    onMenu();
    setOpen(false);
  });
  root.querySelector('.settings-reset').addEventListener('click', () => {
    recording = null;
    store.resetBinds();
    status.textContent = 'Клавиши по умолчанию восстановлены.';
  });
  backdrop.addEventListener('mousedown', (event) => {
    if (!recording) return;
    if (event.button === 0 || event.button === 2) {
      status.textContent = 'ЛКМ и ПКМ зарезервированы для карты и интерфейса.';
      return;
    }
    const bind = mouseBind(event);
    if (bind && !event.ctrlKey) {
      event.preventDefault();
      finishRecording(bind);
    }
  });
  store.subscribe(render);
  render(store.getSettings());

  return {
    setMobile,
    get open() { return open; },
    toggle: () => setOpen(!open),
    captureKey(event) {
      if (!recording) return false;
      event.preventDefault();
      if (event.repeat) return true;
      if (event.code === 'Escape') {
        recording = null;
        status.textContent = 'Запись отменена.';
        render(store.getSettings());
      } else if (event.code === 'Backspace' || event.code === 'Delete') {
        finishRecording(null);
      } else {
        const bind = keyboardBind(event);
        if (bind && !event.ctrlKey) finishRecording(bind);
      }
      return true;
    },
  };
}
