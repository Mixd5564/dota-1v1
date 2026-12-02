import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { Scene } from 'three';
import { fogFilter } from '../server/fogFilter.js';
import { GAME_VERSION } from '../src/engine/config.js';
import { isCourierFlying } from '../src/engine/courier.js';
import { laneToWorld } from '../src/engine/map.js';
import { grantXp } from '../src/engine/progression.js';
import { activateStoredRune, pickupRune, RUNES } from '../src/engine/runes.js';
import { advanceTp, startTp, TP_DURATION } from '../src/engine/tp.js';
import { VISUAL_DURATION } from '../src/engine/visualEvents.js';
import { animateActor } from '../src/render3d/animations3d.js';
import { effects, structureDamageStage, VFX_DETAIL } from '../src/render3d/effects3d.js';
import { model } from '../src/render3d/models3d.js';
import { GRAPHICS_PRESETS } from '../src/settings/graphicsPresets.js';
import { CHANGELOG } from '../src/ui/changelogData.js';
import { createLaneMatch } from './laneMatch.js';

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const bytes = (file) => readFileSync(new URL('../' + file, import.meta.url));

function setup(options = {}) {
  const game = createLaneMatch({ botEnabled: false, random: () => .9, ...options });
  game.state.nextWaveAt = Infinity;
  return game;
}

test('level-up lasts 1.35 seconds, follows the hero in both snapshots and respects fog', () => {
  const { state } = setup({ mode: 'multiplayer' });
  const { radiantHero, direHero } = state.entities;
  Object.assign(radiantHero, laneToWorld(-70));
  Object.assign(direHero, laneToWorld(20));
  const time = state.matchTime;
  grantXp(state, direHero, direHero.xpToNext);
  const event = state.itemEffects.at(-1);
  assert.equal(event.id, 'level_up');
  assert.equal(event.unitId, direHero.id);
  assert.equal(event.level, direHero.level);
  assert.equal(event.expiresAt, time + 1.35);
  direHero.x += 8;
  for (const team of ['radiant', 'dire']) {
    const level = fogFilter(state, team).itemEffects.find(({ id }) => id === 'level_up');
    assert.deepEqual([level?.x, level?.y], [direHero.x, direHero.y]);
  }
  Object.assign(direHero, state.couriers.dire.base);
  assert.ok(!fogFilter(state, 'radiant').itemEffects.some(({ id }) => id === 'level_up'));
});

for (const type of Object.keys(RUNES)) {
  test(`rune ${type} has a model and emits its own pickup and activation cue`, () => {
    const { state } = setup();
    const { hero } = state;
    const spot = state.map.runeSpots[0];
    Object.assign(hero, spot);
    const rune = { ...spot, id: 'release440-rune', type };
    state.runes[0] = rune;
    const bottle = { id: 'bottle', charges: 0 };
    hero.inventory[0] = bottle;
    assert.ok(pickupRune(state, hero, rune));
    assert.equal(state.runes[0], null);
    assert.equal(state.itemEffects.at(-1).id, type);
    assert.ok(model(rune, 'rune', false).children[0].children.length);
    if (type === 'water') {
      assert.equal(bottle.charges, 2);
      assert.equal(activateStoredRune(state, hero, bottle), false);
    } else {
      assert.equal(bottle.storedRune, type);
      assert.ok(activateStoredRune(state, hero, bottle));
      assert.ok(hero.modifiers[type].remaining > 0);
      assert.equal(state.itemEffects.at(-1).id, type);
      assert.equal(state.itemEffects.at(-1).unitId, hero.id);
      assert.equal(state.itemEffects.at(-1).activation, true);
    }
  });
}

test('courier displays wings on departure, stows them on landing and emits a successful handoff cue', () => {
  const game = setup();
  const { state } = game;
  const { hero, couriers: { radiant: courier } } = state;
  const mesh = model(courier, 'courier', false);
  const actor = { mesh };
  const started = state.matchTime;
  animateActor(actor, courier, started);
  assert.ok(mesh.userData.rig.wings.every(({ visible }) => !visible));
  hero.gold = 5000;
  assert.ok(game.buyItem(hero.id, 'boots'));
  assert.ok(game.commandCourierDeliver('radiant'));
  assert.ok(isCourierFlying(courier));
  assert.equal(courier.flightStartedAt, started);
  animateActor(actor, courier, started + .4);
  assert.ok(mesh.userData.rig.wings.every(({ visible }) => visible));
  Object.assign(courier, { x: hero.x, y: hero.y });
  game.update(.05);
  assert.ok(state.itemEffects.some(({ id }) => id === 'courier_delivery'));
  courier.status = 'idle_base';
  for (let frame = 1; frame <= 20; frame++) animateActor(actor, courier, started + .4 + frame * .05);
  assert.ok(mesh.userData.rig.wings.every(({ visible }) => !visible));
});

test('damage stages have strict HP boundaries and destruction sends fragments only inside vision', () => {
  const game = setup({ winCondition: 'ancient' });
  const { state } = game;
  const tower = state.entities.direT2;
  for (const [ratio, expected] of [[1, 0], [.5, 0], [.49, 1], [.25, 1], [.24, 2]]) {
    tower.hp = tower.maxHp * ratio;
    assert.equal(structureDamageStage(tower), expected);
  }
  tower.hp = 0;
  game.update(.05);
  assert.equal(structureDamageStage(tower), 3);
  assert.ok(state.itemEffects.some(({ id, radius }) => id === 'structure_destroyed' && radius === tower.radius));
  assert.ok(!fogFilter(state, 'radiant').itemEffects.some(({ id }) => id === 'structure_destroyed'));
  Object.assign(state.hero, { x: tower.x, y: tower.y });
  assert.ok(fogFilter(state, 'radiant').itemEffects.some(({ id }) => id === 'structure_destroyed'));
});

test('TP exposes the visible origin, masks a destination in fog and emits arrival only on completion', () => {
  const game = setup({ mode: 'multiplayer' });
  const { state } = game;
  const { radiantHero, direHero, direFountain } = state.entities;
  Object.assign(radiantHero, laneToWorld(-70));
  Object.assign(direHero, laneToWorld(20));
  assert.ok(startTp(state, direHero, direFountain.x, direFountain.y));
  const enemy = fogFilter(state, 'radiant').entities.find(({ id }) => id === direHero.id);
  assert.deepEqual(enemy?.tpChannel, { destination: null, remaining: TP_DURATION });
  game.issueStopCommand(direHero.id);
  assert.equal(direHero.tpChannel, null);
  advanceTp(state, direHero, TP_DURATION);
  assert.ok(!state.itemEffects.some(({ id }) => id === 'tp_arrive'));
  Object.assign(direHero.tpSlot, { charges: 1, cooldown: 0 });
  direHero.mana = direHero.maxMana;
  assert.ok(startTp(state, direHero, direFountain.x, direFountain.y));
  advanceTp(state, direHero, TP_DURATION);
  const arrival = fogFilter(state, 'dire').itemEffects.find(({ id }) => id === 'tp_arrive');
  assert.deepEqual([arrival?.x, arrival?.y], [direFountain.x, direFountain.y]);
});

test('all graphics presets keep the primary effects and reuse their initialized pool', () => {
  const { state } = setup();
  const scene = new Scene();
  const draw = effects(scene);
  const { low, medium, high } = VFX_DETAIL;
  assert.ok(0 < low.layers && low.layers < medium.layers && medium.layers < high.layers);
  assert.ok(0 < low.ornaments && low.ornaments < medium.ornaments && medium.ornaments < high.ornaments);
  assert.ok(0 < low.soulFraction && low.soulFraction < medium.soulFraction && medium.soulFraction < high.soulFraction);
  const meshCount = scene.children.length;
  for (const preset of ['low', 'medium', 'high']) {
    draw.setGraphics({ preset, ...GRAPHICS_PRESETS[preset] });
    draw.warmup(state);
    assert.equal(scene.children.some((node) => node.isPointLight), preset === 'high');
    assert.ok(scene.children.some((node) => node.visible && node.material?.vertexColors && node.material?.transparent));
    draw.clear();
    assert.equal(scene.children.length, meshCount + Number(preset === 'high'));
  }
  assert.equal(VISUAL_DURATION.level_up, 1.35);
});

test('4.4.0 metadata, protected file SHA-256 and engine isolation', () => {
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.deepEqual([GAME_VERSION, pkg.version, lock.version, lock.packages[''].version, CHANGELOG[0].version],
    Array(5).fill(GAME_VERSION));
  assert.equal(CHANGELOG.find(({ version }) => version === '4.4.0')?.type, 'minor');
  assert.equal(CHANGELOG[0].type, 'minor');
  assert.equal(pkg.author, 'Mixd');
  assert.match(read('index.html'), /<meta name="author" content="Mixd">/);
  assert.doesNotMatch(read('index.html').split('<body>')[1], /Mixd/i);
  const uiFiles = readdirSync(new URL('../src/ui/', import.meta.url), { recursive: true }).filter((file) => file.endsWith('.js'));
  for (const file of uiFiles) assert.doesNotMatch(read('src/ui/' + file), /Mixd/i);
  const digest = new Map(read('tests/release430-protected.sha256').trim().split(/\r?\n/).map((line) => line.split('  ').reverse()));
  const icons = readdirSync(new URL('../public/assets/icons/', import.meta.url)).map((file) => 'public/assets/icons/' + file);
  assert.equal(digest.size, 63);
  assert.deepEqual([...icons, 'src/ui/labels.js'].sort(), [...digest.keys()].sort());
  for (const [file, hash] of digest) assert.equal(createHash('sha256').update(bytes(file)).digest('hex'), hash, file);
  const engineFiles = readdirSync(new URL('../src/engine/', import.meta.url), { recursive: true }).filter((file) => file.endsWith('.js'));
  for (const file of engineFiles) assert.doesNotMatch(read('src/engine/' + file),
    /\b(?:window|document|localStorage|canvas|ctx|AudioContext|Audio|WebSocket|three|ws|https?)\b/, file);
});
