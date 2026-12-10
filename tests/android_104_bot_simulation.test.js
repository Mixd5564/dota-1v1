import assert from 'node:assert/strict';
import test from 'node:test';
import { createBot } from '../src/engine/bot.js';
import { BOT_PROFILES } from '../src/engine/botProfiles.js';
import { createEngine } from '../src/engine/engine.js';
import { getMatchStats } from '../src/engine/matchStats.js';
import { laneToWorld } from '../src/engine/map.js';

function seeded(seed) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}

function run(game, seconds, step, ...bots) {
  const { state } = game;
  const bought = game.buyItem;
  game.buyItem = (...args) => {
    assert.notEqual(args[1], 'quelling_blade');
    return bought(...args);
  };
  for (let tick = 0; tick < Math.round(seconds / step) && !state.matchResult; tick++) {
    for (const bot of bots) bot.update(step);
    game.update(step);
    game.consumeSoundEvents();
    for (const hero of [state.hero, state.entities.direHero]) {
      assert.ok([hero.x, hero.y, hero.hp, hero.mana, hero.gold].every(Number.isFinite));
    }
  }
}

function sample(state, team) {
  const stats = getMatchStats(state, team);
  const { lastHits, denies, level, courierDeliveries } = stats;
  const stocks = (items) => items.map((item) => item?.id).filter(Boolean);
  return {
    lastHits, denies, level, courierDeliveries, netWorth: Math.round(stats.netWorth),
    heroDamage: Math.round(stats.heroDamage), creepDamage: Math.round(stats.creepDamageTaken),
    buildingDamage: Math.round(stats.towerDamage), towerDamageTaken: Math.round(stats.towerDamageTaken),
    casts: stats.razeCasts + stats.hookCasts, heroHits: stats.razeHits + stats.hookHits,
    inventory: stocks(stats.inventory), stash: stocks(stats.stash), cargo: stocks(stats.cargo),
    enemyLastHits: state.entities[team === 'dire' ? 'radiantHero' : 'direHero'].lastHits,
  };
}

test('seven and ten minutes show farm, accuracy and tower damage across both heroes', (t) => {
  const difficulties = Object.keys(BOT_PROFILES);
  const totals = difficulties.map(() => ({ netWorth: 0, lastHits: 0, denies: 0 }));
  const sevenMinutes = {};
  for (const hero of ['shadow_fiend', 'pudge']) {
    let boss, hard;
    for (const [rank, difficulty] of difficulties.entries()) {
      const game = createEngine({ direHeroId: hero, botDifficulty: difficulty, skipPrematch: true,
        winCondition: 'ancient', random: seeded(103) });
      const opponent = createBot(game, 'radiant', 'medium');
      run(game, 420, .1, opponent);
      assert.ok(game.state.matchTime >= 419.99);
      const result = sample(game.state, 'dire');
      totals[rank].netWorth += result.netWorth;
      totals[rank].lastHits += result.lastHits;
      totals[rank].denies += result.denies;
      boss = result;
      if (difficulty === 'hard') hard = result;
      t.diagnostic(JSON.stringify({ hero, difficulty, minutes: 7, ...result }));

      // Create a common siege window after the contested seven-minute sample.
      const player = game.state.hero;
      const duelist = game.state.entities.direHero;
      const pending = duelist.stash.filter(Boolean);
      game.issueStopCommand(player.id);
      Object.assign(player, laneToWorld(-3110), { hp: 0, alive: false, respawnTimer: 65 });
      run(game, 180, .1, opponent);
      const late = sample(game.state, 'dire');
      assert.ok(game.state.matchTime >= 599.99);
      assert.ok(late.buildingDamage > 0, JSON.stringify({ hero, difficulty, late }));
      assert.ok(pending.every((item) => !duelist.stash.includes(item)
        && !game.state.couriers.dire.cargo.includes(item)), 'An order was still pending after the siege window');
      t.diagnostic(JSON.stringify({ hero, difficulty, minutes: 10, ...late }));
    }
    sevenMinutes[hero] = { boss, hard };
  }
  for (const [hero, { boss, hard }] of Object.entries(sevenMinutes)) {
    assert.ok(boss.courierDeliveries >= 5 && boss.inventory.length >= 4 && boss.casts >= 2);
    if (hero === 'shadow_fiend') {
      const farms = boss.lastHits >= 45 && boss.netWorth >= 2600;
      const pressuresTower = boss.buildingDamage >= 720 && boss.lastHits >= 35 && boss.netWorth >= 2400;
      const controlsLane = boss.lastHits >= 40 && boss.denies >= 10 && boss.enemyLastHits <= boss.lastHits * .7
        && boss.heroDamage >= 750 && boss.creepDamage <= 180 && boss.towerDamageTaken === 0 && boss.netWorth >= 2400;
      assert.ok((farms || pressuresTower) && boss.inventory.length === 6
        || controlsLane && boss.inventory.length >= 5, JSON.stringify(boss));
    } else assert.ok(boss.netWorth >= hard.netWorth && boss.lastHits >= hard.lastHits, JSON.stringify({ boss, hard }));
  }
  for (let rank = 1; rank < totals.length; rank++) {
    const current = totals[rank], previous = totals[rank - 1];
    // Contesting denies and spending on lane consumables can reduce carried value.
    const tradesForDenies = current.denies > previous.denies && current.netWorth >= previous.netWorth * .9;
    assert.ok(current.netWorth >= previous.netWorth * .98 || tradesForDenies, JSON.stringify(totals));
    assert.ok(current.lastHits > previous.lastHits, JSON.stringify(totals));
  }
});

for (const [strong, weak] of [['hard', 'medium'], ['unfair', 'hard']]) {
  test(`${strong} wins the timed Classic 1v1 series against ${weak}`, (t) => {
    let wins = 0, losses = 0;
    for (let i = 0; i < 3; i++) {
      const hero = i === 2 ? 'pudge' : 'shadow_fiend';
      const game = createEngine({ radiantHeroId: hero, direHeroId: hero, skipPrematch: true, botEnabled: false,
        winCondition: 'classic', random: seeded(103 + 19 * i) });
      const side = i % 2 ? 'dire' : 'radiant', other = i % 2 ? 'radiant' : 'dire';
      run(game, 900, .06, createBot(game, side, strong), createBot(game, other, weak));
      const { state } = game;
      const killLead = state.score[side] - state.score[other];
      const towerLead = state.entities[side + 'T1'].hp - state.entities[other + 'T1'].hp;
      const lead = killLead || towerLead;
      const winner = state.matchResult?.winner ?? (lead > 0 ? side : lead < 0 ? other : null);
      wins += Number(winner === side);
      losses += Number(winner === other);
      t.diagnostic(JSON.stringify({
        strong, weak, hero, side, winner, reason: state.matchResult?.reason ?? (killLead ? 'kills at time limit' : 'tower HP at time limit'),
        time: Math.round(state.matchTime),
        strongKills: state.score[side], weakKills: state.score[other],
      }));
    }
    assert.ok(wins >= 2, `Wins: ${wins}, losses: ${losses}`);
  });
}
