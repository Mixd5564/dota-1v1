import { TOWER, UNIT_VISION, WARD_VISION, WORLD } from './config.js';
import { getElevation } from './map.js';
import { SENTRY_TRUE_SIGHT } from './wards.js';
import { RUNES } from './runes.js';
import { isStructure } from './structures.js';
import { TREE_CELL_SIZE as BIN_SIZE, treeCellKey, treeCells } from './treeSpatial.js';

const REVEAL_DURATION = 1.8;
const REVEAL_RADIUS = 140;
const EPSILON = 1e-8;

function blocksSegment(tree, sx, sy, dx, dy, lengthSq) {
  if (!tree.alive) return false;
  const tx = tree.x - sx;
  const ty = tree.y - sy;
  const radius = tree.visionRadius ?? tree.radius;
  const distanceSq = tx * tx + ty * ty;
  if (distanceSq <= (radius + 4) ** 2) return false;
  const along = tx * dx + ty * dy;
  if (along <= 0 || along >= lengthSq || (tx - dx) ** 2 + (ty - dy) ** 2 <= radius ** 2) return false;
  return (tx * dy - ty * dx) ** 2 <= radius ** 2 * lengthSq;
}

function treesBlock(bins, sx, sy, x, y) {
  if (!bins.size) return false;
  const dx = x - sx;
  const dy = y - sy;
  const lengthSq = dx * dx + dy * dy;
  const firstRow = Math.floor(Math.min(sy, y) / BIN_SIZE);
  const lastRow = Math.floor(Math.max(sy, y) / BIN_SIZE);
  const slope = dy ? dx / dy : 0;
  const left = Math.min(sx, x), right = Math.max(sx, x);
  for (let row = firstRow; row <= lastRow; row++) {
    const edge = sx + (row * BIN_SIZE - sy) * slope;
    const opposite = edge + BIN_SIZE * slope;
    const firstCol = Math.floor((slope ? Math.max(left, Math.min(edge, opposite)) : left) / BIN_SIZE);
    const lastCol = Math.floor((slope ? Math.min(right, Math.max(edge, opposite)) : right) / BIN_SIZE);
    for (let col = firstCol; col <= lastCol; col++) {
      const bin = bins.get(treeCellKey(row, col));
      if (bin) for (const tree of bin) {
        if (blocksSegment(tree, sx, sy, dx, dy, lengthSq)) return true;
      }
    }
  }
  return false;
}

function sourceCanSee(state, sx, sy, radius, height, flying, x, y, elevation) {
  return height >= elevation && (sx - x) ** 2 + (sy - y) ** 2 <= radius ** 2 + EPSILON
    && (flying || !treesBlock(treeCells(state.trees), sx, sy, x, y));
}

function wardVision(ward, time) {
  if (ward.alive === false || ward.expiresAt <= time + EPSILON) return 0;
  return ward.sentry ? (ward.visionUntil > time + EPSILON ? 150 : 0) : WARD_VISION;
}

export function hasLineOfSight(observer, target, state) {
  if (!observer || !target || observer.alive === false) return false;
  const { x, y, type } = observer;
  const flying = observer.flyingVision ?? type === 'courier';
  const radius = observer.visionRadius ?? (type === 'ward' ? wardVision(observer, state.matchTime)
    : getVisionRadius(type, state.dayNight?.phase));
  const height = observer.visionElevation ?? (flying ? 2 : getElevation(x, y));
  return radius > 0 && sourceCanSee(state, x, y, radius, height, flying, target.x, target.y, getElevation(target.x, target.y));
}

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

function visitSources(state, team, visit, alliedOnly = false) {
  for (const unit of state.units) {
    if (!unit.alive) continue;
    if (alliedOnly && (unit.team !== team || unit.type === 'courier')) continue;
    const radius = unit.team === team ? unit.visionRadius ?? getVisionRadius(unit.type, state.dayNight?.phase)
      : isRevealed(state, unit, team) && state.units.some((ally) => ally.team === team && ally.alive
        && (ally.x - unit.x) ** 2 + (ally.y - unit.y) ** 2 <= (unit.attackRange ?? 0) ** 2
        && !treesBlock(treeCells(state.trees), ally.x, ally.y, unit.x, unit.y)) ? REVEAL_RADIUS : 0;
    const flying = unit.flyingVision ?? unit.type === 'courier';
    if (radius && visit(unit.x, unit.y, radius, flying ? 2 : getElevation(unit.x, unit.y), flying, isStructure(unit))) return true;
  }
  for (const ward of state.wards) {
    const radius = ward.team === team && wardVision(ward, state.matchTime);
    if (radius && visit(ward.x, ward.y, radius, getElevation(ward.x, ward.y), false, true)) return true;
  }
  return false;
}

export function isPointVisible(state, team, x, y) {
  const elevation = getElevation(x, y);
  return visitSources(state, team, (sx, sy, radius, height, flying) =>
    sourceCanSee(state, sx, sy, radius, height, flying, x, y, elevation));
}

export function createBotVision(state, team) {
  const point = ({ x, y }) => {
    const elevation = getElevation(x, y);
    return visitSources(state, team, (sx, sy, radius, height, flying) =>
      sourceCanSee(state, sx, sy, radius, height, flying, x, y, elevation), true);
  };
  const unit = (entity) => entity?.team === team || Boolean(entity && point(entity)
    && (!isInvisible(entity) || hasTrueSight(state, team, entity.x, entity.y)));
  return {
    point,
    unit,
    entity(id) {
      const entity = state.entities[id];
      return unit(entity) ? entity : null;
    },
    runes: () => state.runes.filter(unit),
    camp: (id) => state.neutrals.filter((neutral) => neutral.campId === id && unit(neutral) && neutral.alive),
  };
}

export function hasTrueSight(state, team, x, y) {
  const inRange = (source, radius) => source?.alive !== false && source?.team === team
    && (source.x - x) ** 2 + (source.y - y) ** 2 <= radius ** 2 + EPSILON;
  for (const id of state.trueSightIds[team]) {
    const source = state.entities[id];
    if (source && inRange(source, source.trueSight)) return true;
  }
  return state.wards.some((ward) => ward.team === team && ward.sentry
    && ward.expiresAt > state.matchTime + EPSILON && inRange(ward, SENTRY_TRUE_SIGHT));
}

export function isInvisible(unit) {
  const effect = unit?.modifiers?.invis;
  return Boolean(effect && effect.remaining <= RUNES.invis.duration + EPSILON);
}

export function isEntityVisible(state, team, entity) {
  if (!entity) return false;
  if (entity.team === team) return true;
  const authoritative = state.serverVisibility && state.hero.team === team
    && (state.entities[entity.id] === entity || state.runes.includes(entity));
  if (entity.type === 'ward' && (entity.alive === false || entity.expiresAt <= state.matchTime + EPSILON
    || (!authoritative && !hasTrueSight(state, team, entity.x, entity.y)))) return false;
  if (!authoritative && isInvisible(entity) && !hasTrueSight(state, team, entity.x, entity.y)) return false;
  return authoritative || isPointVisible(state, team, entity.x, entity.y);
}

export function getInspectableUnit(state, id) {
  const unit = id && state.entities[id];
  return unit?.alive && unit !== state.hero && (unit.type === 'neutral' || isStructure(unit) || Object.hasOwn(UNIT_VISION, unit.type))
    && isEntityVisible(state, state.hero.team, unit) ? unit : null;
}

export function revealAttacker(state, attacker, target) {
  if ((attacker.type !== 'hero' && attacker.type !== 'creep') || attacker.team === target.team
    || target.team === 'neutral'
    || isEntityVisible(state, target.team, attacker)) return;
  attacker.revealUntil ??= {};
  attacker.revealUntil[target.team] = state.matchTime + REVEAL_DURATION;
}

export function createVisionGrid(size = 192) {
  const elevation = new Uint8Array(size * size);
  const dx = WORLD.width / size;
  const dy = WORLD.height / size;
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      elevation[row * size + col] = getElevation((col + 0.5) * dx, (row + 0.5) * dy);
    }
  }
  return { size, dx, dy, elevation, visible: new Uint8Array(size * size), structureMask: new Uint8Array(size * size),
    sources: [], nextSources: [], structures: [], nextStructures: [], liveTrees: [] };
}

export function updateVisionGrid(state, team, grid) {
  const { visible, structureMask, sources, nextSources, structures, nextStructures, liveTrees } = grid;
  nextSources.length = nextStructures.length = 0;
  visitSources(state, team, (x, y, radius, height, flying, stationary) => {
    (stationary ? nextStructures : nextSources).push(x, y, radius, height, Boolean(flying));
    return false;
  });
  const trees = state.trees ?? [];
  let treesChanged = grid.trees !== trees || liveTrees.length !== trees.length
    || grid.treeRevision !== state.treeRevision;
  liveTrees.length = trees.length;
  for (let i = 0; i < trees.length; i++) {
    if (liveTrees[i] !== trees[i].alive) treesChanged = true;
    liveTrees[i] = trees[i].alive;
  }
  grid.trees = trees;
  grid.treeRevision = state.treeRevision;
  const unchanged = (a, b) => a.length === b.length && a.every((value, index) => value === b[index]);
  const fixedChanged = treesChanged || !unchanged(structures, nextStructures);
  if (!fixedChanged && unchanged(sources, nextSources)) return false;
  if (fixedChanged) {
    structureMask.fill(0);
    paintSources(state, grid, nextStructures, structureMask);
  }
  grid.sources = nextSources;
  grid.nextSources = sources;
  grid.structures = nextStructures;
  grid.nextStructures = structures;
  visible.set(structureMask);
  paintSources(state, grid, nextSources, visible);
  return true;
}

function paintSources(state, { size, dx, dy, elevation }, sources, visible) {
  const bins = treeCells(state.trees);
  for (let source = 0; source < sources.length; source += 5) {
    const x = sources[source], y = sources[source + 1], radius = sources[source + 2];
    const height = sources[source + 3], flying = sources[source + 4];
    const lastRow = Math.min(size - 1, Math.floor((y + radius) / dy - 0.5));
    const firstRow = Math.max(0, Math.ceil((y - radius) / dy - 0.5));
    for (let row = firstRow; row <= lastRow; row++) {
      const sampleY = (row + 0.5) * dy;
      const reach = Math.sqrt(Math.max(0, radius ** 2 - (sampleY - y) ** 2));
      const firstCol = Math.max(0, Math.ceil((x - reach) / dx - 0.5));
      const start = row * size + firstCol;
      const end = row * size + Math.min(size - 1, Math.floor((x + reach) / dx - 0.5));
      if (end < start) continue;
      if (flying && height === 2) visible.fill(1, start, end + 1);
      else for (let i = start, sampleX = (firstCol + 0.5) * dx; i <= end; i++, sampleX += dx) {
        if (!visible[i] && height >= elevation[i] && (flying || !treesBlock(bins, x, y, sampleX, sampleY))) visible[i] = 1;
      }
    }
  }
}
