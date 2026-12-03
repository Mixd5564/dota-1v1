import { BLINK_OVERSHOOT_RANGE, BLINK_RANGE, WORLD } from './config.js';
import { nearbyTrees } from './treeSpatial.js';

const centerX = WORLD.width / 2;
const centerY = WORLD.height / 2;
const diagonal = Math.SQRT1_2;
const riverHalfWidth = 132;
const rampDepth = 68;
const cliffSpan = Math.hypot(WORLD.width, WORLD.height);
const EPSILON = 1e-7;

// Along increases toward Dire. Across increases toward the southeast.
export function laneToWorld(along, across = 0) {
  return {
    x: centerX + (along + across) * diagonal,
    y: centerY + (across - along) * diagonal,
  };
}

export function worldToLane(x, y) {
  return { along: (x - centerX - (y - centerY)) * diagonal, across: (x - centerX + y - centerY) * diagonal };
}

function createStairs(side) {
  return {
    riverAlong: side * riverHalfWidth,
    highAlong: side * (riverHalfWidth + rampDepth),
    halfWidth: 96,
  };
}

export const radiantStairs = createStairs(-1);
export const direStairs = createStairs(1);
export const FOREST_FLANK = 545;
export const FOREST_END = 3285;
const baseApproach = 2180;
const baseHighGround = 2280;
const ancientDistance = 2790;
const baseRamps = [-1, 1].map((side) => ({
  riverAlong: side * baseApproach, highAlong: side * baseHighGround, halfWidth: 134, lower: 1,
}));
const stairs = [radiantStairs, direStairs, ...baseRamps];

// The same wall segments define collision and the visual cliff edges.
export const cliffWalls = stairs.flatMap(({ riverAlong, highAlong, halfWidth }) => [
  { from: riverAlong, to: riverAlong, left: -cliffSpan, right: -halfWidth },
  { from: riverAlong, to: riverAlong, left: halfWidth, right: cliffSpan },
  { from: riverAlong, to: highAlong, left: -halfWidth, right: -halfWidth },
  { from: riverAlong, to: highAlong, left: halfWidth, right: halfWidth },
]);

const positions = [
  ['T1', 660, 0, 'tower'], ['T2', 1510, 0, 'tower'], ['T3', baseHighGround + 80, 0, 'tower'],
  ['MeleeBarracks', 2520, -117, 'building'], ['RangedBarracks', 2520, 117, 'building'],
  ['T4Left', 2660, -91, 'tower'], ['T4Right', 2660, 91, 'tower'],
  ['Ancient', ancientDistance, 0, 'building'], ['Fountain', ancientDistance + 320, 0, 'fountain'],
];
const structures = positions.flatMap(([kind, along, across, type]) =>
  ['radiant', 'dire'].map((faction, index) => {
    const side = index ? 1 : -1;
    return { id: faction + kind, kind, type, faction, ...laneToWorld(side * along, side * across) };
  }));

const camps = [-1, 1].map((side) => {
  const along = side * 770;
  const across = side * 375;
  return {
    id: side < 0 ? 'radiantSmall' : 'direSmall', side,
    faction: side < 0 ? 'radiant' : 'dire', along, across,
    halfAlong: 130, halfAcross: 105, ...laneToWorld(along, across),
  };
});

export const map = {
  laneHalfWidth: 100,
  riverHalfWidth,
  rampDepth,
  radiantStairs,
  direStairs,
  baseRamps,
  baseApproach,
  cliffWalls,
  fountainRadius: 105,
  runeSpots: [laneToWorld(0, -360), laneToWorld(0, 360)],
  structures,
  camps,
  bases: structures.filter(({ type }) => type === 'fountain').map(({ faction, x, y }) => ({ faction, x, y })),
  towers: structures.filter(({ type }) => type === 'tower'),
  creepSpawnDistance: baseHighGround + 150,
  creepDestinationDistance: ancientDistance,
};

export function getZone(x, y) {
  const { along } = worldToLane(x, y);
  if (along < -riverHalfWidth - EPSILON) return 'radiant_hg';
  if (along > riverHalfWidth + EPSILON) return 'dire_hg';
  return 'river';
}

export function getElevation(x, y) {
  const { along, across } = worldToLane(x, y);
  const distance = Math.abs(along);
  if (distance <= riverHalfWidth + EPSILON) return 0;
  if (distance > baseApproach + EPSILON
    && (distance >= baseHighGround - EPSILON || Math.abs(across) > baseRamps[0].halfWidth)) return 2;
  return 1;
}

export function getStairAt(x, y) {
  const { along, across } = worldToLane(x, y);
  return stairs.find(({ riverAlong, highAlong, halfWidth }) => Math.abs(across) <= halfWidth + EPSILON
    && along >= Math.min(riverAlong, highAlong) - EPSILON
    && along <= Math.max(riverAlong, highAlong) + EPSILON);
}

export const isInStairsCorridor = (x, y) => Boolean(getStairAt(x, y));
const boundsByRadius = new Map();
function collisionBounds(radius) {
  if (boundsByRadius.has(radius)) return boundsByRadius.get(radius);
  const padding = Math.max(radius, EPSILON * 10);
  const bounds = cliffWalls.map(({ from, to, left, right }) => ({
    minAlong: Math.min(from, to) - padding, maxAlong: Math.max(from, to) + padding,
    minAcross: left - padding, maxAcross: right + padding,
  }));
  boundsByRadius.set(radius, bounds);
  return bounds;
}

function isInside(point, box) {
  return point.along > box.minAlong + EPSILON && point.along < box.maxAlong - EPSILON
    && point.across > box.minAcross + EPSILON && point.across < box.maxAcross - EPSILON;
}

const wardCollisionBounds = collisionBounds(10);

export function isInsideForestBoundary({ along, across }, radius = 0) {
  return Math.abs(across) <= FOREST_FLANK - radius && Math.abs(along) <= FOREST_END - radius;
}

export function isGroundPointWalkable(x, y, radius = 10) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < radius || y < radius
    || x > WORLD.width - radius || y > WORLD.height - radius) return false;
  const point = worldToLane(x, y);
  const bounds = radius === 10 ? wardCollisionBounds : collisionBounds(radius);
  return !bounds.some((box) => isInside(point, box));
}

export const isWardPointWalkable = isGroundPointWalkable;

// A click may land on a wall. Snap it to the closest unblocked edge or corner.
function closestOpenPoint(point, bounds, radius) {
  if (!bounds.some((box) => isInside(point, box))) return point;
  const alongValues = [point.along, ...bounds.flatMap((box) => [box.minAlong, box.maxAlong])];
  const acrossValues = [point.across, ...bounds.flatMap((box) => [box.minAcross, box.maxAcross])];
  const xLimit = (centerX - radius) / diagonal;
  const yLimit = (centerY - radius) / diagonal;
  const insideWorld = ({ along, across }) => Math.abs(along + across) <= xLimit + EPSILON
    && Math.abs(across - along) <= yLimit + EPSILON;
  const bounded = insideWorld(point);
  if (bounded) {
    // Include intersections between the walls and the square map boundary.
    const alongEdges = acrossValues.flatMap((value) => [
      -xLimit - value, xLimit - value, value - yLimit, value + yLimit,
    ]);
    const acrossEdges = alongValues.flatMap((value) => [
      -xLimit - value, xLimit - value, value - yLimit, value + yLimit,
    ]);
    alongValues.push(...alongEdges);
    acrossValues.push(...acrossEdges);
  }
  let closest;
  let best = Infinity;
  for (const along of alongValues) {
    for (const across of acrossValues) {
      const distance = (point.along - along) ** 2 + (point.across - across) ** 2;
      const candidate = { along, across };
      if (distance >= best || (bounded && !insideWorld(candidate))
        || bounds.some((box) => isInside(candidate, box))) continue;
      closest = candidate;
      best = distance;
    }
  }
  return closest;
}

export function getBlinkDestination(hero, x, y, trees) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const dx = x - hero.x;
  const dy = y - hero.y;
  const distance = Math.hypot(dx, dy);
  const travel = distance > BLINK_RANGE + EPSILON ? BLINK_OVERSHOOT_RANGE : distance;
  const bounds = collisionBounds(hero.radius);
  const clamp = (position, extent) => Math.max(hero.radius, Math.min(extent - hero.radius, position));
  const treeFree = ({ x, y }) => {
    const reach = hero.radius;
    for (const tree of nearbyTrees(trees, x - reach, y - reach, x + reach, y + reach)) {
      if (tree.alive && Math.hypot(tree.x - x, tree.y - y) < tree.radius + reach) return false;
    }
    return true;
  };
  // A landing inside a cliff snaps to an edge. If that would exceed the range,
  // back off along the jump direction until there is room for the hero.
  for (let step = travel; step >= 0; step -= hero.radius) {
    const scale = distance ? step / distance : 0;
    const candidate = { x: clamp(hero.x + dx * scale, WORLD.width), y: clamp(hero.y + dy * scale, WORLD.height) };
    const requested = worldToLane(candidate.x, candidate.y);
    const open = closestOpenPoint(requested, bounds, hero.radius);
    if (!open || !isInsideForestBoundary(open, hero.radius + 25)) continue;
    const point = open === requested ? candidate : laneToWorld(open.along, open.across);
    if (Math.hypot(point.x - hero.x, point.y - hero.y) > travel + EPSILON) continue;
    if (treeFree(point)) return point;
  }
  return treeFree(hero) ? { x: hero.x, y: hero.y } : null;
}

function axisTimes(start, delta, min, max) {
  if (Math.abs(delta) <= EPSILON) {
    return start > min + EPSILON && start < max - EPSILON ? [-Infinity, Infinity] : [Infinity, -Infinity];
  }
  const near = (min - start) / delta;
  const far = (max - start) / delta;
  return delta > 0 ? [near, far] : [far, near];
}

function firstCollision(start, delta, bounds) {
  let hit;
  for (const box of bounds) {
    const [alongEntry, alongExit] = axisTimes(start.along, delta.along, box.minAlong, box.maxAlong);
    const [acrossEntry, acrossExit] = axisTimes(start.across, delta.across, box.minAcross, box.maxAcross);
    const entry = Math.max(alongEntry, acrossEntry);
    const exit = Math.min(alongExit, acrossExit);
    if (entry < -EPSILON || entry > 1 + EPSILON || exit <= Math.max(0, entry) || entry >= (hit?.time ?? Infinity)) continue;
    hit = { time: Math.max(0, Math.min(entry, 1)), axis: alongEntry >= acrossEntry ? 'along' : 'across' };
  }
  return hit;
}

export function resolveCliffCollision(prevX, prevY, nextX, nextY, radius = 0, slide = true) {
  if (prevX === nextX && prevY === nextY) return { x: prevX, y: prevY };
  const bounds = collisionBounds(radius);
  const previous = worldToLane(prevX, prevY);
  const next = worldToLane(nextX, nextY);
  const start = closestOpenPoint(previous, bounds, radius);
  const delta = { along: next.along - start.along, across: next.across - start.across };
  let hit = firstCollision(start, delta, bounds);
  if (!hit) return { x: nextX, y: nextY };

  // After contact, spend the remaining motion on the tangent to the wall.
  const contact = { along: start.along + delta.along * hit.time, across: start.across + delta.across * hit.time };
  if (!slide) return laneToWorld(contact.along, contact.across);
  delta.along *= 1 - hit.time;
  delta.across *= 1 - hit.time;
  delta[hit.axis] = 0;
  hit = firstCollision(contact, delta, bounds);
  const time = hit?.time ?? 1;
  return laneToWorld(contact.along + delta.along * time, contact.across + delta.across * time);
}

function clearSegment(start, end, bounds) {
  const delta = { along: end.along - start.along, across: end.across - start.across };
  const hit = firstCollision(start, delta, bounds);
  return !hit || hit.time >= 1;
}

export function buildPath(startX, startY, endX, endY, radius = 0) {
  const bounds = collisionBounds(radius);
  const start = closestOpenPoint(worldToLane(startX, startY), bounds, radius);
  const requested = worldToLane(endX, endY);
  const end = closestOpenPoint(requested, bounds, radius);
  const target = end === requested ? { x: endX, y: endY } : laneToWorld(end.along, end.across);
  if (clearSegment(start, end, bounds)) return [target];

  const clearance = radius + 2;
  const nodes = [start, end, ...stairs.flatMap(({ riverAlong, highAlong, halfWidth }) => {
    const side = Math.sign(highAlong);
    const top = highAlong + side * clearance;
    const edge = halfWidth + clearance;
    return [
      { along: riverAlong - side * clearance, across: 0 },
      { along: top, across: 0 },
      { along: top, across: -edge },
      { along: top, across: edge },
    ];
  })];

  // Find the shortest connected route through the stair approaches and rail corners.
  const distance = nodes.map(() => Infinity);
  const parent = nodes.map(() => -1);
  const open = new Set(nodes.keys());
  distance[0] = 0;
  while (open.size) {
    let current = -1;
    for (const i of open) if (current === -1 || distance[i] < distance[current]) current = i;
    if (distance[current] === Infinity) return [];
    if (current === 1) break;
    open.delete(current);
    const from = nodes[current];
    for (const i of open) {
      const to = nodes[i];
      const length = distance[current] + Math.hypot(to.along - from.along, to.across - from.across);
      if (length >= distance[i] || !clearSegment(from, to, bounds)) continue;
      distance[i] = length;
      parent[i] = current;
    }
  }

  const path = [target];
  for (let i = parent[1]; i > 0; i = parent[i]) {
    path.unshift(laneToWorld(nodes[i].along, nodes[i].across));
  }
  return path;
}
