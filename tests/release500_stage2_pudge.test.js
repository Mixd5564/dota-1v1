import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { applyCommand } from '../server/commands.js';
import { fogFilter } from '../server/fogFilter.js';
import { createRoomManager } from '../server/roomManager.js';
import { getAbilityStats } from '../src/engine/abilities.js';
import { getAttribute, magicDamage } from '../src/engine/attributes.js';
import { GAME_VERSION } from '../src/engine/config.js';
import { createEngine } from '../src/engine/engine.js';
import { createUnit } from '../src/engine/entities.js';
import { getHeroDef } from '../src/engine/heroes/index.js';
import { graftStrength } from '../src/engine/heroes/pudge.js';
import { laneToWorld } from '../src/engine/map.js';
import { getEffectiveHpRegen, getMoveSpeed, restoreHealth } from '../src/engine/modifiers.js';
import { distanceBetween } from '../src/engine/movement.js';
import { grantXp } from '../src/engine/progression.js';
import { CHANGELOG } from '../src/ui/changelogData.js';

const hook = 'meat_hook', rot = 'rot', heap = 'flesh_heap', bite = 'dismember';
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < .001, `${actual} ≈ ${expected}`);
const position = (unit, point) => Object.assign(unit, point, { targetX: point.x, targetY: point.y });
const advanceUntil = (engine, predicate) => {
  for (let i = 0; i < 250 && !predicate(); i++) engine.update(.01);
  assert.ok(predicate());
};

function duel(distance = 310, options = {}) {
  const game = createEngine({ mode: 'sandbox', radiantHeroId: 'pudge', botEnabled: false, ...options });
  const { state } = game;
  const pudge = state.hero, target = state.entities.direHero;
  position(pudge, laneToWorld(-110));
  position(target, laneToWorld(distance - 110));
  for (const hero of [pudge, target]) hero.hpRegen = hero.manaRegen = 0;
  return { game, state, pudge, target };
}

test('Pudge is playable and has a strength-based instant melee impact', () => {
  const { game, state, pudge, target } = duel(76);
  const def = getHeroDef(pudge.heroId);
  assert.equal(def.playable, true);
  assert.equal(def.attackType, 'melee');
  assert.equal(def.primaryAttribute, 'str');
  assert.equal(pudge.attackRange, 99.75);
  assert.equal(pudge.moveSpeed, 280);
  assert.equal(pudge.baseAttackTime, 1.7);
  assert.equal(pudge.armor, 0);
  assert.equal(pudge.attackDamage, 70);
  assert.deepEqual(['str', 'agi', 'int'].map((key) => getAttribute(pudge, key).base), [25, 14, 16]);
  assert.deepEqual(def.attributeGrowth, { str: 3, agi: 1.4, int: 1.8 });
  game.issueAttackCommand(target.id);
  game.update(.96);
  assert.ok(target.hp < target.maxHp);
  assert.ok(!state.projectiles.some((shot) => shot.attackerId === pudge.id));
});

test('Meat Hook turns back at the configured distance for each rank', () => {
  for (const [rank, reach] of [484.5, 498.75, 513, 527.25].entries()) {
    const { game, state, pudge, target } = duel(800);
    pudge.abilities[hook] = rank + 1;
    assert.ok(game.issueHookCommand(pudge.id, target.x, target.y));
    const shot = state.hooks[0];
    assert.equal(shot.range, reach);
    game.update(reach / shot.speed);
    assert.equal(shot.returning, true);
    close(Math.hypot(shot.x - shot.originX, shot.y - shot.originY), reach);
    assert.equal(shot.targetId, undefined);
  }
});

for (const channel of ['TP', 'Requiem']) {
  test(`Meat Hook hits an invisible enemy, applies pure damage, pulls to launch point and cancels ${channel}`, () => {
    const { game, state, pudge, target } = duel();
    assert.ok(game.levelUpAbility(pudge.id, hook));
    target.modifiers.invis = { remaining: 40 };
    if (channel === 'TP') target.tpChannel = { remaining: 3, destination: laneToWorld(600) };
    else target.casting = { slot: 'R', remaining: 3, castPoint: 3 };
    const origin = { x: pudge.x, y: pudge.y };
    const hp = target.hp;
    assert.ok(game.issueHookCommand(pudge.id, target.x, target.y));
    advanceUntil(game, () => Boolean(target.modifiers.hookPull));
    close(target.hp, hp - 150);
    assert.equal(target.tpChannel, null);
    assert.equal(target.casting, null);
    assert.equal(state.hooks[0].targetId, target.id);
    const initial = distanceBetween(target, origin);
    game.update(.07);
    const pulling = distanceBetween(target, origin);
    assert.ok(pulling > 0 && pulling < initial);
    advanceUntil(game, () => !state.hooks.length);
    close(distanceBetween(target, origin), 0);
    assert.equal(target.modifiers.hookPull, undefined);
  });
}

for (const [type, team] of [['creep', 'dire'], ['neutral', 'neutral'], ['creep', 'radiant']]) {
  test(`hook handles ${team} ${type} before the hero`, () => {
    const { game, state, pudge, target } = duel();
    pudge.abilities[hook] = 1;
    const creep = createUnit('test-unit', type, team, laneToWorld(70), {
      maxHp: 1200, radius: 11, xpBounty: 40, goldBounty: 33, armor: 0,
    });
    creep.modifiers.stun = { remaining: 4 };
    state.units.push(creep);
    state.entities[creep.id] = creep;
    const gold = pudge.gold;
    assert.ok(game.issueHookCommand(pudge.id, target.x, target.y));
    advanceUntil(game, () => state.hooks[0]?.returning);
    assert.equal(creep.alive, team === 'radiant');
    assert.equal(pudge.gold, gold + (team === 'radiant' ? 0 : 33));
    assert.equal(pudge.xp, team === 'radiant' ? 0 : 40);
    assert.equal(target.hp, target.maxHp);
    if (creep.alive) {
      advanceUntil(game, () => !state.hooks.length);
      close(distanceBetween(creep, pudge), 0);
    }
  });
}

test('hook ignores buildings and reels a rune into the Bottle with a full mana refund', () => {
  const { game, state, pudge, target } = duel(540);
  pudge.abilities[hook] = 1;
  pudge.inventory[0] = { id: 'bottle', charges: 0, cooldown: 0 };
  position(state.entities.direT1, laneToWorld(265));
  state.entities.direT1.modifiers.stun = { remaining: 4 };
  const rune = { ...laneToWorld(210), id: 'test-rune', type: 'dd' };
  state.runes[0] = rune;
  const mana = pudge.mana;
  assert.ok(game.issueHookCommand(pudge.id, target.x, target.y));
  assert.equal(pudge.mana, mana - 110);
  advanceUntil(game, () => !state.hooks.length);
  assert.equal(state.runes[0], null);
  assert.equal(pudge.inventory[0].storedRune, 'dd');
  assert.equal(pudge.mana, mana);
  assert.equal(target.hp, target.maxHp);
});

test('Rot toggles, applies magic damage and slow, and reaches a nonlethal 1 HP', () => {
  const { game, pudge, target } = duel(105);
  pudge.abilities[rot] = 1;
  const mana = pudge.mana;
  pudge.hp = 2;
  const hp = target.hp;
  assert.ok(game.castAbility(pudge.id, 'W'));
  game.update(.2);
  close(target.hp, hp - magicDamage(target, 6));
  close(getMoveSpeed(target), target.moveSpeed * .86);
  assert.equal(pudge.hp, 1);
  assert.equal(pudge.mana, mana);
  assert.ok(game.castAbility(pudge.id, 'W'));
  game.update(.21);
  close(target.hp, hp - magicDamage(target, 6));
  assert.equal(target.modifiers.rotSlow, undefined);
});

test('Scepter extends Rot and suppresses regeneration and healing of enemies', () => {
  const { game, pudge, target } = duel(205);
  pudge.abilities[rot] = 1;
  const normal = getAbilityStats(pudge, 'W');
  pudge.inventory[0] = { id: 'ultimate_scepter', cooldown: 0 };
  const scepter = getAbilityStats(pudge, 'W');
  close(scepter.radius - normal.radius, 200 * .57);
  assert.equal(scepter.dps - normal.dps, 100);
  game.castAbility(pudge.id, 'W');
  const hp = target.hp;
  game.update(.2);
  close(target.hp, hp - magicDamage(target, 26));
  target.hp = 400;
  target.hpRegen = 10;
  assert.equal(getEffectiveHpRegen(target), 8);
  restoreHealth(target, 50);
  assert.equal(target.hp, 440);
});

test('Flesh Heap absorbs both Rot ticks and incoming attacks, then expires after seven seconds', () => {
  const { game, pudge, target } = duel(76, { direHeroId: 'pudge' });
  pudge.abilities[heap] = 1;
  pudge.abilities[rot] = 1;
  assert.ok(game.castAbility(pudge.id, 'E'));
  assert.equal(pudge.modifiers.fleshHeap.remaining, 7);
  const hp = pudge.hp;
  game.castAbility(pudge.id, 'W');
  game.update(.2);
  assert.equal(pudge.hp, hp);
  game.castAbility(pudge.id, 'W');
  game.issueAttackCommand(pudge.id, false, target.id);
  assert.equal(target.attackTargetId, pudge.id);
  game.update(.95);
  close(pudge.hp, hp - (70 - 7));
  game.issueStopCommand(target.id);
  game.update(5.85);
  assert.equal(pudge.modifiers.fleshHeap, undefined);
});

test('Dismember draws in and stuns the target, deals strength-based DPS and heals; Rot is independent', () => {
  const { game, pudge, target } = duel(78);
  pudge.abilities[bite] = 1;
  pudge.abilities[rot] = 1;
  const startHp = target.hp;
  pudge.hp = 310;
  target.tpChannel = { remaining: 3 };
  assert.ok(game.issueDismemberCommand(target.id, pudge.id));
  assert.equal(target.tpChannel, null);
  assert.equal(target.modifiers.dismembered.remaining, 3);
  assert.ok(!game.issueHookCommand(target.id, pudge.x, pudge.y));
  assert.ok(game.castAbility(pudge.id, 'W'));
  assert.equal(pudge.casting.kind, 'dismember');
  assert.ok(game.castAbility(pudge.id, 'W'));
  game.update(.5);
  const damage = magicDamage(target, (60 + .3 * 25) * .5);
  close(target.hp, startHp - damage);
  close(pudge.hp, 310 + damage);
  assert.ok(distanceBetween(pudge, target) < 70);
  game.update(2.5);
  assert.equal(pudge.casting, null);
  assert.equal(target.modifiers.dismembered, undefined);
});

for (const interruption of ['fear', 'cyclone', 'stun', 'move', 'stop']) {
  test(`Dismember releases immediately on ${interruption}`, () => {
    const { game, pudge, target } = duel(70);
    pudge.abilities[bite] = 1;
    assert.ok(game.issueDismemberCommand(target.id, pudge.id));
    if (interruption === 'move') game.issueMoveCommand(...Object.values(laneToWorld(-220)).slice(0, 2));
    else if (interruption === 'stop') game.issueStopCommand();
    else pudge.modifiers[interruption] = { remaining: 1 };
    game.update(.015);
    assert.equal(pudge.casting, null);
    assert.equal(target.modifiers.dismembered, undefined);
  });
}

test('Shard extends Dismember and cuts cooldown; creeps receive the six-second channel', () => {
  const { game, state, pudge } = duel(220);
  pudge.abilities[bite] = 1;
  const normal = getAbilityStats(pudge, 'R');
  pudge.hasAghsShard = true;
  const upgraded = getAbilityStats(pudge, 'R');
  close(upgraded.range - normal.range, 150 * .57);
  assert.equal(normal.cooldown - upgraded.cooldown, 5);
  const creep = createUnit('test-neutral', 'neutral', 'neutral', laneToWorld(35), { maxHp: 900, radius: 14 });
  state.units.push(creep);
  state.entities[creep.id] = creep;
  assert.ok(game.issueDismemberCommand(creep.id, pudge.id));
  assert.equal(pudge.casting.duration, 6);
  assert.equal(pudge.abilityCooldowns.R, 25);
});

test('Graft Flesh survives death, scales with rank and talents, and updates strength-derived stats', () => {
  const { game, pudge, target } = duel(251);
  pudge.abilities[hook] = 1;
  const { maxHp, attackDamage } = pudge;
  target.hp = 40;
  assert.ok(game.issueHookCommand(pudge.id, target.x, target.y));
  advanceUntil(game, () => !target.alive);
  assert.equal(pudge.graftFleshStacks, 1);
  close(graftStrength(pudge), 1.1);
  close(pudge.maxHp, maxHp + 1.1 * 22);
  close(pudge.attackDamage, attackDamage + 1.1);
  pudge.hp = 0;
  game.update(.01);
  assert.equal(pudge.graftFleshStacks, 1);
  grantXp(game.state, pudge, 100000);
  assert.ok(game.levelUpAbility(pudge.id, bite));
  close(graftStrength(pudge), 1.4);
  assert.ok(game.learnTalent(pudge.id, 25, 'left'));
  close(graftStrength(pudge), 2.1);
  game.sandboxMaxSouls();
  assert.equal(pudge.graftFleshStacks, 11);
});

test('blind mixed picks are independent at launch and belong to the same players after a swapped rematch', (t) => {
  for (const legacyMirror of [true, false]) {
    const manager = createRoomManager();
    t.after(manager.close);
    function client() {
      const received = [];
      const socket = { readyState: 1, bufferedAmount: 0, send: (msg) => received.push(JSON.parse(msg)) };
      return {
        send: (type, options) => manager.handle(socket, { type, ...options }),
        last: (type) => received.findLast((msg) => msg.type === type),
      };
    }
    const host = client(), guest = client();
    host.send('create', { mirrorOnly: legacyMirror });
    const { code } = host.last('room');
    guest.send('join', { code });
    guest.send('ready', { heroId: 'pudge', ready: true });
    assert.equal(host.last('start'), undefined);
    assert.ok(host.last('room').players.every((player) => !Object.hasOwn(player, 'heroId')));
    assert.equal(host.last('room').heroId, 'shadow_fiend');
    host.send('ready', { heroId: 'shadow_fiend', ready: true });
    for (const seat of [host, guest]) {
      const start = seat.last('start');
      assert.deepEqual([start.radiantHeroId, start.direHeroId], ['shadow_fiend', 'pudge']);
      assert.equal(start.mirrorOnly, false);
      assert.equal(start.drawnHeroId, null);
      seat.send('loaded', { matchId: start.matchId });
    }
    assert.equal(guest.last('snapshot').state.entities.find(({ id }) => id === 'direHero').heroId, 'pudge');
    const { match } = manager.rooms.get(code);
    match.forfeit('dire');
    host.send('rematch', { swap: true });
    guest.send('rematch', { swap: true });
    const rematch = host.last('start');
    assert.notEqual(rematch.matchId, match.id);
    assert.deepEqual([rematch.side, rematch.radiantHeroId, rematch.direHeroId], ['dire', 'pudge', 'shadow_fiend']);
    assert.equal(rematch.mirrorOnly, false);
    assert.equal(rematch.drawnHeroId, null);
  }
});

test('Pudge commands are authoritative and the Pudge snapshot redacts nonvisible attachments', () => {
  const { game, state, pudge, target } = duel(310);
  pudge.abilities[hook] = 1;
  target.modifiers.invis = { remaining: 30 };
  assert.equal(applyCommand(game, 'dire', 'issueHookCommand', [target.x, target.y]), false);
  assert.ok(applyCommand(game, 'radiant', 'issueHookCommand', [target.x, target.y]));
  advanceUntil(game, () => Boolean(target.modifiers.hookPull));
  assert.equal(fogFilter(state, 'radiant').hooks[0].targetId, null);
  const view = fogFilter(state, 'dire');
  assert.equal(view.hooks[0].targetId, target.id);
  assert.ok(view.entities.find(({ id }) => id === target.id).modifiers.hookPull);
});

test('hard Pudge bot uses Hook, Rot, Flesh Heap, Dismember and sends courier; freeze stops decisions', () => {
  const { game, state, pudge: rival, target: bot } = duel(350, { botEnabled: true, botDifficulty: 'hard', direHeroId: 'pudge' });
  bot.visionRadius = 620;
  grantXp(state, bot, 15000);
  Object.assign(bot.abilities, { [hook]: 1, [rot]: 1, [heap]: 1, [bite]: 1 });
  bot.mana = bot.maxMana = 1000;
  const frozen = game.sandboxToggleFreezeBot();
  assert.equal(frozen, true);
  game.update(.3);
  assert.equal(state.hooks.length, 0);
  game.sandboxToggleFreezeBot();
  advanceUntil(game, () => state.hooks.some((shot) => shot.casterId === bot.id));
  assert.notEqual(state.couriers.dire.status, 'idle_base');
  advanceUntil(game, () => bot.casting?.kind === 'dismember');
  assert.ok(bot.modifiers.rot);
  assert.ok(bot.modifiers.fleshHeap);
  advanceUntil(game, () => !state.hooks.length);
  game.issueStopCommand(bot.id);
  position(rival, laneToWorld(-650));
  game.update(.25);
  assert.equal(bot.modifiers.rot, undefined);
});

test('version, author metadata, engine isolation and 75 protected SHA-256 digests', () => {
  const read = (file) => readFileSync(new URL('../' + file, import.meta.url));
  const text = (file) => read(file).toString('utf8');
  const pkg = JSON.parse(text('package.json')), lock = JSON.parse(text('package-lock.json'));
  assert.deepEqual([GAME_VERSION, pkg.version, lock.version, lock.packages[''].version, CHANGELOG[0].version],
    Array(5).fill('5.1.0'));
  assert.equal(pkg.author, 'Mixd');
  assert.match(text('index.html'), /<meta name="author" content="Mixd">/);
  assert.doesNotMatch(text('index.html').split('<body>')[1], /Mixd/i);
  const dirs = (dir) => readdirSync(new URL('../' + dir, import.meta.url), { recursive: true });
  for (const file of dirs('src/ui/').filter((name) => name.endsWith('.js'))) assert.doesNotMatch(text('src/ui/' + file), /Mixd/i);
  for (const file of dirs('src/engine/').filter((name) => name.endsWith('.js'))) {
    assert.doesNotMatch(text('src/engine/' + file), /\b(?:window|document|localStorage|canvas|ctx|AudioContext|Audio|WebSocket|three|ws|https?)\b/, file);
  }
  const manifest = text('tests/release500-protected.sha256').trim().split(/\r?\n/);
  assert.equal(manifest.length, 75);
  const hashed = manifest.map((line) => {
    const [sha, file] = line.split('  ');
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), sha, file);
    return file;
  });
  assert.deepEqual([...hashed, 'public/assets/icons/item_clarity.png'].sort(),
    [...dirs('public/assets/icons/').map((file) => 'public/assets/icons/' + file), 'src/ui/labels.js'].sort());
});
