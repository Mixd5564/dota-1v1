import { HERO_ATTRIBUTES, HERO_ATTRIBUTE_GROWTH, BASE_ATTACK_SPEED, BASE_HERO_MR, MR_PER_INT } from './config.js';
import { getFeastAttackSpeed } from './talents.js';

const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const limit = (value) => Math.max(-1, Math.min(1, value));

export function getAttribute(unit, key) {
  const base = HERO_ATTRIBUTES[key] + HERO_ATTRIBUTE_GROWTH[key] * (unit.level - 1);
  const bonus = unit.bonusAttributes?.[key] ?? 0;
  return { base, bonus, total: base + bonus };
}

export function getAttackSpeed(unit, includeFeast = true) {
  if (unit.type === 'hero') return Math.max(20, BASE_ATTACK_SPEED + getAttribute(unit, 'agi').total + (unit.attackSpeedBonus ?? 0)
    + (includeFeast && unit.modifiers?.feast ? getFeastAttackSpeed(unit) : 0));
  return Number.isFinite(unit.attackCooldown) ? BASE_ATTACK_SPEED : null;
}

export function syncAttackCooldown(hero) {
  hero.attackCooldown = hero.baseAttackTime * BASE_ATTACK_SPEED / getAttackSpeed(hero);
}

export function getAttackPoint(unit) {
  return unit.modifiers?.feast ? unit.attackPoint * getAttackSpeed(unit, false) / getAttackSpeed(unit) : unit.attackPoint;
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
