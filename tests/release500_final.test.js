import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, Vector3 } from 'three';
import { getAbilityStats, soulDamagePerSoul } from '../src/engine/abilities.js';
import { createBot } from '../src/engine/bot.js';
import { createEngine } from '../src/engine/engine.js';
import { CREEP_AGGRO_RANGE, drawCreepAggro, updateLaneCreepOrder, updateWaves } from '../src/engine/creeps.js';
import { HEROES } from '../src/engine/heroes/index.js';
import { PUDGE_SPELLS } from '../src/engine/heroes/pudge.js';
import { laneToWorld } from '../src/engine/map.js';
import { distanceBetween } from '../src/engine/movement.js';
import { aggroNeutralCamp, campBlocker, spawnNeutralCamps } from '../src/engine/neutrals.js';
import { spawnPowerRune } from '../src/engine/runes.js';
import { inRange } from '../src/engine/targeting.js';
import { createBotVision } from '../src/engine/vision.js';
import { createActorModel, LANE_CREEP_MODEL_SCALE, setActorLow } from '../src/render3d/actorModels.js';
import { heights } from '../src/render3d/models3d.js';
import { getAbilityScale, getInnateScale, heroAvailability, primaryAttribute, scaleMarkup } from '../src/ui/abilityScales.js';
import { CHANGELOG, hasReleaseDetails, RELEASE_DETAILS } from '../src/ui/changelogData.js';

const setup = (options = {}) => createEngine({ mode: 'sandbox', skipPrematch: true, botEnabled: false,
  botDifficulty: 'hard', random: () => .42, ...options });

test('hero attributes and availability come from the roster', () => {
  assert.deepEqual(['shadow_fiend', 'pudge', 'queen_of_pain'].map(primaryAttribute), ['agi', 'str', 'int']);
  assert.equal(heroAvailability(HEROES.queen_of_pain), 'Скоро');
  assert.equal(HEROES.queen_of_pain.playable, false);
  assert.equal(heroAvailability(HEROES.pudge), '');
});

test('ability scale uses every combat rank and marks the active value', () => {
  for (const id of ['shadow_fiend', 'pudge']) {
    const hero = setup({ radiantHeroId: id }).state.hero;
    for (const [slot, { key }] of Object.entries(HEROES[id].abilities)) {
      hero.abilities[key] = 2;
      const rows = getAbilityScale(hero, slot);
      assert.ok(rows.length, slot);
      assert.ok(rows.every(({ active, values }) => active === 1 && values.length === getAbilityStats(hero, slot).maxRank));
      assert.match(scaleMarkup(rows), /class="active-rank"/);
    }
    const [innate] = getInnateScale(hero);
    if (id === 'pudge') {
      assert.deepEqual(getAbilityScale(hero, 'Q').find(({ label }) => label === 'Дальность').values, PUDGE_SPELLS.hook.range);
      assert.deepEqual(innate.values, HEROES.pudge.innate.strengthPerStack);
      assert.equal(innate.active, 2);
    } else {
      hero.level = 6;
      assert.equal(getInnateScale(hero)[0].values[2], soulDamagePerSoul(hero));
      assert.equal(getInnateScale(hero)[0].active, 2);
    }
  }
});

test('release details exist for every x.y.0 release from v4.0.0', () => {
  const versions = CHANGELOG.map(({ version }) => version).filter(hasReleaseDetails);
  assert.deepEqual(versions, ['5.1.0', '5.0.0', '4.5.0', '4.4.0', '4.3.0', '4.2.0', '4.1.0', '4.0.0']);
  assert.deepEqual(Object.keys(RELEASE_DETAILS), versions);
  assert.equal(hasReleaseDetails('4.5.1'), false);
  assert.equal(hasReleaseDetails('3.6.0'), false);
});

test('both hidden power-rune arrangements produce the same order until a friendly ward sees the rune', () => {
  const games = [.1, .9].map((roll) => {
    const game = setup();
    const { state } = game;
    const hero = state.entities.direHero;
    Object.assign(hero, laneToWorld(590), { visionRadius: 140 });
    state.matchTime = 360;
    spawnPowerRune(state, () => roll);
    const rune = state.runes.find(Boolean);
    const vision = createBotVision(state, hero.team);
    assert.equal(vision.unit(rune), false);
    const bot = createBot(game);
    bot.update(.2);
    assert.equal(hero.runeTargetId, null);
    return { state, hero, bot, rune, vision };
  });
  assert.deepEqual(games.map(({ hero }) => [hero.targetX, hero.targetY]), Array(2).fill([games[0].hero.targetX, games[0].hero.targetY]));
  for (const { state, hero, bot, rune, vision } of games) {
    state.wards.push({ ...rune, team: hero.team, expiresAt: 420 });
    assert.equal(vision.unit(rune), true);
    bot.update(.2);
    assert.equal(hero.runeTargetId, rune.id);
  }
});

for (const [player, opponent] of [['shadow_fiend', 'pudge'], ['shadow_fiend', 'shadow_fiend'], ['pudge', 'pudge']]) {
  test(`two bots play seven minutes of ${player} vs ${opponent}`, (t) => {
    const game = setup({ mode: 'duel', winCondition: 'ancient', radiantHeroId: player, direHeroId: opponent });
    const { state } = game;
    const teams = ['radiant', 'dire'];
    const bots = teams.map((team) => createBot(game, team));
    const botsPlayed = teams.map((team) => {
      const hero = state.entities[team + 'Hero'];
      return { hero, previous: { x: hero.x, y: hero.y }, campTicks: 0, laneTicks: 0, idle: 0, longestIdle: 0 };
    });
    let campKills = 0;
    for (let tick = 0; tick < 4200 && !state.matchResult; tick++) {
      bots.forEach((bot) => bot.update(.1));
      const neutrals = state.neutrals.filter(({ alive }) => alive);
      game.update(.1);
      campKills += neutrals.filter(({ alive }) => !alive).length;
      for (const sample of botsPlayed) {
        const { hero, previous } = sample;
        const target = state.entities[hero.attackTargetId];
        if (target?.type === 'neutral') sample.campTicks++;
        if (target?.type === 'creep') sample.laneTicks++;
        const advancing = hero.alive && hero.waypoints.length && !hero.casting && !hero.tpChannel
          && (!target || !inRange(hero, target));
        const stationary = advancing && distanceBetween(hero, previous) < .05;
        sample.idle = stationary ? sample.idle + 1 : 0;
        sample.longestIdle = Math.max(sample.longestIdle, sample.idle);
        Object.assign(previous, { x: hero.x, y: hero.y });
      }
    }
    assert.ok(state.matchTime >= 419);
    assert.ok(campKills >= 3, `${campKills} neutral kills`);
    for (const { hero, laneTicks, campTicks, longestIdle } of botsPlayed) {
      assert.ok(laneTicks >= 30 && hero.lastHits >= 5 && hero.denies >= 1);
      if (player !== opponent || player !== 'shadow_fiend') {
        assert.ok(campTicks >= 10, `${hero.team} did not contest the camp`);
      }
      assert.ok(longestIdle < 100, `${hero.team} stalled on a path for ${longestIdle / 10}s`);
      t.diagnostic(`${hero.team}: LH/DN ${hero.lastHits}/${hero.denies}, camp ${campTicks / 10}s, longest pause ${longestIdle / 10}s, runes ${state.matchStats[hero.team].runesPicked}`);
    }
    t.diagnostic(`Neutral kills: ${campKills}`);
  });
}

test('lane order respects visibility, the aggro lease, cooldown and a return to formation', () => {
  const { state } = setup();
  state.matchTime = 0;
  state.trueSightIds.dire = [];
  updateWaves(state, 0);
  const { hero } = state;
  const creep = state.creeps.find(({ team }) => team === 'dire');
  Object.assign(hero, laneToWorld(0, 0));
  Object.assign(creep, laneToWorld(0, CREEP_AGGRO_RANGE));
  hero.modifiers.invis = { remaining: 5 };
  drawCreepAggro(state, hero);
  assert.equal(creep.laneState, 'march');
  delete hero.modifiers.invis;
  drawCreepAggro(state, hero);
  assert.equal(creep.aggroUntil - state.matchTime, 2.3);
  assert.equal(updateLaneCreepOrder(state, creep), hero);
  assert.equal(creep.laneState, 'heroAggro');
  Object.assign(hero, laneToWorld(850));
  assert.equal(updateLaneCreepOrder(state, creep), undefined);
  assert.equal(creep.laneState, 'returnToLane');
  Object.assign(hero, laneToWorld(0));
  state.matchTime += 2.9;
  drawCreepAggro(state, hero);
  assert.equal(creep.aggroTargetId, null);
  state.matchTime += .1;
  drawCreepAggro(state, hero);
  assert.equal(creep.aggroTargetId, hero.id);
});

test('camp aggro is shared, resets on leash, and :00 stacks an empty spawn box', () => {
  const game = setup();
  const { state, state: { hero } } = game;
  const [camp] = state.map.camps;
  state.nextWaveAt = Infinity;
  state.matchTime = 54;
  spawnNeutralCamps(state, () => .9);
  const pack = state.neutrals.filter(({ campId }) => campId === camp.id);
  const out = laneToWorld(camp.along - 420, camp.across);
  Object.assign(hero, out, { targetX: out.x, targetY: out.y });
  aggroNeutralCamp(state, pack[0], hero);
  assert.ok(pack.every((unit) => unit.campState === 'aggro' && unit.aggroTargetId === hero.id));
  game.update(5);
  assert.equal(campBlocker(state, camp), undefined);
  game.update(1);
  assert.equal(new Set(state.neutrals.filter(({ campId }) => campId === camp.id).map(({ packId }) => packId)).size, 2);
  const far = laneToWorld(camp.along - 1250, camp.across);
  Object.assign(hero, far, { targetX: far.x, targetY: far.y });
  game.update(.02);
  assert.ok(pack.every((unit) => unit.campState === 'returning' && !unit.attackTargetId));
  game.update(8);
  assert.ok(pack.every((unit) => unit.campState === 'idle' && distanceBetween(unit, unit.home) < 1e-6));
});

test('scaled lane actors stand on the ground, clear their plates, and retain the ranged muzzle in both LODs', () => {
  for (const team of ['radiant', 'dire']) for (const kind of ['creep_melee', 'creep_ranged']) {
    const model = createActorModel(kind, team);
    for (const low of [false, true]) {
      setActorLow(model, low);
      const bounds = new Box3().setFromObject(model, true);
      assert.ok(Math.abs(bounds.min.y) < 1e-6);
      assert.ok(bounds.max.y < heights[kind] + 7);
      assert.equal(model.scale.x, LANE_CREEP_MODEL_SCALE);
      if (kind === 'creep_ranged') {
        const muzzle = model.userData.rig.muzzle.getWorldPosition(new Vector3());
        assert.ok(muzzle.y > 30 && bounds.containsPoint(muzzle));
      }
    }
  }
});
