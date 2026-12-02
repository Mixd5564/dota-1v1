import { AGHANIM, FEAST, hasActiveScepter, NECROMASTERY } from './config.js';

import { SHADOW_FIEND } from './heroes/shadowFiend.js';
import { graftStrength, isPudge, PUDGE, updateGraftStats } from './heroes/pudge.js';
export { TALENT_TIERS, TALENT_VALUES, TALENT_LABELS } from './heroes/shadowFiend.js';

export function getHeroTalents(hero) {
  return isPudge(hero) ? PUDGE.talents : SHADOW_FIEND.talents;
}

export function getTalentBonus(hero, id) {
  return hero.talents?.[id] ? getHeroTalents(hero).values[id] ?? 0 : 0;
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
  const tier = getHeroTalents(hero).tiers.find((entry) => entry.level === level);
  if (!hero?.talents || !tier || !['left', 'right'].includes(side) || hero.skillPoints <= 0
    || hero.level < level || hero.talents[tier[side]]) return false;
  return hero.level >= tier.extraLevel || !hero.talents[tier[side === 'left' ? 'right' : 'left']];
}

export function learnTalent(hero, level, side) {
  if (!canLearnTalent(hero, level, side)) return false;
  const talent = getHeroTalents(hero).tiers.find((entry) => entry.level === level)[side];
  const before = talent === 'graftAndHeap' ? graftStrength(hero) : 0;
  hero.talents[talent] = true;
  if (talent === 'graftAndHeap') updateGraftStats(hero, before);
  if (talent === 'pudgeArmor') hero.armor += getTalentBonus(hero, talent);
  hero.skillPoints--;
  return true;
}

export function nextTalentTier(hero, side) {
  return getHeroTalents(hero).tiers.find(({ level }) => canLearnTalent(hero, level, side))?.level;
}
