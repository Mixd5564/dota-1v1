import { LEVEL_THRESHOLDS, NECROMASTERY } from './config.js';
import { gainSouls } from './abilities.js';
import { syncAttackCooldown } from './attributes.js';
import { awardGold, recordMatchEvent } from './matchStats.js';
import { distanceBetween } from './movement.js';
import { queueSound } from './soundEvents.js';
import { queueVisual } from './visualEvents.js';

const XP_RANGE = 750;

export function getLevelProgress({ level, xp }) {
  const nextThreshold = LEVEL_THRESHOLDS[level];
  if (nextThreshold === undefined) return { percent: 100, maxLevel: true };
  const threshold = LEVEL_THRESHOLDS[level - 1];
  const required = nextThreshold - threshold;
  const earned = Math.min(required, Math.max(0, xp - threshold));
  return { percent: 100 * earned / required, earned, required, remaining: required - earned, maxLevel: false };
}

export function addCombatText(state, unit, text, kind, offset = 24) {
  state.combatTexts.push({ originY: unit.y, x: unit.x, y: unit.y - unit.radius - offset, text, kind, age: 0 });
}

export function grantXp(state, hero, amount) {
  hero.xp += amount;
  let leveledUp = false;
  while (hero.level < LEVEL_THRESHOLDS.length && hero.xp >= LEVEL_THRESHOLDS[hero.level]) {
    hero.level++;
    if (hero.level === 6) recordMatchEvent(state, 'level_6', hero.team, hero.id);
    hero.maxHp += 65;
    if (hero.alive) hero.hp += 65;
    hero.attackDamage += 4;
    hero.baseAttackDamage += 4;
    hero.armor += 0.5;
    hero.maxMana += 35 * (1 + (hero.maxManaRate ?? 0));
    hero.mana += 35;
    hero.manaRegen += 0.3;
    hero.hpRegen += 0.3;
    hero.skillPoints++;
    leveledUp = true;
  }
  hero.xpToNext = Math.max(0, (LEVEL_THRESHOLDS[hero.level] ?? hero.xp) - hero.xp);
  if (leveledUp) {
    syncAttackCooldown(hero);
    addCombatText(state, hero, 'LEVEL UP!', 'level', 42);
    queueVisual(state, 'level_up', hero, { unitId: hero.id, level: hero.level });
    queueSound(state, 'level_up', hero);
  }
}

export function rewardCreepDeath(state, creep, killer) {
  const denied = killer?.type === 'hero' && killer.team === creep.team;
  if (denied) {
    killer.denies++;
    gainSouls(killer, NECROMASTERY.creepSouls, state, creep);
    addCombatText(state, creep, '!', 'deny', 42);
    queueSound(state, 'deny', { team: killer.team, x: creep.x, y: creep.y });
  } else if (killer?.type === 'hero') {
    killer.lastHits++;
    awardGold(state, killer, creep.goldBounty);
    gainSouls(killer, NECROMASTERY.creepSouls, state, creep);
    addCombatText(state, creep, `+${creep.goldBounty}`, 'gold', 42);
    if (state.mode === 'multiplayer' || killer.team === 'radiant') queueSound(state, 'gold', {
      team: killer.team, x: creep.x, y: creep.y,
    });
  }

  for (const hero of [state.entities.radiantHero, state.entities.direHero]) {
    if (hero.alive && (creep.type === 'neutral' ? hero === killer
      : hero.team !== creep.team && distanceBetween(hero, creep) <= XP_RANGE)) {
      grantXp(state, hero, creep.xpBounty * (denied ? 0.5 : 1));
    }
  }
}
