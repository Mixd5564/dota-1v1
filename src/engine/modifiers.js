import { FOUNTAIN_REJUVENATION, MAX_MOVE_SPEED, MIN_MOVE_SPEED, MS_TO_PX, PRESENCE } from './config.js';
import { getTalentBonus } from './talents.js';
import { isStructure } from './structures.js';

const EPSILON = 1e-8;
const COMBAT_DAMAGE_SOURCES = new Set(['hero', 'tower', 'fountain', 'creep', 'neutral']);

export function breakInvisibility(unit) {
  if (unit.modifiers) delete unit.modifiers.invis;
}

export function getManaCost(unit, cost) {
  return cost * (unit.modifiers?.arcane?.manaMultiplier ?? 1) * (1 - (unit.manaCostReduction ?? 0));
}

export function getCooldown(unit, duration) {
  return duration * (unit.modifiers?.arcane?.cooldownMultiplier ?? 1);
}

export function restoreHealth(unit, amount) {
  unit.hp = Math.min(unit.maxHp, unit.hp + amount * healthRestorationFactor(unit));
}

const healthRestorationFactor = (unit) => (1 + (unit.healthRestoration ?? 0)) * (1 - (unit.modifiers?.rotSlow?.healReduction ?? 0));

export function restoreMana(unit, amount) {
  if (Number.isFinite(unit.maxMana)) {
    unit.mana = Math.min(unit.maxMana, unit.mana + amount * (1 + (unit.manaRestoration ?? 0)));
  }
}

export function getMoveSpeed(unit) {
  const { razeStack, requiemSlow, haste, blood_grenade, neutralSpeedAura, neutralFrost, phase, rotSlow, purge } = unit.modifiers ?? {};
  const slowScale = 1 - (unit.slowResistance ?? 0);
  const speed = haste?.fixedMoveSpeed ?? (unit.moveSpeed * (1 + (unit.moveSpeedRate ?? 0))
    * (1 - (razeStack?.slow ?? 0) * slowScale) * (1 - (requiemSlow?.slow ?? 0) * slowScale)
    * (1 - (blood_grenade?.slow ?? 0) * slowScale) * (1 - (neutralFrost ? .25 : 0) * slowScale)
    * (1 - (purge?.slow ?? 0) * slowScale) * (1 - (rotSlow?.slow ?? 0) * slowScale) * (1 + (neutralSpeedAura?.bonus ?? 0)) * (1 + (phase?.moveSpeedRate ?? 0)));
  return Math.max(MIN_MOVE_SPEED, Math.min(MAX_MOVE_SPEED, speed));
}

export function toWorldSpeed(dotaMoveSpeed) {
  return dotaMoveSpeed * MS_TO_PX;
}

export function getAttackDamage(unit) {
  const base = unit.baseAttackDamage ?? unit.attackDamage;
  return unit.attackDamage + base * ((unit.modifiers.dd?.attackBonus ?? 0)
    + (unit.modifiers.packleadersAura?.bonus ?? 0) - (unit.modifiers.intimidate?.reduction ?? 0));
}

export function tickModifiers(unit, dt) {
  for (const key in unit.modifiers) {
    if (key === 'cyclone' || key === 'blood_grenade') continue;
    const modifier = unit.modifiers[key];
    if (modifier.permanent) continue;
    if (modifier.regeneration && unit.alive) continue; // The regen tick uses any remaining fraction.
    modifier.remaining -= dt;
    if (modifier.remaining <= EPSILON) delete unit.modifiers[key];
  }
}

function regenerationAmount(hero, resource, dt) {
  const health = resource === 'hp';
  const rateKey = health ? 'hpRate' : 'manaRate';
  const flatKey = health ? 'hpRegen' : 'manaRegen';
  const max = health ? hero.maxHp : hero.maxMana;
  let amount = (hero[flatKey] + (health ? 0 : (hero.modifiers.basilius?.manaRegen ?? 0) + (hero.modifiers.manaAura?.manaPerSecond ?? 0))) * (dt ?? 1);
  for (const { regeneration, remaining } of Object.values(hero.modifiers)) {
    if (!regeneration) continue;
    const bonus = (regeneration[flatKey] ?? 0) + max * (regeneration[rateKey] ?? 0);
    amount += bonus * (dt === undefined ? 1 : Math.min(dt, remaining));
  }
  return amount;
}

export function getEffectiveHpRegen(hero) {
  return regenerationAmount(hero, 'hp') * healthRestorationFactor(hero);
}

export function getEffectiveManaRegen(hero) {
  return regenerationAmount(hero, 'mana') * (1 + (hero.manaRestoration ?? 0));
}

export function updateHeroRegeneration(hero, dt, atFountain) {
  const { modifiers } = hero;
  if (atFountain) {
    modifiers.fountainRejuvenation ??= { regeneration: FOUNTAIN_REJUVENATION };
    modifiers.fountainRejuvenation.remaining = FOUNTAIN_REJUVENATION.duration;
  }

  restoreHealth(hero, regenerationAmount(hero, 'hp', dt));
  restoreMana(hero, regenerationAmount(hero, 'mana', dt));
  for (const [key, buff] of Object.entries(modifiers)) {
    if (!buff.regeneration || (key === 'fountainRejuvenation' && atFountain)) continue;
    buff.remaining -= dt;
    if (buff.remaining <= EPSILON) delete modifiers[key];
  }
}

export function interruptRegeneration(target, attacker, damage) {
  if (target.type !== 'hero' || !(damage > 0) || !attacker || attacker.team === target.team
    || !COMBAT_DAMAGE_SOURCES.has(attacker.type)) return;
  const heroOrTower = attacker.type === 'hero' || attacker.type === 'tower' || attacker.type === 'fountain';
  for (const [key, modifier] of Object.entries(target.modifiers)) {
    if (modifier.breakOnDamage === 'combat' || (modifier.breakOnDamage && heroOrTower)) delete target.modifiers[key];
  }
}

export function getArmorReduction(state, unit) {
  if (!unit.alive || unit.type === 'courier') return 0;
  if (unit.visibleArmorReduction !== undefined) return unit.visibleArmorReduction;
  if (unit.team === 'neutral') return Math.max(
    presenceReduction(unit, state.entities.radiantHero), presenceReduction(unit, state.entities.direHero));
  return presenceReduction(unit, state.entities[unit.team === 'radiant' ? 'direHero' : 'radiantHero']);
}

function presenceReduction(unit, source) {
  const structure = isStructure(unit) || unit.isBuilding;
  if (structure && !getTalentBonus(source, 'presenceBuildings')) return 0;
  const rank = source.abilities.presence;
  if (!source.alive || !rank || Math.hypot(unit.x - source.x, unit.y - source.y) > PRESENCE.radius) return 0;
  return PRESENCE.reductions[rank];
}

export function getEffectiveArmor(state, unit) {
  return unit.armor - getArmorReduction(state, unit);
}

export function physicalDamage(state, target, damage) {
  const armor = 0.06 * getEffectiveArmor(state, target);
  return damage * (1 - armor / (1 + Math.abs(armor)));
}

