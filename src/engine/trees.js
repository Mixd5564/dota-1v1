import { ITEM_CAST_RANGE, WORLD } from './config.js';
import { FOREST_END, FOREST_FLANK, isGroundPointWalkable, laneToWorld, map, resolveCliffCollision, worldToLane } from './map.js';
import { nearbyTrees } from './treeSpatial.js';

export const TANGO_RANGE = ITEM_CAST_RANGE.tango;
export const BRANCH_RANGE = ITEM_CAST_RANGE.iron_branch;
export const TREE_RESPAWN = 180;
export const PLANTED_LIFETIME = 20;
export const PLANTED_RADIUS = 12;

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const landmarks = [
  ...map.structures.map((point) => [point, 165]),
  ...map.bases.map((point) => [point, map.fountainRadius + 45]),
  ...map.runeSpots.map((point) => [point, 90]),
  ...map.wardSpots.map((point) => [point, 40]),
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
    value = seed >>> 0;
    const biome = biomeAt(side);
    const camp = map.camps.find((entry) => entry.side === side);
    function plantMapTree(along, across, radius) {
      const crown = radius * 2.15;
      const point = laneToWorld(along, across);
      if (point.x < crown || point.x > WORLD.width - crown || point.y < crown || point.y > WORLD.height - crown
        || landmarks.some(([landmark, clearance]) => distance(point, landmark) < clearance + crown)
        || trees.some((tree) => distance(tree, point) < (tree.radius + radius) * 1.65)) return;
      const mix = random();
      const variant = biome === 'radiant' ? (mix < .5 ? 'pine' : 'grove')
        : (mix < .5 ? 'ashTree' : 'charredPine');
      trees.push(createTree(`tree-${trees.length + 1}`, point, radius, biome, variant));
    }

    for (const flank of [side, -side]) {
      for (let row = 0; row < 14; row++) {
        const groveEnd = row < 3 ? map.baseApproach - 110 : map.baseApproach - 250;
        for (let depth = 218 + (row % 2) * 38; depth < groveEnd; depth += 82) {
          if ((row < 3 && Math.abs(depth - (flank === side ? 426 : 500)) < 45)
            || (row > 0 && Math.abs(depth - 1060) < 44)) continue;
          const along = side * (depth + (random() - .5) * 32);
          const across = flank * (157 + row * 73 + (random() - .5) * 22);
          const radius = 15 + Math.floor(random() * 5);
          const crown = radius * 2.15;
          const campApproach = flank === side && ((Math.abs(along - camp.along) < 80 && Math.abs(across) < 270)
            || (Math.abs(along - side * 921) < 67 && Math.abs(across) < 515)
            || (Math.abs(along - camp.along) < camp.halfAlong + crown
              && Math.abs(across - camp.across) < camp.halfAcross + crown));
          const flankTrail = row >= 7 && (Math.abs(across - flank * 730) < 70 && Math.abs(along) < 1040
            || Math.abs(Math.abs(along) - 330) < 67 || Math.abs(Math.abs(along) - 1060) < 67);
          const mediumCamp = map.camps.find((entry) => entry.tier === 'medium' && entry.side === side);
          const mediumBox = Math.abs(along - mediumCamp.along) < mediumCamp.halfAlong + crown
            && Math.abs(across - mediumCamp.across) < mediumCamp.halfAcross + crown;
          if (flankTrail || mediumBox || campApproach || Math.abs(across) - crown <= map.laneHalfWidth
            || Math.abs(along) - crown <= map.riverHalfWidth + 18
            || (Math.abs(along) < 280 && Math.abs(across) > 246)
            || (Math.abs(along) < Math.abs(map.radiantStairs.highAlong) + 52 && Math.abs(across) < 205)) continue;
          plantMapTree(along, across, radius);
        }
      }
      for (let depth = 2350; depth < 2960; depth += 82) {
        for (let border = 310; border < 680; border += 76) {
          if (Math.abs(depth - 2615) < 49 && border < 455) continue;
          plantMapTree(side * (depth + (random() - .5) * 30), flank * (border + (random() - .5) * 22),
            15 + Math.floor(random() * 5));
        }
      }
    }
  }
  function plantBoundary(along, across, index) {
    const point = laneToWorld(along, across);
    const biome = biomeAt(along);
    const variant = along < 0 ? (index % 2 ? 'grove' : 'pine') : (index % 2 ? 'ashTree' : 'charredPine');
    const tree = createTree(`boundary-tree-${trees.length + 1}`, point, 25, biome, variant);
    tree.isBoundary = true;
    trees.push(tree);
  }
  const corner = Math.min(WORLD.width, WORLD.height) * Math.SQRT1_2;
  const flankLength = corner - FOREST_FLANK;
  const steps = Math.ceil(flankLength / 62);
  for (const side of [-1, 1]) {
    for (const flank of [-1, 1]) {
      for (let i = 0; i <= steps; i++) {
        const along = (i + .5) * flankLength / (steps + .5);
        plantBoundary(side * along, side * flank * (FOREST_FLANK + Math.sin(i * 5) * 5), i);
      }
    }
    const capWidth = corner - FOREST_END;
    const capSteps = Math.ceil(capWidth / 60);
    for (let i = -capSteps; i <= capSteps; i++) {
      plantBoundary(side * FOREST_END, side * i * capWidth / capSteps, i);
    }
  }
  for (const camp of map.camps) {
    for (const offset of [-24, 24]) {
      const point = laneToWorld(camp.along + offset * camp.side, camp.across - camp.side * (camp.halfAcross + 39));
      trees.push(createTree(`${camp.id}-tree-${offset}`, point, 18, camp.faction,
        camp.side < 0 ? 'grove' : 'ashTree'));
    }
  }
  return trees;
}

export function findTreeAt(trees, x, y, tolerance = 14) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
  let nearest;
  let best = Infinity;
  for (const tree of trees) {
    if (!tree.alive || tree.isBoundary) continue;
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
  if (!tree?.alive || tree.isBoundary) return false;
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
  const margin = unit.radius;
  const candidates = nearbyTrees(trees, Math.min(unit.x, x) - margin, Math.min(unit.y, y) - margin,
    Math.max(unit.x, x) + margin, Math.max(unit.y, y) + margin);
  for (const tree of candidates) {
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

export function treeDetour(unit, waypoint, trees) {
  const { x, y, radius } = unit;
  const heading = Math.atan2(waypoint.y - y, waypoint.x - x);
  const distance = Math.min(42, Math.hypot(waypoint.x - x, waypoint.y - y));
  const hit = firstTreeHit(unit, x + Math.cos(heading) * distance, y + Math.sin(heading) * distance, trees);
  if (!hit) return null;
  const { tree } = hit;
  const bearing = Math.atan2(y - tree.y, x - tree.x);
  const clearance = radius + tree.radius + 22;
  let best, cost = Infinity;
  for (const turn of [-1.12, 1.12, -.65, .65]) {
    const candidateX = tree.x + Math.cos(bearing + turn) * clearance;
    const candidateY = tree.y + Math.sin(bearing + turn) * clearance;
    if (!isGroundPointWalkable(candidateX, candidateY, radius)
      || firstTreeHit(unit, candidateX, candidateY, trees)) continue;
    const edge = resolveCliffCollision(x, y, candidateX, candidateY, radius, false);
    if (Math.hypot(edge.x - candidateX, edge.y - candidateY) > 1e-7) continue;
    const length = Math.hypot(candidateX - x, candidateY - y) * .5
      + Math.hypot(candidateX - waypoint.x, candidateY - waypoint.y);
    if (length >= cost) continue;
    best = { x: candidateX, y: candidateY };
    cost = length;
  }
  // Two touching collision circles can block both of the usual tangent points.
  for (const distance of [32, 16, 8]) {
    if (best) break;
    for (let step = 1; step <= 12; step++) {
      const direction = heading + step * Math.PI / 6;
      const candidate = { x: x + Math.cos(direction) * distance, y: y + Math.sin(direction) * distance };
      if (!isGroundPointWalkable(candidate.x, candidate.y, radius)
        || firstTreeHit(unit, candidate.x, candidate.y, trees)) continue;
      const edge = resolveCliffCollision(x, y, candidate.x, candidate.y, radius, false);
      if (Math.hypot(edge.x - candidate.x, edge.y - candidate.y) > 1e-7) continue;
      const length = Math.hypot(candidate.x - waypoint.x, candidate.y - waypoint.y);
      if (length >= cost) continue;
      best = candidate;
      cost = length;
    }
  }
  return best;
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
