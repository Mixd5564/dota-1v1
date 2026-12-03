import { COURIER_DELIVER_SOUND, TP_CHANNEL_SOUND, TP_COMPLETE_SOUND } from '../engine/soundEvents.js';

const SILENT = 0.0001;
const noiseBuffers = new WeakMap();

function envelope(gain, start, duration, volume, attack) {
  gain.setValueAtTime(SILENT, start);
  gain.exponentialRampToValueAtTime(volume, start + Math.min(attack, duration * 0.7));
  gain.exponentialRampToValueAtTime(SILENT, start + duration);
}

function tone(context, output, time, rate, [from, to, offset, duration, volume, type = 'sine', attack = 0.012]) {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  const start = time + offset;
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(from * rate, start);
  if (from !== to) oscillator.frequency.exponentialRampToValueAtTime(to * rate, start + duration);
  envelope(gain.gain, start, duration, volume, attack);
  oscillator.connect(gain);
  gain.connect(output);
  oscillator.start(start);
  oscillator.stop(start + duration);
  return [oscillator, gain];
}

function noise(context, output, time, rate, [from, to, offset, duration, volume, type = 'lowpass']) {
  let buffer = noiseBuffers.get(context);
  if (!buffer) {
    buffer = context.createBuffer(1, Math.ceil(context.sampleRate), context.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    noiseBuffers.set(context, buffer);
  }
  const start = time + offset;
  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const gain = context.createGain();
  source.buffer = buffer;
  filter.type = type;
  filter.Q.value = type === 'bandpass' ? 1.3 : 0.7;
  filter.frequency.setValueAtTime(from * rate, start);
  filter.frequency.exponentialRampToValueAtTime(to * rate, start + duration);
  envelope(gain.gain, start, duration, volume, 0.018);
  source.connect(filter);
  filter.connect(gain);
  gain.connect(output);
  source.start(start);
  source.stop(start + duration);
  return [source, filter, gain];
}

// Each voice specifies its frequency sweep, delay, duration, peak gain and optional waveform.
const SOUNDS = {
  glyph: { tones: [[392, 365, 0, 0.45, 0.24, 'triangle'], [1310, 1180, 0.025, 0.36, 0.16],
    [1920, 1480, 0.07, 0.31, 0.12]], noise: [[2310, 630, 0, 0.17, 0.18, 'bandpass']] },
  attack_launch: { tones: [[430, 235, 0, 0.13, 0.14, 'triangle']], noise: [[1380, 550, 0, 0.11, 0.09, 'bandpass']] },
  attack_hit: { tones: [[145, 73, 0, 0.17, 0.23]], noise: [[970, 300, 0, 0.13, 0.12]] },
  miss: { noise: [[2300, 450, 0, 0.23, 0.22, 'bandpass']] },
  gold: { tones: [[880, 880, 0, 0.21, 0.18], [1760, 1760, 0, 0.12, 0.05], [1175, 1175, 0.07, 0.25, 0.16], [2350, 2350, 0.07, 0.14, 0.04]] },
  menu_hover: { tones: [[510, 640, 0, 0.065, 0.045]] },
  menu_click: { tones: [[740, 410, 0, 0.082, 0.14, 'sine', 0.003], [1200, 880, 0, 0.042, 0.037]] },
  camp_stack: { tones: [[784, 784, 0, 0.24, 0.16], [1882, 1882, 0, 0.12, 0.045],
    [987.77, 987.77, .075, .27, .16], [2384, 2384, .075, .12, .04],
    [1318.51, 1318.51, .15, .37, .18], [3159, 3159, .15, .18, .04]] },
  deny: { tones: [[335, 120, 0.018, 0.15, 0.17, 'triangle']], noise: [[1250, 440, 0, 0.04, 0.15]] },
  raze_cast: { tones: [[63, 138, 0, 0.34, 0.25, 'triangle', 0.19], [97, 111, 0.08, 0.23, 0.1, 'sine', 0.12]] },
  hook_launch: { tones: [[455, 132, 0, .20, .22, 'triangle', .025], [750, 268, .035, .23, .11, 'square', .018]] },
  dismember: { tones: [[82, 45, 0, .34, .18, 'triangle', .025], [72, 39, .16, .34, .12, 'sawtooth', .035]] },
  feast: { tones: [[45, 122, 0, .22, .29, 'triangle'], [164, 55, .07, .36, .24, 'sine']],
    noise: [[720, 1550, 0, .29, .13, 'bandpass']] },
  raze_hit: { tones: [[94, 41, 0, 0.43, 0.42]], noise: [[2700, 260, 0, 0.33, 0.26]] },
  requiem_cast: { tones: [[42, 70, 0, 0.82, 0.25, 'triangle', 0.52], [61, 77, 0.15, 0.62, 0.19, 'sine', 0.38],
    [115, 145, 0.34, 0.41, 0.11, 'triangle', 0.25]] },
  requiem_release: { tones: [[115, 40, 0, 0.68, 0.43], [48, 85, 0.035, 0.62, 0.18, 'triangle', 0.11]], noise: [[3100, 230, 0, 0.68, 0.32, 'bandpass']] },
  level_up: { tones: [[349, 349, 0, 0.48, 0.13, 'triangle'], [440, 440, 0.045, 0.44, 0.13], [523, 523, 0.09, 0.48, 0.14], [698, 698, 0.14, 0.39, 0.09]] },
  buy: { tones: [[740, 740, 0, 0.12, 0.12, 'triangle'], [988, 988, 0.045, 0.16, 0.1]] },
  sell: { tones: [[580, 310, 0, 0.11, 0.13, 'triangle']], noise: [[1000, 480, 0, 0.06, 0.08]] },
  bottle: { tones: [[240, 420, 0, 0.14, 0.13], [330, 670, 0.07, 0.15, 0.14], [450, 550, 0.16, 0.2, 0.11]] },
  consume: { tones: [[392, 392, 0, 0.23, 0.14, 'triangle'], [588, 588, 0.05, 0.28, 0.13], [784, 784, 0.12, 0.21, 0.08]] },
  tree_cut: { tones: [[258, 107, 0, 0.095, 0.12, 'triangle']],
    noise: [[2650, 730, 0, 0.12, 0.29, 'bandpass'], [1600, 380, 0.055, 0.13, 0.13, 'bandpass']] },
  ward_place: { tones: [[161, 90, 0, 0.15, 0.17], [1030, 1030, 0.045, 0.28, 0.15], [1545, 1545, 0.07, 0.22, 0.06]] },
  rune_pickup: { tones: [[523, 523, 0, 0.21, 0.13, 'triangle'], [659, 659, 0.06, 0.23, 0.13], [784, 784, 0.12, 0.25, 0.14], [1047, 1047, 0.18, 0.27, 0.12]] },
  kill: { tones: [[106, 49, 0, 0.42, 0.34, 'triangle'], [166, 106, 0.06, 0.32, 0.14]], noise: [[1900, 340, 0, 0.2, 0.13]] },
  victory: { tones: [[392, 392, 0, 0.29, 0.17, 'triangle'], [494, 494, 0.09, 0.31, 0.17, 'triangle'], [587, 587, 0.18, 0.38, 0.18],
    [784, 784, 0.28, 0.65, 0.2, 'triangle'], [494, 494, 0.28, 0.65, 0.12], [294, 294, 0.28, 0.65, 0.14]] },
  defeat: { tones: [[294, 261, 0, 0.52, 0.15, 'triangle', 0.05], [207, 196, 0.09, 0.62, 0.14, 'sine', 0.09], [156, 156, 0.18, 0.61, 0.15], [117, 117, 0.18, 0.65, 0.18]] },
  error: { tones: [[160, 118, 0, 0.095, 0.1], [137, 96, 0.095, 0.11, 0.09]] },
  replenish_mana: { tones: [[310, 540, 0, 0.3, 0.14, 'triangle'], [660, 880, 0.08, 0.3, 0.1], [990, 1320, 0.15, 0.22, 0.06]] },
  stick_use: { tones: [[350, 520, 0, 0.2, 0.17, 'triangle'], [620, 790, 0.05, 0.25, 0.13], [920, 1050, 0.1, 0.16, 0.07]] },
  treads_toggle: { tones: [[340, 255, 0, 0.055, 0.045, 'triangle']], noise: [[1350, 580, 0, 0.04, 0.045]] },
  raindrop_block: { tones: [[720, 980, 0, 0.15, 0.14], [1510, 1200, 0.025, 0.22, 0.08]], noise: [[1980, 690, 0, 0.21, 0.18, 'bandpass']] },
  blink: { tones: [[680, 145, 0, 0.18, 0.21, 'triangle'], [168, 385, 0.08, 0.18, 0.14]], noise: [[820, 3100, 0, 0.24, 0.24, 'bandpass']] },
  [TP_CHANNEL_SOUND]: { tones: [[104, 144, 0, 0.65, 0.12, 'sine', 0.18], [116, 168, 0.45, 0.66, 0.1],
    [132, 198, 0.9, 0.54, 0.1], [148, 220, 1.33, 0.45, 0.09]] },
  tp_start: { tones: [[440, 150, 0, .35, .14, 'triangle']] },
  flesh_heap: { tones: [[100, 57, 0, .24, .17, 'triangle']] },
  [TP_COMPLETE_SOUND]: { tones: [[480, 960, 0, 0.29, 0.2, 'triangle'], [720, 1440, 0, 0.4, 0.13]],
    noise: [[3200, 810, 0.01, 0.24, 0.14, 'bandpass']] },
  [COURIER_DELIVER_SOUND]: { tones: [[590, 740, 0, 0.11, 0.12], [880, 1120, 0.075, 0.15, 0.14, 'triangle']] },
};

// Cue gains measured with OfflineAudioContext at 48 kHz.
export const SYNTH_GAINS = Object.freeze({
  glyph: 1.0902,
  attack_launch: 2.019,
  attack_hit: 1.074,
  miss: 3.0956,
  gold: 0.6915,
  menu_hover: 1.4058,
  menu_click: 0.9176,
  camp_stack: 0.9304,
  deny: 1.8152,
  raze_cast: 0.5594,
  hook_launch: 1.8727,
  dismember: 2.0878,
  feast: 1.474,
  raze_hit: 0.8662,
  requiem_cast: 0.5485,
  requiem_release: 0.789,
  level_up: 0.9753,
  buy: 1.1849,
  sell: 1.2252,
  bottle: 1.8002,
  consume: 1.5749,
  tree_cut: 1.8846,
  ward_place: 1.345,
  rune_pickup: 1.1431,
  kill: 0.9516,
  victory: 0.8499,
  defeat: 0.9748,
  error: 1.4965,
  replenish_mana: 1.8258,
  stick_use: 1.4785,
  treads_toggle: 1.7146,
  raindrop_block: 1.3519,
  blink: 1.385,
  tp_channel: 1.4583,
  tp_start: 2.0496,
  flesh_heap: 2.4373,
  tp_complete: 1.019,
  courier_deliver: 1.1544,
  rot_loop: 1.1372,
  tp_loop: 0.9296,
});

export function playSynthSound(context, output, id, rate = 1, ended = () => {}, loop = false) {
  const { tones = [], noise: layers = [] } = Object.hasOwn(SOUNDS, id) ? SOUNDS[id] : {};
  const time = context.currentTime + 0.004;
  const nodes = [];
  if (loop) {
    const oscillator = context.createOscillator(), gain = context.createGain();
    oscillator.type = id === 'rot' ? 'triangle' : 'sine';
    oscillator.frequency.value = id === 'rot' ? 43 : 126;
    gain.gain.value = SILENT;
    gain.gain.setTargetAtTime(.055, time, .05);
    oscillator.connect(gain);
    gain.connect(output);
    oscillator.start(time);
    nodes.push([oscillator, gain]);
  } else {
    for (const voice of tones) nodes.push(tone(context, output, time, rate, voice));
    for (const layer of layers) nodes.push(noise(context, output, time, rate, layer));
  }
  if (!nodes.length) return;
  const playing = new Set(nodes.map(([source]) => source));
  for (const chain of nodes) {
    const [source] = chain;
    source.onended = () => {
      for (const node of chain) node.disconnect();
      playing.delete(source);
      if (!playing.size) ended();
    };
  }
  return (when) => { for (const source of playing) source.stop(when); };
}
