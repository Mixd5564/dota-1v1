import { getItemValue } from './items.js';
import { AGHANIM } from './config.js';
import { isStructure } from './structures.js';

export function createMatchStats() {
  const side = () => ({ deaths: 0, goldEarned: 0, heroDamage: 0, towerDamage: 0, razeCasts: 0, razeHits: 0, runesPicked: 0 });
  return { radiant: side(), dire: side(), timeline: [] };
}

export function awardGold(state, hero, amount) {
  hero.gold += amount;
  state.matchStats[hero.team].goldEarned += amount;
}

export function recordMatchEvent(state, type, team, target = null) {
  state.matchStats.timeline.push({ time: state.matchTime, type, actor: team === 'radiant' ? 'player' : 'bot', target });
}

export function recordDamage(state, attacker, target, damage) {
  if (attacker?.type !== 'hero' || attacker.team === target.team || damage <= 0) return;
  const stats = state.matchStats[attacker.team];
  if (target.type === 'hero') stats.heroDamage += Math.min(damage, target.hp);
  if (isStructure(target)) stats.towerDamage += Math.min(damage, target.hp);
}

export function getNetWorth(hero, courier) {
  const orders = [...hero.stash, ...courier.cargo];
  const reserved = new Set(orders.flatMap((item) => item?.components ?? []));
  const items = [...hero.inventory, ...hero.backpack, hero.tpSlot, ...orders];
  const shardValue = hero.hasAghsShard ? getItemValue({ id: AGHANIM.shard.id }) : 0;
  return hero.gold + shardValue + items.reduce((worth, item) => {
    if (!item || reserved.has(item)) return worth;
    return worth + getItemValue(item);
  }, 0);
}

export function getMatchDuration(state) {
  return Math.max(0, state.matchResult?.matchTime ?? state.matchTime);
}

export function getMatchStats(state, team) {
  const hero = state.entities[team + 'Hero'];
  const stats = state.matchStats[team];
  const time = getMatchDuration(state);
  const perMinute = time > 0 ? 60 / Math.max(1, time) : 0;
  return {
    ...stats,
    kills: state.score[team],
    lastHits: hero.lastHits,
    denies: hero.denies,
    xpEarned: hero.xp,
    gpm: stats.goldEarned * perMinute,
    xpm: hero.xp * perMinute,
    netWorth: getNetWorth(hero, state.couriers[team]),
    razeAccuracy: stats.razeCasts ? 100 * stats.razeHits / stats.razeCasts : 0,
    level: hero.level,
    souls: hero.souls,
    inventory: hero.inventory,
    backpack: hero.backpack,
    stash: hero.stash,
  };
}
