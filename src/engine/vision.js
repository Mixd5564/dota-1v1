import { TOWER, UNIT_VISION, WARD_VISION, WORLD } from './config.js';
import { getElevation } from './map.js';

const REVEAL_DURATION = 1.8;
const REVEAL_RADIUS = 140;
const EPSILON = 1e-8;

export function getVisionRadius(type, phase = 'day') {
  const day = UNIT_VISION[type] ?? (type === 'ward' ? WARD_VISION : 0);
  if (phase !== 'night') return day;
  if (type === 'hero') return day * 800 / 1800;
  if (type === 'tower') return Math.max(TOWER.attackRange, day * 800 / 1900);
  return day;
}

function isRevealed(state, entity, team) {
  return entity.alive && entity.revealUntil?.[team] > state.matchTime + EPSILON;
}

function visitSources(state, team, visit) {
  for (const base of state.map.bases) {
    if (base.faction === team && visit(base.x, base.y, 500, 1)) return true;
  }
  for (const unit of state.units) {
    if (!unit.alive) continue;
    const radius = unit.team === team ? getVisionRadius(unit.type, state.dayNight?.phase)
      : isRevealed(state, unit, team) ? REVEAL_RADIUS : 0;
    if (radius && visit(unit.x, unit.y, radius,
      unit.type === 'tower' || unit.type === 'courier' ? 1 : getElevation(unit.x, unit.y))) return true;
  }
  for (const ward of state.wards) {
    if (ward.team === team && ward.expiresAt > state.matchTime + EPSILON
      && visit(ward.x, ward.y, WARD_VISION, getElevation(ward.x, ward.y))) return true;
  }
  return false;
}

export function isPointVisible(state, team, x, y) {
  const elevation = getElevation(x, y);
  return visitSources(state, team, (sx, sy, radius, height) =>
    height >= elevation && (sx - x) ** 2 + (sy - y) ** 2 <= radius ** 2 + EPSILON);
}

export function isEntityVisible(state, team, entity) {
  if (!entity) return false;
  if (entity.team === team || entity.type === 'tower') return true;
  if (entity.type === 'ward' && state.mode !== 'multiplayer') return false;
  return isRevealed(state, entity, team) || isPointVisible(state, team, entity.x, entity.y);
}

export function getInspectableUnit(state, id) {
  const unit = id && state.entities[id];
  return unit?.alive && unit !== state.hero && Object.hasOwn(UNIT_VISION, unit.type)
    && isEntityVisible(state, state.hero.team, unit) ? unit : null;
}

export function revealAttacker(state, attacker, target) {
  if ((attacker.type !== 'hero' && attacker.type !== 'creep') || attacker.team === target.team
    || isEntityVisible(state, target.team, attacker)) return;
  attacker.revealUntil ??= {};
  attacker.revealUntil[target.team] = state.matchTime + REVEAL_DURATION;
}

export function createVisionGrid(size = 96) {
  const elevation = new Uint8Array(size * size);
  const dx = WORLD.width / size;
  const dy = WORLD.height / size;
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      elevation[row * size + col] = getElevation((col + 0.5) * dx, (row + 0.5) * dy);
    }
  }
  return { size, dx, dy, elevation, visible: new Uint8Array(size * size) };
}

export function updateVisionGrid(state, team, { size, dx, dy, elevation, visible }) {
  visible.fill(0);
  visitSources(state, team, (x, y, radius, height) => {
    const lastRow = Math.min(size - 1, Math.floor((y + radius) / dy - 0.5));
    const firstRow = Math.max(0, Math.ceil((y - radius) / dy - 0.5));
    for (let row = firstRow; row <= lastRow; row++) {
      const reach = Math.sqrt(Math.max(0, radius ** 2 - ((row + 0.5) * dy - y) ** 2));
      const start = row * size + Math.max(0, Math.ceil((x - reach) / dx - 0.5));
      const end = row * size + Math.min(size - 1, Math.floor((x + reach) / dx - 0.5));
      if (end < start) continue;
      if (height === 1) visible.fill(1, start, end + 1);
      else for (let i = start; i <= end; i++) if (!elevation[i]) visible[i] = 1;
    }
    return false;
  });
}
