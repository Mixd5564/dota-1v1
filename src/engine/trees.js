import { WORLD } from './config.js';
import { isGroundPointWalkable, laneToWorld, map, resolveCliffCollision, worldToLane } from './map.js';

export const TANGO_RANGE = 115;
export const BRANCH_RANGE = 160;
export const TREE_RESPAWN = 180;
export const PLANTED_LIFETIME = 20;
export const PLANTED_RADIUS = 12;

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const landmarks = [
  ...map.structures.map((point) => [point, 165]),
  ...map.bases.map((point) => [point, map.fountainRadius + 45]),
  ...map.runeSpots.map((point) => [point, 90]),
];
const biomeAt = (along) => along < 0 ? 'radiant' : 'dire';

function createTree(id, point, radius, biome, variant, isPlanted = false) {
  return {
    id, x: point.x, y: point.y, radius, visionRadius: radius * 0.8, biome, variant, alive: true,
    respawnTimer: 0, isPlanted, expireTimer: isPlanted ? PLANTED_LIFETIME : 0,
  };
}

export function createTrees(seed = 2400) {
  const trees = [];
  let value = seed >>> 0;
  const random = () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 4294967296;
  };
  for (const side of [-1, 1]) {
    const biome = biomeAt(side);
    for (const flank of [-1, 1]) {
      for (let row = 0; row < 5; row++) {
        const groveEnd = row < 2 ? map.baseApproach - 180 : 1320;
        for (let depth = 218 + (row % 2) * 38; depth < groveEnd; depth += 82) {
          // Break up the rows with passages between the shoreline and the tower groves.
          if ((row < 3 && Math.abs(depth - (flank === side ? 426 : 500)) < 45)
            || (row > 0 && Math.abs(depth - 966) < 33)) continue;
          const along = side * (depth + (random() - .5) * 32);
          const across = flank * (157 + row * 73 + (random() - .5) * 22);
          const radius = 15 + Math.floor(random() * 5);
          const crown = radius * 2.15;
          const point = laneToWorld(along, across);
          if (Math.abs(across) - crown <= map.laneHalfWidth
            || Math.abs(along) - crown <= map.riverHalfWidth + 18
            || (Math.abs(along) < Math.abs(map.radiantStairs.highAlong) + 52 && Math.abs(across) < 205)
            || point.x < crown || point.x > WORLD.width - crown
            || point.y < crown || point.y > WORLD.height - crown
            || landmarks.some(([landmark, clearance]) => distance(point, landmark) < clearance + crown)
            || trees.some((tree) => distance(tree, point) < (tree.radius + radius) * 1.65)) continue;
          const variant = biome === 'radiant' ? (random() < .5 ? 'pine' : 'grove')
            : (random() < .55 ? 'ashTree' : 'charredPine');
          trees.push(createTree(`tree-${trees.length + 1}`, point, radius, biome, variant));
        }
      }
    }
  }
  return trees;
}

export function findTreeAt(trees, x, y, tolerance = 14) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
  let nearest;
  let best = Infinity;
  for (const tree of trees) {
    if (!tree.alive) continue;
    const delta = Math.hypot(tree.x - x, tree.y - y);
    if (delta > tree.radius + tolerance || delta >= best) continue;
    nearest = tree;
    best = delta;
  }
  return nearest;
}

export function canPlantTree(state, x, y) {
  if (!isGroundPointWalkable(x, y, PLANTED_RADIUS)) return false;
  const point = { x, y };
  return !map.bases.some((base) => distance(point, base) < map.fountainRadius + PLANTED_RADIUS)
    && !map.structures.some((building) => distance(point, building) < 60 + PLANTED_RADIUS)
    && !map.runeSpots.some((rune) => distance(point, rune) < 28 + PLANTED_RADIUS)
    && !state.units.some((unit) => unit.type === 'hero' && unit.alive && distance(point, unit) < unit.radius + PLANTED_RADIUS)
    && !state.trees.some((tree) => distance(point, tree) < tree.radius + PLANTED_RADIUS);
}

export function plantTree(state, x, y) {
  if (!canPlantTree(state, x, y)) return null;
  const tree = createTree(`planted-${++state.plantedTreeCount}`, { x, y }, PLANTED_RADIUS,
    biomeAt(worldToLane(x, y).along), 'planted', true);
  state.trees.push(tree);
  state.treeRevision++;
  return tree;
}

export function cutTree(tree, state) {
  if (!tree?.alive) return false;
  tree.alive = false;
  tree.respawnTimer = tree.isPlanted ? 0 : TREE_RESPAWN;
  if (state) state.treeRevision++;
  return true;
}

export function updateTrees(state, dt) {
  const { trees } = state;
  for (let i = trees.length - 1; i >= 0; i--) {
    const tree = trees[i];
    if (tree.isPlanted) {
      tree.expireTimer = Math.max(0, tree.expireTimer - dt);
      if (!tree.alive || tree.expireTimer <= 1e-8) {
        tree.alive = false;
        trees.splice(i, 1);
        state.treeRevision++;
      }
    } else if (!tree.alive) {
      tree.respawnTimer = Math.max(0, tree.respawnTimer - dt);
      if (tree.respawnTimer <= 1e-8) {
        tree.alive = true;
        tree.respawnTimer = 0;
        state.treeRevision++;
      }
    }
  }
}

// Find the first circle crossed by a movement segment, including fast steps.
function firstTreeHit(unit, x, y, trees) {
  const dx = x - unit.x, dy = y - unit.y;
  const length = dx * dx + dy * dy;
  if (length <= 1e-14) return null;
  let hit;
  let earliest = 1;
  for (const tree of trees) {
    if (!tree.alive) continue;
    const radius = unit.radius + tree.radius;
    if (tree.x < Math.min(unit.x, x) - radius || tree.x > Math.max(unit.x, x) + radius
      || tree.y < Math.min(unit.y, y) - radius || tree.y > Math.max(unit.y, y) + radius) continue;
    const sx = unit.x - tree.x, sy = unit.y - tree.y;
    const approach = sx * dx + sy * dy;
    if (approach >= -1e-8) continue;
    const offset = sx * sx + sy * sy - radius * radius;
    const discriminant = approach * approach - length * offset;
    if (discriminant <= 0) continue;
    const t = Math.max(0, (-approach - Math.sqrt(discriminant)) / length);
    if (t >= earliest) continue;
    earliest = t;
    hit = { tree, t };
  }
  return hit;
}

export function resolveTreeCollision(unit, x, y, trees, slide) {
  const hit = firstTreeHit(unit, x, y, trees);
  if (!hit) return { x, y };
  const point = { x: unit.x + (x - unit.x) * hit.t, y: unit.y + (y - unit.y) * hit.t };
  if (!slide) return point;
  const nx = point.x - hit.tree.x, ny = point.y - hit.tree.y;
  const normalLength = Math.hypot(nx, ny);
  const remaining = Math.hypot(x - point.x, y - point.y);
  const tangent = ((y - point.y) * nx - (x - point.x) * ny) / normalLength;
  const slideDistance = Math.abs(tangent) < remaining * .25
    ? (tangent < -1e-7 ? -1 : 1) * remaining * .55 : tangent;
  const endX = point.x - ny / normalLength * slideDistance;
  const endY = point.y + nx / normalLength * slideDistance;
  const second = firstTreeHit({ ...point, radius: unit.radius }, endX, endY, trees);
  const travel = second?.t ?? 1;
  return { x: point.x + (endX - point.x) * travel, y: point.y + (endY - point.y) * travel };
}

// Find reachable casting ground without forcing the hero to reach the tree's trunk.
export function findTreeApproachPath(hero, target, range, trees) {
  const spacing = 24;
  const { radius } = hero;
  const columns = Math.floor((WORLD.width - 2 * radius) / spacing) + 1;
  const rows = Math.floor((WORLD.height - 2 * radius) / spacing) + 1;
  const start = { x: hero.x, y: hero.y, radius, length: 0 };
  const startCol = Math.round((hero.x - radius) / spacing);
  const startRow = Math.round((hero.y - radius) / spacing);
  const open = new Set();
  const visited = new Map();

  function canReach(from, x, y) {
    if (!isGroundPointWalkable(x, y, radius) || firstTreeHit(from, x, y, trees)) return false;
    const cliff = resolveCliffCollision(from.x, from.y, x, y, radius, false);
    return Math.hypot(cliff.x - x, cliff.y - y) <= 1e-7;
  }

  const distance = Math.hypot(target.x - hero.x, target.y - hero.y);
  if (distance <= range) return [{ x: hero.x, y: hero.y }];
  const fraction = (distance - range + .5) / distance;
  const direct = { x: hero.x + (target.x - hero.x) * fraction, y: hero.y + (target.y - hero.y) * fraction };
  if (canReach(start, direct.x, direct.y)) return [direct];

  function visit(col, row, from) {
    if (col < 0 || col >= columns || row < 0 || row >= rows) return;
    const key = row * columns + col;
    const x = radius + col * spacing, y = radius + row * spacing;
    const length = from.length + Math.hypot(x - from.x, y - from.y);
    if (length >= (visited.get(key)?.length ?? Infinity)) return;
    if (!canReach(from, x, y)) return;
    const remaining = Math.hypot(target.x - x, target.y - y);
    const next = { x, y, radius, col, row, length, remaining, estimate: length + Math.max(0, remaining - range), from };
    open.delete(visited.get(key));
    visited.set(key, next);
    open.add(next);
  }

  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) visit(startCol + dx, startRow + dy, start);
  }
  while (open.size) {
    let node;
    for (const candidate of open) if (!node || candidate.estimate < node.estimate) node = candidate;
    open.delete(node);
    if (node.remaining <= range) {
      const path = [];
      for (let step = node; step.from; step = step.from) path.push({ x: step.x, y: step.y });
      return path.reverse();
    }
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) if (dx || dy) visit(node.col + dx, node.row + dy, node);
    }
  }
  return [];
}
