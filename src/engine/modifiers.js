import { FOUNTAIN_REJUVENATION, MAX_MOVE_SPEED, MIN_MOVE_SPEED, MS_TO_PX, PRESENCE } from './config.js';
import { getTalentBonus } from './talents.js';
import { isStructure } from './structures.js';

const EPSILON = 1e-8;

export function getMoveSpeed(unit) {
  const { razeStack, requiemSlow, haste, blood_grenade, neutralSpeedAura, neutralFrost } = unit.modifiers ?? {};
  const speed = haste?.fixedMoveSpeed ?? (unit.moveSpeed * (1 - (razeStack?.slow ?? 0))
    * (1 - (requiemSlow?.slow ?? 0)) * (1 - (blood_grenade?.slow ?? 0))
    * (1 + (neutralSpeedAura?.bonus ?? 0)) * (neutralFrost ? .75 : 1));
  return Math.max(MIN_MOVE_SPEED, Math.min(MAX_MOVE_SPEED, speed));
}

export function toWorldSpeed(dotaMoveSpeed) {
  return dotaMoveSpeed * MS_TO_PX;
}

export function getAttackDamage(unit) {
  return unit.attackDamage + (unit.modifiers.dd ? unit.baseAttackDamage * unit.modifiers.dd.attackBonus : 0);
}

export function tickModifiers(unit, dt) {
  for (const key in unit.modifiers) {
    if (key === 'cyclone' || key === 'blood_grenade') continue;
    const modifier = unit.modifiers[key];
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
  let amount = hero[flatKey] * (dt ?? 1);
  for (const { regeneration, remaining } of Object.values(hero.modifiers)) {
    if (!regeneration) continue;
    const bonus = (regeneration[flatKey] ?? 0) + max * (regeneration[rateKey] ?? 0);
    amount += bonus * (dt === undefined ? 1 : Math.min(dt, remaining));
  }
  return amount;
}

export function getEffectiveHpRegen(hero) {
  return regenerationAmount(hero, 'hp');
}

export function getEffectiveManaRegen(hero) {
  return regenerationAmount(hero, 'mana');
}

export function updateHeroRegeneration(hero, dt, atFountain) {
  const { modifiers } = hero;
  if (atFountain) {
    modifiers.fountainRejuvenation ??= { regeneration: FOUNTAIN_REJUVENATION };
    modifiers.fountainRejuvenation.remaining = FOUNTAIN_REJUVENATION.duration;
  }

  hero.hp = Math.min(hero.maxHp, hero.hp + regenerationAmount(hero, 'hp', dt));
  hero.mana = Math.min(hero.maxMana, hero.mana + regenerationAmount(hero, 'mana', dt));
  for (const [key, buff] of Object.entries(modifiers)) {
    if (!buff.regeneration || (key === 'fountainRejuvenation' && atFountain)) continue;
    buff.remaining -= dt;
    if (buff.remaining <= EPSILON) delete modifiers[key];
  }
}

export function interruptRegeneration(target, attacker, damage) {
  if (target.type !== 'hero' || !(damage > 0) || !attacker || attacker.team === target.team
    || (attacker.type !== 'hero' && attacker.type !== 'tower')) return;
  for (const [key, modifier] of Object.entries(target.modifiers)) {
    if (modifier.breakOnDamage) delete target.modifiers[key];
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

