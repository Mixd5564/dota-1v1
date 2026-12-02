export const TAP_DISTANCE = 7;
export const DOUBLE_TAP_INTERVAL = 320;

export function movedBeyondTap(start, x, y) {
  return Math.hypot(x - start.startX, y - start.startY) >= TAP_DISTANCE;
}

export function outsideViewport(x, y, width, height) {
  return x < 0 || y < 0 || x >= width || y >= height;
}

export function touchFeedback(button) {
  button.classList.add('touch-pressed');
  clearTimeout(button.touchFeedbackTimer);
  button.touchFeedbackTimer = setTimeout(() => button.classList.remove('touch-pressed'), 100);
}

export function bindPress(button, action, useTouch = () => true) {
  let touchedAt = -Infinity;
  button.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'touch' || event.button !== 0 || button.disabled || !useTouch()) return;
    touchedAt = performance.now();
    touchFeedback(button);
    action(event);
  });
  button.addEventListener('click', (event) => {
    if (event.detail && (event.pointerType === 'touch' || event.sourceCapabilities?.firesTouchEvents
      || performance.now() - touchedAt <= DOUBLE_TAP_INTERVAL) && useTouch()) return;
    action(event);
  });
}
