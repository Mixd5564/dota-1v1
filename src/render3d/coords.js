import { WORLD } from '../engine/config.js';
import { worldToLane, getStairAt, getElevation } from '../engine/map.js';
export const DEFAULT_ZOOM_DISTANCE = 840;
export const MAX_ZOOM_DISTANCE = DEFAULT_ZOOM_DISTANCE;
export const MIN_ZOOM_DISTANCE = 330;
export const clampZoomDistance = (distance) =>
  Math.min(MAX_ZOOM_DISTANCE, Math.max(MIN_ZOOM_DISTANCE, distance));

export const elevationToWorldY = (elevation) => elevation * 42;
export const STAIR_STEPS = 8;
export function terrainHeight(x, y) {
  const ramp = getStairAt(x, y);
  if (!ramp) return elevationToWorldY(getElevation(x, y));
  const progress = (worldToLane(x, y).along - ramp.riverAlong) / (ramp.highAlong - ramp.riverAlong);
  const step = Math.ceil(progress * STAIR_STEPS - 1e-8);
  return elevationToWorldY((ramp.lower ?? 0) + Math.max(0, Math.min(1, step / STAIR_STEPS)));
}
export const engineToWorld = (x, y, elevation) => ({
  x,
  y: elevation === undefined ? terrainHeight(x, y) : elevationToWorldY(elevation),
  z: y,
});
export const worldToEngine = ({ x, z }) => ({ x, y: z });
export const clampCamera = (x, y) => ({
  x: Math.max(0, Math.min(WORLD.width, x)),
  y: Math.max(0, Math.min(WORLD.height, y)),
});
