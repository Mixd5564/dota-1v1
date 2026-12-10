import { DEFAULT_SETTINGS } from '../settings/settingsStore.js';
import { SAMPLE_CUES, SAMPLE_GAINS, SAMPLE_PATHS } from './samples.js';
import { playSynthSound, SYNTH_GAINS } from './synth.js';

const THROTTLED = new Set(['attack_launch', 'attack_hit', 'gold', 'error', 'menu_hover']);
const SOUND_ROOT = `${import.meta.env?.BASE_URL ?? '/'}assets/sounds/`;
const MAX_VOICES = 24;
const CHANNEL_FADE = .045;
const HOOK_CUES = new Set(['hook_launch', 'hook_hit', 'hook_return']);
const MUSIC_CUES = new Set(['victory', 'defeat']);
const LOOPS = ['rot', 'tp_channel'];
const CHANNELS = {
  rot: ({ modifiers }) => modifiers?.rot && !modifiers.rot.audioSuppressed
    && !modifiers.fear && !modifiers.cyclone && !modifiers.stun && !modifiers.hookPull && !modifiers.dismembered,
  tp_channel: (unit) => unit.tpChannel,
  requiem_cast: (unit) => unit.casting?.slot === 'R' && unit.casting.kind !== 'dismember',
  raze_cast: (unit) => unit.casting && ['Q', 'W', 'E'].includes(unit.casting.slot),
  clarity: (unit) => unit.modifiers?.clarity,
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

export function volumeToGain(percent) {
  return (Math.min(100, Math.max(0, percent)) / 100) ** 2;
}

export function createSoundManager({
  createContext = browserContext,
  fetchSound = (url) => globalThis.fetch(url),
  synthesize = playSynthSound,
  now = () => performance.now(),
  random = Math.random,
  maxVoices = MAX_VOICES,
} = {}) {
  let context, master, music, sfx, resuming;
  let background = false, audioLifecycle = Promise.resolve();
  let enabled = DEFAULT_SETTINGS.soundEnabled;
  let volume = DEFAULT_SETTINGS.masterVolume;
  let musicVolume = DEFAULT_SETTINGS.musicVolume;
  let sfxVolume = DEFAULT_SETTINGS.sfxVolume;
  let generation = 0;
  let preloadHeroes;
  const samples = new Map(), lastPlayed = new Map(), variants = new Map();
  const voices = new Set(), channels = new Map();

  function updateGain() {
    if (!master) return;
    const time = context.currentTime;
    master.gain.setTargetAtTime(enabled ? volumeToGain(volume) : 0, time, .015);
    music.gain.setTargetAtTime(musicVolume / 100, time, .015);
    sfx.gain.setTargetAtTime(sfxVolume / 100, time, .015);
  }

  function unlock() {
    if (background) return Promise.resolve(false);
    try {
      if (!context) {
        const next = createContext();
        if (!next) return Promise.resolve(false);
        master = next.createGain();
        music = next.createGain();
        sfx = next.createGain();
        music.connect(master);
        sfx.connect(master);
        const compressor = next.createDynamicsCompressor?.();
        if (compressor?.threshold) {
          compressor.threshold.value = -12;
          compressor.knee.value = 16;
          compressor.ratio.value = 5;
          compressor.attack.value = .003;
          compressor.release.value = .15;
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
      entry.ready = (async () => {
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
    if (!context) return Promise.resolve();
    return Promise.all(SAMPLE_PATHS.filter((path) => {
      const group = path.split('/')[0];
      return group === 'items' || group === 'ui' || heroIds.includes(group);
    }).map((path) => {
      load(path);
      return samples.get(path).ready;
    }));
  }

  function release(voice, stop = false, fade = false) {
    if (!voices.has(voice)) return;
    const level = voice.output.gain;
    if (stop && fade && voice.fade && voice.stop && level.linearRampToValueAtTime) {
      if (voice.fading) return;
      voice.fading = true;
      const time = context.currentTime;
      if (level.cancelAndHoldAtTime) level.cancelAndHoldAtTime(time);
      else {
        level.cancelScheduledValues(time);
        level.setValueAtTime(level.value, time);
      }
      level.linearRampToValueAtTime(0, time + CHANNEL_FADE);
      voice.stop(time + CHANNEL_FADE);
      return;
    }
    voices.delete(voice);
    if (stop) {
      level.cancelScheduledValues?.(context.currentTime);
      level.value = 0;
      voice.stop?.();
    }
    voice.output.disconnect?.();
  }

  function reset() {
    generation++;
    lastPlayed.clear();
    variants.clear();
    channels.clear();
    for (const voice of voices) release(voice, true, voice.channel?.hookId !== undefined && !background);
  }

  function setBackground(hidden) {
    background = hidden;
    if (hidden) reset();
    audioLifecycle = audioLifecycle.then(async () => {
      if (!context) return;
      if (background) {
        await resuming;
        if (background) await context.suspend();
      } else await unlock();
    }).catch(() => {});
    return audioLifecycle;
  }

  async function play(id, { variant, unitId, channel, loop = false, synth = true } = {}) {
    if (background || !enabled || volume <= 0 || typeof id !== 'string' || !/^[a-z_]+$/.test(id)) return false;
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
    let buffer, path;
    if (cue) {
      const index = variants.get(voiceKey) ?? 0;
      path = cue.paths[index];
      buffer = load(path);
      if (cue.paths.length > 1) variants.set(voiceKey, (index + 1) % cue.paths.length);
    }
    if (!buffer && !synth) return false;
    if (voices.size >= maxVoices) {
      let oldest;
      for (const candidate of voices) {
        if (candidate.channel || candidate.music) continue;
        oldest = candidate;
        break;
      }
      if (!oldest) return false;
      release(oldest, true);
    }
    const rate = repeated ? .96 + random() * .08 : 1;
    let voice;
    try {
      const output = context.createGain();
      voice = { output, channel, music: MUSIC_CUES.has(id), fade: loop || HOOK_CUES.has(id) || id === 'requiem_cast' || channel?.id === 'clarity' };
      output.connect(voice.music ? music : sfx);
      voices.add(voice);
      const synthId = Object.hasOwn(SYNTH_ALIASES, id) ? SYNTH_ALIASES[id] : id;
      const gainKey = loop ? (id === 'rot' ? 'rot_loop' : 'tp_loop') : synthId;
      const gain = buffer ? SAMPLE_GAINS[path] : Object.hasOwn(SYNTH_GAINS, gainKey) ? SYNTH_GAINS[gainKey] : 1;
      output.gain.value = gain;
      if (voice.fade && output.gain.linearRampToValueAtTime) {
        output.gain.setValueAtTime(0, context.currentTime);
        output.gain.linearRampToValueAtTime(gain, context.currentTime + CHANNEL_FADE);
      }
      if (buffer) {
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
        voice.stop = (when) => source.stop(when);
      } else {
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
    unlock, play, preload, reset, setBackground,
    setOptions({ soundEnabled = enabled, masterVolume = volume, musicVolume: nextMusic = musicVolume, sfxVolume: nextSfx = sfxVolume }) {
      enabled = soundEnabled;
      volume = masterVolume;
      musicVolume = nextMusic;
      sfxVolume = nextSfx;
      if (!enabled || volume <= 0) reset();
      updateGain();
    },
    playEvents(events, entities = {}, isVisible = () => true, active = true, hooks = []) {
      const liveHooks = new Map(hooks.filter(({ casterId }) => entities[casterId]?.alive !== false).map((hook) => [hook.id, hook]));
      const visibleEntity = (unitId) => entities[unitId]?.alive && isVisible(entities[unitId]);
      for (const [key, channel] of channels) {
        const live = channel.hookId !== undefined ? liveHooks.has(channel.hookId)
          : visibleEntity(channel.unitId) && CHANNELS[channel.id](entities[channel.unitId], visibleEntity, channel.targetId)
            && (channel.id !== 'dismember_finish' || [...voices].some((voice) => voice.channel === channel));
        if (active && live) continue;
        channels.delete(key);
        for (const voice of voices) if (voice.channel === channel) release(voice, true, true);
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
      for (const { id, team, unitId, variant, audibleForRadiant, finished, targetId } of events) {
        if (!audibleForRadiant || id === 'tp_channel') continue;
        if (HOOK_CUES.has(id)) {
          // The retract sample has a chain tail after impact. Returning ends the flight channel.
          if (!active || id === 'hook_return') continue;
          const hook = hooks.findLast((entry) => entry.team === team && liveHooks.has(entry.id));
          if (!hook) continue;
          const key = `hook:${hook.id}`;
          const channel = channels.get(key) ?? { key, hookId: hook.id };
          channels.set(key, channel);
          if (id === 'hook_hit') for (const voice of voices) if (voice.channel === channel) release(voice, true, true);
          void play(id, { channel, unitId: hook.casterId });
          continue;
        }
        const tick = id === 'dismember_tick';
        if (id === 'dismember') continue;
        const clarity = id === 'consume' && variant === 'clarity';
        const channelId = clarity ? 'clarity' : tick ? (finished ? 'dismember_finish' : 'dismember')
          : id === 'tp_start' ? 'tp_channel' : id;
        if (!Object.hasOwn(CHANNELS, channelId)) {
          void play(id, { variant, unitId });
        } else if (active && visibleEntity(unitId) && CHANNELS[channelId](entities[unitId], visibleEntity, targetId)) {
          const key = `${unitId}:${channelId}`;
          if (id !== 'tp_start' && !tick && !clarity && channels.has(key)) continue;
          const channel = startChannel(unitId, channelId, targetId);
          if (clarity) for (const voice of voices) if (voice.channel === channel) release(voice, true, true);
          if (tick) void play('dismember_swing', { channel, unitId, synth: false });
          void play(id, { channel, unitId, variant });
        }
      }
    },
  };
}
