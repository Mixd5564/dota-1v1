import test from 'node:test';
import assert from 'node:assert/strict';
import { createLaneMatch } from './laneMatch.js';
import { laneToWorld } from '../src/engine/map.js';
import { delayBlinkOnDamage, updateItems } from '../src/engine/items.js';
import { pickupRune } from '../src/engine/runes.js';
import { updateLaneCreepOrder } from '../src/engine/creeps.js';
import { aggroNeutralCamp, updateNeutral } from '../src/engine/neutrals.js';

function setup() {
  const game = createLaneMatch({ mode: 'sandbox', botEnabled: false, random: () => .85 });
  const { state } = game;
  state.hero.gold = 10000;
  state.trees = [];
  game.update(.02);
  game.sandboxSpawnNeutrals();
  const mob = state.neutrals.find(unit => unit.variant === 'satyrBanisher');
  const creep = state.creeps[0];
  const tick = () => updateNeutral(state, mob, .02, () => {}, () => {});
  return { game, state, hero: state.hero, mob, creep, tick };
}

const slot = storage => ({ storage, slot: 0 });

test('damage locks Blink even during backpack activation and after a stash swap', () => {
  const { game, state, hero } = setup();
  game.buyItem(hero.id, 'blink_dagger');
  const move = (from, to) => assert.ok(game.moveItem(hero.id, slot(from), slot(to)));
  move('inventory', 'backpack');
  move('backpack', 'inventory');
  updateItems(state, hero, 5.9);
  delayBlinkOnDamage(state, hero, state.entities.direHero, 50);
  updateItems(state, hero, .2);
  assert.equal(hero.inventory[0].backpackCooldown, 0);
  assert.equal(game.issueBlinkCommand(0, hero.x + 100, hero.y), false);
  Object.assign(hero, state.couriers.radiant.base);
  move('inventory', 'stash');
  delayBlinkOnDamage(state, hero, state.entities.direHero, 50);
  move('stash', 'inventory');
  assert.equal(hero.inventory[0].cooldown, 3);
  updateItems(state, hero, 3);
  assert.equal(hero.inventory[0].cooldown, 0);
});

test('stash and courier advance cooldowns and the same 90 second Bottle timer', () => {
  const { game, state, hero } = setup();
  Object.assign(hero, state.couriers.radiant.base);
  game.buyItem(hero.id, 'bottle');
  state.runes[0] = { type: 'dd', x: hero.x, y: hero.y };
  assert.ok(pickupRune(state, hero, state.runes[0]));
  assert.ok(game.moveItem(hero.id, slot('inventory'), slot('stash')));
  const boots = { id: 'phase_boots', cooldown: 8 };
  hero.stash[1] = boots;
  updateItems(state, hero, 5);
  assert.equal(boots.cooldown, 3);
  assert.equal(hero.stash[0].storedRuneTimer, 85);
  state.couriers.radiant.cargo.push(...hero.stash.splice(0, 2, null, null));
  updateItems(state, hero, 85);
  assert.equal(boots.cooldown, 0);
  assert.ok(hero.modifiers.dd);
});

test('idle camps sleep at night, wake together on attack and switch off invisible heroes', () => {
  const { state, hero, mob, creep, tick } = setup();
  state.dayNight.phase = 'night';
  Object.assign(hero, mob.home);
  tick();
  assert.equal(mob.campState, 'idle');
  aggroNeutralCamp(state, mob, hero);
  assert.ok(state.neutrals.filter(u => u.campId === mob.campId).every(u => u.aggroTargetId === hero.id));
  Object.assign(creep, mob.home);
  hero.modifiers.invis = { remaining: 20 };
  tick();
  assert.equal(mob.attackTargetId, creep.id);
  creep.alive = false;
  tick();
  assert.equal(mob.aggroTargetId, null);
});

test('lane creeps join a pull, ignore idle camps and return to formation', () => {
  const { state, hero, creep, mob } = setup();
  Object.assign(creep, mob.home);
  assert.equal(updateLaneCreepOrder(state, creep), undefined);
  aggroNeutralCamp(state, mob, hero);
  assert.equal(updateLaneCreepOrder(state, creep), undefined);
  mob.outsideSince = state.matchTime;
  assert.equal(updateLaneCreepOrder(state, creep)?.id, mob.id);
  for (const unit of state.neutrals) unit.campState = 'returning';
  assert.equal(updateLaneCreepOrder(state, creep), undefined);
  assert.equal(creep.laneState, 'returnToLane');
  Object.assign(creep, creep.laneReturn);
  updateLaneCreepOrder(state, creep);
  assert.equal(creep.laneState, 'march');
});

test('a pulled small camp trades attacks with a passing wave on the actual map', () => {
  const game = createLaneMatch({ mode: 'sandbox', botEnabled: false, random: () => .1 });
  const { state } = game;
  game.update(.02);
  game.sandboxSpawnNeutrals();
  const pack = state.neutrals.filter(u => u.campId === 'radiantSmall');
  const wave = state.creeps.filter(c => c.team === 'radiant');
  Object.assign(state.hero, laneToWorld(-770, 0));
  game.issueStopCommand();
  for (const creep of wave) Object.assign(creep, laneToWorld(-1010, creep.laneOffset));
  aggroNeutralCamp(state, pack[0], state.hero);
  game.update(5);
  assert.ok(wave.some(c => pack.includes(state.entities[c.attackTargetId])));
  assert.ok(pack.some(u => u.hp < u.maxHp));
  assert.ok(wave.some(c => c.hp < c.maxHp));
});

test('a neutral searches the last visible point instead of following a hidden hero', () => {
  const { state, hero, mob, tick } = setup();
  Object.assign(hero, { x: mob.x + 100, y: mob.y });
  aggroNeutralCamp(state, mob, hero);
  tick();
  const seen = { x: hero.x, y: hero.y };
  state.trees = [{ x: mob.x + 50, y: mob.y, alive: true, radius: 15 }];
  hero.x += 60;
  tick();
  assert.equal(mob.attackTargetId, null);
  assert.equal(mob.pathDestination.x, seen.x);
  assert.equal(mob.pathDestination.y, seen.y);
});

test('damage briefly reveals the attacker behind trees without granting permanent vision', () => {
  const { state, hero, mob, tick } = setup();
  Object.assign(hero, { x: mob.x + 150, y: mob.y });
  state.trees = [{ x: mob.x + 75, y: mob.y, alive: true, radius: 15 }];
  aggroNeutralCamp(state, mob, hero, true);
  tick();
  assert.equal(mob.attackTargetId, hero.id);
  updateNeutral(state, mob, 1.8, () => {}, () => {});
  assert.equal(mob.attackTargetId, null);
});

test('Satyr Purge restores the attack interval after Feast of Souls', () => {
  const { state, game, hero, mob, tick } = setup();
  Object.assign(hero, mob.home);
  hero.abilities.feast = 4;
  hero.souls = 10;
  const interval = hero.attackCooldown;
  assert.ok(game.castAbility(hero.id, 'D'));
  assert.ok(hero.attackCooldown < interval);
  aggroNeutralCamp(state, mob, hero);
  tick();
  assert.equal(hero.modifiers.feast, undefined);
  assert.equal(hero.attackCooldown, interval);
});
