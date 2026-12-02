import { WORLD } from './config.js';
import { buildPath, resolveCliffCollision } from './map.js';
import { getMoveSpeed, toWorldSpeed } from './modifiers.js';
import { resolveTreeCollision, treeDetour } from './trees.js';

export function distanceBetween(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

// Return the time left in this step after facing the target.
export function turnToward(hero, x, y, dt) {
  if (x === hero.x && y === hero.y) return dt;
  const heading = Math.atan2(y - hero.y, x - hero.x);
  const delta = heading - hero.angle;
  const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
  const turnRate = hero.turnRate * (hero.modifiers?.phase ? 2 : 1);
  const turnTime = Math.abs(turn) / turnRate;
  if (turnTime > dt) {
    hero.angle += Math.sign(turn) * turnRate * dt;
    return 0;
  }
  hero.angle = heading;
  return dt - turnTime;
}

export function moveUnit(unit, x, y, slide = true, trees) {
  const { radius } = unit;
  const nextX = Math.max(radius, Math.min(WORLD.width - radius, x));
  const nextY = Math.max(radius, Math.min(WORLD.height - radius, y));
  let position = resolveCliffCollision(unit.x, unit.y, nextX, nextY, radius, slide);
  if (trees?.length) {
    const contact = resolveTreeCollision(unit, position.x, position.y, trees, slide);
    if (contact.x !== position.x || contact.y !== position.y) {
      position = resolveCliffCollision(unit.x, unit.y, contact.x, contact.y, radius, false);
    }
  }
  const boundedX = Math.max(radius, Math.min(WORLD.width - radius, position.x));
  const boundedY = Math.max(radius, Math.min(WORLD.height - radius, position.y));
  if (Math.hypot(position.x - boundedX, position.y - boundedY) > 1e-7) return false;
  unit.x = boundedX;
  unit.y = boundedY;
  return Math.hypot(unit.x - x, unit.y - y) <= 1e-7;
}

export function resolveAlliedHeroCollision(creep, hero, previousX, previousY, trees) {
  if (hero.modifiers?.cyclone || hero.modifiers?.phase) return false;
  const minimum = creep.radius + hero.radius;
  const distance = distanceBetween(creep, hero);
  if (distance >= minimum - 1e-7) {
    if (distance > minimum + creep.radius) creep.heroBlockSide = 0;
    return false;
  }
  const startX = creep.x;
  const startY = creep.y;
  const travel = Math.hypot(startX - previousX, startY - previousY);
  const angle = Math.atan2(previousY - hero.y, previousX - hero.x);
  const heading = creep.angle;
  const cross = Math.sin(angle - heading);
  const side = creep.heroBlockSide || (Math.abs(cross) > 1e-7 ? -Math.sign(cross) : 1);
  const slide = travel * 0.45 / minimum;
  creep.x = previousX;
  creep.y = previousY;
  for (const direction of [side, -side, 0]) {
    const candidate = angle + slide * direction;
    const reached = moveUnit(creep, hero.x + Math.cos(candidate) * minimum, hero.y + Math.sin(candidate) * minimum, false, trees);
    if (reached) {
      if (direction && slide > 0) creep.heroBlockSide = direction;
      return true;
    }
    creep.x = previousX;
    creep.y = previousY;
  }
  // A hero can push a creep into the edge of the ramp. Find the nearest open side of that contact.
  for (let step = 1; step <= 12; step++) {
    for (const direction of [side, -side]) {
      const candidate = angle + direction * step * Math.PI / 12;
      moveUnit(creep, hero.x + Math.cos(candidate) * minimum, hero.y + Math.sin(candidate) * minimum, false, trees);
      if (distanceBetween(creep, hero) >= minimum - 1e-7) return true;
      creep.x = previousX;
      creep.y = previousY;
    }
  }
  return true;
}

function moveToward(unit, x, y, dt, stoppingDistance, slide = true, trees) {
  const dx = x - unit.x;
  const dy = y - unit.y;
  const distance = Math.hypot(dx, dy);
  if (distance <= stoppingDistance) return true;

  const step = Math.min(distance - stoppingDistance, toWorldSpeed(getMoveSpeed(unit)) * turnToward(unit, x, y, dt));
  if (step === 0) return true;
  if (step === distance) {
    return moveUnit(unit, x, y, slide, trees);
  }
  return moveUnit(unit, unit.x + dx / distance * step, unit.y + dy / distance * step, slide, trees);
}

export function advanceDirectionalMove(hero, dt, trees) {
  if (hero.joystick) {
    const { dx, dy, strength } = hero.joystick;
    const distance = 240;
    moveToward(hero, hero.x + dx * distance, hero.y + dy * distance, dt * strength, 0, true, trees);
    return;
  }
  const { targetX, targetY } = hero;
  if (!moveToward(hero, targetX, targetY, dt, 0, false, trees)
    || Math.hypot(hero.x - targetX, hero.y - targetY) <= 1e-7) {
    hero.directionalMove = false;
    hero.targetX = hero.x;
    hero.targetY = hero.y;
  }
}

export function clearPath(unit) {
  unit.waypoints.length = 0;
  unit.pathDestination = null;
}

export function setPath(unit, x, y, stoppingDistance = 0) {
  unit.pathDestination = { x, y, stoppingDistance };
  unit.waypoints = buildPath(unit.x, unit.y, x, y, unit.radius);
}

export function followPath(unit, x, y, dt, stoppingDistance = 0, repathDistance = 0, trees) {
  const destination = unit.pathDestination;
  if (!destination || destination.stoppingDistance !== stoppingDistance) {
    setPath(unit, x, y, stoppingDistance);
  } else if (destination.x !== x || destination.y !== y) {
    const lastWaypoint = unit.waypoints.at(-1);
    if (!repathDistance || !lastWaypoint || distanceBetween(unit, lastWaypoint) <= stoppingDistance
      || Math.hypot(x - destination.x, y - destination.y) >= repathDistance) {
      setPath(unit, x, y, stoppingDistance);
    }
  }

  const waypoint = unit.waypoints[0];
  if (!waypoint) return;
  const stop = unit.waypoints.length === 1 ? stoppingDistance : 0;
  const unobstructed = moveToward(unit, waypoint.x, waypoint.y, dt, stop, true, trees);
  if (distanceBetween(unit, waypoint) <= 1e-7) {
    unit.waypoints.shift();
  } else if (!unobstructed) {
    const detour = trees?.length && treeDetour(unit, waypoint, trees);
    if (detour) unit.waypoints.unshift(detour);
    else setPath(unit, x, y, stoppingDistance);
  }
}
