import assert from 'node:assert/strict';
import test from 'node:test';
import { createBot } from '../src/engine/bot.js';
import { BOT_PROFILES } from '../src/engine/botProfiles.js';
import { createEngine } from '../src/engine/engine.js';
import { getMatchStats } from '../src/engine/matchStats.js';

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
    towerDamage: Math.round(stats.towerDamageTaken), casts: stats.razeCasts + stats.hookCasts,
    inventory: stocks(stats.inventory), stash: stocks(stats.stash), cargo: stocks(stats.cargo),
    enemyLastHits: state.entities[team === 'dire' ? 'radiantHero' : 'direHero'].lastHits,
  };
}

test('seven minutes against an active Shadow Fiend show a farm and economy ladder across both heroes', (t) => {
  const difficulties = Object.keys(BOT_PROFILES);
  const totals = difficulties.map(() => ({ netWorth: 0, lastHits: 0, denies: 0 }));
  for (const hero of ['shadow_fiend', 'pudge']) {
    let boss;
    for (const [rank, difficulty] of difficulties.entries()) {
      const game = createEngine({ direHeroId: hero, botDifficulty: difficulty, skipPrematch: true,
        winCondition: 'ancient', random: seeded(103) });
      run(game, 420, .1, createBot(game, 'radiant', 'medium'));
      assert.ok(game.state.matchTime >= 419.99);
      const result = sample(game.state, 'dire');
      totals[rank].netWorth += result.netWorth;
      totals[rank].lastHits += result.lastHits;
      totals[rank].denies += result.denies;
      boss = result;
      t.diagnostic(JSON.stringify({ hero, difficulty, ...result }));
    }
    assert.equal(boss.stash.length, 0);
    assert.ok(boss.courierDeliveries >= 5 && boss.inventory.length >= 4 && boss.casts >= 2);
    if (hero === 'shadow_fiend') {
      assert.ok(boss.lastHits >= 45 && boss.netWorth >= 2600 && boss.inventory.length === 6, JSON.stringify(boss));
    }
  }
  for (let rank = 1; rank < totals.length; rank++) {
    assert.ok(totals[rank].netWorth > totals[rank - 1].netWorth, JSON.stringify(totals));
    assert.ok(totals[rank].lastHits > totals[rank - 1].lastHits, JSON.stringify(totals));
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
