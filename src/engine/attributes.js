import { BASE_ATTACK_SPEED, BASE_HERO_MR, MR_PER_INT } from './config.js';
import { DEFAULT_HERO_ID, getHeroDef } from './heroes/index.js';
import { graftStrength, isPudge } from './heroes/pudge.js';
import { getFeastAttackSpeed } from './talents.js';

const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const limit = (value) => Math.max(-1, Math.min(1, value));

export function getAttribute(unit, key) {
  const { attributes, attributeGrowth } = getHeroDef(unit.heroId) ?? getHeroDef(DEFAULT_HERO_ID);
  const base = attributes[key] + attributeGrowth[key] * (unit.level - 1);
  const bonus = (unit.bonusAttributes?.[key] ?? 0) + (key === 'str' && isPudge(unit) ? graftStrength(unit) : 0);
  return { base, bonus, total: base + bonus };
}

export function getAttackSpeed(unit, includeFeast = true, includeFrost = true) {
  if (!Number.isFinite(unit.attackCooldown) && unit.type !== 'hero') return null;
  const speed = unit.type === 'hero' ? BASE_ATTACK_SPEED + getAttribute(unit, 'agi').total + (unit.attackSpeedBonus ?? 0)
    + (includeFeast && unit.modifiers?.feast ? getFeastAttackSpeed(unit) : 0) : BASE_ATTACK_SPEED;
  return Math.max(20, speed - (includeFrost && unit.modifiers?.neutralFrost ? 25 : 0));
}

export function syncAttackCooldown(hero) {
  hero.attackCooldown = hero.baseAttackTime * BASE_ATTACK_SPEED / getAttackSpeed(hero, true, false);
}

export function getFrostAttackTimeFactor(unit) {
  if (!unit.modifiers?.neutralFrost) return 1;
  const speed = getAttackSpeed(unit);
  return speed ? getAttackSpeed(unit, true, false) / speed : 1;
}

export function getAttackPoint(unit) {
  return unit.modifiers?.feast
    ? unit.attackPoint * getAttackSpeed(unit, false, false) / getAttackSpeed(unit)
    : unit.attackPoint * getFrostAttackTimeFactor(unit);
}
export function getMagicResistanceBreakdown(unit) {
  const hero = unit.type === 'hero';
  const base = limit(finite(unit.magicResistance, hero ? BASE_HERO_MR : 0));
  const intelligence = hero ? finite(getAttribute(unit, 'int').total * MR_PER_INT) : 0;
  const sources = Object.values(unit.modifiers ?? {}).map((modifier) => limit(finite(modifier?.magicResistance))).filter(Boolean);
  const multiplier = sources.includes(1) ? 0 : sources.reduce((value, source) => value * (1 - source), 1 - limit(base + intelligence));
  return { base, intelligence, sources, total: limit(1 - multiplier) };
}

export function computeMagicResistance(unit) {
  return getMagicResistanceBreakdown(unit).total;
}

export function magicDamage(unit, rawDamage) {
  return rawDamage * (1 - computeMagicResistance(unit));
}
