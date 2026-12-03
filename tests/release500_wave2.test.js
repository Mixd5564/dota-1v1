import assert from 'node:assert/strict';
import test from 'node:test';
import { createEngine } from '../src/engine/engine.js';
import { laneToWorld } from '../src/engine/map.js';
import { distanceBetween } from '../src/engine/movement.js';
import { spawnPowerRune } from '../src/engine/runes.js';
import { isEntityVisible } from '../src/engine/vision.js';
import { alternatingAttack } from '../src/render3d/animations3d.js';
import { fogFilter } from '../server/fogFilter.js';

function duel(radiantHeroId = 'shadow_fiend', direHeroId = 'pudge') {
  const game = createEngine({ mode: 'multiplayer', skipPrematch: true, botEnabled: false,
    radiantHeroId, direHeroId, random: () => .5 });
  const { state, state: { entities: { radiantHero: radiant, direHero: dire } } } = game;
  state.nextWaveAt = Infinity;
  return { game, state, radiant, dire };
}

function place(unit, point) {
  Object.assign(unit, point, { targetX: point.x, targetY: point.y });
}

function approach(game, radiant, dire, gap) {
  place(radiant, laneToWorld(0, -gap / 2));
  place(dire, laneToWorld(0, gap / 2));
  game.state.trees = [];
}

function cyclone(game, caster, target = caster) {
  caster.mana = caster.maxMana;
  caster.inventory[1] = { id: 'cyclone', cooldown: 0 };
  assert.ok(game.issueCycloneCommand(1, target.id, caster.id));
}

function projectile(state, attacker, target, damage, kind = 'hero') {
  state.projectiles.push({ x: target.x, y: target.y, targetId: target.id, attackerId: attacker.id,
    team: attacker.team, kind, damage, speed: 500, isMiss: false });
}

const advanceUntil = (game, condition) => {
  for (let i = 0; i < 250 && !condition(); i++) game.update(.012);
  assert.ok(condition());
};

test('Blink disjoints all incoming attacks and keeps unrelated projectiles', () => {
  const { game, state, radiant, dire } = duel();
  place(radiant, laneToWorld(-250));
  radiant.inventory[0] = { id: 'blink_dagger', cooldown: 0 };
  for (const [id, kind, targetId] of [[1, 'hero', radiant.id], [2, 'lane_ranged', radiant.id],
    [3, 'tower', radiant.id], [4, 'hero', dire.id]]) state.projectiles.push({ id, kind, targetId });
  const destination = laneToWorld(-430);
  assert.ok(game.issueBlinkCommand(0, destination.x, destination.y, radiant.id));
  assert.deepEqual(state.projectiles.map(({ id }) => id), [4]);
});

test('Dismember releases its target in the Stop command itself', () => {
  const { game, radiant, dire } = duel('pudge', 'pudge');
  place(radiant, laneToWorld(0));
  place(dire, laneToWorld(60));
  radiant.abilities.dismember = 1;
  assert.ok(game.issueDismemberCommand(dire.id, radiant.id));
  game.issueStopCommand(radiant.id);
  assert.equal(radiant.channelTargetId, null);
  assert.equal(radiant.casting, null);
  assert.equal(dire.modifiers.dismembered, undefined);
});

test('visible floor under an invisible hero does not reveal damage text or a new visual cue on them', () => {
  const { state, radiant, dire } = duel();
  place(radiant, laneToWorld(0));
  place(dire, laneToWorld(95));
  dire.modifiers.invis = { remaining: 20 };
  state.trueSightIds.radiant = [];
  state.combatTexts.push({ x: dire.x, y: dire.y - 20, originY: dire.y, unitId: dire.id, text: '-14' });
  state.itemEffects.push({ id: 'projectile_impact', x: dire.x, y: dire.y, unitId: dire.id });
  const view = fogFilter(state, 'radiant');
  assert.equal(view.entities.some((unit) => unit.id === dire.id), false);
  assert.equal(view.combatTexts.length, 0);
  assert.equal(view.itemEffects.length, 0);
});

test('enemy hook retains a visible middle segment while obscuring both caster and tip', () => {
  const { state, radiant, dire } = duel();
  state.trees = [];
  for (const unit of state.units) if (unit.team === 'radiant') unit.visionRadius = 0;
  place(radiant, laneToWorld(0));
  radiant.visionRadius = 140;
  place(dire, laneToWorld(0, -230));
  const tip = laneToWorld(0, 240);
  state.hooks.push({ id: 8, team: 'dire', casterId: dire.id, originX: dire.x, originY: dire.y,
    x: tip.x, y: tip.y, angle: Math.PI / 4 });
  const view = fogFilter(state, 'radiant');
  assert.equal(view.entities.some((unit) => unit.id === dire.id), false);
  const [hook] = view.hooks;
  assert.equal(hook.casterId, null);
  assert.equal(hook.tipVisible, false);
  for (const { x, y, originX, originY } of hook.segments) {
    assert.ok(distanceBetween(radiant, { x, y }) <= 140);
    assert.ok(distanceBetween(radiant, { x: originX, y: originY }) <= 140);
  }
});

test('visible missiles do not encode the hidden launch point in distance fields', () => {
  const { state, radiant, dire } = duel();
  state.trees = [];
  for (const unit of state.units) if (unit.team === 'radiant') unit.visionRadius = 0;
  place(radiant, laneToWorld(0));
  radiant.visionRadius = 140;
  place(dire, laneToWorld(0, -230));
  const shot = { x: radiant.x, y: radiant.y, angle: Math.PI / 4 };
  state.soulWaves.push({ ...shot, id: 1, casterId: dire.id, distance: 230, originX: dire.x, originY: dire.y });
  state.projectiles.push({ ...shot, id: 1, attackerId: dire.id, kind: 'blood_grenade', team: 'dire',
    flightDistance: 300, remainingDistance: 70 });
  const masked = fogFilter(state, 'radiant');
  assert.equal(masked.soulWaves[0].x, shot.x);
  assert.equal(masked.soulWaves[0].distance, null);
  assert.equal(masked.projectiles[0].x, shot.x);
  assert.equal(masked.projectiles[0].flightDistance, null);
  assert.equal(masked.projectiles[0].remainingDistance, null);
  const own = fogFilter(state, 'dire');
  assert.equal(own.soulWaves[0].distance, 230);
  assert.equal(own.projectiles[0].remainingDistance, 70);
});

test('a stale rune marker survives fog, then clears on observing the empty spot', () => {
  const { state, radiant } = duel();
  for (const unit of state.units) if (unit.team === 'radiant') unit.visionRadius = 0;
  radiant.visionRadius = 170;
  state.trees = [];
  spawnPowerRune(state, () => .1, 360);
  const known = new Map(), rune = state.runes[0];
  const snapshot = () => fogFilter(state, 'radiant', undefined, undefined, known);
  place(radiant, rune);
  assert.equal(snapshot().runes[0].id, rune.id);
  place(radiant, laneToWorld(0));
  spawnPowerRune(state, () => .9, 480);
  assert.deepEqual(snapshot().runes, [null, null]);
  assert.deepEqual(snapshot().runeMemory.map(({ id }) => id), [rune.id]);
  place(radiant, rune);
  assert.deepEqual(snapshot().runeMemory, []);
});

test('invisibility requires both allied sight and True Sight to reveal a hero', () => {
  const { state, radiant, dire } = duel();
  state.trees = [];
  const tower = state.entities.radiantT1;
  place(tower, laneToWorld(-600));
  place(radiant, laneToWorld(-570));
  tower.trueSight = 175;
  dire.modifiers.invis = { remaining: 20 };
  dire.modifiers.rot = { permanent: true };
  const known = () => fogFilter(state, 'radiant').entities.find(({ id }) => id === dire.id);
  place(dire, laneToWorld(-375));
  assert.equal(known(), undefined);
  place(dire, laneToWorld(-445));
  assert.ok(known().modifiers.rot);
  place(dire, laneToWorld(-375));
  assert.equal(known(), undefined);
});

test('a ward provides uphill sight and ranged attacks miss below the 25% boundary', () => {
  for (const random of [.249, .25]) {
    const game = createEngine({ mode: 'multiplayer', skipPrematch: true, botEnabled: false, random: () => random });
    const { state, state: { entities: { radiantHero: radiant, direHero: dire } } } = game;
    state.nextWaveAt = Infinity;
    state.trees = [];
    for (const unit of state.units) if (unit.team === 'radiant' && unit !== radiant) unit.visionRadius = 0;
    place(radiant, laneToWorld(0));
    place(dire, laneToWorld(state.map.direStairs.highAlong + 10));
    assert.equal(isEntityVisible(state, 'radiant', dire), false);
    state.wards.push({ ...dire, id: 'test-ward', type: 'ward', team: 'radiant', expiresAt: 60 });
    assert.ok(isEntityVisible(state, 'radiant', dire));
    game.issueAttackCommand(dire.id, false, radiant.id);
    advanceUntil(game, () => state.projectiles.some(({ attackerId }) => attackerId === radiant.id));
    assert.equal(state.projectiles.find(({ attackerId }) => attackerId === radiant.id).isMiss, random < .25);
  }
});

for (const interruption of ['stop', 'cyclone', 'fear', 'hook', 'dismember']) {
  test(`Requiem and TP interrupt on ${interruption}`, () => {
    for (const spell of ['R', 'TP']) {
      const { state, game, radiant, dire } = duel();
      approach(game, radiant, dire, interruption === 'dismember' ? 65 : 165);
      radiant.abilities.requiem = 1;
      radiant.souls = 10;
      const mana = radiant.mana;
      if (spell === 'R') assert.ok(game.castAbility(radiant.id, 'R'));
      else assert.ok(game.issueTpToFountain(radiant.id));
      if (interruption === 'stop') game.issueStopCommand(radiant.id);
      if (interruption === 'cyclone') cyclone(game, dire, radiant);
      if (interruption === 'fear') {
        radiant.modifiers.fear = { duration: .7, remaining: .7 };
        game.update(.008);
      }
      if (interruption === 'hook') {
        dire.abilities.meat_hook = 1;
        assert.ok(game.issueHookCommand(dire.id, radiant.x, radiant.y));
        advanceUntil(game, () => Boolean(radiant.modifiers.hookPull));
      }
      if (interruption === 'dismember') {
        dire.abilities.dismember = 1;
        assert.ok(game.issueDismemberCommand(radiant.id, dire.id));
      }
      assert.equal(radiant.casting, null);
      assert.equal(radiant.tpChannel, null);
      if (spell === 'R') {
        assert.equal(radiant.mana, mana);
        assert.equal(radiant.abilityCooldowns.R, 0);
        assert.equal(state.soulWaves.length, 0);
      }
    }
  });
}

for (const control of ['cyclone', 'fear', 'death']) for (const phase of ['flying', 'latched']) test(`a ${phase} Hook survives caster ${control}`, () => {
  const { state, game, radiant, dire } = duel('pudge', 'pudge');
  approach(game, radiant, dire, 232);
  radiant.abilities.meat_hook = 1;
  const origin = { x: radiant.x, y: radiant.y };
  assert.ok(game.issueHookCommand(radiant.id, dire.x, dire.y));
  if (phase === 'latched') advanceUntil(game, () => Boolean(dire.modifiers.hookPull));
  else game.update(.03);
  if (control === 'cyclone') cyclone(game, radiant);
  if (control === 'fear') radiant.modifiers.fear = { duration: .7, remaining: .7 };
  if (control === 'death') projectile(state, dire, radiant, 100000);
  advanceUntil(game, () => !state.hooks.length);
  assert.equal(radiant.hookInFlight, false);
  assert.equal(dire.modifiers.hookPull, undefined);
  assert.ok(distanceBetween(dire, origin) < 70);
});

test('Hook ignores a cycloned or blinked target, and Cyclone releases a latched hero', () => {
  for (const type of ['cyclone', 'blink', 'latched']) {
    const { state, game, radiant, dire } = duel('pudge', 'pudge');
    approach(game, radiant, dire, 242);
    radiant.abilities.meat_hook = 1;
    assert.ok(game.issueHookCommand(radiant.id, dire.x, dire.y));
    if (type === 'latched') advanceUntil(game, () => Boolean(dire.modifiers.hookPull));
    if (type !== 'blink') cyclone(game, radiant, dire);
    else {
      dire.inventory[0] = { id: 'blink_dagger', cooldown: 0 };
      const point = laneToWorld(0, 610);
      assert.ok(game.issueBlinkCommand(0, point.x, point.y, dire.id));
    }
    const point = { x: dire.x, y: dire.y }, hp = dire.hp;
    advanceUntil(game, () => !state.hooks.length);
    assert.equal(dire.modifiers.hookPull, undefined);
    assert.ok(distanceBetween(dire, point) < 1e-6);
    assert.ok(dire.hp >= hp);
  }
});

test('simultaneous Pudge hooks finish at separate origins without leaving restraints', () => {
  const { state, game, radiant, dire } = duel('pudge', 'pudge');
  approach(game, radiant, dire, 220);
  radiant.abilities.meat_hook = dire.abilities.meat_hook = 1;
  assert.ok(game.issueHookCommand(radiant.id, dire.x, dire.y));
  assert.ok(game.issueHookCommand(dire.id, radiant.x, radiant.y));
  advanceUntil(game, () => !state.hooks.length);
  assert.ok(distanceBetween(radiant, dire) > radiant.radius + dire.radius);
  for (const hero of [radiant, dire]) {
    assert.equal(hero.hookInFlight, false);
    assert.equal(hero.modifiers.hookPull, undefined);
    assert.ok(hero.x > 0 && hero.x < 4700 && hero.y > 0 && hero.y < 4700);
  }
});

test('Dismember ends on target death or invulnerability and clears old blood cues', () => {
  for (const cause of ['death', 'cyclone']) {
    const { state, game, radiant, dire } = duel('pudge');
    approach(game, radiant, dire, 65);
    radiant.abilities.dismember = 1;
    assert.ok(game.issueDismemberCommand(dire.id, radiant.id));
    game.update(.51);
    assert.ok(state.itemEffects.some(({ id }) => id === 'dismember_hit'));
    if (cause === 'death') projectile(state, radiant, dire, 100000);
    else dire.modifiers.cyclone = { attackerId: dire.id, remaining: 2.5, duration: 2.5 };
    game.update(.009);
    assert.equal(radiant.casting, null);
    assert.equal(dire.modifiers.dismembered, undefined);
    assert.equal(state.itemEffects.some(({ id }) => id === 'dismember_hit'), false);
  }
});

test('Cyclone, Fear and caster death each terminate an active Dismember', () => {
  for (const cause of ['cyclone', 'fear', 'death']) {
    const { state, game, radiant, dire } = duel('pudge', 'pudge');
    approach(game, radiant, dire, 70);
    radiant.abilities.dismember = 1;
    assert.ok(game.issueDismemberCommand(dire.id, radiant.id));
    if (cause === 'cyclone') cyclone(game, radiant);
    if (cause === 'fear') radiant.modifiers.fear = { duration: .7, remaining: .7 };
    if (cause === 'death') projectile(state, dire, radiant, 100000);
    game.update(.009);
    assert.equal(radiant.casting, null);
    assert.equal(dire.modifiers.dismembered, undefined);
  }
});

test('a Hook already in flight interrupts the new Dismember on its caster', () => {
  const { state, game, radiant, dire } = duel('pudge', 'pudge');
  approach(game, radiant, dire, 80);
  radiant.abilities.dismember = 1;
  dire.abilities.meat_hook = 1;
  assert.ok(game.issueHookCommand(dire.id, radiant.x, radiant.y));
  assert.ok(game.issueDismemberCommand(dire.id, radiant.id));
  advanceUntil(game, () => state.itemEffects.some(({ id }) => id === 'hook_hit'));
  assert.equal(radiant.channelTargetId, null);
  assert.equal(dire.modifiers.dismembered, undefined);
  advanceUntil(game, () => !state.hooks.length);
});

test('Rot does not damage Cyclone and stops on death through respawn', () => {
  const { state, game, radiant, dire } = duel('pudge');
  approach(game, radiant, dire, 65);
  radiant.abilities.rot = 1;
  radiant.hp -= 50;
  assert.ok(game.castAbility(radiant.id, 'W'));
  cyclone(game, dire);
  const before = dire.hp;
  game.update(.25);
  assert.ok(dire.hp >= before);
  projectile(state, dire, radiant, 100000);
  game.update(.01);
  assert.equal(radiant.alive, false);
  assert.equal(radiant.modifiers.rot, undefined);
  radiant.respawnTimer = .001;
  game.update(.02);
  assert.equal(radiant.alive, true);
  assert.equal(radiant.modifiers.rot, undefined);
});

test('a Cyclone on Pudge disjoints incoming attacks and protects against his own Rot', () => {
  const { state, game, radiant, dire } = duel('pudge');
  approach(game, radiant, dire, 75);
  radiant.abilities.rot = 1;
  assert.ok(game.castAbility(radiant.id, 'W'));
  for (const kind of ['hero', 'lane_ranged', 'tower']) projectile(state, dire, radiant, 100000, kind);
  cyclone(game, radiant);
  assert.equal(state.projectiles.length, 0);
  const hp = radiant.hp;
  game.update(.4);
  assert.ok(radiant.hp >= hp);
  assert.ok(radiant.modifiers.cyclone);
});

test('an attack order under T1 can be de-aggroed by denying a creep', () => {
  const { state, game, radiant, dire } = duel();
  state.nextWaveAt = state.matchTime;
  game.update(.008);
  place(radiant, laneToWorld(550));
  place(dire, laneToWorld(690));
  const allies = state.creeps.filter(({ team }) => team === 'radiant');
  place(allies[0], laneToWorld(630));
  place(allies[1], laneToWorld(485));
  allies[1].hp = allies[1].maxHp * .48;
  game.issueAttackCommand(dire.id, false, radiant.id);
  const tower = state.entities.direT1;
  assert.equal(tower.attackTargetId, radiant.id);
  game.issueAttackCommand(allies[1].id, true, radiant.id);
  assert.equal(tower.attackTargetId, allies[0].id);
  assert.equal(radiant.attackTargetId, allies[1].id);
});

test('death loses souls and emits a separate learned Requiem without spending mana or cooldown', () => {
  const { state, game, radiant, dire } = duel();
  approach(game, radiant, dire, 210);
  radiant.abilities.requiem = 1;
  radiant.souls = 10;
  assert.ok(game.castAbility(radiant.id, 'R'));
  const mana = radiant.mana;
  projectile(state, dire, radiant, 100000);
  game.update(.01);
  assert.equal(radiant.alive, false);
  assert.equal(radiant.casting, null);
  assert.equal(radiant.souls, 6);
  assert.equal(radiant.abilityCooldowns.R, 0);
  assert.equal(radiant.mana, mana);
  assert.equal(state.soulWaves.filter(({ casterId }) => casterId === radiant.id).length, 4);
});

test('an actor entering vision reconstructs the server attack hand mid-swing', () => {
  const unit = { nextAttackHand: 0, lastAttack: { hand: 1, time: 23 } };
  const actor = {};
  assert.ok(alternatingAttack(actor, unit, 23.06, .4) > 0);
  assert.equal(actor.attackHand, 1);
  assert.equal(actor.attackReleasedAt, 23);
  assert.equal(alternatingAttack(actor, unit, 24, -.35), -.35);
  assert.equal(actor.attackHand, 0);
});
