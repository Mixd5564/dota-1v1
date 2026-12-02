import { AGHANIM, FEAST, hasActiveScepter, NECROMASTERY } from './config.js';

export const TALENT_TIERS = [
  { level: 10, extraLevel: 27, left: 'feastAttackSpeed', right: 'razeStackDamage' },
  { level: 15, extraLevel: 28, left: 'razeDamage', right: 'presenceBuildings' },
  { level: 20, extraLevel: 29, left: 'requiemSlowDuration', right: 'soulDamage' },
  { level: 25, extraLevel: 30, left: 'razeAttack', right: 'feastCastSpeed' },
];

export const TALENT_VALUES = {
  feastAttackSpeed: 30, razeStackDamage: 30, razeDamage: 120, presenceBuildings: 1,
  requiemSlowDuration: 1, soulDamage: 2, razeAttack: 1, feastCastSpeed: .30,
};

export const TALENT_LABELS = {
  feastAttackSpeed: `+${TALENT_VALUES.feastAttackSpeed} к скорости атаки от Feast of Souls`,
  razeStackDamage: `+${TALENT_VALUES.razeStackDamage} к доп. урону за попадание Shadowraze`,
  razeDamage: `+${TALENT_VALUES.razeDamage} к урону от Shadowraze`,
  presenceBuildings: 'Presence of the Dark Lord действует на постройки',
  requiemSlowDuration: '+1 с замедления от Requiem of Souls',
  soulDamage: `+${TALENT_VALUES.soulDamage} к урону за душу`,
  razeAttack: 'Shadowraze наносит урон от атак',
  feastCastSpeed: `Feast of Souls ускоряет заклинания на ${TALENT_VALUES.feastCastSpeed * 100}%`,
};

export function getTalentBonus(hero, id) {
  return hero.talents?.[id] ? TALENT_VALUES[id] : 0;
}

export function getSoulLimit(hero) {
  return NECROMASTERY.limit + (hasActiveScepter(hero) ? AGHANIM.scepter.souls : 0);
}

export function getFeastAttackSpeed(hero) {
  const rank = hero.abilities?.feast ?? 0;
  return (FEAST.attackSpeed[Math.max(0, rank - 1)] ?? 0) + getTalentBonus(hero, 'feastAttackSpeed');
}

export function getFeastCastSpeed(hero) {
  return FEAST.castSpeed + getTalentBonus(hero, 'feastCastSpeed');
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
  return true;
}

export function nextTalentTier(hero, side) {
  return TALENT_TIERS.find(({ level }) => canLearnTalent(hero, level, side))?.level;
}
