// Linear gains from active PCM RMS and peak headroom, measured per WAV.
export const SAMPLE_GAINS = Object.freeze({
  'items/blink_out.wav': 0.3146,
  'items/bottle_corked.wav': 0.1478,
  'items/bottle_pour.wav': 0.7906,
  'items/clarity_potion.wav': 0.2628,
  'items/dota_item_cyclone.wav': 0.2229,
  'items/healing_salve.wav': 0.3166,
  'items/magic_stick_activate.wav': 0.3166,
  'items/portal_appear.wav': 0.2581,
  'items/portal_disappear.wav': 0.2744,
  'items/portal_loop.wav': 0.1951,
  'items/tango.wav': 0.3162,
  'items/ward_activate.wav': 0.3166,
  'pudge/attack01.wav': 0.147,
  'pudge/attack02.wav': 0.1406,
  'pudge/attack03.wav': 0.1268,
  'pudge/death.wav': 0.3981,
  'pudge/dismember_blood1.wav': 0.3548,
  'pudge/dismember_blood2.wav': 0.3548,
  'pudge/dismember_blood3.wav': 0.3548,
  'pudge/dismember_swing1.wav': 0.1668,
  'pudge/dismember_swing2.wav': 0.1705,
  'pudge/dismember_swing3.wav': 0.1495,
  'pudge/hook_impact.wav': 0.3986,
  'pudge/hook_retract_stop.wav': 0.6189,
  'pudge/hook_throw.wav': 0.3986,
  'pudge/rot.wav': 0.1998,
  'shadow_fiend/attack01.wav': 0.2642,
  'shadow_fiend/attack02.wav': 0.3226,
  'shadow_fiend/frenzy.wav': 0.3981,
  'shadow_fiend/requiem_cast.wav': 0.2034,
  'shadow_fiend/requiem_of_souls.wav': 0.3191,
  'shadow_fiend/shadowraze.wav': 0.3248,
  'ui/abilitylevel.wav': 0.2431,
  'ui/buy.wav': 0.3006,
  'ui/coins.wav': 0.5966,
  'ui/coins_big.wav': 0.2759,
  'ui/levelup.wav': 0.2618,
  'ui/quickbuy_available.wav': 0.2539,
  'ui/quickbuy_confirm.wav': 0.1652,
});

const attacks = (count) => Array.from({ length: count }, (_, i) => `attack0${i + 1}`);
const dismember = (part) => [1, 2, 3].map((i) => `dismember_${part}${i}`);
const track = (group, names) => ({
  paths: (Array.isArray(names) ? names : [names]).map((name) => `${group}/${name}.wav`),
});
const sf = (names) => track('shadow_fiend', names);
const pudge = (names) => track('pudge', names);
const item = (name) => track('items', name);
const ui = (name) => track('ui', name);

export const SAMPLE_CUES = Object.freeze({
  'attack_launch:shadow_fiend': sf(attacks(2)),
  'attack_launch:pudge': pudge(attacks(3)),
  raze_hit: sf('shadowraze'),
  feast: sf('frenzy'),
  requiem_cast: sf('requiem_cast'),
  requiem_release: sf('requiem_of_souls'),
  hook_launch: pudge('hook_throw'),
  hook_hit: pudge('hook_impact'),
  hook_return: pudge('hook_retract_stop'),
  rot: pudge('rot'),
  dismember_swing: pudge(dismember('swing')),
  dismember_tick: pudge(dismember('blood')),
  pudge_death: pudge('death'),
  blink: item('blink_out'),
  bottle: item('bottle_pour'),
  'rune_pickup:bottle': item('bottle_corked'),
  stick_use: item('magic_stick_activate'),
  cyclone: item('dota_item_cyclone'),
  'tree_cut:tango': item('tango'),
  'consume:salve': item('healing_salve'),
  'consume:clarity': item('clarity_potion'),
  ward_place: item('ward_activate'),
  tp_channel: item('portal_loop'),
  tp_start: item('portal_disappear'),
  tp_complete: item('portal_appear'),
  buy: ui('buy'),
  quickbuy_confirm: ui('quickbuy_confirm'),
  quickbuy_available: ui('quickbuy_available'),
  gold: ui('coins'),
  kill: ui('coins_big'),
  level_up: ui('levelup'),
  ability_level: ui('abilitylevel'),
});

export const SAMPLE_PATHS = Object.freeze([...new Set(Object.values(SAMPLE_CUES).flatMap(({ paths }) => paths))].sort());
