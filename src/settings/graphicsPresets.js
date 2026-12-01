export const GRAPHICS_OPTIONS = {
  shadows: [0, 1024, 2048],
  renderScale: ['75', '100', 'max'],
  particleDensity: [40, 100, 150],
  environmentDetail: ['minimal', 'full'],
};

export const GRAPHICS_PRESETS = Object.freeze({
  low: Object.freeze({ shadows: 0, renderScale: '75', particleDensity: 40, environmentDetail: 'minimal' }),
  medium: Object.freeze({ shadows: 1024, renderScale: '100', particleDensity: 100, environmentDetail: 'full' }),
  high: Object.freeze({ shadows: 2048, renderScale: 'max', particleDensity: 150, environmentDetail: 'full' }),
});

export function normalizeGraphics(saved) {
  const name = saved?.preset;
  const preset = typeof name === 'string' && (name === 'custom' || Object.hasOwn(GRAPHICS_PRESETS, name))
    ? name : 'medium';
  if (preset !== 'custom') return { preset, ...GRAPHICS_PRESETS[preset] };

  const settings = { preset, ...GRAPHICS_PRESETS.medium };
  for (const [key, choices] of Object.entries(GRAPHICS_OPTIONS)) {
    if (choices.includes(saved[key])) settings[key] = saved[key];
  }
  return settings;
}

export function changeGraphics(settings, name, value) {
  if (name === 'preset') {
    return typeof value === 'string' && Object.hasOwn(GRAPHICS_PRESETS, value)
      ? normalizeGraphics({ preset: value }) : settings;
  }
  if (!Object.hasOwn(GRAPHICS_OPTIONS, name) || !GRAPHICS_OPTIONS[name].includes(value) || settings[name] === value)
    return settings;
  return { ...settings, [name]: value, preset: 'custom' };
}

export function renderPixelRatio(mode, dpr) {
  if (mode === 'max') return Math.min(dpr, 2);
  return Math.min(dpr, 1) * (mode === '75' ? .75 : 1);
}
