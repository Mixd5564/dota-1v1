import { CLIENT_PLATFORM } from '../net/clientInfo.js';

export const SKIP_FULLSCREEN_PROMPT = 'dota1v1_skip_fullscreen_prompt';
const GAME_KEYS = ['KeyQ', 'KeyW', 'KeyE', 'KeyD', 'KeyR', 'KeyF', 'Tab'];

const EXPAND = 'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5';
const CONTRACT = 'M4 9h5V4m11 5h-5V4M9 20v-5H4m11 5v-5h5';
export const FULLSCREEN_BUTTON = `<button type="button" class="fullscreen-toggle" hidden>
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${EXPAND}"/></svg>
</button>`;

export function fullscreenElement(doc) {
  return doc?.fullscreenElement || doc?.webkitFullscreenElement;
}

function requestMethod(doc) {
  return doc?.documentElement?.requestFullscreen ?? doc?.documentElement?.webkitRequestFullscreen;
}

function exitMethod(doc) {
  return doc?.exitFullscreen ?? doc?.webkitExitFullscreen;
}

export function supportsFullscreen(doc, platform = CLIENT_PLATFORM) {
  return platform !== 'android'
    && Boolean(requestMethod(doc) && exitMethod(doc) && (doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled ?? true));
}

export function bindFullscreenButton(button) {
  if (!button) return;
  const doc = button.ownerDocument;
  if (!supportsFullscreen(doc)) {
    button.hidden = true;
    return;
  }
  function sync() {
    const active = Boolean(fullscreenElement(doc));
    const label = active ? 'Выйти из полноэкранного режима' : 'Во весь экран';
    const path = button.querySelector('path');
    if (path) path.setAttribute('d', active ? CONTRACT : EXPAND);
    else button.textContent = label;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', String(active));
    button.title = label;
    button.hidden = false;
  }
  button.addEventListener('pointerdown', (event) => event.stopPropagation());
  button.addEventListener('click', () => { void toggleFullscreen(doc); });
  doc.addEventListener('fullscreenchange', sync);
  doc.addEventListener('webkitfullscreenchange', sync);
  sync();
}

export function bindFullscreenKeyboard(doc) {
  const keyboard = doc.defaultView?.navigator?.keyboard;
  if (!keyboard?.lock) return;
  let fullscreen = false;
  async function sync() {
    const active = Boolean(fullscreenElement(doc));
    if (active === fullscreen) return;
    fullscreen = active;
    try {
      if (!active) keyboard.unlock?.();
      else {
        await keyboard.lock(GAME_KEYS);
        if (!fullscreen) keyboard.unlock?.();
      }
    } catch {
      // The browser can deny keyboard lock or end fullscreen while permission is pending.
    }
  }
  doc.addEventListener('fullscreenchange', sync);
  doc.addEventListener('webkitfullscreenchange', sync);
  void sync();
}

export function skipsFullscreenPrompt(doc) {
  try {
    return doc?.defaultView?.localStorage.getItem(SKIP_FULLSCREEN_PROMPT) === '1';
  } catch {
    return false;
  }
}

export function setSkipFullscreenPrompt(doc, skip) {
  try {
    const storage = doc?.defaultView?.localStorage;
    if (skip) storage?.setItem(SKIP_FULLSCREEN_PROMPT, '1');
    else storage?.removeItem(SKIP_FULLSCREEN_PROMPT);
  } catch {
    // The match can still start when browser storage is unavailable.
  }
}

export function toggleFullscreen(doc) {
  try {
    const pending = fullscreenElement(doc) ? exitMethod(doc)?.call(doc)
      : requestMethod(doc)?.call(doc.documentElement);
    return Promise.resolve(pending).catch(() => undefined);
  } catch {
    return Promise.resolve();
  }
}

export function createFullscreenPrompt(root) {
  root.insertAdjacentHTML('beforeend', `<dialog class="fullscreen-prompt" aria-labelledby="fullscreen-title">
    <h2 id="fullscreen-title">Открыть в полноэкранном режиме?</h2>
    <p>Полноэкранный режим делает управление камерой у краёв экрана удобнее и убирает лишние панели браузера.</p>
    <label><input type="checkbox" class="fullscreen-skip"> Не показывать снова</label>
    <footer>
      <button type="button" class="fullscreen-window">Продолжить в окне</button>
      <button type="button" class="fullscreen-enter" autofocus>На весь экран</button>
    </footer>
  </dialog>`);
  const dialog = root.querySelector('.fullscreen-prompt');
  const skip = dialog.querySelector('.fullscreen-skip');
  const doc = root.ownerDocument;
  let start;

  function close() {
    const next = start;
    start = undefined;
    if (dialog.open) dialog.close();
    return next;
  }

  function finish(fullscreen) {
    if (!start) return;
    if (skip.checked) setSkipFullscreenPrompt(doc, true);
    if (fullscreen && !fullscreenElement(doc)) void toggleFullscreen(doc);
    close()?.();
  }

  dialog.querySelector('.fullscreen-enter').addEventListener('click', () => finish(true));
  dialog.querySelector('.fullscreen-window').addEventListener('click', () => finish(false));
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    finish(false);
  });
  return {
    get open() { return dialog.open; },
    dismiss: close,
    beforeStart(next) {
      if (!supportsFullscreen(doc) || fullscreenElement(doc) || skipsFullscreenPrompt(doc)) return next();
      start = next;
      if (dialog.open) return;
      skip.checked = false;
      dialog.showModal();
    },
  };
}
