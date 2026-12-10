import { once } from 'node:events';
import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCommand } from '../server/commands.js';
import { createGameServer } from '../server/index.js';
import { magicDamage } from '../src/engine/attributes.js';
import { createBot } from '../src/engine/bot.js';
import { getMatchStats } from '../src/engine/matchStats.js';
import { createBotShop } from '../src/engine/botShop.js';
import { BOT_PROFILES } from '../src/engine/botProfiles.js';
import { updateCombat } from '../src/engine/combat.js';
import { GAME_VERSION, WORLD } from '../src/engine/config.js';
import { createEngine } from '../src/engine/engine.js';
import { createUnit } from '../src/engine/entities.js';
import { buildPath, getElevation, getStairAt, isGroundPointWalkable, laneToWorld, map, resolveCliffCollision, worldToLane } from '../src/engine/map.js';
import { distanceBetween } from '../src/engine/movement.js';
import { getAttackDamage, getMoveSpeed } from '../src/engine/modifiers.js';
import { aggroNeutralCamp, MEDIUM_CAMPS, NEUTRAL_POOLS, spawnNeutralCamps, updateNeutral, updateNeutralAuras } from '../src/engine/neutrals.js';
import { hasLineOfSight, isPointVisible } from '../src/engine/vision.js';
import { terrainHeight } from '../src/render3d/coords.js';
import { minimapToWorld } from '../src/ui/minimap.js';

test('health advertises the game and minimum Android version', async (t) => {
  const server = createGameServer({ fetchRelease: async () => new Response(null, { status: 404 }) });
  const { http } = server;
  http.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(http, 'listening');
  const response = await fetch('http://127.0.0.1:' + http.address().port + '/health');
  const { version, minOnlineVersion, androidVersion, minAndroidVersion } = await response.json();
  assert.deepEqual([GAME_VERSION, version, minOnlineVersion, androidVersion, minAndroidVersion],
    ['5.1.0', '5.1.0', '5.1.0', '1.0.7', '1.0.7']);
});

test('far runes, cliffs, ramps, minimap and uphill vision share map coordinates', () => {
  assert.deepEqual(WORLD, { width: 5800, height: 5800 });
  assert.equal(map.laneHalfWidth, 100);
  const t1 = map.towers.filter((tower) => tower.kind === 'T1');
  assert.ok(Math.abs(distanceBetween(...t1) - 1320) < .001);
  assert.equal(map.sideRamps.length, 4);
  const { state } = createEngine({ botEnabled: false });
  state.units = [state.hero];
  state.wards = [];
  for (const [index, rune] of map.runeSpots.entries()) {
    assert.ok(Math.abs(worldToLane(rune.x, rune.y).across - (index ? 960 : -960)) < .001);
    const projected = minimapToWorld(rune.x / WORLD.width * 112 + 5, rune.y / WORLD.height * 112,
      { left: 5, top: 0, width: 112, height: 112 });
    assert.ok(distanceBetween(projected, rune) < .001);
    for (const ramp of map.sideRamps.filter((item) => Math.sign(item.across) === (index ? 1 : -1))) {
      const river = laneToWorld(0, ramp.across);
      const above = laneToWorld(ramp.highAlong + Math.sign(ramp.highAlong) * 70, ramp.across);
      const mid = laneToWorld((ramp.riverAlong + ramp.highAlong) / 2, ramp.across);
      assert.equal(getStairAt(mid.x, mid.y), ramp);
      assert.equal(terrainHeight(mid.x, mid.y), 21);
      assert.ok(isGroundPointWalkable(mid.x, mid.y, 22));
      assert.ok(distanceBetween(resolveCliffCollision(river.x, river.y, above.x, above.y, 22), above) < .001);
      assert.ok(buildPath(above.x, above.y, rune.x, rune.y, 22).length > 0);
      assert.equal(getElevation(above.x, above.y), 1);
      Object.assign(state.hero, river);
      assert.equal(isPointVisible(state, state.hero.team, above.x, above.y), false);
      assert.ok(hasLineOfSight({ ...state.hero, ...above }, river, state));
      const bank = laneToWorld(ramp.riverAlong, ramp.across + 115);
      assert.equal(isGroundPointWalkable(bank.x, bank.y, 22), false);
    }
  }
});

const expected = [
  [['centaurConqueror', 1100, 4, 49, 54, 90], ['centaurCourser', 320, 0, 16, 18, 32]],
  [['alphaWolf', 600, 3, 32, 34, 60], ...Array(2).fill(['giantWolf', 500, 1, 18, 22, 40])],
  [...Array(2).fill(['satyrMindstealer', 600, 2, 20, 24, 46]), ...Array(2).fill(['satyrBanisher', 300, 0, 14, 16, 24])],
];

function campFixture(roll) {
  const game = createEngine({ botEnabled: false, mode: 'sandbox', random: () => roll });
  const { state } = game;
  state.matchTime = 0;
  state.trees = [];
  state.nextWaveAt = state.nextRuneAt = state.nextNeutralAt = Infinity;
  game.sandboxSpawnNeutrals();
  const camp = map.camps.find((entry) => entry.id === 'radiantMedium');
  return { game, state, camp, units: state.neutrals.filter(({ campId }) => campId === camp.id) };
}

test('each medium camp rolls one of three packs and small camps retain their own pools', () => {
  assert.deepEqual(map.camps.filter(({ tier }) => tier === 'medium').map(({ id }) => id), ['radiantMedium', 'direMedium']);
  for (const [index, entries] of expected.entries()) {
    for (const extreme of [0, .99999]) {
      const game = createEngine({ botEnabled: false, skipPrematch: true });
      const { state } = game;
      state.map = { ...map, camps: map.camps.filter(({ tier }) => tier === 'medium') };
      let call = 0;
      spawnNeutralCamps(state, () => call++ % (entries.length + 1) === 0 ? (index + .5) / 3 : extreme);
      for (const camp of state.map.camps) {
        const units = state.neutrals.filter(({ campId }) => campId === camp.id);
        assert.deepEqual(units.map(({ variant, hp, armor, goldBounty, xpBounty }) => [variant, hp, armor, goldBounty, xpBounty]),
          entries.map(([variant, hp, armor, min, max, xp]) => [variant, hp, armor, extreme ? max : min, xp]));
        assert.ok(units.every(({ mediumPack }) => mediumPack === MEDIUM_CAMPS[index].id));
      }
    }
    const { state } = campFixture((index + .5) / 3);
    for (const camp of map.camps.filter(({ tier }) => tier === 'small')) {
      const variants = state.neutrals.filter(({ campId }) => campId === camp.id).map(({ variant }) => variant);
      assert.ok(NEUTRAL_POOLS[camp.faction].some((pack) => pack.join() === variants.join()));
    }
  }
});

function targetsAt(state, unit, count) {
  Object.assign(state.hero, { x: unit.x + 30, y: unit.y });
  const targets = [state.hero];
  for (let i = 1; i < count; i++) {
    const creep = createUnit('test-' + i, 'creep', 'radiant', { x: unit.x + 45, y: unit.y + i * 18 },
      { maxHp: 500, radius: 11 });
    state.units.push(creep);
    state.entities[creep.id] = creep;
    targets.push(creep);
  }
  aggroNeutralCamp(state, unit, state.hero);
  return targets;
}

const noAttack = () => {};
const rawMagic = (_state, attacker, target, damage) => { target.hp -= damage; };

test('War Stomp requires three enemies and Cloak Aura uses the appropriate magic resistance', () => {
  const { state, units } = campFixture(.1);
  const [centaur, courser] = units;
  const [hero, creep] = targetsAt(state, centaur, 2);
  updateNeutral(state, centaur, .02, noAttack, rawMagic);
  assert.equal(hero.modifiers.stun, undefined);
  const third = createUnit('third', 'creep', 'dire', { x: centaur.x, y: centaur.y + 52 }, { maxHp: 300, radius: 11 });
  state.units.push(third);
  const hp = hero.hp;
  updateNeutral(state, centaur, .02, noAttack, rawMagic);
  assert.equal(hero.hp, hp - 25);
  assert.equal(hero.modifiers.stun.remaining, 1.6);
  assert.equal(creep.modifiers.stun.remaining, 3);
  assert.equal(third.modifiers.stun.remaining, 3);
  updateNeutralAuras(state, .02);
  assert.equal(magicDamage(centaur, 100), 80);
  courser.team = 'radiant';
  creep.ownerId = hero.id;
  updateNeutralAuras(state, .02);
  assert.equal(magicDamage(creep, 100), 90);
});

test('Wolves use seeded critical strikes, Packleader aura and Intimidate only below 51%', () => {
  const { state, units } = campFixture(.5);
  const [alpha, wolf] = units;
  const [hero] = targetsAt(state, wolf, 1);
  updateNeutralAuras(state, .02);
  assert.equal(getAttackDamage(alpha), alpha.attackDamage * 1.3);
  assert.equal(getAttackDamage(wolf), wolf.attackDamage * 1.3);
  wolf.hp = wolf.maxHp * .51;
  updateNeutral(state, wolf, .02, noAttack, rawMagic);
  assert.equal(hero.modifiers.intimidate, undefined);
  wolf.hp--;
  updateNeutral(state, wolf, .02, noAttack, rawMagic);
  assert.equal(hero.modifiers.intimidate.remaining, 4);
  assert.equal(hero.modifiers.intimidate.reduction, .5);

  function attack(roll) {
    const { state, units: [alpha] } = campFixture(.5);
    const [hero] = targetsAt(state, alpha, 1);
    alpha.angle = 0;
    alpha.attackTargetId = hero.id;
    alpha.windupRemaining = .01;
    hero.hpRegen = 0;
    const before = hero.hp;
    updateCombat(state, .02, () => roll);
    return before - hero.hp;
  }
  assert.ok(Math.abs(attack(.1999) - 2 * attack(.2)) < .001);
  assert.ok(attack(.2) > 0);
});

test('Satyr Mana Aura does not stack, Mana Burn stays unused and Purge responds to HP or buffs', () => {
  const { state, units } = campFixture(.85);
  const [satyr, , banisher, second] = units;
  const [hero] = targetsAt(state, banisher, 1);
  satyr.mana = 10;
  updateNeutralAuras(state, 1);
  assert.equal(satyr.mana, 12);
  const mana = hero.mana;
  updateNeutral(state, satyr, .02, noAttack, rawMagic);
  assert.equal(hero.mana, mana);
  updateNeutral(state, banisher, .02, noAttack, rawMagic);
  assert.equal(hero.modifiers.purge, undefined);
  hero.modifiers.dd = { attackBonus: 1, remaining: 30 };
  updateNeutral(state, banisher, .02, noAttack, rawMagic);
  assert.equal(hero.modifiers.dd, undefined);
  assert.equal(hero.modifiers.purge.remaining, 5);
  delete hero.modifiers.purge;
  second.hp *= .3;
  const speed = getMoveSpeed(hero);
  updateNeutral(state, second, .02, noAttack, rawMagic);
  assert.ok(getMoveSpeed(hero) < speed);
});

test('stash orders work for either authenticated side with a full inventory and can be collected or delivered', () => {
  for (const team of ['radiant', 'dire']) {
    const game = createEngine({ mode: 'multiplayer', botEnabled: false });
    const hero = game.state.entities[team + 'Hero'];
    const courier = game.state.couriers[team];
    hero.gold = 5000;
    for (let i = 0; i < 9; i++) assert.ok(applyCommand(game, team, 'buyItem', ['iron_branch']));
    assert.ok(applyCommand(game, team, 'buyItem', ['observer_ward']));
    assert.equal(hero.stash[0].id, 'observer_ward');
    assert.equal(applyCommand(game, team, 'collectStash', []), false);
    assert.ok(applyCommand(game, team, 'sellItem', [0, 'stash']));
    hero.stash[0] = { id: 'observer_ward', charges: 1 };
    const source = (storage, slot) => ({ storage, slot });
    assert.ok(applyCommand(game, team, 'moveItem', [source('stash', 0), source('backpack', 0)]));
    assert.equal(hero.backpack[0].id, 'observer_ward');
    assert.ok(applyCommand(game, team, 'sellItem', [0, 'inventory']));
    assert.ok(applyCommand(game, team, 'collectStash', []));
    assert.equal(hero.inventory[0].id, 'iron_branch');
    assert.ok(applyCommand(game, team, 'moveItem', [source('backpack', 0), source('stash', 0)]));
    Object.assign(hero, laneToWorld(0));
    assert.equal(applyCommand(game, team, 'collectStash', []), false);
    assert.ok(applyCommand(game, team, 'commandCourierDeliver', []));
    assert.equal(courier.cargo[0].id, 'observer_ward');
  }
});

test('advanced late buying sells stale backpack slots and upgrades the active build with real gold', () => {
  const game = createEngine({ botEnabled: false, skipPrematch: true });
  const { state } = game;
  const hero = state.entities.direHero;
  const purchases = ['power_treads', 'blink_dagger', 'bottle', 'magic_wand', 'wind_lace', 'faerie_fire',
    'wraith_band', 'infused_raindrops', 'tango'];
  const shop = createBotShop(game, hero, BOT_PROFILES.hard);
  hero.gold = 0;
  state.matchTime = -1;
  shop.update(1, false);
  state.matchTime = 15 * 60;
  hero.gold = 12000;
  for (const id of purchases) assert.ok(game.buyItem(hero.id, id, true, true), id);
  hero.gold = 2480;
  shop.update(1, false);
  const gear = [...hero.inventory, ...hero.backpack].map((item) => item?.id);
  assert.ok(gear.filter((id) => ['blink_dagger', 'cyclone', 'yasha', 'sange', 'kaya'].includes(id)).length >= 2, gear.join());
  assert.ok(!gear.some((id) => ['wraith_band', 'infused_raindrops', 'tango', 'quelling_blade'].includes(id)));
});

test('advanced bots punish an exposed river opponent while keeping creep and tower damage low', (t) => {
  const cases = ['medium', 'hard', 'unfair'].map((difficulty) => {
    const game = createEngine({ botEnabled: false, skipPrematch: true, seed: 103, botDifficulty: difficulty, winCondition: 'ancient' });
    const { state } = game;
    state.matchTime = 140;
    state.nextWaveAt = 141;
    const hero = state.entities.direHero, opponent = state.hero;
    Object.assign(hero, laneToWorld(245), { level: 8, skillPoints: 0, mana: 500, maxMana: 500, angle: Math.PI * .75 });
    hero.abilities.raze = 4;
    Object.assign(opponent, laneToWorld(22), { maxHp: 1800, hp: 1800 });
    game.issueHoldCommand(opponent.id);
    const bot = createBot(game, 'dire', difficulty);
    for (let i = 0; i < 250; i++) {
      bot.update(.04);
      game.update(.04);
    }
    const { heroDamage, creepDamageTaken, towerDamageTaken } = getMatchStats(state, 'dire');
    t.diagnostic(JSON.stringify({ difficulty, heroDamage, creepDamageTaken, towerDamageTaken }));
    return { heroDamage, creepDamageTaken, towerDamageTaken };
  });
  for (const advanced of cases.slice(1)) {
    assert.ok(advanced.heroDamage > cases[0].heroDamage && advanced.heroDamage > 640);
    assert.ok(advanced.creepDamageTaken < 40);
    assert.equal(advanced.towerDamageTaken, 0);
  }
});
