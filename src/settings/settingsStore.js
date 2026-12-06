import { changeGraphics, normalizeGraphics } from './graphicsPresets.js';
import { normalizeInterfaceMode } from './interfaceMode.js';
import { FEAST } from '../engine/config.js';

export const SETTINGS_KEY = 'dota1v1_settings_v1';
export const CAMERA_SPEED = { min: 400, max: 1600, step: 50 };
export const MASTER_VOLUME = { min: 0, max: 100, step: 5 };
export const TALENT_BINDS = { left: 'talentLeft', right: 'talentRight' };
export const isTalentBind = (action) => action === 'talentLeft' || action === 'talentRight';
export const BIND_GROUPS = [
  { label: 'Способности', actions: [
    ['abilityQ', null, 'KeyQ'], ['abilityW', null, 'KeyW'],
    ['abilityE', null, 'KeyE'], ['abilityD', FEAST.name, 'KeyD'],
    ['abilityR', null, 'KeyR'],
  ] },
  { label: 'Древо талантов', actions: [
    [TALENT_BINDS.left, 'Талант: левая ветка', 'Digit1'],
    [TALENT_BINDS.right, 'Талант: правая ветка', 'Digit2'],
  ] },
  { label: 'Предметы', actions: [
    ...Array.from({ length: 6 }, (_, i) => [`item${i}`, `Слот ${i + 1}`, i === 0 ? 'Space' : `Digit${i + 1}`]),
    ['tpScroll', 'Свиток телепортации (TP)', 'KeyT'],
    ['courierDeliver', 'Доставить предметы курьером', 'F3'],
    ['quickbuy', 'Быстрая покупка', 'F5'],
    ['buyTp', 'Купить TP', 'F8'],
  ] },
  { label: 'Действия и камера', actions: [
    ['attackMove', 'Атака с движением', 'KeyA'], ['stop', 'Стоп', 'KeyS'],
    ['holdPosition', 'Удерживать позицию', 'KeyH'], ['glyph', 'Укрепление', 'KeyJ'],
    ['selectHero', 'Выбрать героя', 'F1'], ['toggleShop', 'Магазин', 'KeyB'],
  ] },
];
const DEFAULT_BINDS = Object.freeze(Object.fromEntries(BIND_GROUPS.flatMap(({ actions }) =>
  actions.map(([id, , bind]) => [id, bind]))));

export const DEFAULT_SETTINGS = Object.freeze({
  binds: DEFAULT_BINDS,
  graphics: Object.freeze(normalizeGraphics()),
  interfaceMode: 'auto',
  combatScale: 'normal',
  edgePanEnabled: true,
  cameraSpeed: 900,
  rightClickDeny: false,
  directionalMove: true,
  autoRepeatRightClick: false,
  quickcastHook: false,
  showEnemyTowerRange: true,
  showDebugPanel: true,
  showFpsCounter: false,
  frameLimit: 'auto',
  soundEnabled: true,
  masterVolume: 70,
  musicVolume: 70,
  sfxVolume: 70,
});

const MOUSE_CODES = { 1: 'Mouse3', 3: 'Mouse4', 4: 'Mouse5' };
const RESERVED = /^(?:Alt|Control|Shift|Meta)(?:Left|Right)?$|^(?:Escape|F9|Backspace|Delete|Unidentified)$/;

function validBind(bind) {
  if (bind === null) return true;
  if (typeof bind !== 'string') return false;
  const code = bind.replace(/^Alt\+/, '');
  return /^Mouse[345]$/.test(code)
    || (/^[A-Z][A-Za-z0-9]+$/.test(code) && !code.startsWith('Mouse') && !RESERVED.test(code));
}

export function keyboardBind(event) {
  if (typeof event.code !== 'string' || event.shiftKey || event.metaKey || event.code.startsWith('Mouse')) return null;
  const bind = `${event.altKey ? 'Alt+' : ''}${event.code}`;
  return validBind(bind) ? bind : null;
}

export function mouseBind(event) {
  const code = MOUSE_CODES[event.button];
  return code && !event.shiftKey && !event.metaKey ? `${event.altKey ? 'Alt+' : ''}${code}` : null;
}

export function matchKeyboardEvent(event, bind) {
  return Boolean(bind && keyboardBind(event) === bind);
}

export function matchMouseEvent(event, bind) {
  return Boolean(bind && mouseBind(event) === bind);
}

const SHORT_CODES = {
  Mouse3: 'M3', Mouse4: 'M4', Mouse5: 'M5', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Semicolon: ';', Quote: "'",
  Backquote: '`', Backslash: '\\', Comma: ',', Period: '.', Slash: '/',
};

export function formatBindLabel(bind) {
  if (!bind) return '—';
  const alt = bind.startsWith('Alt+');
  const code = alt ? bind.slice(4) : bind;
  const label = SHORT_CODES[code] ?? code.replace(/^(Key|Digit)/, '').toUpperCase();
  return alt ? `ALT+${label}` : label;
}

function normalizedOption(name, value) {
  if (name === 'interfaceMode') return normalizeInterfaceMode(value);
  if (name === 'combatScale') return ['compact', 'large'].includes(value) ? value : 'normal';
  if (name === 'frameLimit') return value === '60' || value === 'unlimited' ? value : 'auto';
  const fallback = DEFAULT_SETTINGS[name];
  if (typeof fallback === 'boolean') return typeof value === 'boolean' ? value : fallback;
  if (!Number.isFinite(value)) return fallback;
  const { min, max, step } = name.endsWith('Volume') ? MASTER_VOLUME : CAMERA_SPEED;
  return Math.min(max, Math.max(min, Math.round(value / step) * step));
}

function assignBind(binds, action, bind) {
  const conflict = bind && Object.keys(binds).find((id) =>
    id !== action && isTalentBind(action) === isTalentBind(id) && binds[id] === bind);
  if (conflict) binds[conflict] = null;
  binds[action] = bind;
  return conflict || null;
}

function loadSettings(storage) {
  let saved;
  try {
    saved = JSON.parse(storage?.getItem(SETTINGS_KEY));
  } catch {
    saved = null;
  }
  const settings = { ...DEFAULT_SETTINGS, binds: { ...DEFAULT_BINDS } };
  for (const name of Object.keys(settings)) {
    if (name === 'binds' || name === 'graphics') continue;
    settings[name] = normalizedOption(name, saved?.[name]);
  }
  for (const action of Object.keys(DEFAULT_BINDS)) {
    const bind = saved?.binds?.[action];
    if (validBind(bind)) assignBind(settings.binds, action, bind);
  }
  settings.graphics = normalizeGraphics(saved?.graphics);
  return settings;
}

function browserStorage() {
  try {
    return globalThis.window?.localStorage;
  } catch {
    return undefined;
  }
}

export function createSettingsStore(storage = browserStorage()) {
  const snapshot = (settings) => Object.freeze({ ...settings, binds: Object.freeze({ ...settings.binds }), graphics: Object.freeze(settings.graphics) });
  let current = snapshot(loadSettings(storage));
  const listeners = new Set();

  function save(settings) {
    current = snapshot(settings);
    try {
      storage?.setItem(SETTINGS_KEY, JSON.stringify(current));
    } catch {
      // In restricted browser sessions settings still apply in memory.
    }
    for (const listener of listeners) listener(current);
  }

  return {
    getSettings: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setOption(name, value) {
      if (!Object.hasOwn(DEFAULT_SETTINGS, name) || (name === 'binds' || name === 'graphics')) return;
      const normalized = normalizedOption(name, value);
      if (current[name] !== normalized) save({ ...current, [name]: normalized });
    },
    setGraphics(name, value) {
      const graphics = changeGraphics(current.graphics, name, value);
      if (graphics !== current.graphics) save({ ...current, graphics });
    },
    setBind(action, bind) {
      if (!Object.hasOwn(DEFAULT_BINDS, action) || !validBind(bind) || current.binds[action] === bind) return null;
      const binds = { ...current.binds };
      const conflict = assignBind(binds, action, bind);
      save({ ...current, binds });
      return conflict;
    },
    resetBinds: () => save({ ...current, binds: DEFAULT_BINDS }),
    resetToDefaults: () => save(DEFAULT_SETTINGS),
  };
}
