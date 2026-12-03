import { DEFAULT_SETTINGS } from '../settings/settingsStore.js';
import { playSynthSound } from './synth.js';

const THROTTLED = new Set(['attack_launch', 'attack_hit', 'gold', 'error', 'menu_hover']);
const PROCEDURAL = new Set(['tree_cut', 'treads_toggle', 'menu_hover', 'menu_click', 'camp_stack', 'hook_launch', 'dismember']);
const THROTTLE_MS = 50;
const SOUND_ROOT = `${import.meta.env?.BASE_URL ?? '/'}assets/sounds/`;
const CHANNELS = {
  tp_channel: (unit) => unit.tpChannel,
  dismember: (unit) => unit.casting?.kind === 'dismember',
  requiem_cast: (unit) => unit.casting?.slot === 'R' && unit.casting.kind !== 'dismember',
  raze_cast: (unit) => unit.casting && 'QWE'.includes(unit.casting.slot),
};

function browserContext() {
  const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  return Context ? new Context() : null;
}

export function createSoundManager({
  createContext = browserContext,
  fetchSound = (url) => globalThis.fetch(url),
  synthesize = playSynthSound,
  now = () => performance.now(),
  random = Math.random,
} = {}) {
  let context;
  let gain;
  let resuming;
  let enabled = DEFAULT_SETTINGS.soundEnabled;
  let volume = DEFAULT_SETTINGS.masterVolume;
  let generation = 0;
  const files = new Map();
  const lastPlayed = new Map();
  const activeSamples = new Set();
  const activeChannels = new Map();

  function closeChannel(key, channel) {
    if (channel.output) {
      channel.output.gain.value = 0;
      channel.output.disconnect?.();
    }
    activeChannels.delete(key);
  }

  function updateGain() {
    if (gain) gain.gain.setTargetAtTime(enabled ? volume / 100 : 0, context.currentTime, 0.015);
  }

  function unlock() {
    try {
      if (!context) {
        const next = createContext();
        if (!next) return Promise.resolve(false);
        gain = next.createGain();
        const limiter = next.createDynamicsCompressor?.();
        gain.connect(limiter ?? next.destination);
        limiter?.connect(next.destination);
        context = next;
        updateGain();
      }
      if (context.state === 'running') return Promise.resolve(true);
      resuming ??= Promise.resolve(context.resume())
        .then(() => context.state === 'running', () => false)
        .finally(() => { resuming = null; });
      return resuming;
    } catch {
      return Promise.resolve(false);
    }
  }

  async function loadSample(id) {
    try {
      const response = await fetchSound(`${SOUND_ROOT}${id}.mp3`);
      if (!response.ok || response.headers?.get?.('content-type')?.includes('text/html')) return null;
      return await context.decodeAudioData(await response.arrayBuffer());
    } catch {
      return null;
    }
  }

  function reset() {
    generation++;
    lastPlayed.clear();
    for (const source of activeSamples) source.stop();
    activeSamples.clear();
    for (const [key, channel] of activeChannels) closeChannel(key, channel);
  }

  async function play(id, channel) {
    if (!enabled || volume <= 0 || typeof id !== 'string' || !/^[a-z_]+$/.test(id)) return false;
    const epoch = generation;
    if (context?.state !== 'running' && (!resuming || !(await resuming) || epoch !== generation)) return false;
    if (THROTTLED.has(id) && now() - (lastPlayed.get(id) ?? -Infinity) < THROTTLE_MS) return false;

    // While a first request is pending, drop repeats instead of playing them all on decode.
    if (files.get(id)?.pending) return false;
    if (!files.has(id)) {
      const entry = { pending: true, buffer: null };
      files.set(id, entry);
      entry.buffer = PROCEDURAL.has(id) ? null : await loadSample(id);
      entry.pending = false;
    }
    if (epoch !== generation || context.state !== 'running'
      || (channel && activeChannels.get(channel.key) !== channel)) return false;
    const rate = THROTTLED.has(id) ? 0.96 + random() * 0.08 : 1;
    const { buffer } = files.get(id);
    try {
      const output = channel ? context.createGain() : gain;
      if (channel) {
        channel.output = output;
        output.connect(gain);
      }
      if (buffer) {
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.playbackRate.value = rate;
        source.connect(output);
        source.onended = () => {
          activeSamples.delete(source);
          if (channel && activeChannels.get(channel.key) === channel) closeChannel(channel.key, channel);
        };
        source.start();
        activeSamples.add(source);
      } else {
        synthesize(context, output, id, rate);
      }
      if (THROTTLED.has(id)) lastPlayed.set(id, now());
      return true;
    } catch {
      return false;
    }
  }

  return {
    unlock, play, reset,
    setOptions({ soundEnabled, masterVolume }) {
      enabled = soundEnabled;
      volume = masterVolume;
      if (!enabled || volume <= 0) reset();
      updateGain();
    },
    playEvents(events, entities = {}) {
      const active = ({ id, unitId }) => entities[unitId]?.alive && CHANNELS[id]?.(entities[unitId]);
      for (const [key, channel] of activeChannels) if (!active(channel)) closeChannel(key, channel);
      for (const event of events) {
        if (!event.audibleForRadiant) continue;
        if (!event.unitId || !CHANNELS[event.id]) {
          void play(event.id);
        } else if (active(event)) {
          const key = `${event.unitId}:${event.id}`;
          if (!activeChannels.has(key)) {
            const channel = { ...event, key };
            activeChannels.set(key, channel);
            void play(event.id, channel);
          }
        }
      }
    },
  };
}
