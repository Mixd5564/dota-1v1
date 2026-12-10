import { WORLD } from '../engine/config.js';
import { laneToWorld, map, worldToLane } from '../engine/map.js';

const FOREST_CANOPIES = {
  radiant: ['pine', 'emeraldFir', 'oldOak'], dire: ['ashTree', 'cinderFir', 'twistedAsh'],
};

export function forestCanopy({ x, y, biome, isBoundary }) {
  // A separate visual hash keeps all tree IDs, trunks and collision radii tied to the simulation.
  const hash = Math.imul(Math.round(x * 13), 73856093) ^ Math.imul(Math.round(y * 13), 19349663);
  const fraction = (hash >>> 0) / 4294967296;
  return FOREST_CANOPIES[biome][fraction < (isBoundary ? .60 : .48) ? 0 : fraction < .78 ? 1 : 2];
}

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
    const nearCamp = map.camps.some((camp) => (
      Math.abs(camp.along - along) < camp.halfAlong + entry.radius + 12
      && Math.abs(camp.across - across) < camp.halfAcross + entry.radius + 12
    ) || (
      Math.abs(camp.along + camp.side * 151 - along) < 33 + entry.radius
      && across * camp.side > 90 && across * camp.side < 480
    ));
    if (!nearCamp && canPlace(entry)) layout[tier].push(entry);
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
        place(depth < 300 ? 'primary' : 'secondary', team, side * depth, flank * across,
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

export function createSceneryLayout() {
  const scenery = [];
  function set(team, kind, along, across, radius, height, detail, elevation) {
    scenery.push({ team, kind, ...laneToWorld(along, across), radius, height, detail, elevation,
      angle: (Math.abs(along * .059 + across * .077) % 1) * Math.PI * 2 });
  }
  for (const camp of map.camps) {
    const { faction: team, side, along, across } = camp;
    const dark = side > 0;
    // Keep silhouettes on the outer edge, away from the camp's pull and approach corridors.
    set(team, dark ? 'ritual' : 'campfire', along - side * 72, across + side * 72, 25, 16, 'medium');
    for (const [offset, scale] of [[-117, 18], [-72, 11], [-28, 14], [21, 12], [71, 13]]) {
      set(team, dark ? 'bone' : 'mossRock', along + side * offset, across + side * 96, scale, scale * .73, 'high');
    }
    set(team, dark ? 'crypt' : 'forestFloor', along + side * (camp.halfAlong + 24),
      across + side * 48, 34, dark ? 22 : 14, 'medium');
    set(team, dark ? 'crypt' : 'forestFloor', along + side * 19, across + side * (camp.halfAcross + 22), 25, 16, 'high');
    if (camp.tier === 'medium') continue;
    for (const flank of [-1, 1]) {
      for (const depth of [536, 915, 1340, 1870, 2310, 2550, 2770, 3005]) {
        const bannerAcross = depth >= 2770 ? 190 : 231;
        const point = { ...laneToWorld(side * depth, flank * bannerAcross), height: 45, radius: 14 };
        if (canPlace(point)) set(team, 'banner', side * depth, flank * bannerAcross, 15, 50, 'medium');
      }
      for (let depth = 291; depth < 2950; depth += 137) {
        const border = 288 + 57 * (1 + Math.cos(depth * .67)) + (depth > 2240 ? 0 : 44);
        const point = { ...laneToWorld(side * depth, flank * border), height: 40, radius: 23 };
        if (!canPlace(point) || Math.hypot(point.x - camp.x, point.y - camp.y) < 167) continue;
        set(team, dark ? 'obsidian' : 'ruin', side * depth, flank * border, 19, 29 + depth % 27, 'medium');
        set(team, dark ? 'runeSlab' : 'fern', side * (depth + 22), flank * (border + 35), 16, dark ? 5 : 20, 'high');
        set(team, dark ? 'roots' : 'flowers', side * (depth - 32), flank * (border - 23), 21, dark ? 5 : 9, 'high');
        set(team, 'motes', side * (depth + 12), flank * border, 35, 40, 'high');
      }
      for (let span = 116; span < 1480; span += 64) {
        if (Math.abs(span - 960) < 75 || Math.abs(span - 730) < 95) continue;
        const height = 7 + span % 9;
        set(team, 'shore', side * (map.riverHalfWidth - 5 - span % 7), flank * span, 12 + span % 8, height, 'medium', -2);
        if (span % 3) set(team, dark ? 'slagPool' : 'shoreLife', side * (map.riverHalfWidth - 16), flank * (span + 16), 17, 15, 'high', -1);
        set(team, dark ? 'roots' : 'shore', side * (map.riverHalfWidth + 12), flank * (span + 16), 13, height, 'high');
      }
    }
  }
  for (const { riverAlong, highAlong, across, halfWidth } of map.sideRamps) {
    const side = Math.sign(riverAlong), team = side < 0 ? 'radiant' : 'dire';
    for (const flank of [-1, 1]) {
      set(team, side < 0 ? 'lantern' : 'brazier', highAlong + side * 23,
        across + flank * (halfWidth + 26), 12, 31, 'low');
      set(team, 'watchstone', highAlong + side * 43, across + flank * (halfWidth + 66), 15, 38, 'medium');
    }
  }
  for (const spot of map.wardSpots) {
    const team = spot.side < 0 ? 'radiant' : 'dire';
    const { along, across } = worldToLane(spot.x, spot.y);
    set(team, 'watchstone', along + spot.side * 27, across + Math.sign(across) * 25, 14, 33, 'medium');
  }
  for (const [index, rune] of map.runeSpots.entries()) {
    scenery.push({ ...rune, team: index ? 'dire' : 'radiant', kind: 'runePlinth',
      radius: 28, height: 12, detail: 'medium', angle: index * Math.PI });
  }
  return scenery;
}
