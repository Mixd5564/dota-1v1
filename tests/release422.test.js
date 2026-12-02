import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { fogFilter } from '../server/fogFilter.js';
import { createRoomManager } from '../server/roomManager.js';
import { magicDamage } from '../src/engine/attributes.js';
import { GAME_VERSION, LEVEL_THRESHOLDS, RAZE } from '../src/engine/config.js';
import { createEngine } from '../src/engine/engine.js';
import { ITEMS } from '../src/engine/items.js';
import { laneToWorld } from '../src/engine/map.js';
import { createMatchStats, getMatchStats } from '../src/engine/matchStats.js';
import { physicalDamage } from '../src/engine/modifiers.js';
import { isInsideCamp, spawnNeutralCamps, updateNeutralSpawns } from '../src/engine/neutrals.js';
import { grantXp } from '../src/engine/progression.js';
import { isPointVisible } from '../src/engine/vision.js';
import { CHANGELOG } from '../src/ui/changelogData.js';
import { renderMatchResults } from '../src/ui/matchResults.js';
import { createLaneMatch } from './laneMatch.js';

const root = new URL('../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root));
const step = 1 / 120;
const stats = (state) => Object.fromEntries(['radiant', 'dire'].map((side) => [side, getMatchStats(state, side)]));

function strike(engine, attacker, target, damage) {
  const { x, y, id: targetId } = target;
  engine.state.projectiles.push({ x, y, targetId, attackerId: attacker.id, damage, speed: 900 });
  engine.update(step);
}

test('duel stats count realized damage, released Razes, farm and every item location; Sandbox reset clears both teams', () => {
  const engine = createEngine({ mode: 'sandbox', botEnabled: false, random: () => .9 });
  const { state } = engine;
  const initial = structuredClone(stats(state));
  assert.ok(engine.sandboxSkipPrematch());
  const { hero, entities: { direHero: rival }, couriers } = state;
  state.nextWaveAt = Infinity;
  const ownCreep = state.creeps.find((unit) => unit.team === hero.team);
  const enemyCreep = state.creeps.find((unit) => unit.team === rival.team);
  Object.assign(hero, laneToWorld(0), { angle: 0 });
  Object.assign(rival, laneToWorld(1500), { hpRegen: 0 });
  Object.assign(enemyCreep, { x: hero.x + RAZE.distances.Q, y: hero.y, hp: 1 });
  Object.assign(ownCreep, { x: hero.x, y: hero.y - 20, hp: 1 });
  grantXp(state, hero, LEVEL_THRESHOLDS[5]);
  assert.ok(engine.levelUpAbility(hero.id, 'raze'));
  assert.ok(engine.castAbility(hero.id, 'Q'));
  engine.update(.55);
  assert.ok(!enemyCreep.alive);
  strike(engine, hero, ownCreep, 100);
  assert.ok(!ownCreep.alive);
  assert.ok(engine.castAbility(hero.id, 'E'));
  engine.update(.55);
  assert.ok(spawnNeutralCamps(state, () => .1));
  const [neutral, secondNeutral] = state.neutrals;
  for (const [index, unit] of [neutral, secondNeutral].entries()) {
    Object.assign(unit, { x: hero.x + RAZE.distances.W, y: hero.y + 20 * index });
  }
  assert.ok(engine.castAbility(hero.id, 'W'));
  engine.update(.55);
  assert.ok(neutral.modifiers.razeStack && secondNeutral.modifiers.razeStack);
  Object.assign(rival, { x: hero.x + 120, y: hero.y });
  hero.inventory[0] = { id: 'cyclone', cooldown: 0 };
  assert.ok(engine.issueCycloneCommand(0, rival.id));
  const itemDamage = magicDamage(rival, ITEMS.cyclone.landingDamage);
  engine.update(ITEMS.cyclone.duration + step);
  const expectedHit = physicalDamage(state, rival, 80);
  strike(engine, hero, rival, 80);
  rival.hp = 5;
  strike(engine, hero, rival, 300);
  for (const [name, hp] of [['T1', 12], ['MeleeBarracks', 15], ['Ancient', 20]]) {
    const target = state.entities['dire' + name];
    Object.assign(target, { hp, hpRegen: 0, requires: [], backdoorGroup: null });
    strike(engine, hero, target, 300);
  }
  const stored = ['boots', 'iron_branch', 'blink_dagger', 'magic_stick'];
  for (const [slot, id] of [[hero.inventory, stored[0]], [hero.backpack, stored[1]],
    [hero.stash, stored[2]], [couriers.radiant.cargo, stored[3]]]) slot[0] = { id };
  hero.hasAghsShard = true;
  hero.gold = 123;
  const { radiant, dire } = stats(state);
  assert.equal(radiant.kills, 1);
  assert.equal(radiant.deaths, 0);
  assert.equal(dire.deaths, 1);
  assert.equal(radiant.level, 6);
  assert.equal(radiant.lastHits, 1);
  assert.equal(radiant.denies, 1);
  assert.equal(radiant.heroDamage, itemDamage + expectedHit + 5);
  assert.equal(radiant.towerDamage, 47);
  assert.equal(radiant.netWorth, 123 + 100 + 1400 + stored.reduce((sum, id) => sum + ITEMS[id].cost, 0));
  assert.deepEqual([radiant.razeAccuracy, radiant.razeHits, radiant.razeCasts], [200 / 3, 2, 3]);
  assert.deepEqual([dire.razeAccuracy, dire.razeHits, dire.razeCasts], [0, 0, 0]);
  const fields = Object.fromEntries(['resultTitle', 'resultReason', 'resultScore', 'resultStats', 'resultTimeline']
    .map((id) => [id, { classList: { toggle() {} } }]));
  renderMatchResults(fields, { ...state, matchResult: { winner: 'radiant', reason: 'kills' } });
  assert.match(fields.resultStats.innerHTML, /67% <small>\(2\/3\)<\/small><\/td>\s*<td>—<\/td>/u);
  engine.resetMatch();
  assert.deepEqual(state.matchStats, createMatchStats());
  assert.deepEqual(stats(state), initial);
});

test('a scheduled camp stack reports its count to the side with vision; empty respawns and manual spawns are silent', () => {
  const { state } = createLaneMatch({ random: () => .1, botEnabled: false });
  const [camp, other] = state.map.camps;
  const point = laneToWorld(camp.along + camp.halfAlong + 45, camp.across);
  const pack = () => state.neutrals.filter(({ campId, alive }) => campId === camp.id && alive);
  const spawnAt = (time) => {
    state.matchTime = time;
    state.soundEvents.length = state.combatTexts.length = 0;
    updateNeutralSpawns(state, () => .1);
  };
  spawnAt(59.99);
  assert.equal(pack().length, 0);
  spawnAt(60);
  const firstPack = pack();
  assert.ok(firstPack.length > 0);
  assert.equal(state.soundEvents.length, 0);
  for (const unit of state.neutrals.filter(({ campId }) => campId === other.id)) unit.alive = false;
  for (const unit of firstPack) Object.assign(unit, point);
  assert.ok(firstPack.every(({ x, y }) => !isInsideCamp(camp, x, y)));
  Object.assign(state.hero, point, { flyingVision: true });
  assert.ok(isPointVisible(state, 'radiant', camp.x, camp.y));
  assert.ok(!isPointVisible(state, 'dire', camp.x, camp.y));
  spawnAt(119.99);
  assert.equal(state.soundEvents.length, 0);
  spawnAt(120);
  assert.equal(pack().length, firstPack.length * 2);
  assert.equal(state.soundEvents.length, 1);
  assert.deepEqual(state.combatTexts, [{
    campId: camp.id, x: camp.x, y: camp.y, stackCount: 2, text: 'Стак!', kind: 'camp_stack', age: 0,
  }]);
  assert.deepEqual(fogFilter(state, 'radiant').combatTexts, state.combatTexts);
  assert.deepEqual(fogFilter(state, 'radiant').soundEvents.map(({ id }) => id), ['camp_stack']);
  assert.equal(fogFilter(state, 'dire').combatTexts.length, 0);
  assert.equal(fogFilter(state, 'dire').soundEvents.length, 0);
  for (const unit of pack()) Object.assign(unit, point);
  spawnAt(180);
  assert.equal(state.combatTexts[0].stackCount, 3);
  for (const unit of pack()) unit.alive = false;
  spawnAt(240);
  assert.ok(pack().length > 0);
  assert.equal(state.combatTexts.length, 0);
  assert.equal(state.soundEvents.length, 0);
  for (const unit of pack()) Object.assign(unit, point);
  assert.ok(spawnNeutralCamps(state, () => .1));
  assert.equal(pack().length, firstPack.length * 2);
  assert.equal(state.combatTexts.length, 0);
  assert.equal(state.soundEvents.length, 0);
});

test('both clients get final stats on victory and fresh match state on rematch', (t) => {
  const manager = createRoomManager();
  t.after(() => manager.close());
  function peer() {
    return { readyState: 1, bufferedAmount: 0, messages: [], send(json) { this.messages.push(JSON.parse(json)); } };
  }
  const host = peer(), guest = peer();
  manager.handle(host, { type: 'create', winCondition: 'blitz' });
  const { code } = host.messages.at(-1);
  manager.handle(guest, { type: 'join', code });
  manager.handle(host, { type: 'prematch', skip: true });
  manager.handle(host, { type: 'ready' });
  manager.handle(guest, { type: 'ready' });
  manager.handle(host, { type: 'start' });
  const room = manager.rooms.get(code);
  const { engine } = room.match;
  const initial = stats(engine.state);
  const initialCounters = structuredClone(engine.state.matchStats);
  const { state } = engine;
  const { hero, entities: { direHero: rival } } = state;
  Object.assign(rival, { x: hero.x + 10, y: hero.y, gold: 9876, lastHits: 13, denies: 7 });
  hero.hasAghsShard = true;
  state.matchStats.dire.razeCasts = 9;
  const ongoing = fogFilter(state, 'radiant');
  assert.equal(ongoing.resultStats, null);
  assert.equal(ongoing.matchStats, null);
  const visibleRival = ongoing.entities.find(({ id }) => id === rival.id);
  for (const key of ['gold', 'lastHits', 'denies', 'stash']) assert.ok(!(key in visibleRival));
  rival.hp = 5;
  strike(engine, hero, rival, 300);
  room.match.tick();
  for (const player of [host, guest]) {
    const snapshot = player.messages.at(-1);
    assert.equal(snapshot.type, 'snapshot');
    assert.equal(snapshot.state.matchResult.winner, 'radiant');
    assert.deepEqual(snapshot.state.resultStats, stats(state));
    assert.equal(snapshot.state.resultStats.dire.lastHits, 13);
    assert.equal(snapshot.state.resultStats.dire.razeCasts, 9);
  }
  manager.handle(host, { type: 'rematch', swap: true });
  manager.handle(guest, { type: 'rematch', swap: true });
  assert.notEqual(room.match.engine, engine);
  assert.deepEqual(room.match.engine.state.matchStats, initialCounters);
  assert.deepEqual(stats(room.match.engine.state), initial);
  assert.equal(host.messages.at(-1).state.localSide, 'dire');
  assert.equal(guest.messages.at(-1).state.localSide, 'radiant');
  assert.equal(host.messages.at(-1).state.resultStats, null);
});

test('patch 4.2.2 remains in the changelog and all 49 protected files retain their SHA-256', () => {
  assert.equal(CHANGELOG.find(({ version }) => version === '4.2.2').type, 'patch');
  assert.equal(CHANGELOG[0].version, GAME_VERSION);
  assert.equal(JSON.parse(read('package.json')).version, GAME_VERSION);
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(lock.version, GAME_VERSION);
  assert.equal(lock.packages[''].version, GAME_VERSION);
  const manifest = read('tests/protected-assets.sha256').toString().trim().split(/\r?\n/u);
  manifest.push(
    'a8bd7df2c6b3abda2fe6b5cf61d12545b14e2bd62d2442fefa960e4dd08a19e7  public/assets/icons/aghanims_shard.png',
    'a2e37040d90d987932686105567dd963f18caedd498f03ae26f0f10f9e20634f  public/assets/icons/ultimate_scepter.png',
  );
  assert.equal(manifest.length, 49);
  const paths = readdirSync(new URL('public/assets/icons/', root)).filter((name) => /\.(png|svg)$/u.test(name))
    .map((name) => 'public/assets/icons/' + name).filter((path) => manifest.some((row) => row.endsWith('  ' + path)));
  assert.deepEqual(manifest.map((row) => row.split('  ')[1]).sort(), [...paths, 'src/ui/labels.js'].sort());
  for (const row of manifest) {
    const [sha, file] = row.split('  ');
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), sha, file);
  }
});
