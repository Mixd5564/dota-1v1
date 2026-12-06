import { BLINK_OVERSHOOT_RANGE, BLINK_RANGE, isItemEnabled, PRESENCE, RAZE } from '../engine/config.js';
import { WAVE_RADIUS, WAVE_RANGE } from '../engine/abilities.js';
import { isPudge } from '../engine/heroes/pudge.js';
import { getPudgeAbilityStats } from '../engine/heroes/pudgeCombat.js';
import { ENERGY_CHARGE_RANGE, ITEMS } from '../engine/items.js';
import { getWardVisionRadius, SENTRY_TRUE_SIGHT } from '../engine/wards.js';
import { isEntityVisible } from '../engine/vision.js';

export function hoverRanges(hero, hover) {
  if (!hero.alive || !hover) return [];
  const { ability, itemIndex } = hover;
  if (ability && isPudge(hero)) {
    const stats = getPudgeAbilityStats(hero, ability);
    if (!stats?.range && !stats?.radius) return [];
    const color = ability === 'W' ? 0x9fe451 : 0xe9c579;
    if (ability !== 'Q') return [{ ...point(hero), radius: stats.range ?? stats.radius, color }];
    const aim = hover.aim;
    const angle = aim && (aim.x !== hero.x || aim.y !== hero.y)
      ? Math.atan2(aim.y - hero.y, aim.x - hero.x) : hero.angle;
    return [{ ...point(hero), radius: stats.range, hookWidth: stats.radius * 2, angle }];
  }
  if (Object.hasOwn(RAZE.distances, ability)) {
    if (hover.aim && Number.isFinite(hover.aim.angle)) {
      return [{ ...point(hover.aim), radius: RAZE.radius, razePreview: true, guideFrom: hero }];
    }
    const distance = RAZE.distances[ability];
    const facing = hero.angle; // The engine stores facing as a heading in radians.
    return [{
      x: hero.x + Math.cos(facing) * distance,
      y: hero.y + Math.sin(facing) * distance,
      radius: RAZE.radius, color: 0xfaaa78, guideFrom: hero,
    }];
  }

  const equipped = hero.inventory[itemIndex];
  const item = isItemEnabled(equipped) ? equipped.id : undefined;
  if (ITEMS[item]?.treeRange) return [{ ...point(hero), radius: ITEMS[item].treeRange, color: 0x7be6a2 }];
  if (item === 'blink_dagger') return [
    { ...point(hero), radius: BLINK_RANGE, color: 0x92caff },
    { ...point(hero), radius: BLINK_OVERSHOOT_RANGE, color: 0x92caff, dashed: true },
  ];

  let radius;
  if (ability === 'P') radius = PRESENCE.radius;
  if (ability === 'R') radius = WAVE_RANGE + WAVE_RADIUS;
  if (ITEMS[item]?.range) radius = ITEMS[item].range;
  if (item === 'magic_stick' || item === 'magic_wand') radius = ENERGY_CHARGE_RANGE;
  return radius ? [{ ...point(hero), radius, color: 0x92caff }] : [];
}

function point({ x, y }) { return { x, y }; }

export function mapRanges(state, alt, showEnemyTowerRange) {
  const ranges = [];
  for (const { id, type } of state.map.structures) {
    if (type !== 'tower' && type !== 'fountain') continue;
    const tower = state.entities[id];
    if (!tower) continue;
    const allied = tower.team === state.hero.team;
    if (!tower.alive || !(allied ? alt : alt || showEnemyTowerRange)
      || !isEntityVisible(state, state.hero.team, tower)) continue;
    if (tower.structure !== 'T1' && Math.hypot(tower.x - state.hero.x, tower.y - state.hero.y) > tower.attackRange + 800) continue;
    ranges.push({ ...point(tower), radius: tower.attackRange, color: allied ? 0x76e8bd : 0xff7885 });
  }
  if (alt) {
    for (const ward of state.wards) {
      if (ward.team === state.hero.team && ward.alive !== false && ward.expiresAt > state.matchTime) {
        const vision = getWardVisionRadius(ward, state.matchTime);
        if (vision) ranges.push({ ...point(ward), radius: vision, color: ward.sentry ? 0xa2e9ff : 0xf1ce79 });
        if (ward.sentry) ranges.push({ ...point(ward), radius: SENTRY_TRUE_SIGHT, color: 0x73c7ff });
      }
    }
  }
  return ranges;
}
