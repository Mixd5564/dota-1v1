import { canLearnTalent, getHeroTalents, nextTalentTier, TALENT_LABELS, TALENT_TIERS } from '../engine/talents.js';
import { formatBindLabel, TALENT_BINDS } from '../settings/settingsStore.js';
import { escapeLabel } from './labels.js';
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
          <button type="button" data-talent="${level}-left" title="Открывается на ${level} уровне · вторая ветка на ${extraLevel}"><span>${escapeLabel(TALENT_LABELS[left])}</span><kbd hidden></kbd></button>
          <b>${level}</b>
          <button type="button" data-talent="${level}-right" title="Открывается на ${level} уровне · вторая ветка на ${extraLevel}"><span>${escapeLabel(TALENT_LABELS[right])}</span><kbd hidden></kbd></button>
        </div>`).join('')}
    </section>
  </div>`;

export function createTalentPanel(root, engine, isInspecting, settings) {
  const slot = root.querySelector('.talent-slot');
  const icon = root.querySelector('.talent-medallion');
  const panel = root.querySelector('.talent-tree');
  const plus = root.querySelector('.talent-plus');
  let open = false;
  let shownTalents = getHeroTalents();
  const buttons = rows.flatMap((row) => branches.map((side) => {
    const button = root.querySelector(`[data-talent="${row.level}-${side}"]`);
    const node = root.querySelector(`[data-talent-node="${row[side]}"]`);
    button.addEventListener('click', () => {
      if (open && !isInspecting() && engine.learnTalent(engine.state.hero.id, row.level, side)) {
        close();
        draw(engine.state.hero, false);
      }
    });
    return { row, side, button, node, key: button.querySelector('kbd') };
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
    const binds = settings.getSettings().binds;
    const left = nextTalentTier(hero, 'left'), right = nextTalentTier(hero, 'right');
    const talents = getHeroTalents(hero);
    for (const { row, side, button, node, key } of buttons) {
      const id = talents.tiers.find(({ level }) => row.level === level)[side];
      if (shownTalents !== talents) button.querySelector('span').textContent = talents.labels[id];
      const learned = Boolean(hero?.talents?.[id]);
      const ready = !inspected && !engine.paused && canLearnTalent(hero, row.level, side);
      available ||= ready;
      node.classList.toggle('learned', learned);
      button.classList.toggle('learned', learned);
      button.classList.toggle('available', ready);
      button.disabled = !open || !ready;
      button.setAttribute('aria-pressed', String(learned));
      const bind = binds[TALENT_BINDS[side]];
      key.hidden = !(open && ready && bind && row.level === (side === 'left' ? left : right));
      if (!key.hidden) key.textContent = `[${formatBindLabel(bind)}]`;
    }
    shownTalents = talents;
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
  return {
    get open() { return open; },
    learnNext(side) {
      if (!open || isInspecting() || engine.paused || engine.state.matchResult) return false;
      const hero = engine.state.hero;
      if (!nextTalentTier(hero, side)) return false;
      const learned = engine.learnNextTalent(hero.id, side);
      if (learned) draw(hero, false);
      return learned;
    },
    close, draw,
  };
}
