import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { Scene } from 'three';
import { fogFilter } from '../server/fogFilter.js';
import { updateAbilities, WAVE_RANGE } from '../src/engine/abilities.js';
import { AGHANIM, BOT_THINK_INTERVALS, GAME_VERSION, RAZE, REQUIEM_FEAR } from '../src/engine/config.js';
import { CREEP_AGGRO_RANGE, chooseCreepTarget, updateWaves } from '../src/engine/creeps.js';
import { laneToWorld } from '../src/engine/map.js';
import { distanceBetween } from '../src/engine/movement.js';
import { getMoveSpeed } from '../src/engine/modifiers.js';
import { campBlocker, spawnNeutralCamps } from '../src/engine/neutrals.js';
import { effects } from '../src/render3d/effects3d.js';
import { overlay } from '../src/render3d/overlay2d.js';
import { CHANGELOG } from '../src/ui/changelogData.js';
import { formatRegen } from '../src/ui/hud.js';
import { createLaneMatch } from './laneMatch.js';

const bytes = (file) => readFileSync(new URL('../' + file, import.meta.url));
const read = (file) => bytes(file).toString('utf8');
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} vs ${b}`);
const setup = (options = {}) => {
  const game = createLaneMatch({ random: () => .9, botEnabled: false, ...options });
  game.state.nextWaveAt = Infinity;
  game.state.trees = [];
  return game;
};
function place(game, hero, point) {
  Object.assign(hero, point);
  game.issueStopCommand(hero.id);
}

for (const difficulty of Object.keys(BOT_THINK_INTERVALS)) {
  test(`${difficulty} strafes between attacks along the player's flank`, () => {
    const game = setup({ botEnabled: true, botDifficulty: difficulty });
    const { state: { hero, entities: { direHero: bot } } } = game;
    place(game, hero, laneToWorld(30));
    place(game, bot, laneToWorld(210));
    hero.angle = -Math.PI / 4;
    bot.mana = 0;
    bot.cooldownRemaining = 2;
    const from = { x: bot.x, y: bot.y };
    game.update(.02);
    const dx = bot.targetX - from.x, dy = bot.targetY - from.y;
    assert.ok(Math.abs(dx + dy) > 40);
    assert.ok(Math.abs(dx - dy) < Math.abs(dx + dy));
  });
}

test('hard and unfair bots leave a visible Shadowraze while it is being cast', () => {
  for (const botDifficulty of ['hard', 'unfair']) {
    const game = setup({ botEnabled: true, botDifficulty });
    const { state, state: { hero, entities: { direHero: bot } } } = game;
    place(game, hero, laneToWorld(110));
    place(game, bot, laneToWorld(215, 54));
    hero.angle = -Math.PI / 4;
    bot.angle = Math.PI / 4;
    bot.mana = 0;
    hero.abilities.raze = 1;
    assert.ok(game.castAbility(hero.id, 'Q'));
    const origin = laneToWorld(110 + RAZE.distances.Q);
    assert.ok(distanceBetween(bot, origin) < RAZE.radius);
    game.update(hero.casting.castPoint + .01);
    assert.equal(state.razeBursts.length, 1);
    assert.ok(distanceBetween(bot, origin) > RAZE.radius);
    assert.equal(bot.modifiers.razeStack, undefined);
  }
});

for (const botDifficulty of ['medium', 'hard', 'unfair']) {
  test(`${botDifficulty} orders regen and equipment into the courier before receiving it in mid`, () => {
    const game = setup({ mode: 'sandbox', botEnabled: true, botDifficulty });
    const { state, state: { hero, entities: { direHero: bot }, couriers: { dire: courier } } } = game;
    place(game, hero, laneToWorld(-1400));
    place(game, bot, laneToWorld(210));
    bot.gold = 2800;
    game.update(.04);
    assert.equal(courier.status, 'delivering');
    assert.ok(courier.cargo.some(({ id }) => id === 'tango'));
    assert.ok(bot.inventory.every((item) => item?.id !== 'tango'));
    assert.ok(distanceBetween(courier, bot) > 700);
    assert.equal(courier.boostUntil > state.matchTime, botDifficulty !== 'medium');
    let delivery = false;
    for (let second = 0; second < 34; second++) {
      game.update(1);
      delivery ||= bot.inventory.some((item) => item?.id === 'tango');
    }
    assert.ok(delivery);
    assert.ok(bot.inventory.some((item) => item?.id === 'bottle'));
  });
}

test('sandbox freeze suspends the bot and its courier without spending its resources', () => {
  const game = setup({ mode: 'sandbox', botEnabled: true, botDifficulty: 'unfair' });
  const { state, state: { entities: { direHero: bot }, couriers: { dire: courier } } } = game;
  game.update(.02);
  assert.equal(courier.status, 'delivering');
  assert.ok(game.sandboxToggleFreezeBot());
  const before = [bot.x, bot.y, courier.x, courier.y, courier.cargo.length, state.matchStats.dire.goldSpent];
  game.update(2);
  assert.deepEqual([bot.x, bot.y, courier.x, courier.y, courier.cargo.length, state.matchStats.dire.goldSpent], before);
  assert.equal(bot.casting, null);
});

function waveGame() {
  const game = setup();
  const { state } = game;
  state.nextWaveAt = state.matchTime;
  updateWaves(state, 0);
  state.nextWaveAt = Infinity;
  return game;
}

test('lane creeps acquire targets in defense and combat priority order', () => {
  const { state } = waveGame();
  const { radiantHero, direHero } = state.entities;
  const [observer, ally] = state.creeps;
  const [close, defender, duel] = state.creeps.filter((u) => u.team === 'dire');
  for (const [unit, across] of [[observer, 0], [close, 40], [ally, 100], [duel, 126],
    [radiantHero, 180], [defender, 180], [direHero, 220]]) Object.assign(unit, laneToWorld(0, across));
  direHero.attackTargetId = radiantHero.id;
  defender.attackTargetId = radiantHero.id;
  duel.attackTargetId = ally.id;
  assert.equal(chooseCreepTarget(state, observer), direHero);
  direHero.attackTargetId = null;
  assert.equal(chooseCreepTarget(state, observer), defender);
  defender.attackTargetId = null;
  assert.equal(chooseCreepTarget(state, observer), duel);
  duel.attackTargetId = null;
  assert.equal(chooseCreepTarget(state, observer), close);
});

test('285-range aggro, 2.3-second lease, 3-second cooldown, A-click deaggro and invisibility', () => {
  const game = waveGame();
  const { state, state: { hero, entities: { direHero: rival, direT1: tower } } } = game;
  const [aggro, edge] = state.creeps.filter((u) => u.team === 'dire');
  const [ally] = state.creeps;
  place(game, hero, laneToWorld(0, 0));
  place(game, rival, laneToWorld(0, 120));
  Object.assign(aggro, laneToWorld(0, CREEP_AGGRO_RANGE));
  Object.assign(edge, laneToWorld(0, CREEP_AGGRO_RANGE + .1));
  Object.assign(ally, laneToWorld(0, CREEP_AGGRO_RANGE - 25));
  Object.assign(tower, laneToWorld(0, 255), { attackTargetId: hero.id, trueSight: 0 });
  game.issueAttackCommand(rival.id, false, hero.id);
  assert.equal(aggro.aggroTargetId, hero.id);
  assert.equal(edge.aggroTargetId, null);
  near(aggro.aggroUntil - state.matchTime, 2.3);
  near(hero.creepAggroReadyAt - state.matchTime, 3);
  game.issueAttackCommand(ally.id, true, hero.id);
  assert.equal(aggro.aggroTargetId, null);
  assert.equal(aggro.attackTargetId, ally.id);
  assert.equal(tower.attackTargetId, ally.id);
  state.matchTime += 2.8;
  game.issueAttackCommand(rival.id, false, hero.id);
  assert.equal(aggro.aggroTargetId, null);
  state.matchTime += .2;
  game.issueAttackCommand(rival.id, false, hero.id);
  assert.equal(aggro.aggroTargetId, hero.id);
  hero.modifiers.invis = { remaining: 20 };
  assert.notEqual(chooseCreepTarget(state, aggro), hero);
  assert.equal(aggro.aggroTargetId, null);
  delete hero.modifiers.invis;
  state.matchTime += 3;
  game.issueAttackCommand(rival.id, false, hero.id);
  assert.equal(aggro.aggroTargetId, hero.id);
  Object.assign(hero, state.couriers.radiant.base);
  assert.notEqual(chooseCreepTarget(state, aggro), hero);
  assert.equal(aggro.aggroTargetId, null);
});

test('neutral proximity pulls a camp, next minute stacks, and returning priests keep their mana', () => {
  const game = setup({ mode: 'sandbox' });
  const { state, state: { hero } } = game;
  const camp = state.map.camps[0];
  spawnNeutralCamps(state, () => .9);
  const pack = state.neutrals.filter((u) => u.campId === camp.id);
  const priest = pack.find((u) => u.variant === 'trollPriest');
  state.matchTime = 54;
  place(game, hero, { x: priest.x + 55, y: priest.y });
  game.update(.02);
  assert.ok(pack.every((unit) => unit.aggroTargetId === hero.id));
  place(game, hero, laneToWorld(camp.along - 420, camp.across));
  game.update(5);
  assert.equal(campBlocker(state, camp), undefined);
  game.update(1);
  assert.equal(state.neutrals.filter((u) => u.campId === camp.id && u.alive).length, 6);
  place(game, hero, laneToWorld(camp.along - 1300, camp.across));
  priest.hp -= 60;
  const mana = priest.mana;
  game.update(.02);
  assert.equal(priest.returning, true);
  assert.ok(priest.mana >= mana);
  game.update(7);
  assert.ok(pack.every((unit) => !unit.returning && distanceBetween(unit, unit.home) < 1e-6));
});

test('Aghanim returns to the fixed origin after an actual Blink, damages the hero and heals the caster', () => {
  const game = setup({ mode: 'multiplayer' });
  const { state, state: { hero, entities: { direHero: rival } } } = game;
  const origin = laneToWorld(0);
  place(game, hero, origin);
  place(game, rival, laneToWorld(0, 900));
  hero.inventory[0] = { id: AGHANIM.scepter.id };
  hero.inventory[1] = { id: 'blink_dagger', cooldown: 0 };
  Object.assign(hero, { souls: 1, angle: -Math.PI / 4, hp: 300, hpRegen: 0, mana: 500 });
  hero.abilities.requiem = 1;
  assert.ok(game.castAbility(hero.id, 'R'));
  game.update(hero.casting.castPoint);
  assert.equal(state.soulWaves.length, 1);
  const [wave] = state.soulWaves;
  assert.deepEqual([wave.originX, wave.originY], [origin.x, origin.y]);
  const blink = laneToWorld(0, -315);
  assert.ok(game.issueBlinkCommand(1, blink.x, blink.y, hero.id));
  assert.ok(distanceBetween(hero, origin) > 250);
  game.update(WAVE_RANGE / 420 + .01);
  assert.equal(wave.returning, true);
  near(wave.damage, 80 * AGHANIM.scepter.returnDamage);
  place(game, rival, laneToWorld(370));
  rival.hpRegen = 0;
  const hp = rival.hp, hpHero = hero.hp;
  for (let i = 0; i < 24 && rival.hp === hp; i++) game.update(.02);
  assert.ok(rival.hp < hp);
  near(hero.hp - hpHero, hp - rival.hp);
  assert.ok(rival.modifiers.fear.remaining > 0);
  assert.ok(state.itemEffects.some((cue) => cue.id === 'requiem_heal' && cue.unitId === hero.id));
  game.update(.99);
  assert.equal(state.soulWaves.length, 0);
  const cue = state.itemEffects.find((effect) => effect.id === 'requiem_collapse');
  assert.deepEqual([cue.x, cue.y], [origin.x, origin.y]);
});

test('Fear stacks from both directions, caps, breaks TP, rejects orders and runs towards the fountain', () => {
  const game = setup({ mode: 'multiplayer' });
  const { state, state: { hero, entities: { direHero: rival, direFountain: fountain } } } = game;
  place(game, hero, laneToWorld(30));
  place(game, rival, laneToWorld(120, 15));
  rival.inventory[0] = { id: 'enchanted_mango', charges: 1, cooldown: 0 };
  rival.abilities.raze = 1;
  assert.ok(game.issueTpToFountain(rival.id));
  for (let n = 1; n <= 5; n++) {
    const wave = { x: rival.x, y: rival.y, angle: 0, returning: n % 2 === 0,
      distance: 45, radius: 40, damage: 1, casterId: hero.id, casterDeaths: 0,
      hitIds: new Set(), originX: rival.x + 320, originY: rival.y };
    state.soulWaves.length = 0;
    state.soulWaves.push(wave);
    updateAbilities(state, .01, () => 0, () => {});
    near(rival.modifiers.fear.remaining, Math.min(REQUIEM_FEAR.cap, n * REQUIEM_FEAR.perWave));
  }
  assert.equal(rival.tpChannel, null);
  assert.equal(game.issueTpToFountain(rival.id), false);
  assert.equal(game.castAbility(rival.id, 'Q'), false);
  assert.equal(game.useItem(rival.id, 0), false);
  game.issueAttackCommand(hero.id, false, rival.id);
  game.issueMoveCommand(hero.x, hero.y, rival.id);
  assert.equal(rival.attackTargetId, null);
  assert.ok(getMoveSpeed(rival) < rival.moveSpeed);
  for (const side of ['radiant', 'dire']) {
    const view = fogFilter(state, side).entities.find((entity) => entity.id === rival.id);
    near(view.fearRemaining, 2.15);
    near(view.fearTotal, 2.15);
  }
  state.soulWaves.length = 0;
  const distance = distanceBetween(rival, fountain);
  game.update(.2);
  assert.ok(distanceBetween(rival, fountain) < distance);
  place(game, hero, state.couriers.radiant.base);
  assert.ok(!fogFilter(state, 'radiant').entities.some((entity) => entity.id === rival.id));
});

test('Fear and Requiem warmup reuses the scene pool and regen always includes a sign', () => {
  const { state } = setup();
  const scene = new Scene();
  const draw = effects(scene);
  const count = scene.children.length;
  draw.setGraphics({ preset: 'low', particleDensity: 40 });
  for (let i = 0; i < 2; i++) {
    draw.warmup(state);
    assert.ok(scene.children.some((mesh) => mesh.isInstancedMesh && mesh.geometry.hasAttribute('wave') && mesh.count > 0));
    draw.clear();
    assert.equal(scene.children.length, count);
  }
  assert.deepEqual([formatRegen(11.25), formatRegen(0), formatRegen(-2.31)], ['+11.3', '+0.0', '-2.3']);
});

test('Fear badge stays above both HP bars and clear of combat text in a close fight', () => {
  const { state, state: { hero, entities: { direHero: rival } } } = setup();
  Object.assign(hero, laneToWorld(0));
  Object.assign(rival, { x: hero.x + 1, y: hero.y });
  hero.modifiers.fear = { remaining: .6, duration: .7 };
  state.combatTexts = [{ kind: 'damage', text: '-60', x: hero.x, y: hero.y, age: 0 }];
  const labels = [];
  const context = {
    setTransform() {}, fillRect() {}, clearRect() {}, drawImage() {}, strokeText() {},
    createLinearGradient: () => ({ addColorStop() {} }),
    measureText: () => ({ width: 23 }),
    fillText(text, x, y) { labels.push({ text, x, y }); },
  };
  const draw = overlay({ getContext: () => context, ownerDocument: { createElement: () => ({ getContext: () => context }) } });
  draw.resize(844, 390, 1);
  draw.draw(state, {
    width: 844, height: 390,
    worldToScreen(x, _y, height, point) {
      point.x = 400;
      point.y = height === 39 ? 65 : x === hero.x ? 105 : 82;
      return point;
    },
  }, new Map([[hero, { top: 50 }], [rival, { top: 50 }]]));
  const status = labels.find(({ text }) => text === 'СТРАХ');
  const damage = labels.find(({ text }) => text === '-60');
  assert.ok(status.y + 8 < 82 - 18);
  assert.ok(Math.abs(damage.x - status.x) > 61 || Math.abs(damage.y - status.y) > 12);
});

test('4.5.0 metadata, 63 protected hashes and engine isolation', () => {
  const pkg = JSON.parse(read('package.json')), lock = JSON.parse(read('package-lock.json'));
  assert.deepEqual([GAME_VERSION, pkg.version, lock.version, lock.packages[''].version, CHANGELOG[0].version],
    Array(5).fill(GAME_VERSION));
  assert.equal(CHANGELOG.find(({ version }) => version === '4.5.0')?.type, 'minor');
  assert.equal(pkg.author, 'Mixd');
  assert.match(read('index.html'), /<meta name="author" content="Mixd">/);
  assert.doesNotMatch(read('index.html').split('<body>')[1], /Mixd/i);
  const files = (dir) => readdirSync(new URL('../' + dir, import.meta.url), { recursive: true });
  for (const file of files('src/ui/').filter((file) => file.endsWith('.js'))) assert.doesNotMatch(read('src/ui/' + file), /Mixd/i);
  const digest = new Map(read('tests/release430-protected.sha256').trim().split(/\r?\n/).map((line) => line.split('  ').reverse()));
  const icons = files('public/assets/icons/').map((file) => 'public/assets/icons/' + file);
  assert.equal(digest.size, 63);
  assert.deepEqual([...icons.filter((file) => digest.has(file)), 'src/ui/labels.js'].sort(), [...digest.keys()].sort());
  for (const [file, hash] of digest) assert.equal(createHash('sha256').update(bytes(file)).digest('hex'), hash, file);
  for (const file of files('src/engine/').filter((file) => file.endsWith('.js'))) {
    assert.doesNotMatch(read('src/engine/' + file), /\b(?:window|document|localStorage|canvas|ctx|AudioContext|Audio|WebSocket|three|ws|https?)\b/, file);
  }
});
