import { createUnit } from './entities.js';
import { laneToWorld, worldToLane } from './map.js';
import { distanceBetween, followPath } from './movement.js';
import { inRange, setAttackTarget } from './targeting.js';
import { queueSound } from './soundEvents.js';
import { hasLineOfSight, isEntityVisible, isInvisible, isPointVisible } from './vision.js';

export const NEUTRAL_VARIANTS = {
  kobold: { label: 'Кобольд', hp: 240, gold: [6, 8], xp: 14, damage: 11 },
  koboldSoldier: { label: 'Кобольд-солдат', hp: 325, gold: [14, 16], xp: 21, damage: 19 },
  koboldForeman: { label: 'Кобольд-бригадир', hp: 400, gold: [18, 20], xp: 26, damage: 24 },
  trollBerserker: { label: 'Холмовой тролль-берсерк', hp: 450, gold: [18, 20], xp: 28, damage: 24, range: 500 },
  trollPriest: { label: 'Холмовой тролль-жрец', hp: 450, mana: 250, gold: [22, 24], xp: 28, damage: 19, range: 600 },
  fellSpirit: { label: 'Падший дух', hp: 400, gold: [14, 15], xp: 26, damage: 20, range: 300 },
  ghost: { label: 'Призрак', hp: 500, gold: [25, 27], xp: 42, damage: 27, range: 300 },
  harpyScout: { label: 'Гарпия-разведчица', hp: 400, gold: [16, 18], xp: 26, damage: 23 },
  harpyStormcrafter: { label: 'Гарпия-штормовик', hp: 550, mana: 150, gold: [27, 29], xp: 42, damage: 29, range: 500 },
};

export const NEUTRAL_POOLS = {
  radiant: [
    ['kobold', 'kobold', 'kobold', 'koboldSoldier', 'koboldForeman'],
    ['trollBerserker', 'trollBerserker', 'trollPriest'],
  ],
  dire: [
    ['fellSpirit', 'fellSpirit', 'ghost'],
    ['harpyScout', 'harpyScout', 'harpyStormcrafter'],
  ],
};

const FORMATIONS = {
  3: [[-49, -30], [49, -30], [0, 40]],
  5: [[-60, -35], [0, -48], [60, -35], [-35, 40], [35, 40]],
};
const HOME_GAP = 34;
const EPSILON = 1e-8;
const AURA_RADIUS = 900;
const LEASH_RADIUS = 1000;
const LEASH_TIME = 7;
const PROXIMITY_AGGRO = 96;
const RETURN_GRACE = 1.4;
const HEAL_INTERVAL = 0.5;
const LIGHTNING_COOLDOWN = 4;
const LIGHTNING_MANA = 50;

function isCombatant(unit) {
  return ['hero', 'creep', 'neutral', 'courier'].includes(unit.type);
}

export function isInsideCamp(camp, x, y) {
  const { along, across } = worldToLane(x, y);
  return Math.abs(along - camp.along) <= camp.halfAlong + EPSILON
    && Math.abs(across - camp.across) <= camp.halfAcross + EPSILON;
}

export function campBlocker(state, camp, visible = () => true) {
  const inside = (unit) => unit.alive && isInsideCamp(camp, unit.x, unit.y) && visible(unit);
  return state.units.find((unit) => isCombatant(unit) && inside(unit))
    ?? state.wards.find((ward) => ward.expiresAt > state.matchTime + EPSILON && inside(ward));
}

export function observeNeutralCamps(state, team, known) {
  for (const camp of state.map.camps) {
    if (state.neutrals.some((unit) => unit.alive && unit.campId === camp.id && isEntityVisible(state, team, unit))) {
      known.add(camp.id);
    } else if (isPointVisible(state, team, camp.x, camp.y)) {
      known.delete(camp.id);
    }
  }
  return [...known];
}

function spawnCamp(state, camp, random) {
  const formation = NEUTRAL_POOLS[camp.faction][random() < 0.5 ? 0 : 1];
  const packId = state.neutralSequence + 1;
  const reserved = state.neutrals.filter((unit) => unit.alive && unit.campId === camp.id).map((unit) => unit.home);
  const pointAt = (along, across) => laneToWorld(camp.along + along * camp.side, camp.across + across * camp.side);
  const available = (point) => reserved.every((other) => distanceBetween(point, other) >= HOME_GAP - EPSILON);
  for (const [index, variant] of formation.entries()) {
    const [along, across] = FORMATIONS[formation.length][index];
    const preferred = pointAt(along, across);
    let home = preferred;
    if (!available(home)) {
      let nearest = Infinity;
      for (let a = -102; a <= 102; a += HOME_GAP) {
        for (let b = -68; b <= 68; b += HOME_GAP) {
          const distance = Math.hypot(a - along, b - across);
          if (distance >= nearest) continue;
          const candidate = pointAt(a, b);
          if (!available(candidate)) continue;
          home = candidate;
          nearest = distance;
        }
      }
    }
    reserved.push(home);
    const { hp, mana = 0, gold: [min, max], xp, damage, range } = NEUTRAL_VARIANTS[variant];
    const id = `neutral-${++state.neutralSequence}`;
    const unit = createUnit(id, 'neutral', 'neutral', home, {
      variant, packId, campId: camp.id, campSide: camp.faction, home, angle: camp.side < 0 ? Math.PI / 4 : -3 * Math.PI / 4,
      maxHp: hp, mana, maxMana: mana, goldBounty: min + Math.floor(random() * (max - min + 1)), xpBounty: xp,
      attackDamage: damage, attackRange: range ?? 72, attackCooldown: 1.65, attackPoint: .33,
      projectileSpeed: range ? 730 : 0, moveSpeed: 315, turnRate: 9, radius: 15, armor: 0,
      visionRadius: LEASH_RADIUS,
      waypoints: [], pathDestination: null, campState: 'idle', aggroTargetId: null, outsideSince: null, returning: false,
      healReadyAt: state.matchTime, lightningReadyAt: state.matchTime,
    });
    state.neutrals.push(unit);
    state.units.push(unit);
    state.entities[id] = unit;
  }
}

export function spawnNeutralCamps(state, random, scheduled = false) {
  let spawned = false;
  for (const camp of state.map.camps) {
    if (campBlocker(state, camp)) continue;
    if (scheduled) {
      const packs = new Set();
      for (const unit of state.neutrals) {
        if (unit.alive && unit.campId === camp.id) packs.add(unit.packId);
      }
      if (packs.size) {
        const { id: campId, x, y } = camp;
        state.combatTexts.push({ campId, x, y, stackCount: packs.size + 1, text: 'Стак!', kind: 'camp_stack', age: 0 });
        queueSound(state, 'camp_stack', { team: 'neutral', x, y });
      }
    }
    spawnCamp(state, camp, random);
    spawned = true;
  }
  return spawned;
}

export function updateNeutralSpawns(state, random) {
  if (state.matchTime + EPSILON < state.nextNeutralAt) return;
  spawnNeutralCamps(state, random, true);
  state.nextNeutralAt += 60;
}

export function aggroNeutralCamp(state, target, attacker) {
  if (target.type !== 'neutral' || target.returning || !attacker?.alive || !isCombatant(attacker)
    || attacker.team === target.team) return;
  for (const unit of state.neutrals) {
    if (unit.campId !== target.campId || !unit.alive || unit.returning) continue;
    unit.campState = 'aggro';
    unit.aggroTargetId = attacker.id;
  }
}

function returnCamp(state, unit) {
  for (const member of state.neutrals) {
    if (!member.alive || member.campId !== unit.campId || member.campState !== 'aggro') continue;
    member.campState = 'returning';
    member.proximityBlockId = member.aggroTargetId;
    member.aggroTargetId = null;
    member.outsideSince = null;
    member.returning = true;
    setAttackTarget(member);
  }
}

export function updateNeutralAuras(state, dt) {
  const sources = state.neutrals.filter((unit) => unit.alive && !unit.modifiers.cyclone
    && (unit.variant === 'koboldForeman' || unit.variant === 'trollPriest'));
  for (const unit of state.neutrals) {
    if (!unit.alive) continue;
    delete unit.modifiers.neutralSpeedAura;
    delete unit.modifiers.neutralManaAura;
    for (const source of sources) {
      if (source.campSide !== unit.campSide || distanceBetween(unit, source) > AURA_RADIUS) continue;
      if (source.variant === 'koboldForeman') unit.modifiers.neutralSpeedAura = { remaining: .1, bonus: .12 };
      else unit.modifiers.neutralManaAura = { remaining: .1, manaPerSecond: 2.5 };
    }
    if (unit.modifiers.neutralManaAura) unit.mana = Math.min(unit.maxMana, unit.mana + 2.5 * dt);
  }
}

function healCamp(state, priest) {
  const now = state.matchTime;
  if (priest.mana < 5 || now + EPSILON < priest.healReadyAt) return;
  let target;
  for (const unit of state.neutrals) {
    if (unit.campId === priest.campId && unit.alive && !unit.modifiers.cyclone && unit.hp < unit.maxHp
      && distanceBetween(priest, unit) <= 350 && (!target || unit.maxHp - unit.hp > target.maxHp - target.hp)) target = unit;
  }
  if (!target) return;
  priest.mana -= 5;
  priest.healReadyAt = now + HEAL_INTERVAL;
  target.hp = Math.min(target.maxHp, target.hp + 15);
  state.itemEffects.push({ id: 'neutral_heal', x: target.x, y: target.y, team: 'neutral',
    endX: priest.x, endY: priest.y, expiresAt: now + .45 });
}

function chainLightning(state, caster, target, dealMagicDamage) {
  const now = state.matchTime;
  if (caster.mana < LIGHTNING_MANA || now + EPSILON < caster.lightningReadyAt
    || target.modifiers.cyclone || distanceBetween(caster, target) > 700) return;
  caster.mana -= LIGHTNING_MANA;
  caster.lightningReadyAt = now + LIGHTNING_COOLDOWN;
  const hit = new Set();
  let start = caster;
  let damage = 140;
  while (target) {
    hit.add(target);
    state.itemEffects.push({
      id: 'neutral_lightning', team: 'neutral', x: start.x, y: start.y, endX: target.x, endY: target.y, expiresAt: now + .3,
    });
    dealMagicDamage(state, caster, target, damage);
    if (hit.size === 4) break;
    damage *= .75;
    start = target;
    let nearest = 500 + EPSILON;
    target = null;
    for (const candidate of state.units) {
      if (!candidate.alive || candidate.team === caster.team || !isCombatant(candidate)
        || candidate.modifiers.cyclone || hit.has(candidate)) continue;
      const distance = distanceBetween(start, candidate);
      if (distance >= nearest) continue;
      nearest = distance;
      target = candidate;
    }
  }
}

export function updateNeutral(state, unit, dt, attack, dealMagicDamage) {
  const camp = state.map.camps.find(({ id }) => id === unit.campId);
  if (unit.campState === 'idle' && state.matchTime >= (unit.reaggroAt ?? -Infinity)) {
    let nearest, range = PROXIMITY_AGGRO;
    for (const id of ['radiantHero', 'direHero']) {
      const hero = state.entities[id];
      if (!hero.alive || isInvisible(hero) || hero.modifiers.cyclone
        || !isInsideCamp(camp, hero.x, hero.y)) continue;
      const distance = distanceBetween(unit, hero);
      if (id === unit.proximityBlockId) {
        if (distance <= PROXIMITY_AGGRO + 32) continue;
        unit.proximityBlockId = null;
      }
      if (distance <= range && hasLineOfSight(unit, hero, state)) {
        nearest = hero;
        range = distance;
      }
    }
    if (nearest) aggroNeutralCamp(state, unit, nearest);
  }
  const target = state.entities[unit.aggroTargetId];
  const inside = isInsideCamp(camp, unit.x, unit.y);
  if (unit.campState === 'aggro') {
    if (inside) unit.outsideSince = null;
    else unit.outsideSince ??= state.matchTime;
    if (!target?.alive || isInvisible(target) || distanceBetween(camp, target) > LEASH_RADIUS
      || (unit.outsideSince != null && state.matchTime - unit.outsideSince >= LEASH_TIME - EPSILON)) {
      returnCamp(state, unit);
    }
  }
  if (!unit.returning && unit.variant === 'trollPriest') healCamp(state, unit);
  if (unit.campState === 'aggro') {
    if (unit.variant === 'harpyStormcrafter') chainLightning(state, unit, target, dealMagicDamage);
    if (target.alive && !target.modifiers.cyclone) {
      setAttackTarget(unit, target.id);
      // Pursue out of the box even if ranged attacks would otherwise keep the unit inside.
      if (inRange(unit, target) && (!inside || isInsideCamp(camp, target.x, target.y))) {
        attack(state, unit, target, dt);
        return;
      }
    }
    unit.windupRemaining = null;
    followPath(unit, target.x, target.y, dt, inside ? 0 : 28, 12, state.trees);
    return;
  }
  setAttackTarget(unit);
  if (unit.campState !== 'returning') return;
  followPath(unit, unit.home.x, unit.home.y, dt, 0, 0, state.trees);
  if (distanceBetween(unit, unit.home) <= 1e-7) {
    unit.returning = false;
    unit.campState = 'idle';
    unit.reaggroAt = state.matchTime + RETURN_GRACE;
  }
}

export function removeDeadNeutrals(state) {
  for (let i = state.neutrals.length - 1; i >= 0; i--) {
    const unit = state.neutrals[i];
    if (unit.alive) continue;
    state.neutrals.splice(i, 1);
    state.units.splice(state.units.indexOf(unit), 1);
    delete state.entities[unit.id];
  }
}
