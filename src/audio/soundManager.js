import { DEFAULT_SETTINGS } from '../settings/settingsStore.js';
import { SAMPLE_CUES, SAMPLE_PATHS } from './samples.js';
import { playSynthSound } from './synth.js';

const THROTTLED = new Set(['attack_launch', 'attack_hit', 'gold', 'error', 'menu_hover']);
const SOUND_ROOT = `${import.meta.env?.BASE_URL ?? '/'}assets/sounds/`;
const MAX_VOICES = 24;
const LOOPS = ['rot', 'tp_channel'];
const CHANNELS = {
  rot: ({ modifiers }) => modifiers?.rot && !modifiers.rot.audioSuppressed
    && !modifiers.fear && !modifiers.cyclone && !modifiers.stun && !modifiers.hookPull && !modifiers.dismembered,
  tp_channel: (unit) => unit.tpChannel,
  requiem_cast: (unit) => unit.casting?.slot === 'R' && unit.casting.kind !== 'dismember',
  raze_cast: (unit) => unit.casting && ['Q', 'W', 'E'].includes(unit.casting.slot),
  dismember: (unit, visibleEntity) => unit.casting?.kind === 'dismember' && visibleEntity(unit.casting.targetId),
  dismember_finish: (_, visibleEntity, targetId) => visibleEntity(targetId),
};
const SAMPLE_ALIASES = { sell: 'gold', tower_destroyed: 'kill' };
const SYNTH_ALIASES = {
  tower_destroyed: 'kill',
  dismember_swing: 'dismember', dismember_tick: 'dismember',
  cyclone: 'raze_cast', hook_hit: 'attack_hit', hook_return: 'hook_launch',
  quickbuy_available: 'buy', quickbuy_confirm: 'buy', ability_level: 'level_up',
  pudge_death: 'kill',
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
  let context, master, resuming;
  let enabled = DEFAULT_SETTINGS.soundEnabled;
  let volume = DEFAULT_SETTINGS.masterVolume;
  let generation = 0;
  let preloadHeroes;
  const samples = new Map(), lastPlayed = new Map(), variants = new Map();
  const voices = new Set(), channels = new Map();

  function updateGain() {
    master?.gain.setTargetAtTime(enabled ? volume / 100 : 0, context.currentTime, .015);
  }

  function unlock() {
    try {
      if (!context) {
        const next = createContext();
        if (!next) return Promise.resolve(false);
        master = next.createGain();
        const compressor = next.createDynamicsCompressor?.();
        if (compressor?.threshold) {
          compressor.threshold.value = -15;
          compressor.knee.value = 20;
          compressor.ratio.value = 3;
          compressor.attack.value = .008;
          compressor.release.value = .18;
        }
        master.connect(compressor ?? next.destination);
        compressor?.connect(next.destination);
        context = next;
        updateGain();
        if (preloadHeroes) preload(preloadHeroes);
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

  function load(path) {
    if (!samples.has(path)) {
      const entry = { buffer: null };
      samples.set(path, entry);
      void (async () => {
        try {
          const response = await fetchSound(SOUND_ROOT + path);
          if (response.ok && !response.headers?.get?.('content-type')?.includes('text/html')) {
            entry.buffer = await context.decodeAudioData(await response.arrayBuffer());
          }
        } catch {
          // A failed load stays cached and the cue uses synthesis.
        }
      })();
    }
    return samples.get(path).buffer;
  }

  function preload(heroIds) {
    preloadHeroes = heroIds;
    if (!context) return;
    for (const path of SAMPLE_PATHS) {
      const group = path.split('/')[0];
      if (group === 'items' || group === 'ui' || heroIds.includes(group)) load(path);
    }
  }

  function release(voice, stop = false) {
    if (!voices.delete(voice)) return;
    if (stop) {
      voice.output.gain.value = 0;
      voice.stop?.();
    }
    voice.output.disconnect?.();
  }

  function reset() {
    generation++;
    lastPlayed.clear();
    variants.clear();
    channels.clear();
    for (const voice of voices) release(voice, true);
  }

  async function play(id, { variant, unitId, channel, loop = false, synth = true } = {}) {
    if (!enabled || volume <= 0 || typeof id !== 'string' || !/^[a-z_]+$/.test(id)) return false;
    const epoch = generation;
    if (context?.state !== 'running' && (!resuming || !(await resuming) || epoch !== generation)) return false;
    if (channel && channels.get(channel.key) !== channel) return false;
    const repeated = THROTTLED.has(id);
    const key = variant ? `${id}:${variant}` : id;
    const voiceKey = unitId ? `${unitId}:${key}` : key;
    const throttleKey = channel?.key ?? voiceKey;
    if (repeated && now() - (lastPlayed.get(throttleKey) ?? -Infinity) < 50) return false;

    const sampleKey = Object.hasOwn(SAMPLE_ALIASES, id) ? SAMPLE_ALIASES[id] : key;
    const cue = Object.hasOwn(SAMPLE_CUES, sampleKey) ? SAMPLE_CUES[sampleKey] : null;
    let buffer;
    if (cue) {
      const index = variants.get(voiceKey) ?? 0;
      buffer = load(cue.paths[index]);
      if (cue.paths.length > 1) variants.set(voiceKey, (index + 1) % cue.paths.length);
    }
    if (!buffer && !synth) return false;
    if (voices.size >= MAX_VOICES) {
      const oldest = [...voices].find((voice) => !voice.channel);
      if (!oldest) return false;
      release(oldest, true);
    }
    const rate = repeated ? .96 + random() * .08 : 1;
    let voice;
    try {
      const output = context.createGain();
      voice = { output, channel };
      output.connect(master);
      voices.add(voice);
      if (buffer) {
        output.gain.value = loop ? 0 : cue.gain;
        if (loop) output.gain.setTargetAtTime(cue.gain, context.currentTime, .035);
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.loop = loop;
        source.playbackRate.value = rate;
        source.connect(output);
        source.onended = () => {
          source.disconnect?.();
          release(voice);
        };
        source.start();
        voice.stop = () => source.stop();
      } else {
        const synthId = Object.hasOwn(SYNTH_ALIASES, id) ? SYNTH_ALIASES[id] : id;
        voice.stop = synthesize(context, output, synthId, rate,
          () => release(voice), loop);
        // A synth cue with no layers has nothing to retain.
        if (typeof voice.stop !== 'function') release(voice);
      }
      if (repeated) lastPlayed.set(throttleKey, now());
      return true;
    } catch {
      if (voice) release(voice, true);
      return false;
    }
  }

  function startChannel(unitId, id, targetId) {
    const key = `${unitId}:${id}`;
    let channel = channels.get(key);
    if (!channel) {
      channel = { key, unitId, id, targetId };
      channels.set(key, channel);
    }
    return channel;
  }

  return {
    unlock, play, preload, reset,
    setOptions({ soundEnabled, masterVolume }) {
      enabled = soundEnabled;
      volume = masterVolume;
      if (!enabled || volume <= 0) reset();
      updateGain();
    },
    playEvents(events, entities = {}, isVisible = () => true, active = true) {
      const visibleEntity = (unitId) => entities[unitId]?.alive && isVisible(entities[unitId]);
      for (const [key, channel] of channels) {
        if (active && visibleEntity(channel.unitId) && CHANNELS[channel.id](entities[channel.unitId], visibleEntity, channel.targetId)
          && (channel.id !== 'dismember_finish' || [...voices].some((voice) => voice.channel === channel))) continue;
        channels.delete(key);
        for (const voice of voices) if (voice.channel === channel) release(voice, true);
      }
      if (active && enabled && volume > 0 && (context?.state === 'running' || resuming)) {
        for (const unitId of ['radiantHero', 'direHero']) {
          if (!entities[unitId]?.alive) continue;
          for (const id of LOOPS) {
            if (channels.has(`${unitId}:${id}`) || !CHANNELS[id](entities[unitId]) || !visibleEntity(unitId)) continue;
            const channel = startChannel(unitId, id);
            void play(id, { channel, loop: true });
          }
        }
      }
      for (const { id, unitId, variant, audibleForRadiant, finished, targetId } of events) {
        if (!audibleForRadiant || id === 'tp_channel') continue;
        const tick = id === 'dismember_tick';
        if (id === 'dismember') continue;
        const channelId = tick ? (finished ? 'dismember_finish' : 'dismember') : id === 'tp_start' ? 'tp_channel' : id;
        if (!Object.hasOwn(CHANNELS, channelId)) {
          void play(id, { variant, unitId });
        } else if (active && visibleEntity(unitId) && CHANNELS[channelId](entities[unitId], visibleEntity, targetId)) {
          const key = `${unitId}:${channelId}`;
          if (id !== 'tp_start' && !tick && channels.has(key)) continue;
          const channel = startChannel(unitId, channelId, targetId);
          if (tick) void play('dismember_swing', { channel, unitId, synth: false });
          void play(id, { channel, unitId });
        }
      }
    },
  };
}
