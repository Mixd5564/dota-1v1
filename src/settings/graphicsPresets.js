export const GRAPHICS_OPTIONS = {
  shadows: [0, 512, 1024, 2048],
  renderScale: ['75', '100', 'native1', 'cap125', 'cap150', 'max'],
  particleDensity: [40, 70, 100, 150],
  environmentDetail: ['minimal', 'full'],
};

export const GRAPHICS_PRESETS = Object.freeze({
  low: Object.freeze({ shadows: 0, renderScale: 'native1', particleDensity: 40, environmentDetail: 'minimal' }),
  medium: Object.freeze({ shadows: 512, renderScale: 'cap150', particleDensity: 70, environmentDetail: 'full' }),
  high: Object.freeze({ shadows: 2048, renderScale: 'max', particleDensity: 150, environmentDetail: 'full' }),
});

export function normalizeGraphics(saved) {
  const name = saved?.preset;
  const preset = typeof name === 'string' && (name === 'custom' || Object.hasOwn(GRAPHICS_PRESETS, name))
    ? name : 'auto';
  if (preset === 'auto') return { preset, ...GRAPHICS_PRESETS.high };
  if (preset !== 'custom') return { preset, ...GRAPHICS_PRESETS[preset] };

  const settings = { preset, ...GRAPHICS_PRESETS.medium };
  for (const [key, choices] of Object.entries(GRAPHICS_OPTIONS)) {
    if (choices.includes(saved[key])) settings[key] = saved[key];
  }
  return settings;
}

export function resolveGraphics(settings, interfaceMode) {
  return settings.preset === 'auto'
    ? normalizeGraphics({ preset: interfaceMode === 'mobile' ? 'low' : 'high' })
    : settings;
}

export function changeGraphics(settings, name, value) {
  if (name === 'preset') {
    return typeof value === 'string' && (value === 'auto' || Object.hasOwn(GRAPHICS_PRESETS, value))
      ? normalizeGraphics({ preset: value }) : settings;
  }
  if (!Object.hasOwn(GRAPHICS_OPTIONS, name) || !GRAPHICS_OPTIONS[name].includes(value) || settings[name] === value)
    return settings;
  return { ...settings, [name]: value, preset: 'custom' };
}

export function renderPixelRatio(mode, dpr) {
  if (mode === 'native1') return 1;
  if (mode === 'cap125') return Math.min(dpr || 1, 1.25);
  if (mode === 'cap150') return Math.min(dpr || 1, 1.5);
  if (mode === 'max') return Math.min(dpr, 2);
  return Math.min(dpr, 1) * (mode === '75' ? .75 : 1);
}
