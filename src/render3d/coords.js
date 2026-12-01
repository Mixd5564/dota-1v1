import { WORLD } from '../engine/config.js';
import { map, worldToLane, isInStairsCorridor, getElevation } from '../engine/map.js';
export const DEFAULT_ZOOM_DISTANCE = 660;
export const MAX_ZOOM_DISTANCE = DEFAULT_ZOOM_DISTANCE;
export const MIN_ZOOM_DISTANCE = DEFAULT_ZOOM_DISTANCE * 0.5;
export const clampZoomDistance = (distance) =>
  Math.min(MAX_ZOOM_DISTANCE, Math.max(MIN_ZOOM_DISTANCE, distance));

export const elevationToWorldY = (elevation) => elevation * 42;
export const STAIR_STEPS = 8;
export function terrainHeight(x, y) {
  if (!isInStairsCorridor(x, y)) return elevationToWorldY(getElevation(x, y));
  const progress = (Math.abs(worldToLane(x, y).along) - map.riverHalfWidth) / map.rampDepth;
  const step = Math.ceil(progress * STAIR_STEPS - 1e-8);
  return elevationToWorldY(Math.max(0, Math.min(1, step / STAIR_STEPS)));
}
export const engineToWorld = (x, y, elevation) => ({
  x,
  y: elevation === undefined ? terrainHeight(x, y) : 42 * elevation,
  z: y,
});
export const worldToEngine = ({ x, z }) => ({ x, y: z });
export const clampCamera = (x, y) => ({
  x: Math.max(0, Math.min(WORLD.width, x)),
  y: Math.max(0, Math.min(WORLD.height, y)),
});
