export function normalizeInterfaceMode(value) {
  return value === 'desktop' || value === 'mobile' ? value : 'auto';
}

export function resolveInterfaceMode(mode, { width, height, coarse = false, touchPoints = 0 }) {
  const selected = normalizeInterfaceMode(mode);
  if (selected !== 'auto') return selected;
  const compact = Math.min(width, height) <= 900 && Math.max(width, height) <= 1450;
  return compact && (coarse || touchPoints > 0) ? 'mobile' : 'desktop';
}
