import { DEFAULT_HERO_ID, HEROES, getHeroDef, isHeroPlayable } from '../engine/heroes/index.js';
import { heroAvailability } from './abilityScales.js';
import './heroPick.css';

const ATTRIBUTE = {
  str: ['Сила', 'M4 13h3l3-6h5l4 4v7H8l-4-3z'],
  agi: ['Ловкость', 'M13 2 4 14h7l-1 8 10-12h-7z'],
  int: ['Интеллект', 'M12 2 4 12l8 10 8-10z M4 12h16 M12 2v20'],
};
const lock = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>';
const attrIcon = (key) => `<svg class="pick-attr ${key}" viewBox="0 0 24 24" role="img"
  aria-label="${ATTRIBUTE[key][0]}"><path d="${ATTRIBUTE[key][1]}"/></svg>`;
const heroTile = (hero) => `<button type="button" class="pick-hero" data-hero="${hero.id}" aria-pressed="false">
  <img src="${hero.portrait}" alt=""><span class="pick-hero-name">${attrIcon(hero.primaryAttribute)} ${hero.name}</span>
  ${hero.comingSoon ? `<small>${lock} ${heroAvailability(hero)}</small>` : ''}
</button>`;
const abilityTile = (ability, innate) => `<li>
  <img src="${ability.icon}" alt=""><div><strong>${ability.name}</strong>
  ${innate ? '<small>Врождённая</small>' : ''}</div><span>${ability.description}</span>
</li>`;

export const mirrorOption = (name) =>
  `<label class="mirror-option"><input name="${name}" type="checkbox" checked> Только на одинаковых героях</label>`;

export function createHeroPick(root, { network = false, onConfirm, onPick = () => {} }) {
  const slotNames = network ? ['Ваш герой'] : ['Ваш герой', 'Герой бота'];
  root.innerHTML = `<div class="pick-roster">
    <div class="pick-slots">${slotNames.map((name, slot) =>
      `<button type="button" data-pick-slot="${slot}"><span>${name}</span><strong></strong></button>`).join('')}
      ${network ? '' : '<div class="pick-bot-status" hidden><span>Герой бота</span><strong>Случайный выбор</strong></div>'}</div>
    <div class="pick-grid">${Object.values(HEROES).map(heroTile).join('')}</div>
  </div>
  <section class="pick-preview" aria-label="Предпросмотр героя"></section>
  <div class="pick-footer">
    <button type="button" class="start-match pick-confirm"></button>
    <span class="pick-hint" id="${network ? 'network' : 'local'}-pick-hint"></span>
  </div>`;
  const slots = [...root.querySelectorAll('[data-pick-slot]')];
  const cards = root.querySelectorAll('[data-hero]');
  const botStatus = root.querySelector('.pick-bot-status');
  const preview = root.querySelector('.pick-preview');
  const confirm = root.querySelector('.pick-confirm');
  const hint = root.querySelector('.pick-hint');
  confirm.setAttribute('aria-describedby', hint.id);
  let picks, active, previewId, mirrorOnly, ready, randomBot;

  function draw() {
    const hero = getHeroDef(previewId);
    if (!network) {
      slots[1].hidden = mirrorOnly || randomBot;
      botStatus.hidden = mirrorOnly || !randomBot;
      slots[0].querySelector('span').textContent = mirrorOnly ? 'Общий герой' : 'Ваш герой';
    }
    for (const [index, slot] of slots.entries()) {
      slot.setAttribute('aria-pressed', String(index === active));
      slot.disabled = network;
      slot.querySelector('strong').textContent = getHeroDef(picks[index]).name;
    }
    for (const card of cards) card.setAttribute('aria-pressed', String(card.dataset.hero === hero.id));
    if (preview.dataset.hero !== hero.id) {
      preview.dataset.hero = hero.id;
      preview.innerHTML = `<div class="pick-identity"><img src="${hero.portrait}" alt=""><div><h2>${hero.name}</h2>
        <p>${attrIcon(hero.primaryAttribute)} ${ATTRIBUTE[hero.primaryAttribute][0]} · ${hero.attackType === 'melee' ? 'Ближний бой' : 'Дальний бой'}</p>
        </div></div><ul class="pick-abilities">${abilityTile(hero.innate, true)}
        ${Object.values(hero.abilities).map((ability) => abilityTile(ability, false)).join('')}</ul>`;
    }
    confirm.textContent = network ? ready ? 'Снять готовность' : 'Готов' : 'Начать дуэль';
    confirm.disabled = !ready && !hero.playable;
    hint.textContent = heroAvailability(hero);
  }
  function reset(options = {}) {
    mirrorOnly = !network && (options.mirrorOnly ?? true);
    ready = options.ready ?? false;
    randomBot = options.randomBot ?? false;
    picks = [options.heroId ?? DEFAULT_HERO_ID, DEFAULT_HERO_ID];
    active = 0;
    previewId = picks[0];
    draw();
  }
  root.addEventListener('click', (event) => {
    const card = event.target.closest('[data-hero].pick-hero');
    const slot = event.target.closest('[data-pick-slot]');
    if (slot && !slot.hidden) {
      active = Number(slot.dataset.pickSlot);
      previewId = picks[active];
    } else if (card) {
      previewId = card.dataset.hero;
      if (isHeroPlayable(previewId) && !ready) {
        picks[active] = previewId;
        onPick(previewId);
      }
    } else return;
    draw();
  });
  confirm.onclick = () => onConfirm(network ? { heroId: picks[0], ready: !ready } : {
    radiantHeroId: picks[0],
    direHeroId: mirrorOnly ? picks[0] : randomBot ? undefined : picks[1],
    mirrorOnly,
  });
  reset();
  return {
    reset,
    setMirror(value) {
      if (network) return;
      mirrorOnly = value;
      if (mirrorOnly && active === 1) {
        active = 0;
        previewId = picks[0];
      }
      draw();
    },
    sync(options) {
      ready = options.ready;
      picks[0] = options.heroId;
      draw();
    },
  };
}
