import { NECROMASTERY } from './config.js';
import { syncAttackCooldown } from './attributes.js';

export const TALENT_TIERS = [
  { level: 10, extraLevel: 27, left: 'razeStackDamage', right: 'attackSpeed' },
  { level: 15, extraLevel: 28, left: 'presenceArmor', right: 'heroSoulGain' },
  { level: 20, extraLevel: 29, left: 'soulLimit', right: 'fearPerWave' },
  { level: 25, extraLevel: 30, left: 'razeAttack', right: 'castSpeed' },
];

export const TALENT_VALUES = {
  razeStackDamage: 30, attackSpeed: 30, presenceArmor: 1.5, heroSoulGain: 2,
  soulLimit: 5, fearPerWave: .2, razeAttack: 1, castSpeed: .30,
};

export function getTalentBonus(hero, id) {
  return hero.talents?.[id] ? TALENT_VALUES[id] : 0;
}

export function getSoulLimit(hero) {
  return NECROMASTERY.limit + getTalentBonus(hero, 'soulLimit');
}

export function getHeroSoulGain(hero) {
  return NECROMASTERY.heroSouls + getTalentBonus(hero, 'heroSoulGain');
}

export function canLearnTalent(hero, level, side) {
  const tier = TALENT_TIERS.find((entry) => entry.level === level);
  if (!hero?.talents || !tier || !['left', 'right'].includes(side) || hero.skillPoints <= 0
    || hero.level < level || hero.talents[tier[side]]) return false;
  return hero.level >= tier.extraLevel || !hero.talents[tier[side === 'left' ? 'right' : 'left']];
}

export function learnTalent(hero, level, side) {
  if (!canLearnTalent(hero, level, side)) return false;
  const talent = TALENT_TIERS.find((entry) => entry.level === level)[side];
  hero.talents[talent] = true;
  hero.skillPoints--;
  if (talent === 'attackSpeed') {
    hero.attackSpeedBonus += TALENT_VALUES.attackSpeed;
    syncAttackCooldown(hero);
  }
  return true;
}
