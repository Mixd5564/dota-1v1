import { WORLD } from '../engine/config.js';
import { getTpTargets } from '../engine/tp.js';
import { laneToWorld } from '../engine/map.js';
import { observeNeutralCamps } from '../engine/neutrals.js';
import { isEntityVisible, isPointVisible } from '../engine/vision.js';
import { isStructure, STRUCTURE_LABELS } from '../engine/structures.js';
import { getWardVisionRadius, SENTRY_TRUE_SIGHT } from '../engine/wards.js';

const SIZE = 196;
const EXTENT = Math.hypot(WORLD.width, WORLD.height);
const COLORS = { radiant: '#89e49a', dire: '#ee7b81' };

export function minimapToWorld(clientX, clientY, { left, top, width, height }) {
  const ratio = (value, start, span) => span > 0 ? Math.min(1, Math.max(0, (value - start) / span)) : 0;
  return { x: ratio(clientX, left, width) * WORLD.width, y: ratio(clientY, top, height) * WORLD.height };
}

function dot(context, x, y, radius, fill, outline) {
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fillStyle = fill;
  context.fill();
  if (outline) {
    context.strokeStyle = outline;
    context.lineWidth = 12;
    context.stroke();
  }
}

function drawTerrain(context, map) {
  const band = (from, to, halfWidth, color, across = 0) => {
    const start = laneToWorld(Math.min(from, to), across - halfWidth);
    context.save();
    context.translate(start.x, start.y);
    context.rotate(-Math.PI / 4);
    context.fillStyle = color;
    context.fillRect(0, 0, Math.abs(to - from), halfWidth * 2);
    context.restore();
  };
  band(-EXTENT, 0, EXTENT, '#48543a');
  band(0, EXTENT, EXTENT, '#39404e');
  band(-EXTENT, 0, map.laneHalfWidth, '#9b8565');
  band(0, EXTENT, map.laneHalfWidth, '#737785');
  band(-map.riverHalfWidth, map.riverHalfWidth, EXTENT, '#3a7384');
  for (const { riverAlong, highAlong, halfWidth, across } of [map.radiantStairs, map.direStairs, ...map.sideRamps]) {
    band(riverAlong, highAlong, halfWidth, '#c1ac7e', across);
    const edge = (highAlong + riverAlong) / 2;
    band(edge - 8, edge + 8, halfWidth, '#4c504a', across);
  }
  for (const { riverAlong, highAlong, halfWidth } of map.baseRamps) {
    const side = Math.sign(highAlong);
    band(highAlong, side * EXTENT, 210, side < 0 ? '#637551' : '#4e435b');
    band(riverAlong, highAlong, halfWidth, '#aba184');
  }
}

function drawStructure(context, unit, color) {
  const { x, y, type, structure } = unit;
  context.fillStyle = color;
  if (type === 'tower') {
    if (structure.startsWith('T4')) {
      dot(context, x, y, 49, color);
      dot(context, x, y, 19, '#252733');
    } else {
      context.fillRect(x - 41, y - 36, 82, 77);
      if (structure === 'T2') context.fillRect(x - 15, y - 57, 30, 26);
      if (structure === 'T3') {
        for (const offset of [-31, 10]) context.fillRect(x + offset, y - 59, 21, 28);
      }
    }
  } else if (type === 'fountain') {
    dot(context, x, y, 93, '#252733', color);
    dot(context, x, y, 35, color);
  } else if (structure === 'Ancient') {
    context.beginPath();
    context.moveTo(x, y - 72); context.lineTo(x + 62, y); context.lineTo(x, y + 72); context.lineTo(x - 62, y);
    context.closePath(); context.fill();
  } else if (structure === 'MeleeBarracks') {
    context.fillRect(x - 49, y - 29, 98, 58);
  } else {
    context.fillRect(x - 30, y - 45, 60, 90);
  }
}

export function createMinimap(surface, camera, input, fog, blocked, onExplore = () => {}) {
  const context = surface.getContext('2d');
  const terrain = surface.ownerDocument.createElement('canvas');
  const terrainContext = terrain.getContext('2d');
  let dragId = null;
  let terrainMap;
  let scale;
  let latestState;
  let campTrees;
  const knownCamps = new Set();

  function resize(pixelRatio, compact = false) {
    surface.width = surface.height = Math.round((compact ? 112 : SIZE) * pixelRatio);
    terrain.width = terrain.height = surface.width;
    scale = surface.width / WORLD.width;
    terrainMap = null;
  }

  function pointerWorld(event) {
    return minimapToWorld(event.clientX, event.clientY, surface.getBoundingClientRect());
  }

  function moveCamera(event) {
    const { x, y } = pointerWorld(event);
    camera.centerOn(x, y);
  }

  surface.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
  surface.addEventListener('pointerdown', (event) => {
    event.stopPropagation();
    if (blocked() || (event.button !== 0 && event.button !== 2)) return;
    event.preventDefault();
    if (event.button === 2) {
      const { x, y } = pointerWorld(event);
      input.moveFromMinimap(x, y);
    } else {
      const { x, y } = pointerWorld(event);
      if (input.selectTpTarget(x, y)) return;
      dragId = event.pointerId;
      onExplore(true);
      surface.setPointerCapture(dragId);
      camera.centerOn(x, y);
    }
  });
  surface.addEventListener('pointermove', (event) => {
    if (dragId === event.pointerId && !blocked()) moveCamera(event);
    if (!latestState) return;
    const { x, y } = pointerWorld(event);
    let nearest, limit = 145 ** 2;
    for (const point of latestState.map.structures) {
      const unit = latestState.entities[point.id];
      if (!unit?.alive) continue;
      const distance = (x - unit.x) ** 2 + (y - unit.y) ** 2;
      if (distance < limit) { limit = distance; nearest = unit; }
    }
    surface.title = nearest ? `${STRUCTURE_LABELS[nearest.structure]} · ${nearest.team === 'radiant' ? 'Свет' : 'Тьма'}` : '';
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    surface.addEventListener(type, (event) => {
      if (dragId === event.pointerId) {
        dragId = null;
        onExplore(false);
      }
    });
  }

  return {
    resize,
    draw(state) {
      latestState = state;
      if (terrainMap !== state.map) {
        terrainContext.setTransform(scale, 0, 0, scale, 0, 0);
        drawTerrain(terrainContext, state.map);
        terrainMap = state.map;
      }
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.drawImage(terrain, 0, 0);
      context.setTransform(scale, 0, 0, scale, 0, 0);
      fog.draw(context);
      if (campTrees !== state.trees) {
        campTrees = state.trees;
        knownCamps.clear();
      }
      const activeCamps = state.serverVisibility ? state.neutralCampMarkers ?? []
        : observeNeutralCamps(state, state.hero.team, knownCamps);
      for (const camp of state.map.camps) {
        if (!activeCamps.includes(camp.id)) continue;
        context.beginPath();
        context.moveTo(camp.x, camp.y - 64);
        context.lineTo(camp.x + 57, camp.y + 43);
        context.lineTo(camp.x - 57, camp.y + 43);
        context.closePath();
        context.strokeStyle = '#211806';
        context.lineWidth = 19;
        context.stroke();
        context.fillStyle = camp.tier === 'medium' ? '#f49c56' : '#f6d46e';
        context.fill();
      }
      for (const unit of state.units) {
        if (!unit.alive || !isEntityVisible(state, state.hero.team, unit)) continue;
        if (isStructure(unit)) {
          context.globalAlpha = isPointVisible(state, state.hero.team, unit.x, unit.y) ? 1 : 0.65;
          drawStructure(context, unit, COLORS[unit.team]);
          context.globalAlpha = 1;
        } else if (unit.type === 'creep') {
          dot(context, unit.x, unit.y, 16, COLORS[unit.team === state.hero.team ? 'radiant' : 'dire']);
        } else if (unit.type === 'courier') {
          context.fillStyle = COLORS[unit.team === state.hero.team ? 'radiant' : 'dire'];
          context.fillRect(unit.x - 23, unit.y - 11, 46, 22);
        }
      }
      for (const ward of state.wards) {
        if (ward.alive !== false && isEntityVisible(state, state.hero.team, ward)) {
          if (ward.team === state.hero.team && ward.expiresAt > state.matchTime) {
            const vision = getWardVisionRadius(ward, state.matchTime);
            if (vision) wardRing(context, ward, vision, ward.sentry ? '#a2e9ff' : '#f4cc69');
            if (ward.sentry) wardRing(context, ward, SENTRY_TRUE_SIGHT, '#73c7ff');
          }
          dot(context, ward.x, ward.y, 24, ward.sentry ? '#73c7ff' : '#f4cc69');
        }
      }
      for (const rune of state.runes) {
        if (isEntityVisible(state, state.hero.team, rune)) {
          dot(context, rune.x, rune.y, 27, rune.type === 'water' ? '#7aeeed' : '#f5ce6c');
        }
      }
      if (state.runeMemory?.length) {
        context.globalAlpha = .45;
        for (const rune of state.runeMemory) dot(context, rune.x, rune.y, 27, rune.type === 'water' ? '#7aeeed' : '#f5ce6c');
        context.globalAlpha = 1;
      }
      for (const unit of state.units) {
        if (unit.type !== 'hero') continue;
        if (unit.alive && isEntityVisible(state, state.hero.team, unit)) {
          dot(context, unit.x, unit.y, 37, COLORS[unit.team === state.hero.team ? 'radiant' : 'dire'], '#fff');
        }
        const landing = unit.tpChannel?.destination;
        if (landing && (unit.team === state.hero.team || isPointVisible(state, state.hero.team, landing.x, landing.y))) {
          dot(context, landing.x, landing.y, 39 + 8 * Math.sin(state.matchTime * 10), '#4266ad', '#a6ddff');
        }
      }
      if (input.tpMode) {
        for (const point of getTpTargets(state, state.hero)) dot(context, point.x, point.y, 40, '#4266ad', '#a6ddff');
      }
      context.beginPath();
      for (const [i,[x,y]] of [[0,0],[camera.width,0],[camera.width,camera.height],[0,camera.height]].entries()) {
        const p=camera.screenToWorld(x,y,true);
        if(i===0)context.moveTo(p.x,p.y);else context.lineTo(p.x,p.y);
      }
      context.closePath();context.strokeStyle='#fff';context.lineWidth=12;context.stroke();
    },
  };
}

function wardRing(context, ward, radius, color) {
  context.beginPath();
  context.arc(ward.x, ward.y, radius, 0, Math.PI * 2);
  context.strokeStyle = color;
  context.lineWidth = 12;
  context.globalAlpha = .55;
  context.stroke();
  context.globalAlpha = 1;
}
