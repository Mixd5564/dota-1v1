import { COMBAT_TEXT_DURATION } from '../engine/config.js';
import { getArmorReduction } from '../engine/modifiers.js';
import { isPointVisible } from '../engine/vision.js';
import { ICONS } from '../ui/icons.js';
const TEXT_COLORS = { gold: '#ffda74', damage: '#ff9a86', deny: '#92e8ff', camp_stack: '#ffe099' };
const DAMAGE_OFFSETS = [[0, 0], [-18, -11], [18, -11], [-28, -23], [28, -23], [0, -35], [-20, -44], [20, -44]];
const HERO_BAR_WIDTH = 56;
const HERO_BADGE = 18;
const HERO_PLATE_WIDTH = HERO_BAR_WIDTH + 2 * HERO_BADGE + 4;
const FRIEND = { accent: '#6abad0', panel: '#17433d', health: '#81d59b' };
const ENEMY = { accent: '#dc6876', panel: '#492633', health: '#ef7886' };

export function overlay(canvas) {
  const damageOffsets = new WeakMap();
  const occupied = [];
  const screenPoint = {};
  const ctx = canvas.getContext('2d');
  const portrait = canvas.ownerDocument.createElement('img');
  portrait.src = ICONS.portrait;
  const heroPlates = new WeakMap();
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
  function drawHeroPlate(hero, ownTeam, x, y) {
    let plate = heroPlates.get(hero);
    if (!plate) {
      const sprite = canvas.ownerDocument.createElement('canvas');
      plate = { sprite, context: sprite.getContext('2d') };
      heroPlates.set(hero, plate);
    }
    const hp = Math.round(barWidth(hero.hp, hero.maxHp, HERO_BAR_WIDTH) * pixelRatio) / pixelRatio;
    const mp = Math.round(barWidth(hero.mana, hero.maxMana, HERO_BAR_WIDTH) * pixelRatio) / pixelRatio;
    const ally = hero.team === ownTeam;
    const hasPortrait = portrait.complete && portrait.naturalWidth > 0;
    if (plate.hp !== hp || plate.mp !== mp || plate.maxHp !== hero.maxHp || plate.level !== hero.level
      || plate.ally !== ally || plate.hasPortrait !== hasPortrait || plate.pixelRatio !== pixelRatio) {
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
      Object.assign(plate, { hp, mp, maxHp: hero.maxHp, level: hero.level, ally, hasPortrait, pixelRatio });
    }
    ctx.drawImage(plate.sprite, Math.round(x - HERO_PLATE_WIDTH / 2), Math.round(y - HERO_BADGE),
      plate.sprite.width / pixelRatio, plate.sprite.height / pixelRatio);
  }
  return {
    resize(w, h, dpr) {
      pixelRatio = dpr;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    },
    draw(state, camera, actors) {
      ctx.clearRect(0, 0, camera.width, camera.height);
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
          const w = hero ? HERO_PLATE_WIDTH : u.type === 'creep' || u.type === 'neutral' ? 30 : 56,
            left = Math.round(x - w / 2),
            top = Math.round(y) - (hero ? HERO_BADGE : 0);
          if (hero) drawHeroPlate(u, state.hero.team, x, y);
          else {
            bar(ctx, left, top, w, 5, barWidth(u.hp, u.maxHp, w), u.type === 'neutral' ? '#dcba6f'
              : u.team !== state.hero.team ? ENEMY.health : FRIEND.health);
          }
          if (!hero && u.maxMana) {
            bar(ctx, left, top + 7, w, 3, barWidth(u.mana, u.maxMana, w), '#65acf0');
            ctx.fillStyle = '#152822';
            for (let hp = 250; hp < u.maxHp; hp += 250)
              ctx.fillRect(left + Math.round((hp / u.maxHp) * w), top, 1, 5);
          }
          ctx.fillStyle = '#f2add0';
          if (u.modifiers.razeStack)
            ctx.fillText('×' + u.modifiers.razeStack.stacks, left + w + 12, top + 6);
          const reduction = getArmorReduction(state, u);
          if (reduction) ctx.fillText('−' + reduction, left - 12, top + 6);
        }
      }
      occupied.length = 0;
      ctx.strokeStyle = '#141219';
      ctx.lineWidth = 3.5;
      ctx.lineJoin = 'round';
      for (const t of state.combatTexts) {
        if (!isPointVisible(state, state.hero.team, t.x, t.originY ?? t.y)) continue;
        const damage = t.kind === 'damage';
        const height = damage ? 39 + t.age * 30 : 45 + t.age * 40;
        const p = camera.worldToScreen(t.x, t.y, height, screenPoint);
        if (p.x < -90 || p.x > camera.width + 90 || p.y < -25 || p.y > camera.height + 65) continue;
        if (damage) {
          const halfWidth = ctx.measureText(t.text).width / 2 + 3;
          let offset = damageOffsets.get(t);
          if (!offset) {
            offset = DAMAGE_OFFSETS.find(([dx, dy]) => occupied.every((other) =>
              Math.abs(p.x + dx - other.x) >= halfWidth + other.halfWidth
                || Math.abs(p.y + dy - other.y) >= 14)) ?? DAMAGE_OFFSETS.at(-1);
            damageOffsets.set(t, offset);
          }
          p.x += offset[0];
          p.y += offset[1];
          occupied.push({ x: p.x, y: p.y, halfWidth });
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
