import { WORLD } from '../engine/config.js';
import { getTpTargets } from '../engine/tp.js';
import { laneToWorld } from '../engine/map.js';
import { isEntityVisible, isPointVisible } from '../engine/vision.js';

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
  const band = (from, to, halfWidth, color) => {
    const start = laneToWorld(Math.min(from, to), -halfWidth);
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
  for (const { riverAlong, highAlong, halfWidth } of [map.radiantStairs, map.direStairs]) {
    band(riverAlong, highAlong, halfWidth, '#c1ac7e');
    const edge = (highAlong + riverAlong) / 2;
    band(edge - 8, edge + 8, halfWidth, '#4c504a');
  }
  for (const { x, y, faction } of map.bases) {
    dot(context, x, y, 103, faction === 'radiant' ? '#354d39' : '#633c43', COLORS[faction]);
  }
}

export function createMinimap(surface, camera, input, fog, blocked) {
  const context = surface.getContext('2d');
  const terrain = surface.ownerDocument.createElement('canvas');
  const terrainContext = terrain.getContext('2d');
  let dragId = null;
  let terrainMap;
  let scale;

  function resize(pixelRatio) {
    surface.width = surface.height = Math.round(SIZE * pixelRatio);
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
      surface.setPointerCapture(dragId);
      camera.centerOn(x, y);
    }
  });
  surface.addEventListener('pointermove', (event) => {
    if (dragId === event.pointerId && !blocked()) moveCamera(event);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    surface.addEventListener(type, (event) => {
      if (dragId === event.pointerId) dragId = null;
    });
  }

  return {
    resize,
    draw(state) {
      if (terrainMap !== state.map) {
        terrainContext.setTransform(scale, 0, 0, scale, 0, 0);
        drawTerrain(terrainContext, state.map);
        terrainMap = state.map;
      }
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.drawImage(terrain, 0, 0);
      context.setTransform(scale, 0, 0, scale, 0, 0);
      fog.draw(context, state);
      for (const unit of state.units) {
        if (!unit.alive || !isEntityVisible(state, state.hero.team, unit)) continue;
        if (unit.type === 'tower') {
          context.globalAlpha = isPointVisible(state, state.hero.team, unit.x, unit.y) ? 1 : 0.65;
          context.fillStyle = COLORS[unit.team === state.hero.team ? 'radiant' : 'dire'];
          context.fillRect(unit.x - 34, unit.y - 34, 68, 68);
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
          dot(context, ward.x, ward.y, 24, ward.sentry ? '#73c7ff' : '#f4cc69');
        }
      }
      for (const rune of state.runes) {
        if (isEntityVisible(state, state.hero.team, rune)) {
          dot(context, rune.x, rune.y, 27, rune.type === 'water' ? '#7aeeed' : '#f5ce6c');
        }
      }
      for (const hero of state.units.filter((unit) => unit.type === 'hero')) {
        if (hero.alive && isEntityVisible(state, state.hero.team, hero)) dot(context, hero.x, hero.y, 37, COLORS[hero.team === state.hero.team ? 'radiant' : 'dire'], '#fff');
        const landing = hero.tpChannel?.destination;
        if (landing && (hero.team === state.hero.team || isPointVisible(state, state.hero.team, landing.x, landing.y))) {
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
