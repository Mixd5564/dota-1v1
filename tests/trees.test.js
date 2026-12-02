import assert from 'node:assert/strict';
import test from 'node:test';
import { WORLD } from '../src/engine/config.js';
import { createLaneMatch } from './laneMatch.js';
import { laneToWorld, map, worldToLane } from '../src/engine/map.js';
import { getEffectiveHpRegen } from '../src/engine/modifiers.js';
import { canPlantTree, createTrees, cutTree, plantTree, TANGO_RANGE, updateTrees } from '../src/engine/trees.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const makeGame = (botEnabled = false) => createLaneMatch({ mode: 'sandbox', botEnabled, random: () => 0.9 });
const closest = (trees, point) => trees.reduce((best, tree) => distance(tree, point) < distance(best, point) ? tree : best);

test('forest generation is deterministic and protects mid, stairs, river and landmarks', () => {
  const trees = createTrees();
  assert.deepEqual(trees, createTrees(2400));
  assert.notDeepEqual(trees, createTrees(2401));
  assert.equal(new Set(trees.map(({ id }) => id)).size, trees.length);
  for (const sign of [-1, 1]) {
    for (const side of [-1, 1]) {
      const flank = trees.filter(({ x, y }) => {
        const { along, across } = worldToLane(x, y);
        return Math.sign(along) === sign && Math.sign(across) === side;
      });
      assert.ok(flank.length >= 40);
      assert.ok(flank.some(({ x, y }) => Math.abs(worldToLane(x, y).across) < 169));
    }
  }
  for (const tree of trees) {
    const { along, across } = worldToLane(tree.x, tree.y);
    if (tree.isBoundary) continue;
    const crown = tree.radius * 2.15;
    assert.ok(Math.abs(across) > map.laneHalfWidth + crown);
    assert.ok(Math.abs(along) > map.riverHalfWidth + crown);
    assert.ok(Math.abs(across) > map.radiantStairs.halfWidth + crown);
    assert.equal(tree.biome, along < 0 ? 'radiant' : 'dire');
    assert.ok(tree.x >= crown && tree.y >= crown && tree.x <= WORLD.width - crown && tree.y <= WORLD.height - crown);
    for (const base of map.bases) assert.ok(distance(tree, base) >= map.fountainRadius + crown);
    for (const tower of map.towers) assert.ok(distance(tree, tower) >= 165 + crown);
    for (const rune of map.runeSpots) assert.ok(distance(tree, rune) >= 90 + crown);
    assert.ok(tree.alive && !tree.isPlanted);
  }
});

test('map trees regrow after 180 seconds and planted trees expire after 20', () => {
  const { state } = makeGame();
  const tree = state.trees[0];
  assert.ok(cutTree(tree));
  assert.equal(cutTree(tree), false);
  assert.equal(tree.alive, false);
  assert.equal(tree.respawnTimer, 180);
  const point = laneToWorld(-400, 75);
  const planted = plantTree(state, point.x, point.y);
  assert.equal(planted.isPlanted, true);
  assert.equal(planted.expireTimer, 20);
  updateTrees(state, 19.9);
  assert.ok(state.trees.includes(planted));
  updateTrees(state, .1);
  assert.equal(planted.alive, false);
  assert.ok(!state.trees.includes(planted));
  updateTrees(state, 159.9);
  assert.equal(tree.alive, false);
  updateTrees(state, .1);
  assert.equal(tree.alive, true);
  assert.equal(tree.respawnTimer, 0);
});

test('Tango targets trees, consumes charges and keeps the longer duration at a constant 7 HP per second', () => {
  const game = makeGame();
  const { state, state: { hero } } = game;
  assert.ok(game.buyItem(hero.id, 'tango'));
  assert.ok(game.buyItem(hero.id, 'iron_branch'));
  assert.equal(game.useItem(hero.id, 0), 'treeTarget');
  assert.equal(hero.inventory[0].charges, 3);
  assert.equal(hero.modifiers.tango, undefined);
  const point = laneToWorld(-295, 64);
  const maxHp = hero.maxHp;
  assert.equal(game.useItem(hero.id, 1), 'treePlacement');
  assert.ok(game.issuePlantCommand(1, point.x, point.y));
  assert.equal(hero.inventory[1], null);
  assert.ok(hero.maxHp < maxHp);
  const planted = state.trees.at(-1);
  assert.equal(planted.isPlanted, true);
  const baseRegen = getEffectiveHpRegen(hero);
  assert.ok(game.issueTangoCommand(0, planted.id));
  assert.equal(hero.modifiers.tango.remaining, 32);
  assert.equal(getEffectiveHpRegen(hero) - baseRegen, 7);
  assert.equal(game.issueTangoCommand(0, planted.id), false);
  assert.equal(hero.inventory[0].charges, 2);

  const tree = closest(state.trees.filter((candidate) => !candidate.isPlanted), point);
  Object.assign(hero, { x: tree.x + 45, y: tree.y });
  assert.ok(game.issueTangoCommand(0, tree.id));
  assert.equal(tree.alive, false);
  assert.equal(tree.respawnTimer, 180);
  assert.equal(hero.inventory[0].charges, 1);
  assert.equal(hero.modifiers.tango.remaining, 32);
  assert.equal(getEffectiveHpRegen(hero) - baseRegen, 7);
});

test('Stop cancels a remote Tango order and a reissued order walks into range', () => {
  const game = makeGame();
  const { state: { hero, trees } } = game;
  const tree = closest(trees, hero);
  assert.ok(distance(hero, tree) > TANGO_RANGE);
  assert.ok(game.buyItem(hero.id, 'tango'));
  assert.ok(game.issueTangoCommand(0, tree.id));
  game.update(.1);
  game.issueStopCommand();
  const stopped = { x: hero.x, y: hero.y };
  game.update(.55);
  assert.equal(distance(hero, stopped), 0);
  assert.equal(hero.treeOrder, null);
  assert.equal(hero.inventory[0].charges, 3);
  assert.ok(tree.alive);
  assert.ok(game.issueTangoCommand(0, tree.id));
  game.update(1);
  assert.equal(tree.alive, false);
  assert.equal(hero.inventory[0].charges, 2);
  assert.ok(hero.modifiers.tango.remaining > 15 && hero.modifiers.tango.remaining <= 16);
});

test('Branch rejects protected ground, walks to a remote click and supports facing-based planting', () => {
  const game = makeGame();
  const { state, state: { hero } } = game;
  for (const { x, y } of [...map.bases, ...map.towers, ...map.runeSpots, laneToWorld(-132, 275)]) {
    assert.equal(canPlantTree(state, x, y), false);
  }
  assert.ok(game.buyItem(hero.id, 'iron_branch'));
  assert.equal(game.issuePlantCommand(0, map.towers[0].x, map.towers[0].y), false);
  const point = laneToWorld(-500, 35);
  assert.ok(game.issuePlantCommand(0, point.x, point.y));
  assert.equal(hero.inventory[0].id, 'iron_branch');
  game.update(1);
  const tree = state.trees.at(-1);
  assert.equal(tree.isPlanted, true);
  assert.equal(distance(tree, point), 0);
  assert.equal(hero.inventory[0], null);
  hero.angle += Math.PI;
  const { angle, x, y } = hero;
  assert.ok(game.buyItem(hero.id, 'iron_branch'));
  assert.ok(game.issueQuickPlantCommand(0));
  const quick = state.trees.at(-1);
  assert.ok(distance(quick, { x: x + Math.cos(angle) * (hero.radius + 24),
    y: y + Math.sin(angle) * (hero.radius + 24) }) < 1e-8);
});

test('a planted tree stops directional hero movement and leaves the creep route open', () => {
  const game = makeGame();
  const { state, state: { hero } } = game;
  const point = laneToWorld(-520);
  const tree = plantTree(state, point.x, point.y);
  Object.assign(hero, laneToWorld(-432));
  game.issueMoveCommand(point.x, point.y, hero.id, { directional: true });
  game.update(1);
  assert.ok(Math.abs(distance(hero, tree) - (hero.radius + tree.radius)) < 1e-7);
  assert.equal(hero.directionalMove, false);
  game.update(11);
  assert.ok(state.creeps.some((creep) => creep.team === 'radiant' && worldToLane(creep.x, creep.y).along > -500));
});

test('the bot walks to the closest living tree before applying Tango', () => {
  const game = makeGame(true);
  const { state, state: { entities: { direHero } } } = game;
  Object.assign(direHero, state.couriers.dire.base);
  game.issueStopCommand(direHero.id);
  game.update(.01);
  Object.assign(direHero, laneToWorld(300));
  game.issueStopCommand(direHero.id);
  direHero.hp = direHero.maxHp * .6;
  const tree = closest(state.trees, direHero);
  game.update(.18);
  assert.equal(direHero.treeOrder?.target, tree);
  assert.equal(direHero.inventory[0].charges, 3);
  game.update(1);
  assert.equal(tree.alive, false);
  assert.equal(direHero.inventory[0].charges, 2);
  assert.ok(direHero.modifiers.tango.remaining <= 16 && direHero.modifiers.tango.remaining > 15);
});
