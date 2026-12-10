import { getMoveSpeed, toWorldSpeed } from './modifiers.js';
import { distanceBetween } from './movement.js';
import { buildPath } from './map.js';
import { getNextRuneInfo, RUNE_INTERVAL } from './runes.js';

export function createBotMapPlan(state, hero, vision, moveTo, profile) {
  const camps = state.map.camps.filter(({ faction }) => faction === hero.team);
  const small = camps.find(({ tier }) => tier === 'small');
  const medium = camps.find(({ tier }) => tier === 'medium');
  const spots = state.map.runeSpots;
  const leadTime = profile.runeLead;
  let runeCycle, activeCamp;
  const checkCampAt = new Map();
  function pathDistance(point) {
    const path = buildPath(hero.x, hero.y, point.x, point.y, hero.radius);
    if (!path.length) return Infinity;
    return path.reduce((total, step, index) => total + distanceBetween(step, path[index - 1] ?? hero), 0);
  }

  function runeWindow() {
    const next = getNextRuneInfo(state.matchTime);
    if (next.remaining <= leadTime) return next.time;
    const previous = next.time - RUNE_INTERVAL;
    return previous > 0 && state.matchTime - previous <= 14 ? previous : null;
  }

  return {
    reset() {
      runeCycle = null;
      activeCamp = null;
    },
    get pushingForRune() {
      const { remaining } = getNextRuneInfo(state.matchTime);
      return leadTime > 0 && remaining <= 15 && remaining > leadTime;
    },
    visibleRune() {
      return vision.runes()
        .sort((a, b) => distanceBetween(hero, a) - distanceBetween(hero, b))[0];
    },
    scoutRune() {
      if (!leadTime) return false;
      const time = runeWindow();
      if (time == null) return false;
      if (time !== runeCycle?.time) {
        const order = spots.map((spot) => ({ spot, distance: pathDistance(spot) }))
          .sort((a, b) => a.distance - b.distance).map(({ spot }) => spot);
        runeCycle = { time, order, index: 0 };
      }
      while (runeCycle.index < spots.length) {
        const spot = runeCycle.order[runeCycle.index];
        if (state.matchTime >= time && vision.point(spot)) {
          runeCycle.index++;
          continue;
        }
        if (runeCycle.index) {
          const travel = distanceBetween(hero, spot) / toWorldSpeed(getMoveSpeed(hero));
          if (travel > time + 14 - state.matchTime) return false;
        }
        moveTo(spot, 24);
        return true;
      }
      return false;
    },
    farmCamp({ urgent, waveApproaching, lane, health, rivalNearby, wavePushed }, fight) {
      const ready = (camp) => camp && state.matchTime >= (checkCampAt.get(camp.id) ?? 60);
      const mediumReady = ready(medium) && wavePushed && !waveApproaching && hero.level >= 8
        && health >= .78 && hero.mana >= hero.maxMana * .45
        && distanceBetween(hero, medium) < 880;
      const camp = activeCamp ?? (mediumReady ? medium : small);
      const razeClear = profile.advanced && hero.projectileSpeed;
      if (!profile.advanced || !camp || urgent || rivalNearby || camp.tier === 'medium' && !wavePushed
        || health < (activeCamp ? .44 : .66)
        || (!activeCamp && (razeClear ? hero.level < 5 || hero.mana < Math.min(hero.maxMana * .4, 150)
          : hero.mana < hero.maxMana * .25))) {
        activeCamp = null;
        return false;
      }
      if (!activeCamp && !ready(camp)) return false;
      const speed = toWorldSpeed(getMoveSpeed(hero));
      const returnTime = distanceBetween(camp, lane) / speed;
      const travel = distanceBetween(hero, camp) / speed + returnTime;
      const available = state.nextWaveAt - state.matchTime + (camp.tier === 'medium' ? 9 : 12);
      const needsReturn = razeClear || camp.tier === 'medium';
      if (needsReturn && activeCamp && available < returnTime + 1
        || !activeCamp && (travel > (profile.elite ? 16 : razeClear ? 13 : 15)
          || needsReturn && travel + (camp.tier === 'medium' ? 8 : 4) > available)) {
        activeCamp = null;
        return false;
      }
      const targets = vision.camp(camp.id)
        .sort((a, b) => (a.hp + distanceBetween(hero, a) * .5) - (b.hp + distanceBetween(hero, b) * .5));
      if (waveApproaching && (!activeCamp || !targets.some((unit) => unit.hp < 130))) {
        activeCamp = null;
        return false;
      }
      if (targets.length) {
        activeCamp = camp;
        fight(targets);
        return true;
      }
      if (vision.point(camp) && distanceBetween(hero, camp) < 125) {
        activeCamp = null;
        checkCampAt.set(camp.id, state.nextNeutralAt);
        return false;
      }
      activeCamp = camp;
      moveTo(camp, 42);
      return true;
    },
  };
}
