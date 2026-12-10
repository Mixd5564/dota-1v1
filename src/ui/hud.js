import {
  ABILITY_SLOTS, canLevelUpAbility, describeFeast,
  getAbilityStats, nextAbilityLevelRequirement, soulDamage, soulDamagePerSoul,
} from '../engine/abilities.js';
import { AGHANIM, BACKPACK_ACTIVATION_DELAY, BACKPACK_SIZE, FEAST, FOUNTAIN_REJUVENATION, GLYPH, GAME_VERSION, hasActiveScepter,
  HASTE_MOVE_SPEED, INVENTORY_SIZE, isWtfMode, NECROMASTERY, WIN_CONDITIONS } from '../engine/config.js';
import { hasBackdoor, isStructure, isStructureInvulnerable, STRUCTURE_LABELS } from '../engine/structures.js';
import { DEFAULT_HERO_ID, getHeroDef } from '../engine/heroes/index.js';
import { graftPerStack, graftStrength, isPudge, PUDGE } from '../engine/heroes/pudge.js';
import { canCastPudge, isRestrained } from '../engine/heroes/pudgeCombat.js';
import { canBoostCourier } from '../engine/courier.js';
import { GLYPH_DURATION, GLYPH_COOLDOWN, canActivateGlyph, glyphCooldown } from '../engine/glyph.js';
import { getAttackSpeed, getAttribute, getFrostAttackTimeFactor, getMagicResistanceBreakdown } from '../engine/attributes.js';
import { ITEMS, getAttributeBonuses, getSellPrice, hasPendingShard, isInBaseShop, isItemReserved } from '../engine/items.js';
import { getAttackDamage, getEffectiveArmor, getEffectiveHpRegen, getEffectiveManaRegen, getManaCost, getMoveSpeed } from '../engine/modifiers.js';
import { distanceBetween } from '../engine/movement.js';
import { NEUTRAL_VARIANTS } from '../engine/neutrals.js';
import { getLevelProgress } from '../engine/progression.js';
import { RUNES, getNextRuneInfo } from '../engine/runes.js';
import { canCastTp, TP_COOLDOWN, TP_MANA } from '../engine/tp.js';
import { getSoulLimit, getTalentBonus } from '../engine/talents.js';
import { getInspectableUnit } from '../engine/vision.js';
import { createShop, heroItemDescription, itemStatsText, shopMarkup } from './shop.js';
import { createSettingsStore, formatBindLabel } from '../settings/settingsStore.js';
import { createSettingsModal, SETTINGS_MARKUP } from './settingsModal.js';
import { attachIconFallbacks, getItemIcon, iconMarkup, ICONS, setIcon } from './icons.js';
import { ABILITY_LABELS, escapeLabel } from './labels.js';
import { createQuickbuyPanel, QUICKBUY_MARKUP } from './quickbuyPanel.js';
import { MATCH_RESULTS_MARKUP, renderMatchResults } from './matchResults.js';
import { formatMatchClock } from './matchClock.js';
import { createSandboxPanel, SANDBOX_MARKUP } from './sandboxPanel.js';
import { FULLSCREEN_BUTTON } from './fullscreen.js';
import { createTalentPanel, TALENT_MARKUP } from './talentPanel.js';
import { bindPress } from './mobileInput.js';
import { MOBILE_ICONS } from './mobileIcons.js';
import { castSectorPath, getCastProgress } from './castProgress.js';
import { getAbilityScale, getInnateScale, primaryAttribute, scaleMarkup } from './abilityScales.js';
import { mobileSkillsMarkup } from './mobileSkills.js';

const DEBUG_INTERVAL_MS = 100;
const compactDecimal = (value) => Number(value.toFixed(1));
export const formatRegen = (rate) => `${rate >= 0 ? '+' : ''}${rate.toFixed(1)}`;
const SOUL_STAGES = NECROMASTERY.damageLevels.map((level) => ({ level, damage: soulDamagePerSoul({ level }) }));
const AGHANIM_ITEMS = [AGHANIM.scepter.id, AGHANIM.shard.id];
const AGHANIM_EMBLEM = `
  <svg class="aghanim-emblem" viewBox="0 0 42 46" aria-hidden="true" focusable="false">
    <defs>
      <radialGradient id="aghanim-medallion" cx=".35" cy=".27" r=".82">
        <stop stop-color="#285b83"/><stop offset="1" stop-color="#091b33"/>
      </radialGradient>
      <linearGradient id="aghanim-crystal" x2=".95" y2="1">
        <stop stop-color="#d8fbff"/><stop offset=".5" stop-color="#38c8ff"/><stop offset="1" stop-color="#185dca"/>
      </linearGradient>
    </defs>
    <g class="aghanim-icon aghanims-scepter" data-field="aghanim-icon-ultimate_scepter">
      <circle class="aghanim-medallion" cx="21" cy="17" r="15.5"/>
      <path class="aghanim-rim" d="M8.8 17a12.2 12.2 0 0 1 24.4 0M11 23.8a12 12 0 0 0 20 0"/>
      <path class="aghanim-glyph" d="m21 6 4.3 5.3-2.7 5.1v8.5l-1.6 2-1.6-2v-8.5l-2.7-5.1Z"/>
      <path class="aghanim-facet" d="m21 6 .1 8 4.2-2.7m-6 7.3 1.7 1.5 1.6-1.5"/>
    </g>
    <g class="aghanim-icon aghanims-shard" data-field="aghanim-icon-aghanims_shard">
      <path class="aghanim-glyph" d="m7 29 9.5 3.6 5-4.1 5.3 3.5L35 28l-4.5 9.4-9.2 7.3L12 37.9Z"/>
      <path class="aghanim-facet" d="m7 29 14.3 15.7 13.7-16.7M16.5 32.6l4.8 12.1 5.5-12.7m-5.3-3.5-.2 16.2"/>
    </g>
  </svg>`;
const isScepter = (item) => item?.id === AGHANIM.scepter.id;
const defaultHero = getHeroDef(DEFAULT_HERO_ID);
const heroDefinition = (id) => getHeroDef(id) ?? defaultHero;
const abilityIcon = (slot) => slot === 'D' ? 'feast' : slot === 'P' ? 'D' : slot;
const iconKey = (path, key) => ICONS[key] === path ? key : path;
const UNIT_LABELS = { tower: 'Башня T1', courier: 'Курьер', melee: 'Крип ближнего боя', ranged: 'Крип дальнего боя' };

function courierStatus(courier, hero) {
  if (!courier.alive) return `Мёртв ${Math.ceil(courier.respawnTimer)}с`;
  if (courier.status === 'delivering') return distanceBetween(courier, hero) <= 180 ? 'Доставляет' : 'Летит';
  return courier.status === 'returning' ? 'Возврат' : 'На базе';
}

const RUNE_LABELS = { water: 'Water Rune', dd: 'Double Damage', haste: 'Haste', regen: 'Regeneration', arcane: 'Arcane', shield: 'Shield', invis: 'Invisibility' };
const SHIELD_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 21 6v6c0 4-3.5 7.5-9 10-5.5-2.5-9-6-9-10V6z"/><path d="m8 12 3 3 5-6"/></svg>';
const STAT_ICONS = {
  attackSpeed: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 13V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-6a1.5 1.5 0 0 1 3 0v7-4a1.5 1.5 0 0 1 3 0v8l-3 5H9l-5-7a1.5 1.5 0 0 1 2-2l1 1Z"/></svg>',
  magic: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 19v-4a9 9 0 0 1 18 0v4Zm4 0v-4a5 5 0 0 1 10 0v4M12 3V1M5 6 3 4m16 2 2-2"/></svg>',
  str: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 20v-4l-3-4V8l3-1 2-4h3l1 2 3-2 2 2h3l1 3v6l-4 4v2Zm0-9 5 3 3-3-6-4m4-2v4m5-4v4"/></svg>',
  agi: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3 8 8l2 4-7 9 13-7-2-3Zm-11 9 4-1"/></svg>',
  int: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 5 8v8l7 6 7-6V8Zm0 0v20M5 8l7 4 7-4M5 16l7-4 7 4"/></svg>',
  damage: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m21 3-2 7-8 8-5-5 8-8 7-2Z"/><path d="m14 10 5-5M4 13l7 7M7 17l-4 4"/></svg>',
  armor: SHIELD_ICON,
  speed: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3h8v8l2 4 3 1v4H3v-4l5-3V3Z"/><path d="M8 7h8M8 11h8M4 17h15"/></svg>',
};
const HERO_ATTRIBUTE_DETAILS = {
  str: ['Сила', '+22 здоровья и +0,1 восстановления HP за очко'],
  agi: ['Ловкость', '+1 урона основного атрибута, +1 скорости атаки и +⅙ брони за очко'],
  int: ['Интеллект', '+12 маны, +0,05 восстановления маны и +0,1% сопротивления магии за очко'],
};
const percent = (fraction) => `${Number((fraction * 100).toFixed(2))}%`;
const EFFECTS = {
  glyph: ['Укрепление', null, GLYPH_DURATION, 'Постройки и линейные крипы временно защищены.'],
  invulnerable: ['Неуязвимость', null, null, 'Защита от урона.'],
  backdoor: ['Защита от бэкдора', null, null, 'Урон снижен на 50%. Постройка восстанавливает до 90 HP/с, пока рядом нет вражеских линейных крипов.'],
  fountainSwipes: ['Нарастающий урон Фонтана', 'fountain', 5, 'Следующий выстрел наносит +3 урона за каждый стак.', true],
  fountainRejuvenation: ['Восстановление фонтана', 'fountain', FOUNTAIN_REJUVENATION.duration, '+5% макс. HP и +6% макс. маны в секунду.'],
  dd: [RUNE_LABELS.dd, 'bottle_dd', RUNES.dd.duration, '+100% к базовому урону.'],
  haste: [RUNE_LABELS.haste, 'bottle_haste', RUNES.haste.duration, `Скорость передвижения ${HASTE_MOVE_SPEED}. Замедления не действуют.`],
  regen: [RUNE_LABELS.regen, 'bottle_regen', RUNES.regen.duration, '+6% макс. HP и маны в секунду. Урон вражеского героя, крипа, нейтрала или башни прерывает эффект.'],
  arcane: [RUNE_LABELS.arcane, 'bottle_arcane', RUNES.arcane.duration, '−30% к расходу маны и −25% ко времени перезарядки способностей и предметов.'],
  shield: [RUNE_LABELS.shield, 'bottle_shield', RUNES.shield.duration, 'Барьер поглощает урон, пока сохраняется его прочность.'],
  invis: [RUNE_LABELS.invis, 'bottle_invis', RUNES.invis.duration + RUNES.invis.fade, 'Невидимость активируется через 2 с. Атака и каст её снимают. True Sight раскрывает героя.'],
  phase: ['Phase', 'phase_boots', ITEMS.phase_boots.duration, ITEMS.phase_boots.description],
  basilius: ['Basilius Aura', 'arcane_boots', null, '+1 маны в секунду.'],
  bottle: ['Bottle', 'bottle_3', ITEMS.bottle.buff.remaining, '+40 HP и +22 маны в секунду.'],
  tango: [ITEMS.tango.name, 'tango', ITEMS.tango.buff.remaining, ITEMS.tango.description],
  salve: [ITEMS.salve.name, 'salve', ITEMS.salve.buff.remaining, ITEMS.salve.description],
  razeStack: [ABILITY_LABELS.Q, 'Q', 7, 'Замедляет и усиливает следующие попадания разлома.', true],
  fear: ['Страх', 'fear', null, 'Герой теряет управление и бежит к своему Фонтану.', true],
  clarity: [ITEMS.clarity.name, 'clarity', ITEMS.clarity.buff.remaining, ITEMS.clarity.description],
  requiemSlow: [ABILITY_LABELS.R, 'R', 2.5, 'Скорость передвижения снижена на 25%.', true],
  feast: [FEAST.name, 'feast', FEAST.duration, FEAST.description],
  cyclone: ['Cyclone', 'cyclone', 2.5, 'Герой поднят в воздух и неуязвим.', true],
  blood_grenade: ['Blood Grenade', 'blood_grenade', 5, '15 маг. урона в секунду и −15% скорости передвижения.', true],
  neutralFrost: ['Морозная атака', null, 1.5, '−25% скорости передвижения и −25 скорости атаки.', true],
  neutralSpeedAura: ['Аура скорости', null, null, '+12% скорости передвижения.'],
  neutralManaAura: ['Аура маны', null, null, '+2,5 маны в секунду.'],
  presence: [ABILITY_LABELS.D, 'P', null, 'Броня снижена, пока герой в зоне вражеской ауры.', true],
  rot: ['Rot', PUDGE.abilities.W.icon, null, 'Ядовитая аура включена.'],
  rotSlow: ['Замедление Rot', PUDGE.abilities.W.icon, null, 'Скорость снижена, пока цель в зоне Rot.', true],
  fleshHeap: ['Flesh Heap', PUDGE.abilities.E.icon, 7, 'Блокирует часть каждого попадания.'],
  dismember: ['Dismember', PUDGE.abilities.R.icon, null, 'Поддерживает укус и восстанавливает здоровье.'],
  dismembered: ['Укус', PUDGE.abilities.R.icon, null, 'Оглушает и удерживает жертву.', true],
  hookPull: ['Meat Hook', PUDGE.abilities.Q.icon, null, 'Оглушает на время притягивания.', true],
};

function itemType(item) {
  if (item.recipeFor) return 'Свиток рецепта';
  if (item === ITEMS[AGHANIM.shard.id]) return 'Постоянное улучшение';
  const active = item.maxCharges || item.treadAttr || item.treeRange || item === ITEMS.blink_dagger
    || item.manaCost || item === ITEMS.phase_boots || item === ITEMS.arcane_boots || (item.charges && item !== ITEMS.infused_raindrops);
  return active ? (item.stats || item.attributes ? 'Активный и пассивный' : 'Активный предмет') : 'Пассивный предмет';
}

const ATTRIBUTE_LABELS = { all: 'ко всем атрибутам', str: 'к силе', agi: 'к ловкости', int: 'к интеллекту' };
const TREAD_LABELS = { str: 'Сила', agi: 'Ловкость', int: 'Интеллект' };
const STAT_LABELS = { maxHp: 'здоровья', hpRegen: 'реген. HP', attackDamage: 'урона', armor: 'брони',
  attackSpeed: 'к скорости атаки', maxMana: 'маны', manaRegen: 'реген. MP' };

function attributeMarkup(spec, mode = spec?.treadAttr) {
  if (!spec?.attributes) return '';
  const rows = Object.entries(spec.attributes).map(([attribute, points]) => {
    const bonuses = getAttributeBonuses({ [attribute]: points });
    const breakdown = Object.entries(bonuses).map(([stat, value]) =>
      `+${stat === 'hpRegen' ? value.toFixed(1) : Number(value.toFixed(2))} ${STAT_LABELS[stat]}`).join(', ');
    return `<div class="attribute-row${mode === attribute ? ' current-attribute' : ''}">
      <b>+${points} ${ATTRIBUTE_LABELS[attribute]}</b>
      <p class="attribute-breakdown">${breakdown}</p>
    </div>`;
  });
  return rows.join('') + '<small class="attribute-hint">Удерживайте ALT для подробностей</small>';
}

function treadDescription(item) {
  return item?.treadAttr ? `${TREAD_LABELS[item.treadAttr]} +${ITEMS.power_treads.attributes[item.treadAttr]}` : '';
}

function saleLabel(item) {
  if (item.id === AGHANIM.shard.id) return 'Поглощается при получении';
  const seconds = Math.ceil(item.fullSellTimer ?? 0);
  return `ПКМ · Продать за ${Math.floor(getSellPrice(item))} зол. (${seconds ? `100% · ${seconds}с` : '50%'})`;
}

function drawAttributes(element, spec, mode) {
  if (element.attributeSpec === spec && element.attributeMode === mode) return;
  element.attributeSpec = spec;
  element.attributeMode = mode;
  element.innerHTML = attributeMarkup(spec, mode);
}

const renderedText = new WeakMap();
function setText(element, value) {
  const next = String(value);
  if (renderedText.get(element) === next) return;
  renderedText.set(element, next);
  if (String(element.textContent) !== next) element.textContent = value;
}

function setAttribute(element, name, value) {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}

function drawCooldown(target, timer, remaining, duration) {
  target.cooldownPeak = remaining > 0 ? Math.max(remaining, target.cooldownPeak ?? 0) : 0;
  const peak = duration ?? target.cooldownPeak;
  const sweep = peak ? Math.round(200 * remaining / peak) / 2 : 0;
  if (target.cooldownSweep !== sweep) {
    target.cooldownSweep = sweep;
    target.style.setProperty('--sweep', `${sweep}%`);
  }
  timer.hidden = remaining <= 0;
  setText(timer, remaining > 0 ? Math.ceil(remaining) : '');
}

function castMarkup(slot) {
  return `<span class="cast-progress" data-field="cast-${slot}" aria-hidden="true" hidden>
    <svg viewBox="0 0 100 100" preserveAspectRatio="none"><path fill="#42ed759c"/></svg>
  </span>`;
}

function describe(slot, stats) {
  if (slot === 'D') return describeFeast(stats);
  if (slot === 'P') {
    const reduction = stats.rank ? `−${stats.armorReduction} брони` : '0 брони · не изучена';
    return `Вражеские герои и крипы${stats.affectsBuildings ? ', включая вражеские постройки' : ''} в радиусе ${stats.radius} px\nСнижение: ${reduction}`;
  }
  if (slot === 'R') return `${stats.damage} урона и ${stats.fearDuration.toFixed(1)} с страха за волну (до ${stats.fearCap.toFixed(2)} с). Число волн зависит от запаса душ.`;
  return `${stats.damage} урона и +${stats.stackDamage} за каждый стак.\nДальность ${stats.distance} px · радиус ${stats.radius} px`;
}

function describePudge(slot, stats) {
  if (slot === 'Q') return `${compactDecimal(stats.damage)} чистого урона · дальность ${stats.range}, радиус захвата ${stats.radius}.\nРуна возвращает затраченную ману.`;
  if (slot === 'W') return `${compactDecimal(stats.dps)} маг. урона/с · радиус ${compactDecimal(stats.radius)} · −${Math.round(stats.slow * 100)}% скорости.`;
  if (slot === 'E') return `Блокирует ${compactDecimal(stats.block)} урона за попадание в течение ${compactDecimal(stats.duration)} с.`;
  return `${compactDecimal(stats.dps)} маг. урона/с и лечение · ${compactDecimal(stats.duration)} с на герое, ${compactDecimal(stats.creepDuration)} с на крипе.\nДальность ${compactDecimal(stats.range)}.`;
}

function drawAbilityScale(element, rows) {
  const markup = scaleMarkup(rows);
  if (element.scaleMarkup === markup) return;
  element.scaleMarkup = markup;
  element.innerHTML = markup;
}

export function createHUD(root, engine, onRematch = () => {}, {
  settings = createSettingsStore(), onSettingsOpen = () => {},
  onUseItem = (slot) => engine.useItem(engine.state.hero.id, slot),
  onUseAbility = (slot) => engine.castAbility(engine.state.hero.id, slot),
  onSoundTest = () => {},
  onPauseChange = () => {}, onTp = () => {}, isTpAiming = () => false, onMenu = () => {}, isMenuOpen = () => false,
  isMobile = () => false, onShopChange = () => {}, onSandboxTravel = onRematch,
} = {}) {
  root.innerHTML = `
    <canvas id="minimap" class="minimap" aria-label="Мини-карта"></canvas>
    <button type="button" class="glyph-button" aria-label="Укрепление"
      title="${GLYPH_DURATION}с на постройки · ${GLYPH.creepDuration}с на крипов · КД заряда ${GLYPH_COOLDOWN / 60} мин · до ${GLYPH.maxCharges} зарядов">
      ${SHIELD_ICON}<small data-field="glyph-charges"></small><kbd data-field="bind-glyph"></kbd>
    </button>
    <section class="match-score" aria-label="Счёт и время матча">
      <span class="score-portrait light">${iconMarkup('portrait', '', 'radiant-portrait')}<small data-field="radiant-death"></small></span>
      <span class="score-portrait dark">${iconMarkup('portrait', '', 'dire-portrait')}<small data-field="dire-death"></small></span>
      <span class="day-emblem" data-field="day-emblem" role="img" aria-label="День">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <g class="sun-icon"><circle cx="12" cy="12" r="4.3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2m0-14-2 2M7 17l-2 2"/></g>
          <path class="moon-icon" d="M15 3a9 9 0 1 0 6 13 8 8 0 0 1-6-13Z"/>
        </svg>
      </span>
      <strong class="radiant-score" data-field="radiant-score">0</strong>
      <time data-field="match-clock">00:00</time>
      <strong class="dire-score" data-field="dire-score">0</strong>
    </section>
    <div class="match-status">
      <div class="match-countdowns">
        <small class="match-condition" data-field="match-condition" hidden></small>
        <span class="rune-countdown" data-field="rune-countdown" hidden></span>
        <span class="rune-countdown" data-field="day-countdown" hidden></span>
      </div>
      <div class="hud-telemetry">
        <div class="debug-panel" aria-label="Debug" hidden>
          <span data-field="debug-version">v${GAME_VERSION}</span>
          <span data-field="debug-fps" hidden></span>
        </div>
        <output class="performance-counter" aria-label="FPS, время кадра и вызовы отрисовки" aria-live="off" hidden>
          <span></span><span class="performance-detail"><span></span><span></span></span>
        </output>
        <span data-field="debug-ping" title="Пинг" hidden></span>
      </div>
    </div>
    <div class="quick-pause" hidden>
      <span role="status">ПАУЗА · F9</span>
      <button type="button">Продолжить</button>
    </div>
    <section class="match-tools" aria-label="Настройки и крипстат">
      <button type="button" class="settings-button" title="Настройки" aria-label="Настройки"
        aria-haspopup="dialog" aria-controls="game-settings">
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor"
          stroke-width="1.6" stroke-linejoin="round" aria-hidden="true">
          <path d="M9.5 3h5l.5 3 2 1 3-.8 2 3.5-2.5 2.3 2.5 2.3-2 3.5-3-.8-2 1-.5 3h-5L9 18l-2-1-3 .8-2-3.5L4.5 12 2 9.7l2-3.5 3 .8 2-1z"/>
          <circle cx="12" cy="12" r="3"/>
        </svg>
      </button>
      <button type="button" class="sound-toggle" aria-label="Без звука" aria-pressed="false">
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6"
          stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M3 9h4l5-4v14l-5-4H3z"/>
          <path class="sound-waves" d="M15 9q4 3 0 6m2-9q7 6 0 12"/>
          <path class="sound-off-line" d="m4 20 16-16"/>
        </svg>
      </button>
      ${FULLSCREEN_BUTTON}
      <div class="creep-score"><span>LH/DN</span> <strong data-field="creepScore"></strong></div>
    </section>
    ${SANDBOX_MARKUP}
    <div class="hero-console" data-duelist="${defaultHero.id}" data-primary-attribute="${defaultHero.primaryAttribute}">
      <span class="inspection-label" data-field="inspection-label" hidden>ОСМОТР · F1 — свой герой</span>
      <div class="hero-effects" aria-label="Эффекты героя">
        <div class="hero-effect innate-effect" data-effect="innate" hidden>
          <button type="button" class="effect-icon" aria-label="Врождённая способность" aria-describedby="effect-tip-innate">
            ${iconMarkup('innate', '', 'innate-effect-icon')}<small data-field="souls"></small>
          </button>
            <div class="ability-tooltip innate-tooltip" id="effect-tip-innate" role="tooltip">
              <div class="innate-tooltip-heading">
                ${iconMarkup('innate', '', 'innate-icon')}
                <div><strong data-field="innate-name">${escapeLabel(defaultHero.innate.name)}</strong><small>ВРОЖДЁННАЯ СПОСОБНОСТЬ</small></div>
              </div>
              <p class="graft-tooltip" data-field="graft-detail"></p>
              <div class="ability-scale graft-tooltip" data-field="graft-scale"></div>
              <p>Добивания, денаи и убийства героев дают души. Каждая душа увеличивает урон атаки.</p>
              <dl class="innate-current">
                <div><dt>Души</dt><dd data-field="soul-total"></dd></div>
                <div><dt>Бонус к урону</dt><dd data-field="soul-damage-bonus"></dd></div>
              </dl>
              <dl class="innate-parameters">
                <div><dt>Урон за душу</dt><dd data-field="soul-unit-damage"></dd></div>
                <div><dt>Максимум душ</dt><dd data-field="soul-limit">${NECROMASTERY.limit}</dd></div>
                <div><dt>За крипа / героя</dt><dd data-field="soul-gain">${NECROMASTERY.creepSouls} / ${NECROMASTERY.heroSouls}</dd></div>
                <div><dt>Потеря при смерти</dt><dd>${NECROMASTERY.deathLossFraction * 100}% с округлением вниз</dd></div>
              </dl>
              <small class="innate-stages-label">Урон за душу по уровню героя</small>
              <ol class="innate-stages">
                ${SOUL_STAGES.map(({ level, damage }) => `
                  <li data-field="soul-stage-${level}"><small>Ур. ${level}</small><b>+${damage}</b></li>`).join('')}
              </ol>
            </div>
        </div>
        ${Object.entries(EFFECTS).map(([id, [name, icon, , description, debuff]]) => `
          <div class="hero-effect${debuff ? ' debuff' : ''}" data-effect="${id}" hidden>
            <button type="button" class="effect-icon" aria-label="${escapeLabel(name)}" aria-describedby="effect-tip-${id}">
              ${icon ? iconMarkup(icon) : SHIELD_ICON}<small data-field="time-${id}"></small>
            </button>
            <div class="ability-tooltip" id="effect-tip-${id}" role="tooltip">
              <strong>${escapeLabel(name)}</strong><small>${debuff ? 'Дебафф' : 'Бафф'}</small><span>${description}</span><span data-field="effect-remaining-${id}"></span>
            </div>
          </div>`).join('')}
      </div>
      <section class="hero-identity" id="hero-hud-stats" aria-label="Характеристики">
        <div class="mobile-stats-tabs mobile-only" role="group" aria-label="Панель героя">
          <button type="button" class="mobile-stats-overview-tab" aria-pressed="true">Статы</button>
          <button type="button" class="mobile-stats-skills-tab" aria-pressed="false" aria-controls="hero-hud-skills">Скиллы</button>
          <button type="button" class="mobile-stats-close" aria-label="Закрыть статы">×</button>
        </div>
        <section class="mobile-stats-skills mobile-only" id="hero-hud-skills" aria-label="Скиллы героя" tabindex="0" hidden></section>
        <header class="portrait-heading">
          <strong data-field="unit-name">${escapeLabel(defaultHero.name)}</strong>
          <span data-field="level"></span>
        </header>
        <div class="hero-emblem" aria-label="Портрет героя">
          <div class="portrait-frame">
            ${iconMarkup('portrait', '', 'unit-portrait')}
            <span class="respawn-countdown" data-field="respawn-countdown" hidden>
              <strong data-field="respawn-seconds"></strong><small>ВОЗРОЖД.</small>
            </span>
          </div>
          <button type="button" class="level-medallion" aria-describedby="level-xp-tooltip">
            <svg viewBox="0 0 34 34" aria-hidden="true">
              <circle class="xp-track" cx="17" cy="17" r="15"/>
              <circle class="xp-progress" data-field="xp-ring" cx="17" cy="17" r="15" pathLength="100" stroke-dasharray="0 100" transform="rotate(-90 17 17)"/>
            </svg>
            <b data-field="levelBadge"></b>
          </button>
          <div class="xp-tooltip" id="level-xp-tooltip" data-field="xp-tooltip" role="tooltip"></div>
        </div>
        <div class="hero-stat-list" tabindex="0" aria-describedby="hero-stat-tip">
          <span aria-label="Урон атаки" data-short="Урон">${STAT_ICONS.damage}<b data-field="damage"></b></span>
          <span aria-label="Скорость атаки" data-short="Скор. атаки">${STAT_ICONS.attackSpeed}<b data-field="attack-speed"></b></span>
          <span aria-label="Броня" data-short="Броня">${STAT_ICONS.armor}<b data-field="armor"></b></span>
          <span aria-label="Сопротивление магии" data-short="Маг. резист">${STAT_ICONS.magic}<b data-field="magic-resistance"></b></span>
          <span aria-label="Скорость передвижения" data-short="Скор. движ.">${STAT_ICONS.speed}<b data-field="speed"></b></span>
          <div class="ability-tooltip" id="hero-stat-tip" role="tooltip"><strong>Боевые характеристики</strong>
            <span data-field="stats-detail"></span>
          </div>
        </div>
        <div class="hero-attributes" tabindex="0" aria-describedby="hero-attributes-tip">
          ${Object.entries(HERO_ATTRIBUTE_DETAILS).map(([key, [title]]) =>
            `<span class="hero-attribute ${key}" aria-label="${title}">${STAT_ICONS[key]}<b data-field="hero-${key}"></b></span>`).join('')}
          <div class="ability-tooltip" id="hero-attributes-tip" role="tooltip"><strong>Атрибуты героя</strong>
            <span data-field="primary-attribute-label">Основной атрибут — ${HERO_ATTRIBUTE_DETAILS[defaultHero.primaryAttribute][0]}</span>
            ${Object.entries(HERO_ATTRIBUTE_DETAILS).map(([key, [, detail]]) =>
              `<span><b data-field="${key}-breakdown"></b><br>${detail}</span>`).join('')}
          </div>
        </div>
        <dl class="mobile-stats-status mobile-only">
          <div><dt>Aghanim’s Scepter</dt><dd data-field="mobile-scepter"></dd></div>
          <div><dt>Aghanim’s Shard</dt><dd data-field="mobile-shard"></dd></div>
          <div><dt>Врождённая</dt><dd data-field="mobile-innate"></dd></div>
        </dl>
      </section>
      <section class="hero-actions" aria-label="Способности и ресурсы">
        <div class="ability-grid">
          ${TALENT_MARKUP}
          <div class="ability innate">
            <button type="button" class="innate-medallion" aria-label="${escapeLabel(defaultHero.innate.name)}" aria-describedby="ability-tip-innate">
              ${iconMarkup('innate', 'innate-portrait', 'innate-button-icon')}
            </button>
            <div class="ability-tooltip" id="ability-tip-innate" role="tooltip">
              <strong data-field="innate-button-name"></strong>
              <span data-field="innate-description"></span>
              <div class="ability-scale" data-field="innate-scale"></div>
            </div>
          </div>
          ${ABILITY_SLOTS.map((slot) => {
            const name = escapeLabel(defaultHero.abilities[slot].name);
            return `
              <div class="ability" data-slot="${slot}">
                <button type="button" class="ability-upgrade" aria-label="Прокачать: ${name}" hidden>+</button>
                <button type="button" class="ability-icon" aria-label="${name}, ${slot}" aria-describedby="ability-tip-${slot}">
                  ${iconMarkup(abilityIcon(slot))}
                  ${slot === 'P' ? '' : `<kbd class="ability-hotkey" data-field="bind-ability${slot}"></kbd>`}
                  <span class="cooldown"></span>${slot !== 'P'
                    ? `${castMarkup(slot)}<small class="mana-cost"></small>` : ''}
                </button>
                <div class="ability-rank" aria-hidden="true"></div>
                <div class="ability-tooltip" id="ability-tip-${slot}" role="tooltip">
                  <strong>${name}</strong><small>${slot === 'P' ? 'Пассивная' : 'Активная'}</small>
                  <div class="tooltip-costs" ${slot === 'P' ? 'hidden' : ''}><b data-field="mana-tip-${slot}"></b><b data-field="cooldown-tip-${slot}"></b></div>
                  <span></span>
                  <div class="ability-scale" data-field="ability-scale-${slot}"></div>
                </div>
              </div>`;
          }).join('')}
          <div class="aghanim-panel" tabindex="0" aria-label="Улучшения Аганима" aria-describedby="aghanim-tip">
            ${AGHANIM_EMBLEM}
            <div class="ability-tooltip" id="aghanim-tip" role="tooltip">
              ${AGHANIM_ITEMS.map((id) => `<section><strong>${iconMarkup(id)}${escapeLabel(ITEMS[id].name)}</strong>
                <small data-field="aghanim-status-${id}"></small><span data-field="aghanim-detail-${id}">${escapeLabel(ITEMS[id].description)}</span></section>`).join('')}
            </div>
          </div>
        </div>
        <div class="resource health" role="meter" aria-label="Здоровье"><i></i><span></span><small data-field="hp-regen"></small></div>
        <div class="resource mana" role="meter" aria-label="Мана"><i></i><span></span><small data-field="mana-regen"></small></div>
      </section>
      <section class="inventory-layout" aria-label="Предметы героя">
        <div class="inventory" aria-label="Инвентарь">
          ${Array.from({ length: INVENTORY_SIZE }, (_, index) => `
            <div class="inventory-cell">
              <button type="button" class="item-slot" data-item-slot="${index}" aria-describedby="item-tip-${index}">
                ${iconMarkup(null, '', `item-icon-${index}`)}
                <kbd data-field="bind-item${index}"></kbd><span class="cooldown" data-field="item-cooldown-${index}"></span>
                <small data-field="item-detail-${index}"></small>
              </button>
              <div class="ability-tooltip" id="item-tip-${index}" data-field="item-tooltip-${index}" role="tooltip" hidden>
                <strong data-field="item-${index}"></strong><small data-field="item-type-${index}"></small>
                <span data-field="item-description-${index}"></span>
                <span data-field="item-sale-${index}" class="item-sale"></span>
                <div data-field="attributes-item-${index}"></div>
              </div>
            </div>`).join('')}
        </div>
        <div class="backpack" aria-label="Рюкзак">
          ${Array.from({ length: BACKPACK_SIZE }, (_, index) => `
            <button type="button" class="item-slot" data-backpack-slot="${index}">
              ${iconMarkup(null, '', `backpack-icon-${index}`)}<small data-field="backpack-count-${index}"></small>
            </button>`).join('')}
        </div>
        <button type="button" class="item-slot tp-slot filled" aria-label="Town Portal Scroll" aria-describedby="tp-tip">
          <span class="tp-disc">${iconMarkup('tp_scroll')}<span class="tp-tint"></span><span class="cooldown" data-field="tp-cooldown"></span>
            ${castMarkup('TP')}</span>
          <kbd data-field="bind-tp"></kbd>
          <small class="tp-mana" data-field="tp-mana">${TP_MANA}</small><small data-field="tp-count"></small>
          <span class="ability-tooltip" id="tp-tip" role="tooltip"><strong>Town Portal Scroll</strong>
            <span>${ITEMS.tp_scroll.description}</span></span>
        </button>
      </section>
    </div>
    <aside class="economy-dock" aria-label="Экономика">
      <section id="item-shop" class="shop-panel" aria-label="Магазин" hidden>
        ${shopMarkup(attributeMarkup, itemType)}
      </section>
      <section class="stash-panel" aria-label="Тайник" hidden>
        <strong>Тайник</strong>
        <button type="button" class="stash-collect">Забрать всё</button>
        <div class="stash-slots">
          ${Array.from({ length: INVENTORY_SIZE }, (_, i) => `
            <button type="button" class="item-slot" data-stash-slot="${i}">
              ${iconMarkup(null, '', `stash-icon-${i}`)}<small data-field="stash-count-${i}"></small>
            </button>`).join('')}
        </div>
      </section>
      ${QUICKBUY_MARKUP}
      <button type="button" class="mobile-stats-toggle mobile-only" aria-controls="hero-hud-stats" aria-expanded="false">
        ${iconMarkup('portrait', '', 'mobile-stats-portrait')}<span>Статы</span>
      </button>
      <section class="economy-card" aria-label="Золото и курьер">
        <button type="button" class="shop-toggle" aria-controls="item-shop" aria-expanded="false" aria-describedby="economy-gold">
          <span data-field="shop-label"></span>
          <span class="gold-amount" id="economy-gold">${iconMarkup('gold')}<span class="mobile-only">${MOBILE_ICONS.gold}</span><strong data-field="gold"></strong></span>
        </button>
        <div class="courier-row">
          ${iconMarkup('courier', 'courier-portrait')}
          <div class="courier-readout">
            <strong data-field="courier-status"></strong>
            <div class="courier-health" role="meter" aria-label="Здоровье курьера" aria-valuemin="0"><i></i></div>
          </div>
          <button type="button" class="courier-button" aria-label="Доставить предметы курьером" title="Доставить предметы курьером">
            <span class="courier-desktop">Доставка</span>
            <span class="courier-mobile mobile-only">${MOBILE_ICONS.courier}<span>Курьер</span></span><kbd data-field="bind-courier"></kbd>
          </button>
          <button type="button" class="courier-return" title="Вернуть курьера на базу" aria-label="Вернуть курьера на базу">↩</button>
          <button type="button" class="courier-boost" title="Ускорить курьера" aria-label="Ускорить курьера">»</button>
        </div>
        <div class="courier-cargo" aria-label="Груз курьера" hidden></div>
      </section>
    </aside>
    ${MATCH_RESULTS_MARKUP}
    ${SETTINGS_MARKUP}`;

  root.addEventListener('contextmenu', (event) => event.preventDefault());
  attachIconFallbacks(root);
  const gear = root.querySelector('.settings-button');
  const soundToggle = root.querySelector('.sound-toggle');
  gear.addEventListener('pointerdown', (event) => event.stopPropagation());
  soundToggle.addEventListener('pointerdown', (event) => event.stopPropagation());
  soundToggle.addEventListener('click', (event) => {
    event.stopPropagation();
    settings.setOption('soundEnabled', !settings.getSettings().soundEnabled);
  });
  const fields = Object.fromEntries([...root.querySelectorAll('[data-field]')].map((el) => [el.dataset.field, el]));
  const innateEffect = root.querySelector('[data-effect="innate"]');
  const effects = Object.entries(EFFECTS).map(([id, [, , duration]]) =>
    ({ id, duration, badge: root.querySelector(`[data-effect="${id}"]`) }));
  const shopPanel = root.querySelector('.shop-panel');
  const shopToggle = root.querySelector('.shop-toggle');
  const endScreen = root.querySelector('.match-end');
  const rematch = root.querySelector('.match-replay');
  const swapRematch = root.querySelector('.swap-rematch');
  const drawQuickbuy = createQuickbuyPanel(root, engine, settings);
  let shopOpen = false;
  let quickPaused = false;
  let altPressed = false;
  let rangeHover = null;
  const pausePanel = root.querySelector('.quick-pause');
  const pauseLabel = pausePanel.querySelector('span');
  pausePanel.querySelector('button').addEventListener('click', toggleQuickPause);
  let shownResult = null;
  const matchTools = root.querySelector('.match-tools');
  const heroConsole = root.querySelector('.hero-console');
  const economyDock = root.querySelector('.economy-dock');
  const statsToggle = root.querySelector('.mobile-stats-toggle');
  const statsPanel = root.querySelector('#hero-hud-stats');
  const statsTab = root.querySelector('.mobile-stats-overview-tab');
  const skillsTab = root.querySelector('.mobile-stats-skills-tab');
  const skillsPanel = root.querySelector('.mobile-stats-skills');
  const sandboxPanel = createSandboxPanel(root, engine, onRematch, isMobile, () => {
    closeAbilityDescription();
    setMobileStats(false);
  }, onSandboxTravel);
  let inspectedId = null, inspectedForHero = null;
  const talentPanel = createTalentPanel(root, engine, () => Boolean(inspectedUnit()), settings);
  function inspect(id) {
    const next = getInspectableUnit(engine.state, id);
    if (inspectedId === (next?.id ?? null) && inspectedForHero === engine.state.hero) return;
    inspectedId = next?.id ?? null;
    inspectedForHero = engine.state.hero;
    rangeHover = null;
    talentPanel.close();
    resetItemDrag();
  }
  function inspectedUnit() {
    const unit = inspectedForHero === engine.state.hero ? getInspectableUnit(engine.state, inspectedId) : null;
    if (!unit && inspectedId) inspect(null);
    return unit;
  }
  const modal = createSettingsModal(root, settings, (open) => {
    syncOverlay();
    onSettingsOpen(open);
    if (!open && !isMenuOpen()) (engine.state.matchResult ? rematch : gear).focus();
  }, onSoundTest, onMenu, isMenuOpen);

  function syncOverlay() {
    const menuOpen = isMenuOpen();
    root.classList.toggle('game-ui-hidden', menuOpen);
    if (menuOpen || engine.state.matchResult) quickPaused = false;
    const blocked = modal.open || menuOpen || quickPaused;
    pausePanel.hidden = !quickPaused || modal.open;
    if (engine.state.mode !== 'multiplayer') setText(pauseLabel, isMobile() ? 'ПАУЗА' : 'ПАУЗА · F9');
    if (blocked) {
      rangeHover = null;
      setMobileStats(false);
      resetItemDrag();
      talentPanel.close();
    }
    engine.setPaused(blocked);
    if (blocked) setShopOpen(false);
    matchTools.inert = heroConsole.inert = economyDock.inert = endScreen.inert = blocked;
    sandboxPanel.setInert(blocked);
    if (menuOpen) {
      sandboxPanel.hide();
      shownResult = null;
      endScreen.hidden = true;
      altPressed = false;
      root.classList.toggle('alt-pressed', false);
      drawRuneCountdown();
    }
  }
  function drawRuneCountdown() {
    const badge = fields['rune-countdown'];
    const phaseBadge = fields['day-countdown'];
    badge.hidden = (!altPressed && !isMobile()) || isMenuOpen() || modal.open || quickPaused || Boolean(engine.state.matchResult);
    phaseBadge.hidden = badge.hidden;
    if (badge.hidden) return;
    const { type, remaining } = getNextRuneInfo(engine.state.matchTime);
    const time = formatMatchClock(Math.ceil(remaining)).replace(/^0(?=\d:)/, '');
    setText(badge, `${type === 'water' ? 'Руна воды' : 'Руна усиления'} · ${time}`);
    const { phase, timeUntilSwitch } = engine.state.dayNight;
    setText(phaseBadge, `${phase === 'day' ? 'Ночь' : 'День'} через ${formatMatchClock(Math.ceil(timeUntilSwitch)).replace(/^0(?=\d:)/, '')}`);
  }

  function toggleQuickPause() {
    if (modal.open || isMenuOpen() || engine.state.matchResult) return;
    if (engine.togglePause) { engine.togglePause(); onPauseChange(!engine.paused); return; }
    quickPaused = !quickPaused;
    syncOverlay();
    onPauseChange(quickPaused);
  }

  function trackRangeHover(element, descriptor) {
    element.addEventListener('mouseenter', () => { rangeHover = descriptor; });
    element.addEventListener('mouseleave', () => { if (rangeHover === descriptor) rangeHover = null; });
  }

  gear.addEventListener('click', (event) => {
    event.stopPropagation();
    modal.toggle();
  });

  function setShopOpen(open) {
    const previous = shopOpen;
    shopOpen = open && !engine.state.matchResult && !modal.open;
    shopPanel.hidden = !shopOpen;
    if (shopOpen && !previous) {
      closeAbilityDescription();
      setMobileStats(false);
    }
    if (!shopOpen && previous) drawShop.dismissDescription();
    if (!shopOpen && shopPanel.contains?.(root.ownerDocument?.activeElement)) root.ownerDocument.activeElement.blur();
    shopToggle.setAttribute('aria-expanded', String(shopOpen));
    if (previous !== shopOpen) onShopChange(shopOpen);
  }

  shopToggle.addEventListener('click', () => setShopOpen(!shopOpen));
  root.querySelector('.shop-close').addEventListener('click', () => setShopOpen(false));
  const drawShop = createShop(root, engine, fields);
  const tooltipTriggers = '[aria-describedby], .hero-attributes, .hero-stat-list, .aghanim-panel';
  function closeAbilityDescription() {
    root.classList.toggle('descriptions-dismissed', true);
  }
  function showStatsTab(skills) {
    statsPanel.dataset.mobileTab = skills ? 'skills' : 'stats';
    skillsPanel.hidden = !skills;
    statsTab.setAttribute('aria-pressed', String(!skills));
    skillsTab.setAttribute('aria-pressed', String(skills));
    if (skills) {
      const { hero } = engine.state;
      skillsPanel.innerHTML = mobileSkillsMarkup(hero, isWtfMode(engine.state, hero));
      skillsPanel.scrollTop = 0;
    }
  }
  function setMobileStats(open) {
    if ((statsToggle.getAttribute('aria-expanded') === 'true') === open) return false;
    root.classList.toggle('mobile-stats-open', open);
    statsToggle.setAttribute('aria-expanded', String(open));
    if (open) showStatsTab(false);
    return true;
  }
  statsToggle.addEventListener('click', () => {
    if (!isMobile() || shopOpen) return;
    if (statsToggle.getAttribute('aria-expanded') === 'true') {
      setMobileStats(false);
      return;
    }
    talentPanel.close();
    closeAbilityDescription();
    setMobileStats(true);
  });
  statsTab.addEventListener('click', () => showStatsTab(false));
  skillsTab.addEventListener('click', () => showStatsTab(true));
  root.querySelector('.mobile-stats-close').addEventListener('click', () => setMobileStats(false));
  root.addEventListener('pointerdown', (event) => {
    if (isMobile() && !statsToggle.contains?.(event.target) && !statsPanel.contains?.(event.target)) setMobileStats(false);
  }, true);
  root.addEventListener('pointerover', (event) => {
    if (!isMobile() && event.target.closest(tooltipTriggers)) root.classList.toggle('descriptions-dismissed', false);
  });
  root.addEventListener('focusin', (event) => {
    if (event.target.closest(tooltipTriggers)) root.classList.toggle('descriptions-dismissed', false);
  });
  function dismissDescriptions() {
    const statsClosed = setMobileStats(false);
    const open = drawShop.dismissDescription() || talentPanel.open
      || Array.from(root.querySelectorAll('.ability-tooltip, .xp-tooltip'))
        .some((tip) => tip.checkVisibility?.({ visibilityProperty: true })
          ?? (tip.getClientRects().length > 0 && getComputedStyle(tip).visibility === 'visible'));
    talentPanel.close();
    closeAbilityDescription();
    const focused = root.ownerDocument?.activeElement;
    if (focused?.closest?.(tooltipTriggers) && root.contains(focused)) focused.blur();
    return statsClosed || open;
  }
  const itemSlots = new Map();
  let dragged, highlightedDrop, suppressItemClick;
  function clearDrop() {
    highlightedDrop?.classList.toggle('drop-target', false);
    highlightedDrop = null;
  }
  function resetItemDrag() {
    const previous = dragged;
    dragged = null;
    if (previous?.button.hasPointerCapture?.(previous.pointerId)) previous.button.releasePointerCapture(previous.pointerId);
    clearDrop();
  }
  function canDragItems() {
    return !isMobile() && !inspectedUnit() && engine.state.hero.alive && !engine.paused
      && !engine.state.matchResult && !isMenuOpen() && !modal.open;
  }
  function dropTarget(event) {
    if (!canDragItems()) return null;
    const button = root.ownerDocument.elementFromPoint(event.clientX, event.clientY)?.closest('.item-slot');
    const ref = itemSlots.get(button);
    if (!ref || ref === dragged.ref
      || ((dragged.ref.storage === 'stash' || ref.storage === 'stash') && !isInBaseShop(engine.state.hero))) return null;
    return button;
  }
  root.ownerDocument?.addEventListener('pointermove', (event) => {
    if (!dragged || dragged.pointerId !== event.pointerId) return;
    if (!dragged.active) {
      if (Math.hypot(event.clientX - dragged.x, event.clientY - dragged.y) < 5) return;
      dragged.active = true;
      dragged.button.setPointerCapture?.(event.pointerId);
    }
    const target = dropTarget(event);
    if (target === highlightedDrop) return;
    clearDrop();
    highlightedDrop = target;
    target?.classList.toggle('drop-target', true);
  });
  root.ownerDocument?.addEventListener('pointerup', (event) => {
    if (!dragged || dragged.pointerId !== event.pointerId) return;
    if (dragged.active) {
      suppressItemClick = dragged.button;
      const target = dropTarget(event);
      const hero = engine.state.hero;
      if (target && hero[dragged.ref.storage][dragged.ref.slot] === dragged.item) {
        engine.moveItem(hero.id, dragged.ref, itemSlots.get(target));
      }
    }
    resetItemDrag();
  });
  function bindItemSlot(button, storage, slot) {
    const ref = { storage, slot };
    itemSlots.set(button, ref);
    button.addEventListener('pointerdown', (event) => {
      suppressItemClick = null;
      const item = engine.state.hero[storage][slot];
      if (event.button !== 0 || !item || !canDragItems()) return;
      dragged = { ref, button, item, pointerId: event.pointerId, x: event.clientX, y: event.clientY, active: false };
    });
    for (const type of ['pointercancel', 'lostpointercapture']) button.addEventListener(type, (event) => {
      if (dragged?.pointerId === event.pointerId) resetItemDrag();
    });
    button.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      if (storage === 'stash' || !inspectedUnit()) engine.sellItem(engine.state.hero.id, slot, storage);
    });
    return button;
  }
  const inventory = Array.from({ length: INVENTORY_SIZE }, (_, index) => {
    const button = root.querySelector(`[data-item-slot="${index}"]`);
    trackRangeHover(button, { itemIndex: index });
    button.addEventListener('click', (event) => {
      const draggedClick = event.detail && suppressItemClick === button;
      suppressItemClick = null;
      if (!draggedClick && !inspectedUnit()) onUseItem(index);
    });
    return bindItemSlot(button, 'inventory', index);
  });
  const stashPanel = root.querySelector('.stash-panel');
  const stashCollect = stashPanel.querySelector('.stash-collect');
  stashCollect.addEventListener('click', () => engine.collectStash(engine.state.hero.id));
  const backpack = Array.from({ length: BACKPACK_SIZE }, (_, index) =>
    bindItemSlot(root.querySelector(`[data-backpack-slot="${index}"]`), 'backpack', index));
  const stash = Array.from({ length: INVENTORY_SIZE }, (_, index) =>
    bindItemSlot(root.querySelector(`[data-stash-slot="${index}"]`), 'stash', index));
  const tpButton = root.querySelector('.tp-slot');
  tpButton.addEventListener('click', () => { if (!inspectedUnit()) onTp(); });
  const glyphButton = root.querySelector('.glyph-button');
  bindPress(glyphButton, () => engine.triggerGlyph(engine.state.hero.team), isMobile);
  const courierButton = root.querySelector('.courier-button');
  const courierBoost = root.querySelector('.courier-boost');
  const courierHealth = root.querySelector('.courier-health');
  const courierHealthFill = courierHealth.querySelector('i');
  const cargoList = root.querySelector('.courier-cargo');
  let lastCargo;
  function drawStoredSlots(buttons, hero, location, readOnly = false) {
    buttons.forEach((button, index) => {
      const item = hero[location][index];
      setIcon(fields[`${location}-icon-${index}`], getItemIcon(item));
      setText(fields[`${location}-count-${index}`], item?.charges ?? '');
      button.dataset.treadAttr = item?.treadAttr ?? '';
      button.classList.toggle('filled', Boolean(item));
      const reserved = item && isItemReserved(hero, item, engine.state);
      button.dataset.sellSeconds = item?.fullSellTimer > 0 && item.id !== AGHANIM.shard.id && !readOnly && !reserved
        ? Math.ceil(item.fullSellTimer) : '';
      const details = item ? [ITEMS[item.id].name, treadDescription(item), item.charges == null ? '' : `Заряды: ${item.charges}`,
        readOnly ? '' : reserved ? 'Компонент ожидает доставки' : saleLabel(item)] : ['Пустой слот'];
      button.title = details.filter(Boolean).join(' · ');
      setAttribute(button, 'aria-label', button.title);
    });
  }
  let lastCourierHp;
  let lastCourierMaxHp;
  root.querySelector('.courier-return').addEventListener('click', () => engine.commandCourierReturn(engine.state.hero.team));
  courierBoost.addEventListener('click', () => engine.commandCourierBoost(engine.state.hero.team));
  bindPress(courierButton, () => engine.commandCourierDeliver(engine.state.hero.team), isMobile);
  root.querySelector('.match-menu').addEventListener('click', onMenu);
  rematch.addEventListener('click', () => {
    if (engine.rematch) { engine.rematch(root.querySelector('.swap-rematch input').checked); return; }
    engine.resetMatch();
    onRematch(engine.state.hero);
  });

  function drawMatchResult() {
    const { matchResult } = engine.state;
    endScreen.hidden = !matchResult || isMenuOpen();
    if (endScreen.hidden) {
      shownResult = null;
      return;
    }
    if (!matchResult || matchResult === shownResult) {
      shownResult = matchResult;
      return;
    }
    shownResult = matchResult;
    setShopOpen(false);
    renderMatchResults(fields, engine.state);
    attachIconFallbacks(fields.resultInventories);
    endScreen.querySelector('.match-results-body').scrollTop = 0;
    rematch.focus({ preventScroll: true });
  }
  let shownHero = defaultHero;
  const slots = ABILITY_SLOTS.map((slot) => {
    const wrapper = root.querySelector(`[data-slot="${slot}"]`);
    const icon = wrapper.querySelector('.ability-icon');
    const upgrade = wrapper.querySelector('.ability-upgrade');
    trackRangeHover(icon, { ability: slot });
    bindPress(upgrade, () => {
      const { hero } = engine.state;
      if (!inspectedUnit()) engine.levelUpAbility(hero.id, heroDefinition(hero.heroId).abilities[slot]?.key);
    }, isMobile);
    if (slot !== 'P') icon.addEventListener('click', () => {
      if (!inspectedUnit() && !isMobile()) onUseAbility(slot);
    });
    return {
      slot, wrapper, icon, upgrade, timer: wrapper.querySelector('.cooldown'),
      rank: wrapper.querySelector('.ability-rank'),
      image: icon.querySelector('img'),
      title: wrapper.querySelector('.ability-tooltip strong'),
      manaCost: slot === 'P' ? null : wrapper.querySelector('.mana-cost'),
      tooltip: wrapper.querySelector('.ability-tooltip span'),
    };
  });
  const resources = ['health', 'mana'].map((kind) => {
    const meter = root.querySelector(`.${kind}`);
    return { meter, fill: meter.querySelector('i'), label: meter.querySelector('span') };
  });
  const health = resources[0].meter;
  let lastMaxHp;
  let livingPlayer;
  const debug = root.querySelector('.debug-panel');
  let nextDebugAt = -Infinity;

  function resource(bar, current, max, text, mobileLayout) {
    const fillPercent = Math.round(1000 * current / max) / 10;
    if (bar.percent !== fillPercent) {
      bar.percent = fillPercent;
      bar.fill.style.transform = `scaleX(${fillPercent / 100})`;
    }
    const rounded = mobileLayout ? Math.round(current) : Math.ceil(current);
    const maxValue = mobileLayout ? Math.round(max) : max;
    if (bar.current !== rounded) {
      bar.current = rounded;
      bar.meter.setAttribute('aria-valuenow', rounded);
    }
    if (bar.max !== maxValue) {
      bar.max = maxValue;
      bar.meter.setAttribute('aria-valuemax', maxValue);
    }
    setText(bar.label, text);
  }

  const portraitFrame = root.querySelector('.portrait-frame');
  const soulStages = SOUL_STAGES.map(({ level, damage }) => ({ damage, marker: fields[`soul-stage-${level}`] }));
  let shownSoulDamage;

  function renderBindings({ binds, soundEnabled }) {
    for (const { slot, icon } of slots) {
      if (slot === 'P') continue;
      const key = formatBindLabel(binds[`ability${slot}`]);
      fields[`bind-ability${slot}`].textContent = key;
      icon.setAttribute('aria-label', `${shownHero.abilities[slot]?.name ?? ''}, ${key}`);
    }
    inventory.forEach((_, index) => {
      fields[`bind-item${index}`].textContent = formatBindLabel(binds[`item${index}`]);
    });
    const glyphKey = formatBindLabel(binds.glyph);
    fields['bind-glyph'].textContent = glyphKey;
    glyphButton.setAttribute('aria-label', `Укрепление · ${glyphKey}`);
    fields['bind-tp'].textContent = formatBindLabel(binds.tpScroll);
    fields['bind-courier'].textContent = formatBindLabel(binds.courierDeliver);
    const shopLabel = binds.toggleShop ? `Магазин [${formatBindLabel(binds.toggleShop)}]` : 'Магазин';
    fields['shop-label'].textContent = shopLabel;
    shopToggle.setAttribute('aria-label', shopLabel);
    soundToggle.setAttribute('aria-pressed', String(!soundEnabled));
    soundToggle.title = soundEnabled ? 'Выключить звук' : 'Включить звук';
  }
  settings.subscribe(renderBindings);
  renderBindings(settings.getSettings());

  let castIndicator, castPath, castSweep;
  function drawCast() {
    const cast = !inspectedUnit() && !isMenuOpen() && !engine.state.matchResult && getCastProgress(engine.state.hero);
    const next = cast ? fields[`cast-${cast.slot}`] : null;
    if (next !== castIndicator) {
      if (castIndicator) castIndicator.hidden = true;
      castIndicator = next;
      castPath = next?.querySelector('path');
      castSweep = undefined;
      if (next) next.hidden = false;
    }
    if (next) {
      const sweep = Math.round(cast.progress * 1000);
      if (castSweep !== sweep) castPath.setAttribute('d', castSectorPath(sweep / 1000));
      castSweep = sweep;
    }
  }
  return {
    settings,
    get menuOpen() { return isMenuOpen(); },
    get settingsOpen() { return modal.open; },
    get shopOpen() { return shopOpen; },
    toggleSettings: modal.toggle,
    syncOverlay,
    setSettingsMode(mobileLayout) {
      if (!mobileLayout) setMobileStats(false);
      modal.setMobile(mobileLayout);
    },
    dismissDescriptions,
    closeMobileStats: () => setMobileStats(false),
    drawCast,
    resetItemDrag,
    toggleQuickPause,
    inspect,
    closeTalents: talentPanel.close,
    learnNextTalent: talentPanel.learnNext,
    get talentsOpen() { return talentPanel.open; },
    get inspectedUnit() { return inspectedUnit(); },
    get inspectedUnitId() { return inspectedUnit()?.id ?? null; },
    get rangeHover() { return inspectedUnit() ? null : rangeHover; },
    get altPressed() { return altPressed; },
    setAltPressed(pressed) {
      altPressed = pressed;
      root.classList.toggle('alt-pressed', pressed);
      drawRuneCountdown();
    },
    captureSettingsKey: modal.captureKey,
    toggleShop: () => setShopOpen(!shopOpen),
    closeShop: () => setShopOpen(false),
    drawDebug(visible, now, fps, showPerformance = false) {
      const ping = engine.state.mode === 'multiplayer' ? engine.ping : null;
      fields['debug-ping'].hidden = !(visible || showPerformance) || !Number.isFinite(ping);
      if (!fields['debug-ping'].hidden) setText(fields['debug-ping'], `${ping} ms`);
      if (!visible) {
        if (!debug.hidden) debug.hidden = true;
        nextDebugAt = -Infinity;
        return;
      }
      if (!debug.hidden && now < nextDebugAt && fields['debug-fps'].hidden === showPerformance) return;
      nextDebugAt = now + DEBUG_INTERVAL_MS;
      if (debug.hidden !== false) debug.hidden = false;
      fields['debug-fps'].hidden = showPerformance;
      if (!showPerformance) setText(fields['debug-fps'], `${Math.round(fps)} FPS`);
    },
    draw(player) {
      const { state } = engine;
      if (!player.alive && livingPlayer === player) {
        setShopOpen(false);
        talentPanel.close();
        const active = root.ownerDocument?.activeElement;
        if (heroConsole.contains?.(active)) active.blur();
      }
      livingPlayer = player.alive ? player : null;
      if (dragged && !player.alive) resetItemDrag();
      if (engine.state.mode === 'multiplayer') {
        pausePanel.hidden = !engine.paused || modal.open || Boolean(engine.state.matchResult);
        const by = engine.pauseBy;
        setText(pauseLabel, by ? `ПАУЗА · ${by}` : 'ПАУЗА');
        const players = engine.room?.players ?? [];
        rematch.disabled = players.length < 2;
        setText(rematch, rematch.disabled ? 'Соперник вышел'
          : players.find(p => p.side === player.team)?.rematch ? 'Ожидание соперника...'
            : players.some(p => p.rematch) ? 'Соперник предлагает реванш' : 'Реванш');
      } else {
        rematch.disabled = false;
        setText(rematch, 'Реванш');
      }
      swapRematch.hidden = engine.state.mode !== 'multiplayer';
      drawMatchResult();
      sandboxPanel.draw(isMenuOpen());
      const inspected = inspectedUnit();
      const mobileLayout = isMobile();
      const unit = inspected ?? player;
      const isHero = unit.type === 'hero';
      const hero = isHero ? unit : player;
      const readOnly = Boolean(inspected);
      const pudge = isPudge(hero);
      heroConsole.dataset.inspection = inspected ? (inspected.team === player.team ? 'ally' : 'enemy') : '';
      heroConsole.dataset.unitKind = unit.type;
      heroConsole.dataset.unitAlive = String(unit.alive);
      heroConsole.dataset.hasMana = String(Boolean(unit.maxMana));
      fields['inspection-label'].hidden = !readOnly;
      const definition = heroDefinition(hero.heroId);
      if (shownHero !== definition) {
        shownHero = definition;
        heroConsole.dataset.duelist = definition.id;
        const primary = primaryAttribute(definition.id);
        heroConsole.dataset.primaryAttribute = primary;
        setText(fields['primary-attribute-label'], `Основной атрибут — ${HERO_ATTRIBUTE_DETAILS[primary][0]}`);
        heroConsole.dataset.abilityCount = slots.filter(({ slot }) => definition.abilities[slot]).length;
        for (const id of AGHANIM_ITEMS) setText(fields[`aghanim-detail-${id}`], heroItemDescription(ITEMS[id], hero));
        const innate = definition.innate;
        const innateIcon = iconKey(innate.icon, 'innate');
        for (const field of ['innate-icon', 'innate-button-icon', 'innate-effect-icon']) setIcon(fields[field], innateIcon);
        setText(fields['innate-button-name'], innate.name);
        setText(fields['innate-description'], innate.description);
        setText(fields['innate-name'], innate.name);
        root.querySelector('.innate-medallion').setAttribute('aria-label', innate.name);
        for (const { slot, wrapper, image, title, icon, upgrade } of slots) {
          const ability = definition.abilities[slot];
          wrapper.hidden = !ability;
          if (!ability) continue;
          setIcon(image, iconKey(ability.icon, abilityIcon(slot)));
          setText(title, ability.name);
          setAttribute(icon, 'aria-label', slot === 'P' ? ability.name : `${ability.name}, ${fields[`bind-ability${slot}`].textContent}`);
          setAttribute(upgrade, 'aria-label', `Прокачать: ${ability.name}`);
        }
      }
      const name = isHero ? definition.name : STRUCTURE_LABELS[unit.structure]
        ?? NEUTRAL_VARIANTS[unit.variant]?.label ?? UNIT_LABELS[unit.kind ?? unit.type];
      setText(fields['unit-name'], name);
      fields['unit-name'].title = name;
      setIcon(fields['unit-portrait'], isHero ? iconKey(definition.portrait, 'portrait')
        : unit.type === 'building' ? 'tower' : unit.type === 'neutral' ? 'creep' : unit.type);
      if (mobileLayout) setIcon(fields['mobile-stats-portrait'], iconKey(heroDefinition(player.heroId).portrait, 'portrait'));
      talentPanel.draw(isHero ? hero : null, readOnly);
      for (const team of ['radiant','dire']) {
        setIcon(fields[team + '-portrait'], iconKey(heroDefinition(engine.state[team + 'HeroId']).portrait, 'portrait'));
        const timer = Math.ceil(engine.state.respawns?.[team] ?? engine.state.entities[team+'Hero']?.respawnTimer ?? 0);
        setText(fields[team+'-death'], timer || '');
      }
      setText(fields['radiant-score'], engine.state.score.radiant);
      setText(fields['dire-score'], engine.state.score.dire);
      const { matchTime, glyph, dayNight } = engine.state;
      fields['match-condition'].hidden = matchTime >= 0 || engine.state.mode === 'sandbox';
      setText(fields['match-condition'], WIN_CONDITIONS[engine.state.winCondition]?.label ?? '');
      const emblem = fields['day-emblem'];
      emblem.dataset.phase = dayNight.phase;
      setAttribute(emblem, 'aria-label', dayNight.phase === 'night' ? 'Ночь' : 'День');
      const teamGlyph = glyph[player.team];
      const glyphTime = Math.max(0, teamGlyph.activeUntil - matchTime);
      const fortifying = glyphTime > 1e-8;
      setText(fields['match-clock'], formatMatchClock(matchTime));
      drawRuneCountdown();
      const respawn = fields['respawn-countdown'];
      respawn.hidden = unit.alive;
      portraitFrame.classList.toggle('is-dead', !unit.alive);
      setText(fields['respawn-seconds'], unit.alive ? '' : Math.ceil(unit.respawnTimer));
      setText(fields.levelBadge, isHero ? hero.level : '');
      setText(fields.level, isHero ? `Ур. ${hero.level}` : '');
      const progress = !readOnly && getLevelProgress(hero);
      setAttribute(fields['xp-ring'], 'stroke-dasharray', `${progress ? progress.percent : 0} 100`);
      setText(fields['xp-tooltip'], !progress ? '' : progress.maxLevel ? 'Макс. уровень'
        : `Опыт: ${progress.earned} / ${progress.required} · Осталось ${progress.remaining}`);
      const bonus = isHero ? soulDamage(hero) : 0;
      setText(fields.damage, Number.isFinite(unit.attackDamage)
        ? Math.round(getAttackDamage(unit) + bonus) : '—');
      innateEffect.hidden = !isHero;
      const activeScepter = hasActiveScepter(hero);
      const activeShard = Boolean(hero.hasAghsShard);
      const statuses = [
        activeScepter ? 'Активно' : hero.backpack.some(isScepter) ? 'В рюкзаке'
          : hero.inventory.some(isScepter) ? 'Ожидает активации'
          : hero.stash?.some(isScepter) || state.couriers[hero.team]?.cargo?.some(isScepter)
            ? 'Куплено · Ожидает доставки' : 'Не куплено',
        activeShard ? 'Активно' : hasPendingShard(hero, state) ? 'Куплено · Ожидает доставки' : 'Не куплено',
      ];
      for (const [index, id] of AGHANIM_ITEMS.entries()) {
        fields[`aghanim-icon-${id}`].classList.toggle('active', index === 0 ? activeScepter : activeShard);
        setText(fields[`aghanim-status-${id}`], statuses[index]);
      }
      if (mobileLayout && root.classList.contains('mobile-stats-open')) {
        setText(fields['mobile-scepter'], statuses[0]);
        setText(fields['mobile-shard'], statuses[1]);
        const stacks = pudge ? hero.graftFleshStacks ?? 0 : hero.souls;
        setText(fields['mobile-innate'], `${definition.innate.name} · ${stacks}`);
      }
      if (pudge) {
        const strength = compactDecimal(graftStrength(hero));
        const stacks = hero.graftFleshStacks ?? 0;
        setText(fields.souls, stacks);
        setText(fields['graft-detail'], `${stacks} стаков · +${strength} силы · +${compactDecimal(graftPerStack(hero))} за стак. Стак за убийство героя.`);
      } else {
        const soulLimit = getSoulLimit(hero);
        const soulTotal = `${hero.souls} / ${soulLimit}`;
        setText(fields.souls, hero.souls);
        setText(fields['soul-total'], soulTotal);
        setText(fields['soul-limit'], soulLimit);
        const extraSouls = hero.modifiers.feast ? FEAST.bonusSouls : 0;
        setText(fields['soul-gain'], `${NECROMASTERY.creepSouls + extraSouls} / ${NECROMASTERY.heroSouls + extraSouls}`);
        setText(fields['soul-damage-bonus'], `+${bonus}`);
        const perSoul = soulDamagePerSoul(hero);
        if (shownSoulDamage !== perSoul) {
          shownSoulDamage = perSoul;
          fields['soul-unit-damage'].textContent = `+${perSoul}`;
          const base = perSoul - getTalentBonus(hero, 'soulDamage');
          for (const { marker, damage } of soulStages) {
            marker.classList.toggle('current', damage === base);
            marker.setAttribute('aria-current', String(damage === base));
          }
        }
      }
      const armor = getEffectiveArmor(engine.state, unit);
      const effectiveArmor = armor.toFixed(1);
      const reduction = Number((unit.armor - armor).toFixed(1));
      setText(fields.armor, reduction ? `${effectiveArmor} (−${reduction})` : effectiveArmor);
      fields.armor.classList.toggle('armor-reduced', reduction > 0);
      setText(fields.speed, Number.isFinite(unit.moveSpeed) ? Math.round(getMoveSpeed(unit)) : '—');
      const attackSpeed = getAttackSpeed(unit);
      setText(fields['attack-speed'], Number.isFinite(attackSpeed) ? Math.round(attackSpeed) : '—');
      const mr = getMagicResistanceBreakdown(unit);
      setText(fields['magic-resistance'], `${Math.round(mr.total * 100)}%`);
      const scaledArmor = armor * .06;
      const mrSources = mr.sources.length ? ` · доп. источники: ${mr.sources.map(percent).join(', ')}` : '';
      setText(fields['stats-detail'], [
        `Урон атаки: ${fields.damage.textContent}`,
        `Интервал атаки: ${Number.isFinite(unit.attackCooldown) ? (unit.attackCooldown * getFrostAttackTimeFactor(unit)).toFixed(2) + ' с' : '—'}`,
        `Снижение физического урона: ${percent(scaledArmor / (1 + Math.abs(scaledArmor)))}`,
        `Маг. резист: ${percent(mr.base)} база${isHero ? ` + ${percent(mr.intelligence)} от Инт` : ''}${mrSources} = ${percent(mr.total)}`,
        `Скорость передвижения: ${fields.speed.textContent}`,
      ].join('\n'));
      for (const [key, [title]] of Object.entries(HERO_ATTRIBUTE_DETAILS)) {
        const attribute = isHero ? getAttribute(hero, key) : null;
        setText(fields[`hero-${key}`], attribute ? Math.round(attribute.total) : '');
        setText(fields[`${key}-breakdown`], attribute ? `${title} · ${Math.round(attribute.base)} + ${Math.round(attribute.bonus)}` : '');
      }
      setText(fields.gold, Math.floor(player.gold));
      setText(fields.creepScore, `${player.lastHits} / ${player.denies}`);
      for (const { id, badge, duration } of effects) {
        const unitGlyph = glyph[unit.team];
        const remainingGlyph = (unit.type === 'creep' ? unitGlyph?.creepActiveUntil : unitGlyph?.activeUntil ?? -Infinity) - matchTime;
        const effect = id === 'invulnerable' && isStructure(unit) ? isStructureInvulnerable(engine.state, unit)
          : id === 'backdoor' ? hasBackdoor(engine.state, unit) : id === 'glyph'
          ? (!readOnly || unit.fortified) && remainingGlyph > 1e-8 && { remaining: remainingGlyph }
          : id === 'dismember' ? unit.casting?.kind === 'dismember' && unit.casting : unit.modifiers[id];
        badge.hidden = id === 'presence' ? reduction <= 0 : !effect;
        if (badge.hidden) continue;
        const remaining = id === 'neutralSpeedAura' || id === 'neutralManaAura' ? null : effect?.remaining;
        if (id === 'cyclone') {
          badge.classList.toggle('debuff', !effect.self);
          badge.querySelector('.ability-tooltip small').textContent = effect.self ? 'Бафф' : 'Дебафф';
        }
        const maxDuration = effect?.duration ?? duration;
        badge.style.setProperty('--effect-progress', maxDuration && Number.isFinite(remaining)
          ? `${Math.min(100, 100 * remaining / maxDuration)}%` : '100%');
        setText(fields[`time-${id}`], id === 'presence' ? `−${reduction}`
          : id === 'shield' ? `${Math.ceil(effect.barrier)}` : id === 'rotSlow' ? `−${Math.round(effect.slow * 100)}%`
          : effect?.stacks > 0 ? `×${effect.stacks}` : Number.isFinite(remaining)
            ? `${id === 'cyclone' || id === 'feast' || id === 'fear' ? remaining.toFixed(1) : Math.ceil(remaining)}с` : '');
        setText(fields[`effect-remaining-${id}`], Number.isFinite(remaining)
          ? `Осталось ${remaining.toFixed(1)} с${id === 'shield' ? ` · ${Math.ceil(effect.barrier)} HP` : ''}` : '');
      }
      inventory.forEach((button, index) => {
        const item = hero.inventory[index];
        const spec = item && ITEMS[item.id];
        const rune = item?.storedRune && RUNES[item.storedRune];
        const image = fields[`item-icon-${index}`];
        setIcon(image, getItemIcon(item));
        const delay = item?.backpackCooldown ?? 0;
        drawCooldown(button, fields[`item-cooldown-${index}`], delay || (item?.cooldown ?? 0),
          delay ? BACKPACK_ACTIVATION_DELAY : undefined);
        fields[`item-tooltip-${index}`].hidden = !spec;
        setText(fields[`item-${index}`], spec?.name ?? '');
        setText(fields[`item-type-${index}`], spec ? itemType(spec) : '');
        setText(fields[`item-detail-${index}`], item?.treadAttr?.toUpperCase() ?? item?.charges ?? '');
        button.dataset.treadAttr = item?.treadAttr ?? '';
        setAttribute(button, 'aria-disabled', String(readOnly));
        button.classList.toggle('filled', Boolean(item));
        button.classList.toggle('backpack-locked', delay > 0);
        const reserved = item && isItemReserved(hero, item, engine.state);
        const details = spec ? [treadDescription(item), itemStatsText(spec), heroItemDescription(spec, hero)] : [];
        const sale = fields[`item-sale-${index}`];
        setText(sale, !item || readOnly ? '' : reserved ? 'Компонент ожидает доставки' : saleLabel(item));
        const seconds = !readOnly && !reserved && item?.fullSellTimer > 0 ? Math.ceil(item.fullSellTimer) : '';
        button.dataset.sellSeconds = seconds;
        sale.classList.toggle('full-price', Boolean(seconds));
        if (delay) details.unshift(`Неактивен ещё ${Math.ceil(delay)} с`);
        if (rune) details.unshift(`${RUNE_LABELS[item.storedRune]} · ${Math.ceil(item.storedRuneTimer)}s`);
        setText(fields[`item-description-${index}`], details.filter(Boolean).join('\n'));
        drawAttributes(fields[`attributes-item-${index}`], spec, item?.treadAttr);
        setAttribute(button, 'aria-label', spec?.name ?? `Пустой слот ${index + 1}`);
      });
      drawQuickbuy(player);
      const hasStash = player.stash.some(Boolean);
      stashPanel.hidden = !hasStash && !shopOpen;
      stashCollect.disabled = !hasStash || !player.alive || !isInBaseShop(player);
      drawStoredSlots(backpack, hero, 'backpack', readOnly);
      if (!stashPanel.hidden) drawStoredSlots(stash, player, 'stash');
      setText(fields['tp-count'], hero.tpSlot.charges);
      drawCooldown(tpButton, fields['tp-cooldown'], hero.tpSlot.cooldown, TP_COOLDOWN);
      tpButton.classList.toggle('aiming', !readOnly && isTpAiming());
      tpButton.classList.toggle('low-mana', hero.mana < TP_MANA && !isWtfMode(engine.state, hero));
      const glyphRemaining = glyphCooldown(engine.state, player.team);
      setText(fields['glyph-charges'], teamGlyph.charges);
      glyphButton.style.setProperty('--glyph-progress', `${100 * (1 - glyphRemaining / GLYPH_COOLDOWN)}%`);
      glyphButton.classList.toggle('active', fortifying);
      glyphButton.disabled = !canActivateGlyph(engine.state, player.team) || engine.paused || Boolean(engine.state.matchResult);
      tpButton.disabled = readOnly || !canCastTp(engine.state, hero);
      setText(fields['tp-mana'], Number(getManaCost(hero, TP_MANA).toFixed(2)));
      const courier = engine.state.couriers[player.team];
      const cargo = courier.cargo.map((item) => `${getItemIcon(item)}/${item.charges}`).join(';');
      if (cargo !== lastCargo) {
        lastCargo = cargo;
        cargoList.hidden = courier.cargo.length === 0;
        cargoList.innerHTML = courier.cargo.map((item) =>
          `<span class="item-slot filled" data-tread-attr="${item.treadAttr ?? ''}" title="${escapeLabel(ITEMS[item.id].name)}">${iconMarkup(getItemIcon(item))}
            ${item.charges == null ? '' : `<small>${item.charges}</small>`}</span>`).join('');
        attachIconFallbacks(cargoList);
      }
      const status = courierStatus(courier, player);
      if (fields['courier-status'].textContent !== status) fields['courier-status'].textContent = status;
      const hp = Math.ceil(courier.hp);
      if (lastCourierHp !== hp || lastCourierMaxHp !== courier.maxHp) {
        lastCourierHp = hp;
        lastCourierMaxHp = courier.maxHp;
        courierHealthFill.style.width = `${100 * hp / courier.maxHp}%`;
        courierHealth.setAttribute('aria-valuenow', hp);
        courierHealth.setAttribute('aria-valuemax', courier.maxHp);
      }
      courierButton.disabled = !courier.alive || !player.alive;
      courierBoost.disabled = !canBoostCourier(state, courier);
      courierButton.classList.toggle('active', courier.alive && (hasStash || courier.status !== 'idle_base'));
      if (shopOpen) {
        fields['shop-destination'].textContent = engine.state.mode === 'sandbox' || isInBaseShop(player)
          ? 'Инвентарь, рюкзак или тайник при заполнении слотов' : 'Покупка в тайник · доставьте курьером';
        drawShop(player);
        const { stock, nextAt } = engine.state.wardShop[player.team];
        fields['ward-stock'].textContent = stock ? `В наличии: ${stock}`
          : `В наличии: 0 · пополнение через ${Math.ceil(Math.max(0, nextAt - engine.state.matchTime - 1e-8))} с`;
      }
      const healthText = mobileLayout ? `${Math.round(unit.hp)} / ${Math.round(unit.maxHp)}` : `${Math.ceil(unit.hp)} / ${unit.maxHp}`;
      const roundMana = mobileLayout ? Math.round : Math.ceil;
      resource(resources[0], unit.hp, unit.maxHp, healthText, mobileLayout);
      if (lastMaxHp !== unit.maxHp) {
        lastMaxHp = unit.maxHp;
        health.style.setProperty('--hp-segment', `${250 / unit.maxHp * 100}%`);
      }
      resource(resources[1], unit.mana ?? 0, unit.maxMana ?? 1,
        unit.maxMana ? `${roundMana(unit.mana)} / ${roundMana(unit.maxMana)}` : '', mobileLayout);
      setText(fields['hp-regen'], isHero ? formatRegen(getEffectiveHpRegen(hero)) : '');
      const manaRegen = isHero ? getEffectiveManaRegen(hero) : unit.modifiers.neutralManaAura?.manaPerSecond ?? 0;
      setText(fields['mana-regen'], formatRegen(manaRegen));
      const wtf = isWtfMode(engine.state, hero);
      const innateScale = getInnateScale(hero);
      drawAbilityScale(fields['innate-scale'], innateScale);
      drawAbilityScale(fields['graft-scale'], pudge ? innateScale : []);
      for (const { slot, wrapper, icon, upgrade, timer, rank, tooltip, manaCost } of slots) {
        const ability = definition.abilities[slot];
        if (!ability) continue;
        const stats = getAbilityStats(hero, slot);
        const cooldown = hero.abilityCooldowns[slot] ?? 0;
        const lowMana = !wtf && stats.rank > 0 && hero.mana < stats.mana;
        const lowSouls = slot === 'D' && stats.rank > 0 && hero.souls < stats.souls;
        wrapper.classList.toggle('unlearned', stats.rank === 0);
        wrapper.classList.toggle('low-mana', lowMana);
        wrapper.classList.toggle('low-souls', lowSouls);
        const rotActive = pudge && slot === 'W' && Boolean(hero.modifiers.rot);
        wrapper.classList.toggle('rot-active', rotActive);
        if (pudge && slot === 'W') setAttribute(icon, 'aria-pressed', String(rotActive));
        else if (slot === 'W' && icon.hasAttribute?.('aria-pressed')) icon.removeAttribute('aria-pressed');
        setAttribute(icon, 'aria-disabled', String(readOnly || (pudge ? !canCastPudge(engine.state, hero, slot, stats)
          : slot === 'P' || !hero.alive || !stats.rank || lowMana || lowSouls || isRestrained(hero)
            || cooldown > 0 || Boolean(hero.casting || hero.tpChannel || hero.modifiers.cyclone || hero.modifiers.fear))));
        const key = ability.key;
        upgrade.hidden = readOnly || !canLevelUpAbility(hero, key);
        drawCooldown(icon, timer, cooldown);
        const rankState = `${stats.rank}/${stats.maxRank}`;
        if (rank.dataset.rank !== rankState) {
          rank.dataset.rank = rankState;
          rank.innerHTML = '<i class="learned"></i>'.repeat(stats.rank) + '<i></i>'.repeat(stats.maxRank - stats.rank);
        }
        if (manaCost) {
          setText(manaCost, wtf ? 0 : Number(stats.mana.toFixed(2)));
          setText(fields[`mana-tip-${slot}`], `${wtf ? 0 : stats.mana} маны`);
          setText(fields[`cooldown-tip-${slot}`], `${wtf ? 0 : stats.cooldown} с`);
        }
        const requiredLevel = nextAbilityLevelRequirement(hero, key);
        const next = requiredLevel && hero.level < requiredLevel ? `\nСледующий ранг с уровня ${requiredLevel}` : '';
        const shortage = lowSouls ? `\nНужно ${stats.souls} душ · сейчас ${hero.souls}` : '';
        setText(tooltip, (pudge ? describePudge(slot, stats) : describe(slot, stats)) + next + shortage);
        const scale = fields[`ability-scale-${slot}`];
        if (scale.heroId !== hero.heroId || Object.keys(stats).some((field) => stats[field] !== scale.stats[field])) {
          scale.heroId = hero.heroId;
          scale.stats = stats;
          drawAbilityScale(scale, getAbilityScale(hero, slot, stats));
        }
      }
    },
  };
}
