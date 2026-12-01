export const SKIP_FULLSCREEN_PROMPT = 'dota1v1_skip_fullscreen_prompt';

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
    const pending = doc?.fullscreenElement ? doc.exitFullscreen?.() : doc?.documentElement.requestFullscreen?.();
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
    if (fullscreen && !doc.fullscreenElement) void toggleFullscreen(doc);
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
      if (doc.fullscreenElement || skipsFullscreenPrompt(doc)) return next();
      start = next;
      if (dialog.open) return;
      skip.checked = false;
      dialog.showModal();
    },
  };
}
