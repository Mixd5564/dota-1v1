import { getMoveSpeed, toWorldSpeed } from './modifiers.js';
import { distanceBetween } from './movement.js';
import { getNextRuneInfo, RUNE_INTERVAL } from './runes.js';

export function createBotMapPlan(state, hero, vision, moveTo, profile) {
  const camp = state.map.camps.find(({ faction }) => faction === hero.team);
  const spots = state.map.runeSpots;
  const leadTime = profile.runeLead;
  let runeCycle, activeCamp = false, checkCampAt = 60;

  function runeWindow() {
    const next = getNextRuneInfo(state.matchTime);
    if (next.remaining <= leadTime) return next.time;
    const previous = next.time - RUNE_INTERVAL;
    return previous > 0 && state.matchTime - previous <= 14 ? previous : null;
  }

  return {
    reset() {
      runeCycle = null;
      activeCamp = false;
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
        const order = [...spots].sort((a, b) => distanceBetween(hero, a) - distanceBetween(hero, b));
        runeCycle = { time, order, index: 0 };
      }
      while (runeCycle.index < spots.length) {
        const spot = runeCycle.order[runeCycle.index];
        if (state.matchTime >= time && vision.point(spot)) {
          runeCycle.index++;
          continue;
        }
        moveTo(spot, 24);
        return true;
      }
      return false;
    },
    farmCamp({ urgent, waveApproaching, lane, health, rivalNearby }, fight) {
      const razeClear = profile.advanced && hero.projectileSpeed;
      if (!profile.advanced || !camp || urgent || rivalNearby || health < (activeCamp ? .44 : .66)
        || (!activeCamp && (razeClear ? hero.level < 5 || hero.mana < Math.min(hero.maxMana * .4, 150)
          : hero.mana < hero.maxMana * .25))) {
        activeCamp = false;
        return false;
      }
      if (!activeCamp && state.matchTime < checkCampAt) return false;
      const speed = toWorldSpeed(getMoveSpeed(hero));
      const returnTime = distanceBetween(camp, lane) / speed;
      const travel = distanceBetween(hero, camp) / speed + returnTime;
      const available = state.nextWaveAt - state.matchTime + 9;
      if (razeClear && activeCamp && available < returnTime + 1
        || !activeCamp && (travel > (profile.elite ? 16 : razeClear ? 13 : 15) || razeClear && travel + 4 > available)) {
        activeCamp = false;
        return false;
      }
      const targets = vision.camp(camp.id)
        .sort((a, b) => (a.hp + distanceBetween(hero, a) * .5) - (b.hp + distanceBetween(hero, b) * .5));
      if (waveApproaching && (!activeCamp || !targets.some((unit) => unit.hp < 130))) {
        activeCamp = false;
        return false;
      }
      if (targets.length) {
        activeCamp = true;
        fight(targets);
        return true;
      }
      if (vision.point(camp) && distanceBetween(hero, camp) < 125) {
        activeCamp = false;
        checkCampAt = state.nextNeutralAt;
        return false;
      }
      activeCamp = true;
      moveTo(camp, 42);
      return true;
    },
  };
}
