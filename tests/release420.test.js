import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { applyCommand } from '../server/commands.js';
import { fogFilter } from '../server/fogFilter.js';
import { BLINK_OVERSHOOT_RANGE, GAME_VERSION, HERO, ITEM_CAST_RANGE, ITEM_RANGE_SCALE, RAZE, TOWER } from '../src/engine/config.js';
import { createEngine } from '../src/engine/engine.js';
import { ITEMS } from '../src/engine/items.js';
import { getElevation, laneToWorld } from '../src/engine/map.js';
import { joystickIntent } from '../src/engine/touchControls.js';
import { createTrees, cutTree, plantTree } from '../src/engine/trees.js';
import { createVisionGrid, hasLineOfSight, updateVisionGrid } from '../src/engine/vision.js';
import { createNetClient } from '../src/net/netClient.js';
import { createActorModel, HERO_MODEL_SCALE, setActorLow } from '../src/render3d/actorModels.js';
import { hoverRanges } from '../src/render3d/rangeGeometry.js';
import { CHANGELOG } from '../src/ui/changelogData.js';
import { bindPress, movedBeyondTap, outsideViewport } from '../src/ui/mobileInput.js';
import { RULES } from '../src/ui/rulesData.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function fixture(mode = 'sandbox') {
  const game = createEngine({ mode, botEnabled: false, skipPrematch: true });
  const { state, state: { hero, entities: { direHero: enemy } } } = game;
  state.matchTime = 0;
  state.nextWaveAt = state.nextNeutralAt = Infinity;
  state.trees = [];
  state.creeps = [];
  state.units = [hero, enemy];
  const move = (unit, along, across = 0) => {
    Object.assign(unit, laneToWorld(along, across), { hp: unit.maxHp, mana: 1000 });
    game.issueStopCommand(unit.id);
  };
  move(hero, -1100);
  move(enemy, 1500);
  const equip = (id) => hero.inventory[0] = { id, cooldown: 0, backpackCooldown: 0, charges: 1, fullSellTimer: 10 };
  return { game, state, hero, enemy, move, equip };
}

test('all aimed items and range previews use the scale of the 285-unit hero attack', () => {
  assert.equal(ITEM_RANGE_SCALE, .57);
  assert.equal(HERO.attackRange, 285);
  assert.equal(TOWER.attackRange, 400);
  assert.deepEqual(Object.values(RAZE.distances), [105, 230, 355]);
  const { hero, equip } = fixture();
  for (const [id, dota] of Object.entries({
    blink_dagger: 1200, blood_grenade: 900, cyclone: 550, observer_ward: 500, ward_sentry: 500,
    quelling_blade: 350, iron_branch: 200, tango: 165,
  })) {
    equip(id);
    near(ITEM_CAST_RANGE[id], dota * ITEM_RANGE_SCALE);
    near(ITEMS[id].treeRange ?? ITEMS[id].range, ITEM_CAST_RANGE[id]);
    near(hoverRanges(hero, { itemIndex: 0 })[0].radius, ITEM_CAST_RANGE[id]);
    assert.ok(ITEMS[id].description.includes(String(ITEM_CAST_RANGE[id])), id);
  }
  near(ITEMS.blood_grenade.radius, 300 * ITEM_RANGE_SCALE);
  assert.equal(ITEMS.bottle.range, undefined);
  assert.equal(ITEMS.salve.range, undefined);
});

test('Blink caps a long order at its calibrated overshoot and preserves the exact maximum', () => {
  for (const [length, expected] of [[684, 684], [685, BLINK_OVERSHOOT_RANGE], [1700, BLINK_OVERSHOOT_RANGE]]) {
    const { game, hero, move, equip } = fixture();
    move(hero, -2050);
    equip('blink_dagger');
    const start = { ...hero };
    const p = laneToWorld(-2050 + length);
    assert.equal(game.issueBlinkCommand(0, p.x, p.y), true);
    near(distance(start, hero), expected);
  }
});

function advanceUntil(game, done, seconds = 5) {
  for (let i = 0; i < seconds * 120 && !done(); i++) game.update(1 / 120);
  assert.ok(done(), 'order did not execute');
}

for (const [id, name] of [
  ['blood_grenade', 'issueGrenadeCommand'], ['observer_ward', 'issueWardCommand'], ['ward_sentry', 'issueWardCommand'],
  ['iron_branch', 'issuePlantCommand'], ['quelling_blade', 'issueQuellingCommand'], ['tango', 'issueTangoCommand'],
]) {
  test(`${id} walks into range before consuming its charge or starting cooldown`, () => {
    const { game, state, hero, equip } = fixture('multiplayer');
    const item = equip(id);
    const target = laneToWorld(-1100 + ITEM_CAST_RANGE[id] + 85, 10);
    const tree = { ...target, id: 'target-tree', radius: 15, alive: true };
    const cut = id === 'quelling_blade' || id === 'tango';
    if (cut) state.trees.push(tree);
    const params = cut ? [0, tree.id] : [0, target.x, target.y];
    assert.equal(applyCommand(game, 'radiant', name, params), true);
    assert.equal(item.charges, 1);
    assert.equal(item.cooldown, 0);
    assert.ok(hero.treeOrder || hero.wardOrder || hero.itemOrder);
    assert.equal(state.projectiles.length + state.wards.length, 0);
    assert.equal(tree.alive, true);
    const completed = () => !hero.treeOrder && !hero.wardOrder && !hero.itemOrder;
    advanceUntil(game, completed);
    assert.ok(distance(hero, target) <= ITEM_CAST_RANGE[id] + 1e-7);
    if (id === 'blood_grenade') {
      const thrown = state.projectiles.find(({ kind }) => kind === id);
      assert.ok(thrown && thrown.flightDistance <= ITEM_CAST_RANGE[id] + 1e-7);
    } else if (id.endsWith('ward') || id === 'ward_sentry') assert.equal(state.wards.length, 1);
    else if (cut) assert.equal(tree.alive, false);
    else assert.ok(state.trees.some((entry) => entry.isPlanted));
  });
}

test('Cyclone follows a visible moving target, spends mana at cast and hides the pending order from replicas', () => {
  const { game, state, hero, enemy, move, equip } = fixture('multiplayer');
  move(enemy, -690);
  equip('cyclone');
  assert.equal(applyCommand(game, 'radiant', 'issueCycloneCommand', [0, enemy.id]), true);
  assert.equal(enemy.modifiers.cyclone, undefined);
  assert.equal(hero.inventory[0].cooldown, 0);
  assert.ok(hero.itemOrder);
  assert.equal(Object.hasOwn(fogFilter(state, 'radiant').entities.find(({ id }) => id === hero.id), 'itemOrder'), false);
  move(enemy, -625, 25);
  advanceUntil(game, () => Boolean(enemy.modifiers.cyclone));
  assert.ok(distance(hero, enemy) <= ITEM_CAST_RANGE.cyclone + 1e-7);
  assert.equal(hero.inventory[0].cooldown, ITEMS.cyclone.cooldown);
  assert.ok(hero.mana < 1000);
  assert.equal(hero.itemOrder, null);
});

test('stop, changed slot and lost vision cancel pending use without casting', () => {
  for (const reason of ['stop', 'replace slot', 'lost vision']) {
    const { game, hero, enemy, move, equip } = fixture();
    move(enemy, -685);
    const item = equip('cyclone');
    game.issueCycloneCommand(0, enemy.id);
    if (reason === 'stop') game.issueStopCommand();
    else if (reason === 'replace slot') equip('blood_grenade');
    else move(enemy, 1200);
    game.update(.6);
    assert.equal(item.cooldown, 0);
    assert.equal(enemy.modifiers.cyclone, undefined);
    assert.equal(hero.itemOrder, null);
  }
});

test('network replica drops the optional mobile hero argument from aimed commands', (t) => {
  let link, replica;
  const packets = [];
  class Socket {
    static OPEN = 1;
    static CONNECTING = 0;
    readyState = Socket.OPEN;
    constructor() { link = this; }
    send(json) { packets.push(JSON.parse(json)); }
    close() {}
  }
  for (const [key, value] of Object.entries({
    WebSocket: Socket,
    sessionStorage: { getItem: () => null, removeItem() {} },
    location: { protocol: 'http:', host: '127.0.0.1' },
  })) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => descriptor ? Object.defineProperty(globalThis, key, descriptor) : delete globalThis[key]);
  }
  const client = createNetClient({ start: (game) => replica = game });
  client.connect({ type: 'create' });
  const send = (msg) => link.onmessage({ data: JSON.stringify(msg) });
  send({ type: 'start' });
  send({ type: 'snapshot', state: fogFilter(createEngine({ mode: 'multiplayer' }).state, 'dire'), serverTime: Date.now() });
  for (const [command, args] of [
    ['issueGrenadeCommand', [1, 2000, 2100]], ['issueCycloneCommand', [1, null]],
    ['issueWardCommand', [0, 2050, 2400]], ['issueBlinkCommand', [2, 2000, 2100]],
    ['issuePlantCommand', [2, 2200, 2200]], ['issueTangoCommand', [2, 'tree-1']],
    ['issueQuellingCommand', [2, 'tree-1']], ['issueQuickPlantCommand', [2]],
    ['issueTpCommand', [2200, 2300]], ['pinQuickbuy', ['boots']],
  ]) {
    replica[command](...args, 'direHero');
    assert.deepEqual(packets.at(-1), { type: 'cmd', name: command, args });
  }
  client.leave();
});

function exhaustive(observer, target, trees) {
  const dx = target.x - observer.x, dy = target.y - observer.y, lengthSq = dx * dx + dy * dy;
  const height = observer.visionElevation ?? getElevation(observer.x, observer.y);
  if (lengthSq > observer.visionRadius ** 2 + 1e-8 || height < getElevation(target.x, target.y)) return false;
  return !trees.some((tree) => {
    if (!tree.alive) return false;
    const x = tree.x - observer.x, y = tree.y - observer.y, radius = tree.visionRadius ?? tree.radius;
    const dot = x * dx + y * dy;
    return x * x + y * y > (radius + 4) ** 2 && dot > 0 && dot < lengthSq
      && (x - dx) ** 2 + (y - dy) ** 2 > radius ** 2
      && (x * dy - y * dx) ** 2 <= radius ** 2 * lengthSq;
  });
}

test('grid LOS matches an exhaustive 588-tree reference including planted, cut and cell-boundary trees', () => {
  const { state } = fixture();
  state.trees = createTrees();
  assert.equal(state.trees.length, 588);
  let seed = 420;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const check = (observer, target) => assert.equal(hasLineOfSight(observer, target, state),
    exhaustive(observer, target, state.trees), JSON.stringify({ observer, target }));
  for (const tree of state.trees) {
    for (const [dx, dy] of [[64, 0], [0, 64], [61, 93], [128, -128]]) {
      check({ x: tree.x - dx, y: tree.y - dy, visionRadius: 620, visionElevation: 2 },
        { x: tree.x + dx, y: tree.y + dy });
    }
  }
  for (let i = 0; i < 1800; i++) {
    const observer = laneToWorld((random() - .5) * 2900, (random() - .5) * 1800);
    check({ ...observer, visionRadius: 680, visionElevation: 2 },
      { x: observer.x + (random() - .5) * 1200, y: observer.y + (random() - .5) * 1200 });
  }
  const center = laneToWorld(-580, 112);
  assert.ok(plantTree(state, center.x, center.y));
  const branch = state.trees.find((tree) => tree.isPlanted);
  const from = { x: center.x - 50, y: center.y, visionRadius: 620 };
  const to = { x: center.x + 50, y: center.y };
  assert.equal(hasLineOfSight(from, to, state), false);
  check(from, to);
  assert.ok(cutTree(branch, state));
  assert.equal(hasLineOfSight(from, to, state), true);
  check(from, to);
});

test('the mobile fog raster agrees with exhaustive sight at sampled cell centers', () => {
  const { state, hero, move } = fixture();
  state.trees = createTrees();
  state.dayNight.phase = 'day';
  state.units = [hero];
  move(hero, -580, 300);
  const grid = createVisionGrid(128);
  updateVisionGrid(state, hero.team, grid);
  for (let row = 0; row < grid.size; row++) {
    for (let col = 0; col < grid.size; col++) {
      const point = { x: (col + .5) * grid.dx, y: (row + .5) * grid.dy };
      assert.equal(Boolean(grid.visible[row * grid.size + col]), exhaustive({ ...hero, visionRadius: 620 }, point, state.trees));
    }
  }
});

test('mobile press reacts on pointerdown once and taps, edges and deadzone are bounded', () => {
  const button = new EventTarget();
  const classes = new Set();
  button.classList = { add: (value) => classes.add(value), remove: (value) => classes.delete(value) };
  let commands = 0;
  bindPress(button, () => commands++);
  const emit = (type, extras) => button.dispatchEvent(Object.assign(new Event(type), extras));
  emit('pointerdown', { pointerType: 'touch', button: 0 });
  assert.equal(commands, 1);
  assert.ok(classes.has('touch-pressed'));
  emit('pointercancel', { pointerId: 1 });
  emit('click', { detail: 1, pointerType: 'touch' });
  assert.equal(commands, 1);
  emit('click', { detail: 0 });
  assert.equal(commands, 2);
  assert.equal(movedBeyondTap({ startX: 2, startY: 3 }, 8, 3), false);
  assert.equal(movedBeyondTap({ startX: 2, startY: 3 }, 9, 3), true);
  assert.equal(outsideViewport(844, 390, 844, 390), true);
  assert.equal(outsideViewport(843, 389, 844, 390), false);
  const { hero } = fixture();
  assert.equal(joystickIntent(hero, .06, 0), null);
  assert.ok(joystickIntent(hero, .10, 0)?.strength > 0);
});

test('rules categories are populated and hero and lane models share cached detail variants', () => {
  assert.deepEqual(RULES.map(({ title }) => title), [
    'Режимы и победа', 'Shadow Fiend и таланты', 'Карта, башни и обзор',
    'Предметы и экономика', 'Нейтральные кемпы', 'Управление',
  ]);
  assert.ok(RULES.every(({ entries }) => entries.length >= 4
    && entries.every(([heading, body]) => heading.trim() && body.trim())));
  for (const team of ['radiant', 'dire']) {
    for (const key of ['hero', 'creep_melee', 'creep_ranged']) {
      const model = createActorModel(key, team);
      const another = createActorModel(key, team);
      assert.equal(model.children[0].geometry, another.children[0].geometry);
      const high = model.children[0].geometry.attributes.position.count;
      setActorLow(model, true);
      assert.ok(model.children[0].geometry.attributes.position.count < high);
      if (key === 'hero') assert.equal(model.scale.x, HERO_MODEL_SCALE);
    }
  }
});

test('4.2.0 metadata and all 49 protected SHA-256 digests match', () => {
  const read = (file) => readFileSync(new URL('../' + file, import.meta.url));
  assert.equal(GAME_VERSION, '4.2.0');
  assert.equal(CHANGELOG[0].version, GAME_VERSION);
  assert.equal(CHANGELOG[0].type, 'minor');
  assert.equal(JSON.parse(read('package.json')).version, GAME_VERSION);
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(lock.version, GAME_VERSION);
  assert.equal(lock.packages[''].version, GAME_VERSION);
  const hashes = read('tests/protected-assets.sha256').toString().trim().split(/\r?\n/);
  hashes.push(
    'a8bd7df2c6b3abda2fe6b5cf61d12545b14e2bd62d2442fefa960e4dd08a19e7  public/assets/icons/aghanims_shard.png',
    'a2e37040d90d987932686105567dd963f18caedd498f03ae26f0f10f9e20634f  public/assets/icons/ultimate_scepter.png',
  );
  assert.equal(hashes.length, 49);
  assert.equal(readdirSync(new URL('../public/assets/icons/', import.meta.url)).filter((file) => /\.(png|svg)$/.test(file)).length, 48);
  for (const row of hashes) {
    const [sha, filename] = row.split('  ');
    assert.equal(createHash('sha256').update(read(filename)).digest('hex'), sha, filename);
  }
});
