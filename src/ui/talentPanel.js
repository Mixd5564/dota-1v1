import { canLearnTalent, TALENT_TIERS, TALENT_VALUES } from '../engine/talents.js';
import { UI_LABELS, escapeLabel } from './labels.js';

const raze = UI_LABELS.razeQ.replace(/\s*\([^()]*\)$/u, '');
const values = TALENT_VALUES;
const decimal = (n) => String(n).replace('.', ',');
const labels = {
  razeStackDamage: `+${values.razeStackDamage} урона за стак ${raze}`,
  attackSpeed: `+${values.attackSpeed} к скорости атаки`,
  presenceArmor: `+${decimal(values.presenceArmor)} к снижению брони от ${UI_LABELS.auraD}`,
  heroSoulGain: `+${values.heroSoulGain} души за убийство героя`,
  soulLimit: `+${values.soulLimit} к максимуму душ у ${UI_LABELS.innate}`,
  fearPerWave: `+${decimal(values.fearPerWave)} с страха за волну ${UI_LABELS.ultR}`,
  razeAttack: `${raze} наносит урон от атаки`,
  castSpeed: `−${values.castSpeed * 100}% ко времени каста`,
};
const rows = [...TALENT_TIERS].reverse();
const branches = ['left', 'right'];

export const TALENT_MARKUP = `
  <div class="talent-slot">
    <button type="button" class="talent-medallion" aria-label="Древо талантов" aria-controls="talent-tree" aria-expanded="false">
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <path d="M16 28V5M16 25l-7-3m7 3 7-3m-7-3-7-3m7 3 7-3m-7-3-7-3m7 3 7-3m-7-3-7-3m7 3 7-3"/>
        ${rows.map((row, i) => branches.map((side, j) =>
          `<circle data-talent-node="${row[side]}" cx="${9 + 14 * j}" cy="${4 + i * 6}" r="2"/>`).join('')).join('')}
      </svg><span class="talent-plus" hidden>+</span>
    </button>
    <section class="talent-tree" id="talent-tree" aria-label="Древо талантов">
      <strong>Древо талантов</strong>
      ${rows.map(({ level, extraLevel, left, right }) => `
        <div class="talent-row">
          <button type="button" data-talent="${level}-left" title="Открывается на ${level} уровне · вторая ветка на ${extraLevel}">${escapeLabel(labels[left])}</button>
          <b>${level}</b>
          <button type="button" data-talent="${level}-right" title="Открывается на ${level} уровне · вторая ветка на ${extraLevel}">${escapeLabel(labels[right])}</button>
        </div>`).join('')}
    </section>
  </div>`;

export function createTalentPanel(root, engine, isInspecting) {
  const slot = root.querySelector('.talent-slot');
  const icon = root.querySelector('.talent-medallion');
  const panel = root.querySelector('.talent-tree');
  const plus = root.querySelector('.talent-plus');
  let open = false;
  const buttons = rows.flatMap((row) => branches.map((side) => {
    const button = root.querySelector(`[data-talent="${row.level}-${side}"]`);
    const node = root.querySelector(`[data-talent-node="${row[side]}"]`);
    button.addEventListener('click', () => {
      if (open && !isInspecting() && engine.learnTalent(engine.state.hero.id, row.level, side)) {
        close();
        draw(engine.state.hero, false);
      }
    });
    return { row, side, button, node };
  }));
  function show(next) {
    if (open !== next) slot.classList.toggle('suppress-preview', !next);
    open = next;
    panel.classList.toggle('open', open);
    icon.setAttribute('aria-expanded', String(open));
  }
  function close() {
    const wasOpen = open;
    show(false);
    return wasOpen;
  }
  function draw(hero, inspected) {
    let available = false;
    for (const { row, side, button, node } of buttons) {
      const learned = Boolean(hero?.talents?.[row[side]]);
      const ready = !inspected && !engine.paused && canLearnTalent(hero, row.level, side);
      available ||= ready;
      node.classList.toggle('learned', learned);
      button.classList.toggle('learned', learned);
      button.classList.toggle('available', ready);
      button.disabled = !open || !ready;
      button.setAttribute('aria-pressed', String(learned));
    }
    icon.classList.toggle('available', available);
    plus.hidden = !available;
  }
  icon.addEventListener('click', () => {
    if (engine.paused || engine.state.matchResult) return;
    show(!open);
    if (!isInspecting()) draw(engine.state.hero, false);
  });
  slot.addEventListener('pointerleave', () => slot.classList.toggle('suppress-preview', false));
  icon.addEventListener('focus', () => { if (!open) slot.classList.toggle('suppress-preview', false); });
  root.ownerDocument?.addEventListener('pointerdown', (event) => {
    if (open && !slot.contains(event.target)) close();
  });
  return { close, draw };
}
