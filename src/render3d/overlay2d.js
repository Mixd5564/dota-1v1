import { COMBAT_TEXT_DURATION } from '../engine/config.js';
import { TP_DURATION } from '../engine/tp.js';
import { getArmorReduction } from '../engine/modifiers.js';
import { isPointVisible } from '../engine/vision.js';
const TEXT_COLORS = { gold: '#ffda74', damage: '#ff9a86', deny: '#92e8ff' };
const DAMAGE_OFFSETS = [[0, 0], [-18, -11], [18, -11], [-28, -23], [28, -23], [0, -35], [-20, -44], [20, -44]];

export function overlay(canvas) {
  const damageOffsets = new WeakMap();
  const occupied = [];
  const screenPoint = {};
  const ctx = canvas.getContext('2d');
  function bar(x, y, width, height, ratio, color) {
    ctx.fillStyle = '#182028';
    ctx.fillRect(x - 1, y - 1, width + 2, height + 2);
    ctx.fillStyle = color;
    ctx.fillRect(x, y, width * Math.min(1, Math.max(0, ratio)), height);
  }
  return {
    resize(w, h, dpr) {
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
          if (u.hp < u.maxHp) bar(x - 11, y + 4, 22, 3, u.hp / u.maxHp, ctx.fillStyle);
        } else if (u.maxHp) {
          const w = u.type === 'creep' || u.type === 'neutral' ? 30 : 56,
            left = Math.round(x - w / 2),
            top = Math.round(y);
          bar(left, top, w, 5, u.hp / u.maxHp, u.type === 'neutral' ? '#dcba6f'
            : u.team !== state.hero.team ? '#ef7886' : '#81d59b');
          if (u.maxMana) {
            bar(left, top + 7, w, 3, u.mana / u.maxMana, '#65acf0');
            ctx.fillStyle = '#152822';
            for (let hp = 250; hp < u.maxHp; hp += 250)
              ctx.fillRect(left + Math.round((hp / u.maxHp) * w), top, 1, 5);
          }
          ctx.fillStyle = '#f2add0';
          if (u.modifiers.razeStack)
            ctx.fillText('×' + u.modifiers.razeStack.stacks, left + w + 12, top + 6);
          const reduction = getArmorReduction(state, u);
          if (reduction) ctx.fillText('−' + reduction, left - 12, top + 6);
          const cast = u.casting || u.tpChannel;
          if (cast)
            bar(left, top + 12, w, 3, 1 - cast.remaining / (cast.castPoint || TP_DURATION), '#ffcf73');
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
