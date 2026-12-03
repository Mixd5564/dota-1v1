const attacks = (count) => Array.from({ length: count }, (_, i) => `attack0${i + 1}`);
const dismember = (part) => [1, 2, 3].map((i) => `dismember_${part}${i}`);
const track = (group, names, gain) => ({
  paths: (Array.isArray(names) ? names : [names]).map((name) => `${group}/${name}.wav`),
  gain,
});
const sf = (names, gain) => track('shadow_fiend', names, gain);
const pudge = (names, gain) => track('pudge', names, gain);
const item = (name, gain) => track('items', name, gain);
const ui = (name, gain) => track('ui', name, gain);

export const SAMPLE_CUES = Object.freeze({
  'attack_launch:shadow_fiend': sf(attacks(2), .58),
  'attack_launch:pudge': pudge(attacks(3), .61),
  raze_hit: sf('shadowraze', .62),
  feast: sf('frenzy', .61),
  requiem_cast: sf('requiem_cast', .49),
  requiem_release: sf('requiem_of_souls', .62),
  hook_launch: pudge('hook_throw', .7),
  hook_hit: pudge('hook_impact', .72),
  hook_return: pudge('hook_retract_stop', .5),
  rot: pudge('rot', .32),
  dismember_swing: pudge(dismember('swing'), .58),
  dismember_tick: pudge(dismember('blood'), .55),
  pudge_death: pudge('death', .65),
  blink: item('blink_out', .64),
  bottle: item('bottle_pour', .65),
  'rune_pickup:bottle': item('bottle_corked', .65),
  stick_use: item('magic_stick_activate', .64),
  cyclone: item('dota_item_cyclone', .62),
  'tree_cut:tango': item('tango', .68),
  'consume:salve': item('healing_salve', .65),
  'consume:clarity': item('clarity_potion', .64),
  ward_place: item('ward_activate', .68),
  tp_channel: item('portal_loop', .33),
  tp_start: item('portal_disappear', .53),
  tp_complete: item('portal_appear', .58),
  buy: ui('buy', .6),
  quickbuy_confirm: ui('quickbuy_confirm', .63),
  quickbuy_available: ui('quickbuy_available', .58),
  gold: ui('coins', .52),
  kill: ui('coins_big', .61),
  level_up: ui('levelup', .69),
  ability_level: ui('abilitylevel', .64),
});

export const SAMPLE_PATHS = Object.freeze([...new Set(Object.values(SAMPLE_CUES).flatMap(({ paths }) => paths))].sort());
