export function formatMatchClock(time) {
  const seconds = Math.floor(time + 1e-8);
  const elapsed = Math.abs(seconds);
  const minutes = String(Math.floor(elapsed / 60)).padStart(seconds < 0 ? 1 : 2, '0');
  return `${seconds < 0 ? '-' : ''}${minutes}:${String(elapsed % 60).padStart(2, '0')}`;
}
