import { COMBAT_TEXT_DURATION } from '../engine/config.js';
import { getArmorReduction } from '../engine/modifiers.js';
import { isEntityVisible, isPointVisible } from '../engine/vision.js';
import { DEFAULT_HERO_ID, getHeroDef } from '../engine/heroes/index.js';
const TEXT_COLORS = { gold: '#ffda74', damage: '#ff9a86', deny: '#92e8ff', camp_stack: '#ffe099' };
const DAMAGE_OFFSETS = [[0, 0], [-18, -11], [18, -11], [-28, -23], [28, -23], [0, -35], [-20, -44], [20, -44]];
const FEAR_OFFSETS = [...DAMAGE_OFFSETS, [-64, -7], [64, -7], [0, -58], [0, -76]];
const HERO_BAR_WIDTH = 56;
const HERO_BADGE = 18;
const HERO_PLATE_WIDTH = HERO_BAR_WIDTH + 2 * HERO_BADGE + 4;
const FEAR_PLATE_HEIGHT = 17;
const FRIEND = { accent: '#6abad0', panel: '#17433d', health: '#81d59b' };
const ENEMY = { accent: '#dc6876', panel: '#492633', health: '#ef7886' };
const DESKTOP_BARS = {
  hero: { width: HERO_PLATE_WIDTH, height: HERO_BADGE },
  creep: { width: 30, height: 5 },
  structure: { width: 56, height: 5 },
};
const MOBILE_BARS = {
  hero: { width: 82, height: 16 },
  creep: { width: 17, height: 3 },
  neutral: { width: 24, height: 4 },
  structure: { width: 48, height: 4 },
};

export function worldBarSize(type, mobile) {
  const kind = type === 'hero' || type === 'creep' || type === 'neutral' ? type : 'structure';
  return mobile ? MOBILE_BARS[kind] : DESKTOP_BARS[kind === 'neutral' ? 'creep' : kind];
}

export function overlay(canvas) {
  const damageOffsets = new WeakMap();
  const occupied = [];
  const fearPlates = [];
  const heroPlatesOnScreen = [];
  const plateLocations = [];
  const screenPoint = {};
  const ctx = canvas.getContext('2d');
  const portraits = new Map();
  function getPortrait(heroId) {
    const hero = getHeroDef(heroId) ?? getHeroDef(DEFAULT_HERO_ID);
    if (!portraits.has(hero.id)) {
      const portrait = canvas.ownerDocument.createElement('img');
      portrait.src = hero.portrait;
      portraits.set(hero.id, portrait);
    }
    return portraits.get(hero.id);
  }
  getPortrait(DEFAULT_HERO_ID);
  const heroPlates = new WeakMap();
  const fearFill = canvas.ownerDocument.createElement('canvas');
  fearFill.width = HERO_PLATE_WIDTH - 6;
  fearFill.height = 4;
  const fill = fearFill.getContext('2d');
  const gradient = fill.createLinearGradient(0, 0, fearFill.width, 0);
  gradient.addColorStop(0, '#aa50da');
  gradient.addColorStop(1, '#f35470');
  fill.fillStyle = gradient;
  fill.fillRect(0, 0, fearFill.width, fearFill.height);
  let pixelRatio = 1;
  function bar(context, x, y, width, height, filledWidth, color) {
    context.fillStyle = '#182028';
    context.fillRect(x - 1, y - 1, width + 2, height + 2);
    context.fillStyle = color;
    context.fillRect(x, y, filledWidth, height);
  }
  function barWidth(value, max, width) {
    return Math.max(0, Math.min(1, value / max)) * width;
  }
  function drawHeroPlate(hero, ownTeam, left, top, size) {
    let plate = heroPlates.get(hero);
    if (!plate) {
      const sprite = canvas.ownerDocument.createElement('canvas');
      plate = { sprite, context: sprite.getContext('2d') };
      heroPlates.set(hero, plate);
    }
    const hp = Math.round(barWidth(hero.hp, hero.maxHp, HERO_BAR_WIDTH) * pixelRatio) / pixelRatio;
    const mp = Math.round(barWidth(hero.mana, hero.maxMana, HERO_BAR_WIDTH) * pixelRatio) / pixelRatio;
    const ally = hero.team === ownTeam;
    const portrait = getPortrait(hero.heroId);
    const hasPortrait = portrait.complete && portrait.naturalWidth > 0;
    if (plate.hp !== hp || plate.mp !== mp || plate.maxHp !== hero.maxHp || plate.level !== hero.level
      || plate.ally !== ally || plate.portrait !== portrait || plate.hasPortrait !== hasPortrait || plate.pixelRatio !== pixelRatio) {
      const { sprite, context } = plate;
      if (plate.pixelRatio !== pixelRatio) {
        sprite.width = Math.ceil(HERO_PLATE_WIDTH * pixelRatio);
        sprite.height = Math.ceil(HERO_BADGE * pixelRatio);
        context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
        context.font = 'bold 12px system-ui, sans-serif';
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.imageSmoothingQuality = 'high';
      }
      const colors = ally ? FRIEND : ENEMY;
      const hpLeft = HERO_BADGE + 2;
      const levelLeft = HERO_PLATE_WIDTH - HERO_BADGE;
      context.clearRect(0, 0, HERO_PLATE_WIDTH, HERO_BADGE);
      context.fillStyle = '#11191f';
      context.fillRect(0, 0, HERO_BADGE, HERO_BADGE);
      context.fillRect(levelLeft, 0, HERO_BADGE, HERO_BADGE);
      context.fillStyle = colors.accent;
      context.fillRect(1, 1, HERO_BADGE - 2, HERO_BADGE - 2);
      context.fillRect(levelLeft + 1, 1, HERO_BADGE - 2, HERO_BADGE - 2);
      context.fillStyle = colors.panel;
      context.fillRect(2, 2, HERO_BADGE - 4, HERO_BADGE - 4);
      context.fillRect(levelLeft + 2, 2, HERO_BADGE - 4, HERO_BADGE - 4);
      if (hasPortrait) {
        const crop = Math.min(portrait.naturalWidth, portrait.naturalHeight);
        context.drawImage(portrait, (portrait.naturalWidth - crop) / 2, (portrait.naturalHeight - crop) / 2,
          crop, crop, 2, 2, HERO_BADGE - 4, HERO_BADGE - 4);
      }
      context.fillStyle = '#fff';
      context.fillText(String(hero.level), levelLeft + HERO_BADGE / 2, HERO_BADGE / 2);
      bar(context, hpLeft, 3, HERO_BAR_WIDTH, 7, hp, colors.health);
      bar(context, hpLeft, 12, HERO_BAR_WIDTH, 3, mp, '#65acf0');
      context.fillStyle = '#152822';
      for (let mark = 250; mark < hero.maxHp; mark += 250) {
        context.fillRect(hpLeft + Math.round(mark / hero.maxHp * HERO_BAR_WIDTH), 3, 1, 7);
      }
      Object.assign(plate, { hp, mp, maxHp: hero.maxHp, level: hero.level, ally, portrait, hasPortrait, pixelRatio });
    }
    ctx.drawImage(plate.sprite, left, top, size.width * plate.sprite.width / (HERO_PLATE_WIDTH * pixelRatio),
      size.height * plate.sprite.height / (HERO_BADGE * pixelRatio));
  }
  function drawFearPlate(fear, left, top, label = 'СТРАХ') {
    let y = top - FEAR_PLATE_HEIGHT - 2;
    const intersects = (plate) => Math.abs(left - plate.x) < HERO_PLATE_WIDTH && y < plate.bottom
      && y + FEAR_PLATE_HEIGHT > plate.y;
    for (let plate; (plate = heroPlatesOnScreen.find(intersects) ?? fearPlates.find(intersects));) {
      y = plate.y - FEAR_PLATE_HEIGHT - 2;
    }
    ctx.fillStyle = '#100a18';
    ctx.fillRect(left, y, HERO_PLATE_WIDTH, FEAR_PLATE_HEIGHT);
    fearPlates.push({ x: left, y, bottom: y + FEAR_PLATE_HEIGHT });
    ctx.fillStyle = '#3e214b';
    ctx.fillRect(left + 3, y + 11, fearFill.width, 4);
    const amount = Math.min(fearFill.width, Math.ceil(fearFill.width * fear.remaining / fear.duration));
    if (amount > 0) ctx.drawImage(fearFill, 0, 0, amount, 4, left + 3, y + 11, amount, 4);
    ctx.fillStyle = '#fff1fd';
    ctx.font = 'bold 10px sans-serif';
    ctx.fillText(label, left + HERO_PLATE_WIDTH / 2, y + 9);
    ctx.font = 'bold 13px sans-serif';
  }
  function clearsFearPlates(x, y, halfWidth) {
    return fearPlates.every((plate) => x + halfWidth < plate.x || x - halfWidth > plate.x + HERO_PLATE_WIDTH
      || y + 3 < plate.y || y - 14 > plate.bottom);
  }
  function rememberPlate(unit, x, top, height) {
    const index = heroPlatesOnScreen.length;
    const plate = plateLocations[index] ??= {};
    plate.x = Math.round(x - HERO_PLATE_WIDTH / 2);
    plate.y = top;
    plate.bottom = top + height;
    plate.fear = unit.type === 'hero' ? unit.modifiers.fear : null;
    plate.bite = unit.modifiers.dismembered;
    plate.hooked = unit.modifiers.hookPull;
    heroPlatesOnScreen.push(plate);
  }
  return {
    clear() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      fearPlates.length = 0;
      heroPlatesOnScreen.length = 0;
      plateLocations.length = 0;
    },
    resize(w, h, dpr) {
      pixelRatio = dpr;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    },
    draw(state, camera, actors, mobile = false) {
      ctx.clearRect(0, 0, camera.width, camera.height);
      fearPlates.length = 0;
      heroPlatesOnScreen.length = 0;
      ctx.textAlign = 'center';
      ctx.font = 'bold 13px sans-serif';
      for (const [u, actor] of actors) {
        if (u.alive === false) continue;
        const { x, y } = camera.worldToScreen(u.x, u.y, actor.top + 7, screenPoint);
        if (x < -65 || x > camera.width + 65 || y < -25 || y > camera.height + 35) continue;
        if (u.type === 'ward') {
          ctx.fillStyle = u.sentry ? '#88daff' : '#ffe597';
          ctx.fillText(Math.ceil(u.expiresAt - state.matchTime) + 's', x, y);
          if (u.hp < u.maxHp) bar(ctx, x - 11, y + 4, 22, 3, barWidth(u.hp, u.maxHp, 22), ctx.fillStyle);
        } else if (u.maxHp) {
          const hero = u.type === 'hero';
          const size = worldBarSize(u.type, mobile);
          const { width: w, height: h } = size;
          const left = Math.round(x - w / 2), top = Math.round(y) - (hero ? h : 0);
          if (hero) {
            drawHeroPlate(u, state.hero.team, left, top, size);
            rememberPlate(u, x, top, h);
          } else {
            bar(ctx, left, top, w, h, barWidth(u.hp, u.maxHp, w), u.type === 'neutral' ? '#dcba6f'
              : u.team !== state.hero.team ? ENEMY.health : FRIEND.health);
            if (u.modifiers.dismembered || u.modifiers.hookPull) rememberPlate(u, x, top, h);
          }
          if (!hero && u.maxMana) {
            bar(ctx, left, top + h + 2, w, mobile ? 2 : 3, barWidth(u.mana, u.maxMana, w), '#65acf0');
            ctx.fillStyle = '#152822';
            for (let hp = 250; hp < u.maxHp; hp += 250)
              ctx.fillRect(left + Math.round((hp / u.maxHp) * w), top, 1, h);
          }
          ctx.fillStyle = '#f2add0';
          if (u.modifiers.razeStack)
            ctx.fillText('×' + u.modifiers.razeStack.stacks, left + w + 12, top + 6);
          const reduction = getArmorReduction(state, u);
          if (reduction) ctx.fillText('−' + reduction, left - 12, top + 6);
        }
      }
      for (const plate of heroPlatesOnScreen) {
        if (plate.bite?.remaining > 0) drawFearPlate(plate.bite, plate.x, plate.y, 'УКУС');
        else if (plate.hooked?.remaining > 0) drawFearPlate(plate.hooked, plate.x, plate.y, 'ОГЛУШЁН');
        else if (plate.fear?.remaining > 0) drawFearPlate(plate.fear, plate.x, plate.y);
      }
      occupied.length = 0;
      ctx.strokeStyle = '#141219';
      ctx.lineWidth = 3.5;
      ctx.lineJoin = 'round';
      for (const t of state.combatTexts) {
        if (!state.serverVisibility && ((t.unitId && !isEntityVisible(state, state.hero.team, state.entities[t.unitId]))
          || !isPointVisible(state, state.hero.team, t.x, t.originY ?? t.y))) continue;
        const damage = t.kind === 'damage';
        const height = damage ? 39 + t.age * 30 : 45 + t.age * 40;
        const p = camera.worldToScreen(t.x, t.y, height, screenPoint);
        if (p.x < -90 || p.x > camera.width + 90 || p.y < -25 || p.y > camera.height + 65) continue;
        if (damage || fearPlates.length) {
          const halfWidth = ctx.measureText(t.text).width / 2 + 3;
          if (damage || !clearsFearPlates(p.x, p.y, halfWidth)) {
            let offset = damageOffsets.get(t);
            if (!offset || !clearsFearPlates(p.x + offset[0], p.y + offset[1], halfWidth)) {
              const choices = fearPlates.length ? FEAR_OFFSETS : DAMAGE_OFFSETS;
              offset = choices.find(([dx, dy]) => clearsFearPlates(p.x + dx, p.y + dy, halfWidth) && occupied.every((other) =>
                Math.abs(p.x + dx - other.x) >= halfWidth + other.halfWidth
                  || Math.abs(p.y + dy - other.y) >= 14));
              if (!offset && fearPlates.length) continue;
              offset ??= DAMAGE_OFFSETS.at(-1);
              damageOffsets.set(t, offset);
            }
            p.x += offset[0];
            p.y += offset[1];
            occupied.push({ x: p.x, y: p.y, halfWidth });
          }
        }
        ctx.globalAlpha = Math.max(0, Math.min(1, (COMBAT_TEXT_DURATION - t.age) / .25));
        ctx.fillStyle = TEXT_COLORS[t.kind] || '#fff';
        ctx.strokeText(t.text, p.x, p.y);
        ctx.fillText(t.text, p.x, p.y);
      }
      ctx.globalAlpha = 1;
    },
  };
}
