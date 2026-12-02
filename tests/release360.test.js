import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { createRoomManager } from '../server/roomManager.js';
import { fogFilter } from '../server/fogFilter.js';
import { getAbilityStats, gainSouls } from '../src/engine/abilities.js';
import { magicDamage } from '../src/engine/attributes.js';
import { AGHANIM, GAME_VERSION, WIN_CONDITIONS } from '../src/engine/config.js';
import { createEngine } from '../src/engine/engine.js';
import { getSellPrice, ITEMS, UPGRADE_COMPONENTS } from '../src/engine/items.js';
import { laneToWorld, worldToLane } from '../src/engine/map.js';
import { getArmorReduction, getMoveSpeed, physicalDamage } from '../src/engine/modifiers.js';
import { distanceBetween, resolveAlliedHeroCollision } from '../src/engine/movement.js';
import { STRUCTURE_STATS } from '../src/engine/structures.js';
import { getSoulLimit } from '../src/engine/talents.js';
import { chooseTowerTarget } from '../src/engine/towers.js';
import { cutTree, plantTree } from '../src/engine/trees.js';
import { CHANGELOG } from '../src/ui/changelogData.js';
import { createFogLayer } from '../src/ui/fogLayer.js';
import { createLaneMatch } from './laneMatch.js';

const teams = ['radiant', 'dire'];
const tick = 1 / 120;
const { scepter, shard } = AGHANIM;
const slot = (storage, index) => ({ storage, slot: index });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} vs ${b}`);

function setup() {
  const game = createLaneMatch({ mode: 'sandbox', botEnabled: false, random: () => 0.9 });
  game.state.nextWaveAt = Infinity;
  game.state.hero.gold = 20_000;
  return game;
}

function place(game, hero, along, across = 0) {
  Object.assign(hero, laneToWorld(along, across), { hpRegen: 0 });
  game.issueStopCommand(hero.id);
  delete hero.modifiers.fountainRejuvenation;
}

test('3.6.0 is a minor release and all 49 protected files retain the reference SHA-256', () => {
  assert.equal(CHANGELOG.find(({ version }) => version === '3.6.0')?.type, 'minor');
  assert.equal(CHANGELOG[0].version, GAME_VERSION);
  const previous = readFileSync(new URL('./protected-assets.sha256', import.meta.url), 'utf8').trim().split(/\r?\n/);
  const hashes = new Map([
    ...previous.map((line) => line.split('  ').reverse()),
    ['public/assets/icons/aghanims_shard.png', 'a8bd7df2c6b3abda2fe6b5cf61d12545b14e2bd62d2442fefa960e4dd08a19e7'],
    ['public/assets/icons/ultimate_scepter.png', 'a2e37040d90d987932686105567dd963f18caedd498f03ae26f0f10f9e20634f'],
  ]);
  const icons = readdirSync(new URL('../public/assets/icons/', import.meta.url));
  assert.equal(hashes.size, 49);
  assert.deepEqual([...hashes.keys()].sort(), [
    ...icons.map((name) => `public/assets/icons/${name}`).filter((path) => hashes.has(path)),
    'src/ui/labels.js',
  ].sort());
  for (const [path, sha] of hashes) {
    const bytes = readFileSync(new URL(`../${path}`, import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha, path);
  }
});

test('a fixed fog mask is uploaded once and source and tree changes resume uploads', () => {
  const game = createEngine({ botEnabled: false, skipPrematch: true });
  const { state } = game;
  state.trees = [];
  state.units = [state.hero];
  place(game, state.hero, 0);
  let uploads = 0;
  const context = {
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: () => uploads++,
  };
  const fog = createFogLayer({ ownerDocument: { createElement: () => ({ getContext: () => context }) } });
  assert.equal(fog.update(state), true);
  for (let i = 1; i < 10; i++) {
    state.matchTime = i;
    assert.equal(fog.update(state), false);
  }
  assert.equal(uploads, 1);
  place(game, state.hero, 0, 130);
  state.matchTime++;
  assert.equal(fog.update(state), true);
  const point = laneToWorld(0, 260);
  assert.ok(plantTree(state, point.x, point.y));
  assert.equal(fog.update(state), true);
  state.matchTime++;
  assert.equal(fog.update(state), false);
  assert.equal(uploads, 3);
});

test('Power Treads inherit the pending activation and sale timer of the Boots used in the upgrade', () => {
  const game = setup();
  const { hero } = game.state;
  const speed = hero.moveSpeed;
  assert.ok(game.buyItem(hero.id, 'boots'));
  assert.ok(game.moveItem(hero.id, slot('inventory', 0), slot('backpack', 0)));
  assert.ok(game.moveItem(hero.id, slot('backpack', 0), slot('inventory', 0)));
  game.update(.5);
  const blocked = hero.inventory[0];
  assert.ok(blocked.backpackCooldown > 5);
  assert.ok(game.buyItem(hero.id, 'power_treads'));
  const treads = hero.inventory[0];
  assert.equal(treads.id, 'power_treads');
  near(treads.backpackCooldown, blocked.backpackCooldown);
  near(treads.fullSellTimer, blocked.fullSellTimer);
  assert.equal(hero.moveSpeed, speed);
  game.update(treads.backpackCooldown);
  assert.equal(hero.moveSpeed, speed + 45);
});

test('a slowed courier uses the movement floor and reaches a waiting recipient', () => {
  const game = createEngine({ mode: 'multiplayer', botEnabled: false, skipPrematch: true });
  const { state, state: { hero } } = game;
  const courier = state.couriers.radiant;
  hero.gold = 2000;
  const base = worldToLane(courier.x, courier.y).along;
  place(game, hero, base + 160);
  assert.ok(game.buyItem(hero.id, shard.id));
  assert.ok(game.commandCourierDeliver('radiant'));
  courier.modifiers.razeStack = { remaining: 5, stacks: 12, slow: 1.44 };
  const from = { x: courier.x, y: courier.y };
  game.update(.5);
  near(distanceBetween(from, courier), 27.5);
  assert.equal(hero.hasAghsShard, false);
  game.update(1);
  assert.equal(hero.hasAghsShard, true);
});

test('Scepter toggles upgrades through backpack, sale and rebuy while Shard is permanent', () => {
  const game = setup();
  const { hero } = game.state;
  const stats = [hero.maxHp, hero.maxMana];
  hero.abilities.requiem = 1;
  Object.assign(hero, game.state.map.bases[0]);
  assert.ok(game.buyItem(hero.id, scepter.id));
  assert.ok(game.buyItem(hero.id, shard.id));
  gainSouls(hero, 30);
  assert.equal(hero.souls, 25);
  assert.ok(game.moveItem(hero.id, slot('inventory', 0), slot('backpack', 0)));
  assert.equal(hero.souls, 20);
  assert.equal(getAbilityStats(hero, 'R').cooldown, 90);
  assert.deepEqual([hero.maxHp, hero.maxMana], stats);
  assert.equal(getSellPrice(hero.backpack[0]), 4200);
  assert.ok(game.sellItem(hero.id, 0, 'backpack'));
  assert.ok(game.buyItem(hero.id, scepter.id));
  assert.equal(getAbilityStats(hero, 'R').cooldown, 60);
  assert.equal(getSoulLimit(hero), 25);
  assert.equal(hero.hasAghsShard, true);
  assert.equal(hero.inventory.some((item) => item?.id === shard.id), false);
  assert.equal(game.buyItem(hero.id, shard.id), false);
});

test('old return waves still damage on the way home and cannot heal a dead or respawned caster', () => {
  const game = setup();
  const { hero, entities, soulWaves, itemEffects } = game.state;
  const foe = entities.direHero;
  assert.ok(game.buyItem(hero.id, scepter.id));
  place(game, hero, 0);
  place(game, foe, 0, 220);
  foe.hp = foe.maxHp = 1000;
  hero.angle = Math.PI / 4;
  hero.abilities.requiem = 1;
  hero.souls = 1;
  const { castPoint, damage } = getAbilityStats(hero, 'R');
  assert.ok(game.castAbility(hero.id, 'R'));
  game.update(castPoint + 1.2);
  assert.equal(soulWaves[0]?.returning, true);
  near(1000 - foe.hp, magicDamage(foe, damage));
  delete foe.modifiers.fear;
  place(game, foe, 0, 220);
  hero.hp = 0;
  game.update(tick);
  assert.equal(hero.alive, false);
  assert.equal(hero.hp, 0);
  hero.respawnTimer = tick;
  game.update(tick);
  place(game, hero, 0);
  hero.hp = 250;
  game.update(1.3);
  assert.equal(hero.alive, true);
  near(hero.hp, 250);
  near(1000 - foe.hp, magicDamage(foe, damage * 1.4));
  assert.equal(soulWaves.length, 0);
  assert.equal(itemEffects.some(({ id }) => id === 'requiem_heal'), false);
});

test('Cyclone suspends creep collision, cancels TP and leaves a post-landing Scepter hit and heal', () => {
  const game = setup();
  const { state, state: { hero } } = game;
  const foe = state.entities.direHero;
  for (const part of UPGRADE_COMPONENTS.cyclone) assert.ok(game.buyItem(hero.id, part));
  assert.ok(game.buyItem(hero.id, scepter.id));
  place(game, hero, 0, -180);
  place(game, foe, 0, 0);
  hero.angle = Math.PI / 4;
  hero.abilities.requiem = 1;
  hero.souls = 1;
  hero.hp = 250;
  hero.mana = hero.maxMana;
  foe.hp = foe.maxHp = 1000;
  assert.ok(game.issueTpToFountain(foe.id));
  assert.ok(game.issueCycloneCommand(0, foe.id));
  assert.equal(foe.tpChannel, null);
  const creep = { x: foe.x + 1, y: foe.y, angle: 0, radius: 15 };
  assert.equal(resolveAlliedHeroCollision(creep, foe, creep.x, creep.y), false);
  game.update(.9);
  assert.ok(game.castAbility(hero.id, 'R'));
  game.update(1.62);
  assert.equal(foe.modifiers.cyclone, undefined);
  assert.equal(resolveAlliedHeroCollision(creep, foe, creep.x, creep.y), true);
  near(foe.hp, 1000 - magicDamage(foe, ITEMS.cyclone.landingDamage));
  game.update(1.15);
  delete foe.modifiers.fear;
  place(game, foe, 0, 40);
  game.update(1.25);
  const damage = getAbilityStats(hero, 'R').damage;
  near(hero.hp, 250 + magicDamage(foe, damage * .4));
  near(foe.hp, 1000 - magicDamage(foe, ITEMS.cyclone.landingDamage + damage * 1.4));
});

test('Shard and all three Shadowraze talents use pre-hit stacks before the magic and physical hit', () => {
  const game = setup();
  const { state, state: { hero } } = game;
  const foe = state.entities.direHero;
  place(game, hero, 0);
  place(game, foe, 0, 105);
  hero.angle = Math.PI / 4;
  hero.level = 25;
  hero.skillPoints = 8;
  for (const [level, side] of [[10, 'right'], [15, 'left'], [25, 'left']]) {
    assert.ok(game.learnTalent(hero.id, level, side));
  }
  hero.abilities.raze = 1;
  foe.hp = foe.maxHp = 10_000;
  const base = state.map.bases[0];
  Object.assign(hero, base);
  assert.ok(game.buyItem(hero.id, shard.id));
  place(game, hero, 0);
  for (let stacks = 0; stacks < 3; stacks++) {
    const before = foe.hp;
    hero.mana = hero.maxMana;
    hero.abilityCooldowns.Q = 0;
    assert.ok(game.castAbility(hero.id, 'Q'));
    game.update(getAbilityStats(hero, 'Q').castPoint);
    near(before - foe.hp, magicDamage(foe, 210 + 80 * stacks) + physicalDamage(state, foe, hero.attackDamage));
    assert.equal(foe.modifiers.razeStack.stacks, stacks + 1);
    near(foe.modifiers.razeStack.slow, (stacks + 1) * .12);
    near(hero.abilityCooldowns.Q, 8);
  }
  foe.modifiers.razeStack.slow = 1.2;
  foe.modifiers.requiemSlow = { slow: .25 };
  foe.modifiers.blood_grenade = { slow: .15 };
  assert.equal(getMoveSpeed(foe), 100);
});

test('Feast applies both talents, spends five souls and loses the cast-speed bonus on death', () => {
  const game = setup();
  const { state, state: { hero } } = game;
  hero.level = 25;
  hero.skillPoints = 8;
  for (const [level, side] of [[10, 'left'], [25, 'right']]) assert.ok(game.learnTalent(hero.id, level, side));
  hero.abilities.feast = hero.abilities.raze = hero.abilities.requiem = 1;
  hero.souls = 10;
  const before = ['Q', 'R'].map((key) => getAbilityStats(hero, key).castPoint);
  assert.ok(game.castAbility(hero.id, 'D'));
  assert.equal(hero.souls, 5);
  assert.equal(getAbilityStats(hero, 'D').attackSpeed, 70);
  near(getAbilityStats(hero, 'D').castSpeed, .5);
  for (const [index, key] of ['Q', 'R'].entries()) near(getAbilityStats(hero, key).castPoint, before[index] / 1.5);
  gainSouls(hero, 1);
  assert.equal(hero.souls, 7);
  hero.hp = 0;
  game.update(tick);
  assert.equal(state.matchStats.radiant.deaths, 1);
  assert.equal(hero.modifiers.feast, undefined);
  for (const [index, key] of ['Q', 'R'].entries()) near(getAbilityStats(hero, key).castPoint, before[index]);
});

test('talented Presence gives a finite armor reduction at each of the 18 buildings', () => {
  const game = setup();
  const { state } = game;
  for (const team of teams) {
    const hero = state.entities[team + 'Hero'];
    hero.abilities.presence = 1;
    hero.level = 15;
    hero.skillPoints = 2;
    assert.ok(game.learnTalent(hero.id, 15, 'right'));
    for (const { id, faction, x, y } of state.map.structures) {
      if (faction === team) continue;
      Object.assign(hero, { x, y });
      assert.equal(getArmorReduction(state, state.entities[id]), 4, id);
      assert.ok(Number.isFinite(physicalDamage(state, state.entities[id], 100)), id);
    }
  }
});

test('both Fountains hit the whole pad perimeter and leave a lane-side Ancient siege safe', () => {
  const game = setup();
  const { state } = game;
  for (const team of teams) {
    const other = team === 'radiant' ? 'dire' : 'radiant';
    const fountain = state.entities[team + 'Fountain'];
    const ancient = state.entities[team + 'Ancient'];
    const enemy = state.entities[other + 'Hero'];
    const rim = state.map.fountainRadius + enemy.radius;
    assert.equal(fountain.attackRange, 260);
    for (let i = 0; i < 8; i++) {
      enemy.x = fountain.x + Math.cos(i * Math.PI / 4) * rim;
      enemy.y = fountain.y + Math.sin(i * Math.PI / 4) * rim;
      assert.equal(chooseTowerTarget(state, fountain), enemy);
    }
    const along = worldToLane(ancient.x, ancient.y).along;
    place(game, enemy, along - Math.sign(along) * (enemy.attackRange - 1));
    assert.ok(distanceBetween(ancient, enemy) < enemy.attackRange);
    assert.equal(chooseTowerTarget(state, fountain), undefined);
  }
});

test('fog snapshots remember only observed trees and remove hidden identities from visible effects', () => {
  const game = setup();
  const { state, state: { hero } } = game;
  const foe = state.entities.direHero;
  place(game, hero, 0);
  place(game, foe, 0, 260);
  const blocker = { ...laneToWorld(0, 120), id: 'blocker', alive: true, radius: 30 };
  const stump = { ...laneToWorld(0, 190), id: 'stump', alive: false, radius: 20 };
  const ward = { ...laneToWorld(0, 30), id: 'hidden-ward', team: 'dire', type: 'ward', expiresAt: 200, alive: true };
  state.trueSightIds.radiant = [];
  state.trees = [blocker, stump];
  state.wards = [ward];
  state.entities[ward.id] = ward;
  hero.attackTargetId = ward.id;
  hero.modifiers.blood_grenade = { attackerId: foe.id, remaining: 5 };
  state.projectiles.push({ ...hero, id: 1, attackerId: foe.id, targetId: ward.id, damage: 200 });
  const memory = new Map();
  const snapshot = () => fogFilter(state, 'radiant', memory);
  const hidden = snapshot();
  assert.equal(hidden.entities.some(({ id }) => id === foe.id), false);
  assert.deepEqual(hidden.wards, []);
  assert.deepEqual(hidden.trees, []);
  assert.equal(hidden.projectiles[0].attackerId, null);
  assert.equal('targetId' in hidden.projectiles[0], false);
  assert.equal(hidden.entities.find(({ id }) => id === hero.id).attackTargetId, null);
  assert.equal(hidden.entities.find(({ id }) => id === hero.id).modifiers.blood_grenade.attackerId, null);
  blocker.alive = false;
  assert.ok(snapshot().trees.some(({ id }) => id === stump.id));
  blocker.alive = true;
  stump.alive = true;
  assert.ok(snapshot().trees.some(({ id }) => id === stump.id));
  blocker.alive = false;
  assert.equal(snapshot().trees.some(({ id }) => id === stump.id), false);
});

function dirtyMatch(game) {
  const { state } = game;
  for (const team of teams) {
    const hero = state.entities[team + 'Hero'];
    hero.gold = 6000;
    assert.ok(game.buyItem(hero.id, scepter.id));
    assert.ok(game.buyItem(hero.id, shard.id));
    hero.level = 30;
    hero.skillPoints = 1;
    assert.ok(game.learnTalent(hero.id, 10, 'left'));
    gainSouls(hero, 25);
    hero.abilityCooldowns.R = 20;
    hero.tpSlot.fullSellTimer = 4;
    hero.modifiers.haste = { fixedMoveSpeed: 550, remaining: 5 };
    state.couriers[team].cargo.push({ id: 'tango', fullSellTimer: 4 });
    state.backdoor[team].base = state.matchTime + 15;
  }
  const land = laneToWorld(0, 170);
  assert.ok(plantTree(state, land.x, land.y));
  assert.ok(cutTree(state.trees[0], state));
  state.wards.push({ ...laneToWorld(0, 50), id: 'old-ward', type: 'ward', team: 'radiant', alive: true, expiresAt: 300 });
  state.entities.direT2.hp = 80;
}

function assertFresh({ state }) {
  assert.equal(state.map.structures.length, 18);
  for (const { id, kind } of state.map.structures) {
    assert.equal(state.entities[id].hp, STRUCTURE_STATS[kind].maxHp);
    assert.equal(state.entities[id].alive, true);
  }
  for (const team of teams) {
    const hero = state.entities[team + 'Hero'];
    assert.equal(hero.hasAghsShard, false);
    assert.equal(hero.souls, 0);
    assert.deepEqual(hero.talents, {});
    assert.ok(Object.keys(hero.modifiers).every((id) => id === 'fountainRejuvenation'));
    assert.ok(Object.values(hero.abilityCooldowns).every((cd) => cd === 0));
    assert.ok([...hero.inventory, ...hero.backpack, ...hero.stash].every((item) => item === null));
    assert.equal(hero.tpSlot.fullSellTimer ?? 0, 0);
    assert.deepEqual(state.couriers[team].cargo, []);
    assert.ok(state.backdoor[team].base <= state.matchTime);
  }
  assert.ok(state.trees.every((tree) => tree.alive && !tree.isPlanted));
  assert.deepEqual(state.wards, []);
  assert.deepEqual(state.itemEffects, []);
  assert.deepEqual(state.soulWaves, []);
}

test('sandbox reset restores all 18 buildings, vision sources, items, buffs and both couriers', () => {
  const game = createEngine({ mode: 'sandbox', botEnabled: false });
  game.sandboxSkipPrematch();
  dirtyMatch(game);
  game.resetMatch();
  assertFresh(game);
});

test('server pause and reconnect freeze timers, and both sides get clean rematches for all win rules', () => {
  const manager = createRoomManager();
  const mockSocket = () => ({
    readyState: 1, bufferedAmount: 0, messages: [],
    send(message) { this.messages.push(JSON.parse(message)); },
  });
  const last = (peer, type) => peer.messages.findLast((message) => message.type === type);
  try {
    for (const winCondition of Object.keys(WIN_CONDITIONS)) {
      const host = mockSocket(), guest = mockSocket();
      const send = (peer, type, fields) => manager.handle(peer, { type, ...fields });
      send(host, 'create', { winCondition });
      const { code } = last(host, 'room');
      send(guest, 'join', { code });
      send(host, 'prematch', { skip: true });
      send(host, 'ready');
      send(guest, 'ready');
      const { matchId } = last(host, 'start');
      send(host, 'loaded', { matchId });
      send(guest, 'loaded', { matchId });
      const room = manager.rooms.get(code);
      const original = room.match;
      original.stop();
      const { engine: game } = original;
      const { state } = game;
      dirtyMatch(game);
      assert.equal(state.winCondition, winCondition);
      const timers = () => [
        state.matchTime, state.hero.inventory[0].fullSellTimer, state.hero.modifiers.haste.remaining,
        state.nextRuneAt, state.dayNight.timeUntilSwitch, state.backdoor.radiant.base,
        state.couriers.radiant.cargo[0].fullSellTimer,
      ];
      const before = timers();
      send(host, 'cmd', { name: 'pause' });
      original.tick();
      assert.deepEqual(timers(), before);
      const token = last(guest, 'room').token;
      manager.disconnect(guest);
      original.tick();
      assert.deepEqual(timers(), before);
      const reconnected = mockSocket();
      send(reconnected, 'resume', { token });
      original.tick();
      assert.deepEqual(timers(), before);
      assert.equal(last(reconnected, 'snapshot').state.localSide, 'dire');
      send(host, 'cmd', { name: 'pause' });
      original.tick();
      assert.ok(state.matchTime > before[0]);
      assert.ok(state.hero.inventory[0].fullSellTimer < before[1]);
      if (winCondition === 'blitz') state.score.radiant = WIN_CONDITIONS.blitz.kills;
      else state.entities[winCondition === 'ancient' ? 'direAncient' : 'direT1'].hp = 0;
      original.tick();
      assert.equal(last(reconnected, 'snapshot').state.matchResult.winner, 'radiant');
      send(host, 'rematch', { swap: true });
      send(reconnected, 'rematch', { swap: true });
      assert.notEqual(room.match, original);
      room.match.stop();
      assertFresh(room.match.engine);
      for (const [player, side] of [[host, 'dire'], [reconnected, 'radiant']]) {
        const { state: replica } = last(player, 'snapshot');
        assert.equal(replica.winCondition, winCondition);
        assert.equal(replica.localSide, side);
        assert.equal(replica.matchResult, null);
        assert.deepEqual(replica.trees, []);
        assert.deepEqual(replica.wards, []);
        assert.equal(replica.entities.filter((unit) => unit.structure && unit.alive && unit.team === side).length, 9);
        assert.equal(replica.entities.some((unit) => unit.structure && unit.team !== side), false);
      }
    }
  } finally { manager.close(); }
});
