import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { Scene, Texture } from 'three';
import { fogFilter } from '../server/fogFilter.js';
import { getAttackSpeed, magicDamage } from '../src/engine/attributes.js';
import { FEAST, GAME_VERSION, NECROMASTERY, WORLD } from '../src/engine/config.js';
import { createEngine } from '../src/engine/engine.js';
import { createUnit } from '../src/engine/entities.js';
import { ITEMS } from '../src/engine/items.js';
import { laneToWorld, map, worldToLane } from '../src/engine/map.js';
import { getArmorReduction, getMoveSpeed, physicalDamage } from '../src/engine/modifiers.js';
import { aggroNeutralCamp, campBlocker, isInsideCamp, NEUTRAL_POOLS, NEUTRAL_VARIANTS,
  spawnNeutralCamps, updateNeutralAuras } from '../src/engine/neutrals.js';
import { canDeny } from '../src/engine/targeting.js';
import { pickLastHitTarget, pickSmartAttackTarget } from '../src/engine/touchControls.js';
import { createTrees, cutTree } from '../src/engine/trees.js';
import { getInspectableUnit, hasLineOfSight, isEntityVisible } from '../src/engine/vision.js';
import { SENTRY_ITEM, WARD_ITEM } from '../src/engine/wards.js';
import { createEnvironment } from '../src/render3d/environment3d.js';
import { createNeutralModel, animateNeutral, neutralHeights } from '../src/render3d/neutralModels.js';
import { createRangeIndicators } from '../src/render3d/rangeIndicators.js';
import { CHANGELOG } from '../src/ui/changelogData.js';

const [radiant, dire] = map.camps;
const close = (actual, expected, tolerance = 1e-6) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} ≠ ${expected}`);

function setup({ mode = 'sandbox', random = () => .1, trees = false } = {}) {
  const game = createEngine({ mode, botEnabled: false, random, skipPrematch: true });
  const { state } = game;
  state.matchTime = 0;
  state.nextWaveAt = Infinity;
  state.nextRuneAt = Infinity;
  state.units = state.units.filter((unit) => unit.type !== 'creep');
  for (const creep of state.creeps) delete state.entities[creep.id];
  state.creeps = [];
  if (!trees) state.trees = [];
  return game;
}

function position(game, unit, position) {
  Object.assign(unit, { x: position.x, y: position.y });
  if (unit.type === 'hero') game.issueStopCommand(unit.id);
}

function addCreep(game, at, id = 'testCreep') {
  const creep = createUnit(id, 'creep', 'radiant', at, { maxHp: 1200, armor: 0, radius: 11,
    moveSpeed: 0, attackRange: 0, attackCooldown: 10, attackPoint: .5, angle: 0, turnRate: 6,
    waypoints: [], pathDestination: null, destination: at });
  game.state.units.push(creep);
  game.state.creeps.push(creep);
  game.state.entities[id] = creep;
  return creep;
}

function variants(state, camp) {
  return state.neutrals.filter(({ campId }) => campId === camp.id);
}

test('both pools select 50/50 and spawn exact formations, stats and bounty ranges', () => {
  const expected = [
    { camp: radiant, roll: .49999, formation: ['kobold', 'kobold', 'kobold', 'koboldSoldier', 'koboldForeman'], gold: [50, 60], xp: 89,
      hp: [240, 240, 240, 325, 400], mana: [0, 0, 0, 0, 0], range: [0, 0, 0, 0, 0] },
    { camp: radiant, roll: .5, formation: ['trollBerserker', 'trollBerserker', 'trollPriest'], gold: [58, 64], xp: 84,
      hp: [450, 450, 450], mana: [0, 0, 250], range: [500, 500, 600] },
    { camp: dire, roll: .49999, formation: ['fellSpirit', 'fellSpirit', 'ghost'], gold: [53, 57], xp: 94,
      hp: [400, 400, 500], mana: [0, 0, 0], range: [300, 300, 300] },
    { camp: dire, roll: .5, formation: ['harpyScout', 'harpyScout', 'harpyStormcrafter'], gold: [59, 65], xp: 94,
      hp: [400, 400, 550], mana: [0, 0, 150], range: [0, 0, 500] },
  ];
  for (const { camp, roll, formation, gold, xp, hp, mana, range } of expected) {
    assert.deepEqual(NEUTRAL_POOLS[camp.faction][Number(roll >= .5)], formation);
    for (const [index, bountyRoll] of [0, .99999].entries()) {
      const { state } = setup();
      const other = camp === radiant ? dire : radiant;
      Object.assign(state.hero, { x: other.x, y: other.y });
      let rolls = 0;
      spawnNeutralCamps(state, () => rolls++ === 0 ? roll : bountyRoll);
      const units = variants(state, camp);
      assert.deepEqual(units.map((unit) => unit.variant), formation);
      assert.deepEqual(units.map((unit) => unit.hp), hp);
      assert.deepEqual(units.map((unit) => unit.mana), mana);
      assert.deepEqual(units.map((unit) => unit.projectileSpeed ? unit.attackRange : 0), range);
      assert.equal(units.reduce((sum, unit) => sum + unit.goldBounty, 0), gold[index]);
      assert.equal(units.reduce((sum, unit) => sum + unit.xpBounty, 0), xp);
      assert.ok(units.every((unit) => isInsideCamp(camp, unit.x, unit.y) && state.entities[unit.id] === unit));
    }
  }
});

test('spawn occurs at exactly 1:00 and checks every later minute including after a missed spawn', () => {
  const game = setup();
  const { state } = game;
  game.update(59.99);
  assert.equal(state.neutrals.length, 0);
  game.update(.01);
  close(state.matchTime, 60);
  assert.equal(state.neutrals.length, 8);
  assert.equal(state.nextNeutralAt, 120);
  state.matchTime = 119.99;
  game.update(.01);
  assert.equal(state.neutrals.length, 8);
  assert.equal(state.nextNeutralAt, 180);
  for (const unit of state.neutrals) if (unit.campId === radiant.id) unit.hp = 0;
  game.update(.05);
  assert.equal(variants(state, radiant).length, 0);
  state.matchTime = 179.99;
  game.update(.01);
  assert.equal(variants(state, radiant).length, 5);
  assert.equal(state.nextNeutralAt, 240);
});

for (const kind of ['hero', 'creep', 'courier', WARD_ITEM, SENTRY_ITEM]) {
  test(`${kind} inside a spawn box blocks only that camp`, () => {
    const game = setup();
    const { state, state: { hero } } = game;
    let blocker;
    if (kind === 'hero' || kind === 'courier') {
      blocker = kind === 'hero' ? hero : state.couriers.radiant;
      position(game, blocker, radiant);
    } else if (kind === 'creep') blocker = addCreep(game, radiant);
    else {
      position(game, hero, radiant);
      assert.equal(game.buyItem(hero.id, kind), true);
      assert.equal(game.issueWardCommand(0, radiant.x, radiant.y, hero.id), true);
      blocker = state.wards[0];
      position(game, hero, laneToWorld(-600));
    }
    assert.equal(campBlocker(state, radiant), blocker);
    state.matchTime = 59.99;
    game.update(.01);
    assert.equal(variants(state, radiant).length, 0);
    assert.equal(variants(state, dire).length, 3);
    if (kind === WARD_ITEM || kind === SENTRY_ITEM) blocker.expiresAt = 120;
    else position(game, blocker, laneToWorld(-600));
    state.matchTime = 119.99;
    game.update(.01);
    assert.equal(variants(state, radiant).length, 5);
  });
}

test('a late pull creates consecutive stacks and mobs run to their individual homes', () => {
  const game = setup({ trees: true });
  const { state, state: { hero } } = game;
  state.matchTime = 59.99;
  game.update(.01);
  const initial = variants(state, radiant);
  assert.equal(initial.length, 5);
  for (const tick of [120, 180]) {
    state.matchTime = tick - 5.3;
    position(game, hero, laneToWorld(-963, -375));
    const pulled = variants(state, radiant);
    const bait = pulled[0];
    hero.attackRange = 600;
    game.issueAttackCommand(bait.id);
    assert.equal(hero.attackTargetId, bait.id);
    game.update(1.05);
    game.issueStopCommand(hero.id);
    assert.ok(pulled.every((unit) => unit.aggroTargetId === hero.id));
    game.update(4.24);
    assert.equal(campBlocker(state, radiant), undefined);
    game.update(.01);
    assert.equal(variants(state, radiant).length, pulled.length + 5);
    hero.hp = hero.maxHp;
    game.update(7);
    for (const unit of pulled) {
      assert.equal(unit.aggroTargetId, null);
      assert.equal(unit.returning, false);
      close(unit.x, unit.home.x);
      close(unit.y, unit.home.y);
    }
  }
  assert.equal(variants(state, radiant).length, 15);
  assert.equal(new Set(variants(state, radiant).map(({ home }) => `${home.x}/${home.y}`)).size, 15);
});

test('foreman and priest auras apply in range, heal once per half second and consume mana', () => {
  const game = setup();
  const { state } = game;
  let rolls = 0;
  spawnNeutralCamps(state, () => rolls++ === 0 ? .9 : .1);
  const priest = state.neutrals.find((unit) => unit.variant === 'trollPriest');
  const injured = state.neutrals.find((unit) => unit.variant === 'trollBerserker');
  for (const unit of variants(state, radiant)) Object.assign(unit, { x: unit.x + 450 });
  spawnNeutralCamps(state, () => .1);
  const foreman = state.neutrals.find((unit) => unit.variant === 'koboldForeman');
  updateNeutralAuras(state, .1);
  close(getMoveSpeed(priest), priest.moveSpeed * 1.12);
  assert.equal(priest.modifiers.neutralManaAura.manaPerSecond, 2.5);
  assert.equal(variants(state, dire)[0].modifiers.neutralSpeedAura, undefined);
  injured.hp -= 65;
  const hp = injured.hp;
  game.update(.005);
  close(injured.hp, hp + 15);
  close(priest.mana, 245);
  assert.ok(state.itemEffects.some(({ id }) => id === 'neutral_heal'));
  game.update(.495);
  close(injured.hp, hp + 15);
  close(priest.mana, 245 + .495 * 2.5);
  game.update(.005);
  close(injured.hp, hp + 30);
  close(priest.mana, 241.25);
  foreman.alive = false;
  priest.alive = false;
  updateNeutralAuras(state, .1);
  assert.equal(getMoveSpeed(injured), injured.moveSpeed);
  assert.equal(injured.modifiers.neutralManaAura, undefined);
});

test('ghost waits for an attack, fires Frost and reduces actual attack speed and movement for 1.5 s', () => {
  const game = setup();
  const { state, state: { hero } } = game;
  game.sandboxSpawnNeutrals();
  const ghost = variants(state, dire).find((unit) => unit.variant === 'ghost');
  position(game, hero, { x: ghost.x - 65, y: ghost.y });
  game.update(.45);
  assert.equal(ghost.aggroTargetId, null);
  assert.ok(state.projectiles.every(({ team }) => team !== 'neutral'));
  game.issueAttackCommand(ghost.id);
  assert.equal(hero.attackTargetId, ghost.id);
  const speed = getAttackSpeed(hero), move = getMoveSpeed(hero);
  for (let i = 0; i < 80 && !hero.modifiers.neutralFrost; i++) game.update(.025);
  close(hero.modifiers.neutralFrost.remaining, 1.5);
  close(getMoveSpeed(hero), move * .75);
  close(getAttackSpeed(hero), speed - 25);
  assert.ok(state.itemEffects.some(({ id }) => id === 'neutral_frost'));
  hero.moveSpeed = 110;
  assert.equal(getMoveSpeed(hero), 100);
  ghost.aggroTargetId = null;
  state.projectiles.length = 0;
  game.issueStopCommand(hero.id);
  game.update(1.499);
  assert.ok(hero.modifiers.neutralFrost);
  game.update(.001);
  assert.equal(hero.modifiers.neutralFrost, undefined);
});

test('harpy lightning deals 140 magic with three tapered bounces, a four-second cooldown and 50 mana', () => {
  const game = setup({ random: () => .9 });
  const { state, state: { hero } } = game;
  game.sandboxSpawnNeutrals();
  const harpy = variants(state, dire).find((unit) => unit.variant === 'harpyStormcrafter');
  position(game, hero, { x: harpy.x + 370, y: harpy.y });
  const creeps = Array.from({ length: 4 }, (_, i) => addCreep(game,
    { x: hero.x + (i + 1) * 57, y: hero.y }, `victim-${i}`));
  aggroNeutralCamp(state, harpy, hero);
  const initial = hero.hp;
  game.update(.005);
  close(initial - hero.hp, magicDamage(hero, 140));
  close(creeps[0].maxHp - creeps[0].hp, 105);
  close(creeps[1].maxHp - creeps[1].hp, 78.75);
  close(creeps[2].maxHp - creeps[2].hp, 59.0625);
  assert.equal(creeps[3].hp, creeps[3].maxHp);
  assert.equal(state.itemEffects.filter(({ id }) => id === 'neutral_lightning').length, 4);
  close(harpy.lightningReadyAt - state.matchTime, 4);
  assert.equal(harpy.mana, 100);
  for (const unit of variants(state, dire)) unit.attackCooldown = 50;
  game.update(3.99);
  assert.equal(harpy.mana, 100);
  game.update(.01);
  assert.equal(harpy.mana, 50);
});

test('Quelling, Presence, Necromastery and Feast work for neutral last hits without denies', () => {
  const game = setup();
  const { state, state: { hero } } = game;
  game.sandboxSpawnNeutrals();
  const [unit] = variants(state, radiant);
  position(game, hero, { x: unit.x + 100, y: unit.y });
  Object.assign(hero, { souls: 0, angle: Math.PI, gold: 1000 });
  hero.abilities.presence = 1;
  assert.ok(getArmorReduction(state, unit) > 0);
  assert.equal(game.buyItem(hero.id, 'quelling_blade'), true);
  assert.equal(canDeny(hero, unit), false);
  assert.equal(getInspectableUnit(state, unit.id), unit);
  unit.hp = physicalDamage(state, unit, hero.attackDamage + 4) - .1;
  hero.modifiers.feast = { remaining: 5, duration: 5 };
  const xp = hero.xp, goldBefore = hero.gold, bounty = unit.goldBounty;
  game.issueAttackCommand(unit.id);
  assert.equal(hero.attackTargetId, unit.id);
  game.update(.75);
  assert.equal(unit.alive, false);
  assert.equal(state.entities[unit.id], undefined);
  assert.equal(hero.souls, NECROMASTERY.creepSouls + FEAST.bonusSouls);
  assert.equal(hero.lastHits, 1);
  assert.equal(hero.denies, 0);
  assert.equal(hero.xp - xp, unit.xpBounty);
  assert.ok(hero.gold >= goldBefore + bounty);
});

test('a melee attack gets the full +8 from Quelling against neutrals', () => {
  const game = setup();
  const { state, state: { hero } } = game;
  game.sandboxSpawnNeutrals();
  const [unit] = variants(state, radiant);
  position(game, hero, { x: unit.x + 55, y: unit.y });
  Object.assign(hero, { souls: 0, angle: Math.PI, projectileSpeed: 0, attackRange: 75 });
  assert.equal(game.buyItem(hero.id, 'quelling_blade'), true);
  unit.hp = physicalDamage(state, unit, hero.attackDamage + 8) - .1;
  game.issueAttackCommand(unit.id);
  game.update(.5);
  assert.equal(unit.alive, false);
  assert.equal(hero.souls, NECROMASTERY.creepSouls);
});

test('Shadowraze, Requiem, Blood Grenade and Cyclone all affect neutrals', () => {
  for (const ability of ['Q', 'R', 'blood_grenade', 'cyclone']) {
    const game = setup();
    const { state, state: { hero } } = game;
    game.sandboxSpawnNeutrals();
    const [unit] = variants(state, radiant);
    position(game, hero, { x: unit.x - 175, y: unit.y });
    hero.angle = 0;
    hero.level = 8;
    hero.mana = hero.maxMana = 1000;
    hero.abilities.raze = 1;
    hero.abilities.requiem = 1;
    hero.souls = ability === 'R' ? 8 : 0;
    if (ability === 'Q' || ability === 'R') assert.equal(game.castAbility(hero.id, ability), true);
    else {
      hero.inventory[0] = { id: ability, charges: 1, cooldown: 0, backpackCooldown: 0 };
      if (ability === 'blood_grenade') assert.equal(game.issueGrenadeCommand(0, unit.x, unit.y, hero.id), true);
      else {
        assert.equal(game.issueCycloneCommand(0, unit.id, hero.id), true);
        assert.equal(unit.modifiers.cyclone.remaining, ITEMS.cyclone.duration);
      }
    }
    game.update(2.7);
    assert.ok(unit.hp < unit.maxHp, ability);
    if (unit.alive) assert.equal(unit.aggroTargetId, hero.id, ability);
  }
});

test('tree LOS hides a neutral, effects and a blocker from fog until the same tree is cut', () => {
  const game = setup({ mode: 'multiplayer', trees: true });
  const { state, state: { hero } } = game;
  spawnNeutralCamps(state, () => .1);
  for (const unit of state.units) if (unit.team === 'radiant' && unit !== hero) unit.alive = false;
  assert.equal(fogFilter(state, 'radiant').entities.some((unit) => unit.type === 'neutral'), false);
  const tree = state.trees.find(({ id }) => id === 'radiantSmall-tree--24');
  const { along } = worldToLane(tree.x, tree.y);
  const [unit] = variants(state, radiant);
  position(game, hero, laneToWorld(along, -154));
  position(game, unit, laneToWorld(along, -318));
  for (const mate of state.neutrals) if (mate !== unit) mate.alive = false;
  const known = new Set(), trees = new Map();
  const read = () => fogFilter(state, 'radiant', trees, known);
  state.itemEffects.push({ id: 'neutral_lightning', team: 'neutral', x: hero.x, y: hero.y,
    endX: unit.x, endY: unit.y, expiresAt: state.matchTime + .3 });
  assert.equal(hasLineOfSight(hero, unit, state), false);
  assert.equal(read().entities.some(({ id }) => id === unit.id), false);
  assert.equal(read().itemEffects.length, 0);
  assert.deepEqual(read().neutralCampMarkers, []);
  assert.equal(campBlocker(state, radiant, (blocker) => isEntityVisible(state, hero.team, blocker)), undefined);
  assert.equal(cutTree(tree, state), true);
  assert.equal(hasLineOfSight(hero, unit, state), true);
  const snapshot = read();
  assert.ok(snapshot.entities.some(({ id }) => id === unit.id));
  assert.ok(snapshot.trees.some(({ id, alive }) => id === tree.id && !alive));
  assert.equal(snapshot.itemEffects.length, 1);
  assert.deepEqual(snapshot.neutralCampMarkers, [radiant.id]);
  assert.equal(Object.hasOwn(snapshot.entities.find(({ id }) => id === unit.id), 'home'), false);
  unit.alive = false;
  assert.deepEqual(read().neutralCampMarkers, []);
});

test('mobile prioritizes enemy heroes for attack, can last-hit neutrals and cannot deny them', () => {
  const game = setup();
  const { state, state: { hero, entities: { direHero } } } = game;
  game.sandboxSpawnNeutrals();
  const [target] = variants(state, radiant);
  position(game, hero, { x: target.x + 120, y: target.y });
  target.hp = 13;
  assert.equal(pickSmartAttackTarget(state, hero.team), target);
  assert.equal(pickLastHitTarget(state, hero.team), target);
  position(game, direHero, { x: target.x, y: target.y + 32 });
  assert.equal(pickSmartAttackTarget(state, hero.team), direHero);
  assert.equal(pickLastHitTarget(state, hero.team), target);
  assert.equal(canDeny(hero, target, true), false);
});

test('sandbox immediate checks respect blockers and reset removes mobs and restores camp trees', () => {
  const game = setup({ trees: true });
  const { state } = game;
  const tree = state.trees.find(({ id }) => id.startsWith(radiant.id));
  assert.equal(game.sandboxSpawnNeutrals(), true);
  assert.equal(game.sandboxSpawnNeutrals(), false);
  assert.equal(state.nextNeutralAt, 60);
  assert.equal(cutTree(tree, state), true);
  game.resetMatch({ mode: 'sandbox' });
  assert.equal(state.neutrals.length, 0);
  assert.equal(state.units.filter(({ type }) => type === 'neutral').length, 0);
  assert.equal(state.trees.find(({ id }) => id === tree.id).alive, true);
  assert.equal(createEngine({ mode: 'multiplayer' }).sandboxSpawnNeutrals(), false);
});

test('the bot takes the lane and the courier delivers across the new grove without aggro', () => {
  const game = createEngine({ mode: 'duel', botDifficulty: 'hard', random: () => .1, skipPrematch: true });
  const { state, state: { hero, entities: { direHero } } } = game;
  spawnNeutralCamps(state, () => .1);
  position(game, hero, laneToWorld(-926, -375));
  assert.equal(game.buyItem(hero.id, 'quelling_blade'), true);
  assert.equal(game.commandCourierDeliver(), true);
  let delivered = false;
  for (let second = 0; second < 31; second++) {
    game.update(1);
    delivered ||= hero.inventory.some((item) => item?.id === 'quelling_blade');
    assert.ok(state.neutrals.every((unit) => unit.aggroTargetId === null));
  }
  assert.equal(delivered, true);
  assert.ok(worldToLane(direHero.x, direHero.y).along <= 660);
});

test('the forest is mirrored with cuttable separators and render groups follow quality and box visibility', () => {
  const trees = createTrees(), light = trees.filter(({ biome }) => biome === 'radiant');
  const dark = trees.filter(({ biome }) => biome === 'dire');
  assert.equal(light.length, dark.length);
  assert.ok(light.some((tree) => worldToLane(tree.x, tree.y).along < -2590));
  for (const [index, tree] of light.entries()) {
    close(tree.x + dark[index].x, WORLD.width);
    close(tree.y + dark[index].y, WORLD.height);
    assert.equal(tree.radius, dark[index].radius);
  }
  for (const camp of map.camps) assert.equal(trees.filter(({ id }) => id.startsWith(camp.id)).length, 2);
  const scene = new Scene(), environment = createEnvironment(scene, new Texture());
  const landmarks = scene.getObjectByName('Scenery details'), detail = scene.getObjectByName('High scenery details');
  environment.setDetail(false);
  assert.equal(landmarks.visible, false);
  assert.equal(detail.visible, false);
  environment.setDetail(true, false);
  assert.equal(landmarks.visible, true);
  assert.equal(detail.visible, false);
  environment.setDetail(true, true);
  assert.equal(detail.visible, true);
  const { state } = setup();
  const draw = createRangeIndicators(scene);
  const box = scene.getObjectByName('Spawn box ' + radiant.id);
  draw(state, {}, { active: true });
  assert.equal(box.visible, false);
  draw(state, {}, { active: true, alt: true });
  assert.equal(box.visible, true);
  assert.equal(box.children[1].material.color.getHex(), 0xd4ee61);
  Object.assign(state.hero, { x: radiant.x, y: radiant.y });
  draw(state, {}, { active: true, itemAim: { mode: 'wardPlacement' } });
  assert.equal(box.children[1].material.color.getHex(), 0xff5448);
  for (const variant of Object.keys(NEUTRAL_VARIANTS)) {
    const model = createNeutralModel(variant);
    const vertices = model.children.reduce((sum, mesh) => sum + mesh.geometry.attributes.position.count, 0);
    assert.ok(neutralHeights[variant] > 30 && vertices > 350);
    assert.ok(Number.isFinite(animateNeutral(model, 1, 0)));
  }
});

test('v4.1.0 is a minor release and all 49 protected files retain their SHA-256', () => {
  const json = (name) => JSON.parse(readFileSync(new URL('../' + name, import.meta.url), 'utf8'));
  assert.equal(GAME_VERSION, '4.1.0');
  assert.equal(json('package.json').version, GAME_VERSION);
  const lock = json('package-lock.json');
  assert.equal(lock.version, GAME_VERSION);
  assert.equal(lock.packages[''].version, GAME_VERSION);
  assert.equal(CHANGELOG[0].version, GAME_VERSION);
  assert.equal(CHANGELOG[0].type, 'minor');
  const manifest = readFileSync(new URL('./protected-assets.sha256', import.meta.url), 'utf8').trim().split(/\r?\n/);
  manifest.push(
    'a8bd7df2c6b3abda2fe6b5cf61d12545b14e2bd62d2442fefa960e4dd08a19e7  public/assets/icons/aghanims_shard.png',
    'a2e37040d90d987932686105567dd963f18caedd498f03ae26f0f10f9e20634f  public/assets/icons/ultimate_scepter.png',
  );
  assert.equal(manifest.length, 49);
  assert.equal(readdirSync(new URL('../public/assets/icons/', import.meta.url)).filter((name) => /\.(png|svg)$/.test(name)).length, 48);
  for (const line of manifest) {
    const [sha, file] = line.split('  ');
    assert.equal(createHash('sha256').update(readFileSync(new URL('../' + file, import.meta.url))).digest('hex'), sha, file);
  }
});
