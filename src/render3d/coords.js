import { WORLD } from '../engine/config.js';
import { worldToLane, getStairAt, getElevation, map } from '../engine/map.js';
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

const baseRamp = map.baseRamps[0];
const baseRampDepth = Math.abs(baseRamp.highAlong - baseRamp.riverAlong);
export const terrainDecalHeight = `
  float decalHeight(vec2 point) {
    vec2 delta = point - vec2(${WORLD.width / 2}., ${WORLD.height / 2}.);
    float bank = abs(delta.x - delta.y) * .70710678 - ${map.riverHalfWidth}.;
    float across = abs(delta.x + delta.y) * .70710678;
    float tread = ceil(bank * ${STAIR_STEPS}. / ${map.rampDepth}. - .00001) / ${STAIR_STEPS}.;
    float base = abs(delta.x - delta.y) * .70710678 - ${map.baseApproach}.;
    float upper = across <= ${baseRamp.halfWidth}.
      ? clamp(ceil(base * ${STAIR_STEPS}. / ${baseRampDepth}. - .00001) / ${STAIR_STEPS}., 0., 1.) : step(0., base);
    return ${elevationToWorldY(1)}. * (upper
      + ((across <= ${map.radiantStairs.halfWidth}. || abs(across - ${map.sideRamps[1].across}.) <= ${map.sideRamps[1].halfWidth}.) ? clamp(tread, 0., 1.) : step(0., bank)));
  }
`;

export const engineToWorld = (x, y, elevation) => ({
  x,
  y: elevation === undefined ? terrainHeight(x, y) : elevationToWorldY(elevation),
  z: y,
});
export const worldToEngine = ({ x, z }) => ({ x, y: z });
const CAMERA_EDGE_MARGIN = 540;
export const clampCamera = (x, y) => ({
  x: Math.max(CAMERA_EDGE_MARGIN, Math.min(WORLD.width - CAMERA_EDGE_MARGIN, x)),
  y: Math.max(CAMERA_EDGE_MARGIN, Math.min(WORLD.height - CAMERA_EDGE_MARGIN, y)),
});
