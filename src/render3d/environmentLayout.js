import { WORLD } from '../engine/config.js';
import { laneToWorld, map, worldToLane } from '../engine/map.js';

const PRIMARY = {
  radiant: [['mossRock', 30, 38], ['mossRock', 34, 64], ['brush', 33, 37]],
  dire: [['basalt', 36, 57], ['basalt', 31, 70], ['basalt', 24, 42]],
};
const SECONDARY = {
  radiant: [['brush', 21, 20], ['mossRock', 12, 12], ['tuft', 9, 15]],
  dire: [['fissure', 24, 1], ['basalt', 13, 15], ['brush', 15, 16]],
};
const LANDMARKS = [
  ...map.runeSpots.map((point) => [point, 90]),
  ...map.towers.map((point) => [point, 190]),
  ...map.structures.filter(({ type }) => type === 'building').map((point) => [point, 125]),
  ...map.bases.map((point) => [point, map.fountainRadius + 50]),
];

function canPlace({ x, y, radius, height }) {
  const { along, across } = worldToLane(x, y);
  // Allow for the camera looking past the silhouette toward the lane.
  const corridor = Math.max(map.laneHalfWidth, map.radiantStairs.halfWidth) + 24 + height * .8;
  return Math.abs(across) >= corridor + radius
    && Math.abs(along) >= map.riverHalfWidth + radius + 4
    && x >= radius && y >= radius && x <= WORLD.width - radius && y <= WORLD.height - radius
    && LANDMARKS.every(([point, clearance]) => Math.hypot(point.x - x, point.y - y) >= clearance + radius);
}

export function createEnvironmentLayout(seed = 2200) {
  let state = seed >>> 0;
  const random = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const layout = { primary: [], secondary: [] };
  function place(tier, team, along, across, [kind, width, tall], scale = 1) {
    const entry = {
      ...laneToWorld(along, across), kind, team,
      radius: width * scale, height: tall * scale, angle: random() * Math.PI * 2,
    };
    if (canPlace(entry)) layout[tier].push(entry);
  }
  for (const side of [-1, 1]) {
    const team = side < 0 ? 'radiant' : 'dire';
    for (const flank of [-1, 1]) {
      for (let depth = 240; depth < 1390; depth += 118) {
        for (let border = 285; border < 1440; border += 135) {
          const primary = PRIMARY[team][Math.floor(random() * PRIMARY[team].length)];
          const secondary = SECONDARY[team][Math.floor(random() * SECONDARY[team].length)];
          place('primary', team, side * (depth + random() * 76), flank * (border + random() * 82),
            primary, .7 + random() * .45);
          place('secondary', team, side * (depth + 33 + random() * 58), flank * (border - 75 + random() * 36),
            secondary, .65 + random() * .65);
        }
      }
      for (const depth of [184, 242, 515, 686, 1080, 1195]) {
        const across = depth < 300 ? 164 : 184;
        place('secondary', team, side * depth, flank * across,
          team === 'radiant' ? ['lantern', 11, 29] : ['brazier', 12, 27]);
      }
      for (const depth of [1345, 1475, 1715, map.baseApproach - 90, map.baseApproach + 115,
        map.creepSpawnDistance + 180, map.creepDestinationDistance]) {
        place('secondary', team, side * depth, flank * 262,
          team === 'radiant' ? ['lantern', 12, 31] : ['brazier', 14, 33]);
      }
      for (let depth = 295; depth < 1200; depth += 106) {
        const accent = SECONDARY[team][Math.floor(random() * SECONDARY[team].length)];
        place('secondary', team, side * depth, flank * (164 + random() * 38), accent);
      }
    }
  }
  return layout;
}
