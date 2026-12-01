import {
  ABILITY_KEYS, ABILITY_SLOTS, canLevelUpAbility, describeFeast,
  getAbilityStats, nextAbilityLevelRequirement, soulDamage, soulDamagePerSoul,
} from '../engine/abilities.js';
import { AGHANIM, BACKPACK_ACTIVATION_DELAY, BACKPACK_SIZE, FEAST, FOUNTAIN_REJUVENATION, GLYPH, GAME_VERSION, hasActiveScepter,
  HASTE_MOVE_SPEED, INVENTORY_SIZE, isWtfMode, NECROMASTERY, WIN_CONDITIONS } from '../engine/config.js';
import { hasBackdoor, isStructure, isStructureInvulnerable, STRUCTURE_LABELS } from '../engine/structures.js';
import { GLYPH_DURATION, GLYPH_COOLDOWN, canActivateGlyph, glyphCooldown } from '../engine/glyph.js';
import { getAttackSpeed, getAttribute, getMagicResistanceBreakdown } from '../engine/attributes.js';
import { ITEMS, getAttributeBonuses, getSellPrice, hasPendingShard, isInBaseShop, isItemReserved } from '../engine/items.js';
import { getAttackDamage, getEffectiveArmor, getEffectiveHpRegen, getEffectiveManaRegen, getMoveSpeed } from '../engine/modifiers.js';
import { distanceBetween } from '../engine/movement.js';
import { getLevelProgress } from '../engine/progression.js';
import { RUNES, getNextRuneInfo } from '../engine/runes.js';
import { canCastTp, TP_COOLDOWN, TP_MANA } from '../engine/tp.js';
import { getSoulLimit, getTalentBonus } from '../engine/talents.js';
import { getInspectableUnit } from '../engine/vision.js';
import { createShop, itemStatsText, shopMarkup } from './shop.js';
import { createSettingsStore, formatBindLabel } from '../settings/settingsStore.js';
import { createSettingsModal, SETTINGS_MARKUP } from './settingsModal.js';
import { attachIconFallbacks, getItemIcon, iconMarkup, setIcon } from './icons.js';
import { ABILITY_LABELS, UI_LABELS, escapeLabel } from './labels.js';
import { createQuickbuyPanel, QUICKBUY_MARKUP } from './quickbuyPanel.js';
import { MATCH_RESULTS_MARKUP, renderMatchResults } from './matchResults.js';
import { formatMatchClock } from './matchClock.js';
import { createSandboxPanel, SANDBOX_MARKUP } from './sandboxPanel.js';
import { createTalentPanel, TALENT_MARKUP } from './talentPanel.js';

const DEBUG_INTERVAL_MS = 100;
const SOUL_STAGES = NECROMASTERY.damageLevels.map((level) => ({ level, damage: soulDamagePerSoul({ level }) }));
const AGHANIM_ITEMS = [AGHANIM.scepter.id, AGHANIM.shard.id];
const abilityName = (slot) => slot === 'D' ? FEAST.name : ABILITY_LABELS[slot === 'P' ? 'D' : slot];
const UNIT_LABELS = { tower: 'Башня T1', courier: 'Курьер', melee: 'Крип ближнего боя', ranged: 'Крип дальнего боя' };

function courierStatus(courier, hero) {
  if (!courier.alive) return `Мёртв ${Math.ceil(courier.respawnTimer)}с`;
  if (courier.status === 'delivering') return distanceBetween(courier, hero) <= 180 ? 'Доставляет' : 'Летит';
  return courier.status === 'returning' ? 'Возврат' : 'На базе';
}

function debugCoords({ x, y }) {
  return `${String(Math.round(x)).padStart(4)}  ${String(Math.round(y)).padStart(4)}`;
}
const RUNE_LABELS = { water: 'Water Rune', dd: 'Double Damage', haste: 'Haste', regen: 'Regeneration', arcane: 'Arcane' };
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
  dd: [RUNE_LABELS.dd, 'bottle_dd', RUNES.dd.duration, '+80% к базовому урону.'],
  haste: [RUNE_LABELS.haste, 'bottle_haste', RUNES.haste.duration, `Скорость передвижения ${HASTE_MOVE_SPEED}. Замедления не действуют.`],
  regen: [RUNE_LABELS.regen, 'bottle_regen', RUNES.regen.duration, '+6% макс. HP и маны в секунду. Урон героя или вышки прерывает эффект.'],
  arcane: [RUNE_LABELS.arcane, 'bottle_arcane', RUNES.arcane.duration, '−30% к расходу маны и −25% ко времени перезарядки способностей.'],
  bottle: ['Bottle', 'bottle_3', ITEMS.bottle.buff.remaining, '+40 HP и +22 маны в секунду.'],
  tango: [ITEMS.tango.name, 'tango', ITEMS.tango.buff.remaining, ITEMS.tango.description],
  salve: [ITEMS.salve.name, 'salve', ITEMS.salve.buff.remaining, ITEMS.salve.description],
  razeStack: [ABILITY_LABELS.Q, 'Q', 7, 'Замедляет и усиливает следующие попадания разлома.', true],
  fear: ['Страх', 'fear', null, `Герой бежит от точки применения ${UI_LABELS.ultR}.`, true],
  requiemSlow: [ABILITY_LABELS.R, 'R', 2.5, 'Скорость передвижения снижена на 25%.', true],
  feast: [FEAST.name, 'feast', FEAST.duration, FEAST.description],
  cyclone: ['Cyclone', 'cyclone', 2.5, 'Герой поднят в воздух и неуязвим.', true],
  blood_grenade: ['Blood Grenade', 'blood_grenade', 5, '15 маг. урона в секунду и −15% скорости передвижения.', true],
  presence: [ABILITY_LABELS.D, 'D', null, 'Броня снижена, пока герой в зоне вражеской ауры.', true],
};

function itemType(item) {
  if (item.recipeFor) return 'Свиток рецепта';
  if (item === ITEMS[AGHANIM.shard.id]) return 'Постоянное улучшение';
  const active = item.maxCharges || item.treadAttr || item.treeRange || item === ITEMS.blink_dagger
    || item.manaCost || (item.charges && item !== ITEMS.infused_raindrops);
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

function drawCooldown(target, timer, remaining, duration) {
  target.cooldownPeak = remaining > 0 ? Math.max(remaining, target.cooldownPeak ?? 0) : 0;
  const peak = duration ?? target.cooldownPeak;
  target.style.setProperty('--sweep', peak ? `${100 * remaining / peak}%` : '0%');
  timer.hidden = remaining <= 0;
  timer.textContent = remaining > 0 ? Math.ceil(remaining) : '';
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

export function createHUD(root, engine, onRematch = () => {}, {
  settings = createSettingsStore(), onSettingsOpen = () => {},
  onUseItem = (slot) => engine.useItem(engine.state.hero.id, slot),
  onSoundTest = () => {},
  onPauseChange = () => {}, onTp = () => {}, isTpAiming = () => false, onMenu = () => {}, isMenuOpen = () => false,
} = {}) {
  root.innerHTML = `
    <canvas id="minimap" class="minimap" aria-label="Мини-карта"></canvas>
    <button type="button" class="glyph-button" aria-label="Укрепление"
      title="${GLYPH_DURATION}с на постройки · ${GLYPH.creepDuration}с на крипов · КД заряда ${GLYPH_COOLDOWN / 60} мин · до ${GLYPH.maxCharges} зарядов">
      ${SHIELD_ICON}<small data-field="glyph-charges"></small><kbd data-field="bind-glyph"></kbd>
    </button>
    <section class="match-score" aria-label="Счёт и время матча">
      <span class="score-portrait light">${iconMarkup('portrait')}<small data-field="radiant-death"></small></span>
      <span class="score-portrait dark">${iconMarkup('portrait')}<small data-field="dire-death"></small></span>
      <span class="day-emblem" data-field="day-emblem" role="img" aria-label="День">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <g class="sun-icon"><circle cx="12" cy="12" r="4.3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2m0-14-2 2M7 17l-2 2"/></g>
          <path class="moon-icon" d="M15 3a9 9 0 1 0 6 13 8 8 0 0 1-6-13Z"/>
        </svg>
      </span>
      <strong class="radiant-score" data-field="radiant-score">0</strong>
      <time data-field="match-clock">00:00</time>
      <strong class="dire-score" data-field="dire-score">0</strong>
      <div class="match-countdowns">
        <small class="match-condition" data-field="match-condition" hidden></small>
        <span class="rune-countdown" data-field="rune-countdown" hidden></span>
        <span class="rune-countdown" data-field="day-countdown" hidden></span>
      </div>
    </section>
    <div class="quick-pause" hidden>
      <span role="status">ПАУЗА · F9</span>
      <button type="button">Продолжить</button>
    </div>
    <dl class="debug-panel" aria-label="Debug" hidden>
      <dt data-field="ping-label" hidden>PING</dt><dd data-field="debug-ping" hidden></dd>
      <dt>FPS</dt><dd data-field="debug-fps"></dd>
      <dt>MOUSE</dt><dd data-field="debug-mouse"></dd>
      <dt>HERO</dt><dd data-field="debug-hero"></dd>
      <dt>VER</dt><dd data-field="debug-version">v${GAME_VERSION}</dd>
    </dl>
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
      <div class="creep-score"><span>LH/DN</span> <strong data-field="creepScore"></strong></div>
    </section>
    ${SANDBOX_MARKUP}
    <div class="hero-console">
      <span class="inspection-label" data-field="inspection-label" hidden>ОСМОТР · F1 — свой герой</span>
      <div class="hero-effects" aria-label="Эффекты героя">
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
      <section class="hero-identity" aria-label="Характеристики">
        <header class="portrait-heading">
          <strong data-field="unit-name">${escapeLabel(UI_LABELS.heroName)}</strong>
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
          <span aria-label="Урон атаки">${STAT_ICONS.damage}<b data-field="damage"></b></span>
          <span aria-label="Скорость атаки">${STAT_ICONS.attackSpeed}<b data-field="attack-speed"></b></span>
          <span aria-label="Броня">${STAT_ICONS.armor}<b data-field="armor"></b></span>
          <span aria-label="Сопротивление магии">${STAT_ICONS.magic}<b data-field="magic-resistance"></b></span>
          <span aria-label="Скорость передвижения">${STAT_ICONS.speed}<b data-field="speed"></b></span>
          <div class="ability-tooltip" id="hero-stat-tip" role="tooltip"><strong>Боевые характеристики</strong>
            <span data-field="stats-detail"></span>
          </div>
        </div>
        <div class="hero-attributes" tabindex="0" aria-describedby="hero-attributes-tip">
          ${Object.entries(HERO_ATTRIBUTE_DETAILS).map(([key, [title]]) =>
            `<span class="hero-attribute ${key}" aria-label="${title}">${STAT_ICONS[key]}<b data-field="hero-${key}"></b></span>`).join('')}
          <div class="ability-tooltip" id="hero-attributes-tip" role="tooltip"><strong>Атрибуты героя</strong>
            ${Object.entries(HERO_ATTRIBUTE_DETAILS).map(([key, [, detail]]) =>
              `<span><b data-field="${key}-breakdown"></b><br>${detail}</span>`).join('')}
          </div>
        </div>
      </section>
      <section class="hero-actions" aria-label="Способности и ресурсы">
        <div class="ability-grid">
          ${TALENT_MARKUP}
          <div class="ability innate">
            <button type="button" class="innate-medallion" aria-label="${escapeLabel(UI_LABELS.innate)}" aria-describedby="ability-tip-innate">
              <svg viewBox="0 0 32 32" aria-hidden="true">
                <path class="innate-glyph-ring" d="M7 20a10 10 0 0 1 4-13m10 0a10 10 0 0 1 4 13M11 25a10 10 0 0 0 10 0"/>
                <path d="M16 4c1 6 3.5 9.5 8 12-4.5 2-7.5 6-8 12-1-6-3.5-10-8-12 4.5-2.5 7-6 8-12Z"/>
                <path class="innate-glyph-core" d="m16 10 3 6-3 6-3-6z"/>
              </svg>
              <span class="soul-count" data-field="souls"></span>
            </button>
            <div class="ability-tooltip innate-tooltip" id="ability-tip-innate" role="tooltip">
              <div class="innate-tooltip-heading">
                ${iconMarkup('innate')}
                <div><strong>${escapeLabel(UI_LABELS.innate)}</strong><small>ВРОЖДЁННАЯ СПОСОБНОСТЬ</small></div>
              </div>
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
          ${ABILITY_SLOTS.map((slot) => {
            const name = escapeLabel(abilityName(slot));
            return `
              <div class="ability" data-slot="${slot}">
                <button type="button" class="ability-upgrade" aria-label="Прокачать: ${name}" hidden>+</button>
                <button type="button" class="ability-icon" aria-label="${name}, ${slot}" aria-describedby="ability-tip-${slot}">
                  ${iconMarkup(slot === 'D' ? 'feast' : slot === 'P' ? 'D' : slot)}
                  ${slot === 'P' ? '' : `<kbd class="ability-hotkey" data-field="bind-ability${slot}"></kbd>`}
                  <span class="cooldown"></span>${slot !== 'P' ? '<small class="mana-cost"></small>' : ''}
                </button>
                <div class="ability-rank" aria-hidden="true"></div>
                <div class="ability-tooltip" id="ability-tip-${slot}" role="tooltip">
                  <strong>${name}</strong><small>${slot === 'P' ? 'Пассивная' : 'Активная'}</small>
                  <div class="tooltip-costs" ${slot === 'P' ? 'hidden' : ''}><b data-field="mana-tip-${slot}"></b><b data-field="cooldown-tip-${slot}"></b></div>
                  <span></span>
                </div>
              </div>`;
          }).join('')}
          <div class="aghanim-panel" tabindex="0" aria-label="Улучшения Аганима" aria-describedby="aghanim-tip">
            ${AGHANIM_ITEMS.map((id) => `<div class="aghanim-icon" data-field="aghanim-icon-${id}">${iconMarkup(id)}</div>`).join('')}
            <div class="ability-tooltip" id="aghanim-tip" role="tooltip">
              ${AGHANIM_ITEMS.map((id) => `<section><strong>${escapeLabel(ITEMS[id].name)}</strong>
                <small data-field="aghanim-status-${id}"></small><span>${escapeLabel(ITEMS[id].description)}</span></section>`).join('')}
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
        <button type="button" class="item-slot tp-slot filled" aria-label="Town Portal Scroll" title="${ITEMS.tp_scroll.description}">
          <span class="tp-disc">${iconMarkup('tp_scroll')}<span class="tp-tint"></span><span class="cooldown" data-field="tp-cooldown"></span></span>
          <kbd data-field="bind-tp"></kbd>
          <small class="tp-mana">${TP_MANA}</small><small data-field="tp-count"></small>
        </button>
      </section>
    </div>
    <aside class="economy-dock" aria-label="Экономика">
      <section id="item-shop" class="shop-panel" aria-label="Магазин" hidden>
        ${shopMarkup(attributeMarkup, itemType)}
      </section>
      <section class="stash-panel" aria-label="Стеш" hidden>
        <strong>Стеш</strong>
        <div class="stash-slots">
          ${Array.from({ length: INVENTORY_SIZE }, (_, i) => `
            <button type="button" class="item-slot" data-stash-slot="${i}">
              ${iconMarkup(null, '', `stash-icon-${i}`)}<small data-field="stash-count-${i}"></small>
            </button>`).join('')}
        </div>
      </section>
      ${QUICKBUY_MARKUP}
      <section class="economy-card" aria-label="Золото и курьер">
        <button type="button" class="shop-toggle" aria-controls="item-shop" aria-expanded="false" aria-describedby="economy-gold">
          <span data-field="shop-label"></span>
          <span class="gold-amount" id="economy-gold">${iconMarkup('gold')}<strong data-field="gold"></strong></span>
        </button>
        <div class="courier-row">
          ${iconMarkup('courier', 'courier-portrait')}
          <div class="courier-readout">
            <strong data-field="courier-status"></strong>
            <div class="courier-health" role="meter" aria-label="Здоровье курьера" aria-valuemin="0"><i></i></div>
          </div>
          <button type="button" class="courier-button" aria-label="Доставить предметы курьером" title="Доставить предметы курьером">
            <span>Доставка</span><kbd data-field="bind-courier"></kbd>
          </button>
          <button type="button" class="courier-return" title="Вернуть курьера на базу" aria-label="Вернуть курьера на базу">↩</button>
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
  const effects = Object.entries(EFFECTS).map(([id, [, , duration]]) =>
    ({ id, duration, badge: root.querySelector(`[data-effect="${id}"]`) }));
  const shopPanel = root.querySelector('.shop-panel');
  const shopToggle = root.querySelector('.shop-toggle');
  const endScreen = root.querySelector('.match-end');
  const rematch = root.querySelector('.match-replay');
  const drawQuickbuy = createQuickbuyPanel(root, engine, settings);
  let shopOpen = false;
  let quickPaused = false;
  let altPressed = false;
  let rangeHover = null;
  const pausePanel = root.querySelector('.quick-pause');
  pausePanel.querySelector('button').addEventListener('click', toggleQuickPause);
  let shownResult = null;
  const matchTools = root.querySelector('.match-tools');
  const heroConsole = root.querySelector('.hero-console');
  const economyDock = root.querySelector('.economy-dock');
  const sandboxPanel = createSandboxPanel(root, engine, onRematch);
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
  }, onSoundTest, onMenu);

  function syncOverlay() {
    if (isMenuOpen() || engine.state.matchResult) quickPaused = false;
    const blocked = modal.open || isMenuOpen() || quickPaused;
    pausePanel.hidden = !quickPaused || modal.open;
    if (blocked) {
      rangeHover = null;
      resetItemDrag();
      talentPanel.close();
    }
    engine.setPaused(blocked);
    if (blocked) setShopOpen(false);
    matchTools.inert = heroConsole.inert = economyDock.inert = endScreen.inert = blocked;
    sandboxPanel.setInert(blocked);
  }
  function drawRuneCountdown() {
    const badge = fields['rune-countdown'];
    const phaseBadge = fields['day-countdown'];
    badge.hidden = !altPressed || isMenuOpen() || modal.open || quickPaused || Boolean(engine.state.matchResult);
    phaseBadge.hidden = badge.hidden;
    if (badge.hidden) return;
    const { type, remaining } = getNextRuneInfo(engine.state.matchTime);
    const time = formatMatchClock(Math.ceil(remaining)).replace(/^0(?=\d:)/, '');
    badge.textContent = `${type === 'water' ? 'Руна воды' : 'Активная руна'} · ${time}`;
    const { phase, timeUntilSwitch } = engine.state.dayNight;
    phaseBadge.textContent = `${phase === 'day' ? 'Ночь' : 'День'} через ${formatMatchClock(Math.ceil(timeUntilSwitch)).replace(/^0(?=\d:)/, '')}`;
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
    shopOpen = open && !engine.state.matchResult && !modal.open;
    shopPanel.hidden = !shopOpen;
    shopToggle.setAttribute('aria-expanded', String(shopOpen));
  }

  shopToggle.addEventListener('click', () => setShopOpen(!shopOpen));
  root.querySelector('.shop-close').addEventListener('click', () => setShopOpen(false));
  const drawShop = createShop(root, engine, fields);
  let dragged, highlightedDrop;
  function clearDrop() {
    highlightedDrop?.classList.toggle('drop-target', false);
    highlightedDrop = null;
  }
  function resetItemDrag() {
    dragged = null;
    clearDrop();
  }
  function bindItemSlot(button, storage, slot) {
    const ref = { storage, slot };
    const validDrop = () => dragged && !inspectedUnit() && (dragged.ref.storage !== storage || dragged.ref.slot !== slot)
      && engine.state.hero.alive && !engine.paused && !engine.state.matchResult
      && ((dragged.ref.storage !== 'stash' && storage !== 'stash') || isInBaseShop(engine.state.hero));
    button.addEventListener('dragstart', (event) => {
      const item = engine.state.hero[storage][slot];
      if (!item || inspectedUnit() || !engine.state.hero.alive || engine.paused || engine.state.matchResult) {
        event.preventDefault();
        return;
      }
      dragged = { ref, item };
      event.dataTransfer?.setData('text/plain', ITEMS[item.id].name);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
    });
    button.addEventListener('dragover', (event) => {
      if (!validDrop()) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      if (highlightedDrop !== button) {
        clearDrop();
        highlightedDrop = button;
        button.classList.toggle('drop-target', true);
      }
    });
    button.addEventListener('dragleave', (event) => {
      if (highlightedDrop === button && !button.contains(event.relatedTarget)) clearDrop();
    });
    button.addEventListener('drop', (event) => {
      if (!dragged) return;
      event.preventDefault();
      if (validDrop() && engine.state.hero[dragged.ref.storage][dragged.ref.slot] === dragged.item) {
        engine.moveItem(engine.state.hero.id, dragged.ref, ref);
      }
      resetItemDrag();
    });
    button.addEventListener('dragend', resetItemDrag);
    button.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      if (storage === 'stash' || !inspectedUnit()) engine.sellItem(engine.state.hero.id, slot, storage);
    });
    return button;
  }
  const inventory = Array.from({ length: INVENTORY_SIZE }, (_, index) => {
    const button = root.querySelector(`[data-item-slot="${index}"]`);
    trackRangeHover(button, { itemIndex: index });
    button.addEventListener('click', () => { if (!inspectedUnit()) onUseItem(index); });
    return bindItemSlot(button, 'inventory', index);
  });
  const stashPanel = root.querySelector('.stash-panel');
  const backpack = Array.from({ length: BACKPACK_SIZE }, (_, index) =>
    bindItemSlot(root.querySelector(`[data-backpack-slot="${index}"]`), 'backpack', index));
  const stash = Array.from({ length: INVENTORY_SIZE }, (_, index) =>
    bindItemSlot(root.querySelector(`[data-stash-slot="${index}"]`), 'stash', index));
  const tpButton = root.querySelector('.tp-slot');
  tpButton.addEventListener('click', () => { if (!inspectedUnit()) onTp(); });
  const glyphButton = root.querySelector('.glyph-button');
  glyphButton.addEventListener('click', () => engine.triggerGlyph(engine.state.hero.team));
  const courierButton = root.querySelector('.courier-button');
  const courierHealth = root.querySelector('.courier-health');
  const courierHealthFill = courierHealth.querySelector('i');
  const cargoList = root.querySelector('.courier-cargo');
  let lastCargo;
  function drawStoredSlots(buttons, hero, location, readOnly = false) {
    buttons.forEach((button, index) => {
      const item = hero[location][index];
      setIcon(fields[`${location}-icon-${index}`], getItemIcon(item));
      fields[`${location}-count-${index}`].textContent = item?.charges ?? '';
      button.dataset.treadAttr = item?.treadAttr ?? '';
      button.draggable = Boolean(item && !readOnly);
      button.classList.toggle('filled', Boolean(item));
      const reserved = item && isItemReserved(hero, item, engine.state);
      button.dataset.sellSeconds = item?.fullSellTimer > 0 && item.id !== AGHANIM.shard.id && !readOnly && !reserved
        ? Math.ceil(item.fullSellTimer) : '';
      const details = item ? [ITEMS[item.id].name, treadDescription(item), item.charges == null ? '' : `Заряды: ${item.charges}`,
        readOnly ? '' : reserved ? 'Компонент ожидает доставки' : saleLabel(item)] : ['Пустой слот'];
      button.title = details.filter(Boolean).join(' · ');
      button.setAttribute('aria-label', button.title);
    });
  }
  let lastCourierHp;
  let lastCourierMaxHp;
  root.querySelector('.courier-return').addEventListener('click', () => engine.commandCourierReturn(engine.state.hero.team));
  courierButton.addEventListener('click', () => engine.commandCourierDeliver(engine.state.hero.team));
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
    attachIconFallbacks(fields.resultStats);
    rematch.focus();
  }
  const slots = ABILITY_SLOTS.map((slot) => {
    const wrapper = root.querySelector(`[data-slot="${slot}"]`);
    const icon = wrapper.querySelector('.ability-icon');
    const upgrade = wrapper.querySelector('.ability-upgrade');
    trackRangeHover(icon, { ability: slot });
    upgrade.addEventListener('click', () => { if (!inspectedUnit()) engine.levelUpAbility(engine.state.hero.id, ABILITY_KEYS[slot]); });
    if (slot !== 'P') icon.addEventListener('click', () => { if (!inspectedUnit()) engine.castAbility(engine.state.hero.id, slot); });
    return {
      slot, wrapper, icon, upgrade, timer: wrapper.querySelector('.cooldown'),
      rank: wrapper.querySelector('.ability-rank'),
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
  const debug = root.querySelector('.debug-panel');
  let nextDebugAt = -Infinity;

  function resource({ meter, fill, label }, current, max, text) {
    fill.style.width = `${100 * current / max}%`;
    meter.setAttribute('aria-valuenow', Math.ceil(current));
    meter.setAttribute('aria-valuemax', max);
    label.textContent = text;
  }

  const portraitFrame = root.querySelector('.portrait-frame');
  const soulStages = SOUL_STAGES.map(({ level, damage }) => ({ damage, marker: fields[`soul-stage-${level}`] }));
  let shownSoulDamage;

  function renderBindings({ binds, soundEnabled }) {
    for (const { slot, icon } of slots) {
      if (slot === 'P') continue;
      const key = formatBindLabel(binds[`ability${slot}`]);
      fields[`bind-ability${slot}`].textContent = key;
      icon.setAttribute('aria-label', `${abilityName(slot)}, ${key}`);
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

  return {
    settings,
    get menuOpen() { return isMenuOpen(); },
    get settingsOpen() { return modal.open; },
    get shopOpen() { return shopOpen; },
    toggleSettings: modal.toggle,
    syncOverlay,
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
    drawDebug(visible, now, fps, mouse, hero) {
      if (!visible) {
        if (!debug.hidden) debug.hidden = true;
        nextDebugAt = -Infinity;
        return;
      }
      if (now < nextDebugAt) return;
      nextDebugAt = now + DEBUG_INTERVAL_MS;
      if (debug.hidden !== false) debug.hidden = false;
      fields['debug-ping'].hidden = fields['ping-label'].hidden = engine.state.mode !== 'multiplayer';
      fields['debug-ping'].textContent = (engine.ping ?? '…') + ' ms';
      fields['debug-fps'].textContent = Math.round(fps);
      fields['debug-mouse'].textContent = mouse ? debugCoords(mouse) : '—';
      fields['debug-hero'].textContent = debugCoords(hero);
    },
    draw(player) {
      const { state } = engine;
      if (dragged && !player.alive) resetItemDrag();
      if (engine.state.mode === 'multiplayer') {
        pausePanel.hidden = !engine.paused || modal.open || Boolean(engine.state.matchResult);
        pausePanel.querySelector('span').textContent = 'Пауза · ' + engine.pauseBy;
        const players = engine.room?.players ?? [];
        rematch.textContent = players.find(p => p.side === player.team)?.rematch ? 'Ожидание соперника...' :
          players.some(p => p.rematch) ? 'Соперник предлагает реванш' : 'Реванш';
      } else rematch.textContent = 'Реванш';
      root.querySelector('.swap-rematch').hidden = engine.state.mode !== 'multiplayer';
      drawMatchResult();
      sandboxPanel.draw(isMenuOpen());
      const inspected = inspectedUnit();
      const unit = inspected ?? player;
      const isHero = unit.type === 'hero';
      const hero = isHero ? unit : player;
      const readOnly = Boolean(inspected);
      heroConsole.dataset.inspection = inspected ? (inspected.team === player.team ? 'ally' : 'enemy') : '';
      heroConsole.dataset.unitKind = unit.type;
      heroConsole.dataset.hasMana = String(Boolean(unit.maxMana));
      fields['inspection-label'].hidden = !readOnly;
      const name = isHero ? UI_LABELS.heroName : STRUCTURE_LABELS[unit.structure] ?? UNIT_LABELS[unit.kind ?? unit.type];
      fields['unit-name'].textContent = name;
      fields['unit-name'].title = name;
      setIcon(fields['unit-portrait'], isHero ? 'portrait' : unit.type === 'building' ? 'tower' : unit.type);
      talentPanel.draw(isHero ? hero : null, readOnly);
      for (const team of ['radiant','dire']) {
        const timer = Math.ceil(engine.state.respawns?.[team] ?? engine.state.entities[team+'Hero']?.respawnTimer ?? 0);
        fields[team+'-death'].textContent = timer || '';
      }
      fields['radiant-score'].textContent = engine.state.score.radiant;
      fields['dire-score'].textContent = engine.state.score.dire;
      const { matchTime, glyph, dayNight } = engine.state;
      fields['match-condition'].hidden = matchTime >= 0 || engine.state.mode === 'sandbox';
      fields['match-condition'].textContent = WIN_CONDITIONS[engine.state.winCondition]?.label ?? '';
      const emblem = fields['day-emblem'];
      emblem.dataset.phase = dayNight.phase;
      emblem.setAttribute('aria-label', dayNight.phase === 'night' ? 'Ночь' : 'День');
      const teamGlyph = glyph[player.team];
      const glyphTime = Math.max(0, teamGlyph.activeUntil - matchTime);
      const fortifying = glyphTime > 1e-8;
      fields['match-clock'].textContent = formatMatchClock(matchTime);
      drawRuneCountdown();
      const respawn = fields['respawn-countdown'];
      respawn.hidden = unit.alive;
      portraitFrame.classList.toggle('is-dead', !unit.alive);
      fields['respawn-seconds'].textContent = unit.alive ? '' : Math.ceil(unit.respawnTimer);
      fields.levelBadge.textContent = isHero ? hero.level : '';
      fields.level.textContent = isHero ? `Ур. ${hero.level}` : '';
      const progress = !readOnly && getLevelProgress(hero);
      fields['xp-ring'].setAttribute('stroke-dasharray', `${progress ? progress.percent : 0} 100`);
      fields['xp-tooltip'].textContent = !progress ? '' : progress.maxLevel ? 'Макс. уровень'
        : `Опыт: ${progress.earned} / ${progress.required} · Осталось ${progress.remaining}`;
      const bonus = isHero ? soulDamage(hero) : 0;
      fields.damage.textContent = Number.isFinite(unit.attackDamage)
        ? Number((getAttackDamage(unit) + bonus).toFixed(1)) : '—';
      const activeScepter = hasActiveScepter(hero);
      const activeShard = Boolean(hero.hasAghsShard);
      const isScepter = (item) => item?.id === AGHANIM.scepter.id;
      const ownedScepter = activeScepter || hero.inventory.some(isScepter) || hero.backpack.some(isScepter)
        || hero.stash?.some(isScepter) || state.couriers[hero.team]?.cargo?.some(isScepter);
      const statuses = [
        activeScepter ? 'Активно' : ownedScepter ? 'Неактивно' : 'Не куплено',
        activeShard ? 'Активно' : hasPendingShard(hero, state) ? 'Куплено · Ожидает доставки' : 'Не куплено',
      ];
      for (const [index, id] of AGHANIM_ITEMS.entries()) {
        fields[`aghanim-icon-${id}`].classList.toggle('active', index === 0 ? activeScepter : activeShard);
        fields[`aghanim-status-${id}`].textContent = statuses[index];
      }
      const soulLimit = getSoulLimit(hero);
      const soulTotal = `${hero.souls} / ${soulLimit}`;
      fields.souls.textContent = soulLimit === NECROMASTERY.limit ? hero.souls : `${hero.souls}/${soulLimit}`;
      fields.souls.title = soulTotal;
      fields['soul-total'].textContent = soulTotal;
      fields['soul-limit'].textContent = soulLimit;
      const extraSouls = hero.modifiers.feast ? FEAST.bonusSouls : 0;
      fields['soul-gain'].textContent = `${NECROMASTERY.creepSouls + extraSouls} / ${NECROMASTERY.heroSouls + extraSouls}`;
      fields['soul-damage-bonus'].textContent = `+${bonus}`;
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
      const armor = getEffectiveArmor(engine.state, unit);
      const effectiveArmor = Number(armor.toFixed(1));
      const reduction = Number((unit.armor - armor).toFixed(1));
      fields.armor.textContent = reduction ? `${effectiveArmor} (−${reduction})` : effectiveArmor;
      fields.armor.classList.toggle('armor-reduced', reduction > 0);
      fields.speed.textContent = Number.isFinite(unit.moveSpeed) ? Math.round(getMoveSpeed(unit)) : '—';
      fields['attack-speed'].textContent = getAttackSpeed(unit) ?? '—';
      const mr = getMagicResistanceBreakdown(unit);
      fields['magic-resistance'].textContent = `${Math.round(mr.total * 100)}%`;
      const scaledArmor = armor * .06;
      const mrSources = mr.sources.length ? ` · доп. источники: ${mr.sources.map(percent).join(', ')}` : '';
      fields['stats-detail'].textContent = [
        `Урон атаки: ${fields.damage.textContent}`,
        `Интервал атаки: ${Number.isFinite(unit.attackCooldown) ? unit.attackCooldown.toFixed(2) + ' с' : '—'}`,
        `Снижение физического урона: ${percent(scaledArmor / (1 + Math.abs(scaledArmor)))}`,
        `Маг. резист: ${percent(mr.base)} база${isHero ? ` + ${percent(mr.intelligence)} от Инт` : ''}${mrSources} = ${percent(mr.total)}`,
        `Скорость передвижения: ${fields.speed.textContent}`,
      ].join('\n');
      for (const [key, [title]] of Object.entries(HERO_ATTRIBUTE_DETAILS)) {
        const attribute = isHero ? getAttribute(hero, key) : null;
        fields[`hero-${key}`].textContent = attribute?.total ?? '';
        fields[`${key}-breakdown`].textContent = attribute ? `${title} · ${attribute.base} + ${attribute.bonus}` : '';
      }
      fields.gold.textContent = Math.floor(player.gold);
      fields.creepScore.textContent = `${player.lastHits} / ${player.denies}`;
      for (const { id, badge, duration } of effects) {
        const unitGlyph = glyph[unit.team];
        const remainingGlyph = (unit.type === 'creep' ? unitGlyph.creepActiveUntil : unitGlyph.activeUntil) - matchTime;
        const effect = id === 'invulnerable' && isStructure(unit) ? isStructureInvulnerable(engine.state, unit)
          : id === 'backdoor' ? hasBackdoor(engine.state, unit) : id === 'glyph'
          ? (!readOnly || unit.fortified) && remainingGlyph > 1e-8 && { remaining: remainingGlyph }
          : unit.modifiers[id];
        badge.hidden = id === 'presence' ? reduction <= 0 : !effect;
        if (badge.hidden) continue;
        const remaining = effect?.remaining;
        if (id === 'cyclone') {
          badge.classList.toggle('debuff', !effect.self);
          badge.querySelector('.ability-tooltip small').textContent = effect.self ? 'Бафф' : 'Дебафф';
        }
        const maxDuration = effect?.duration ?? duration;
        badge.style.setProperty('--effect-progress', maxDuration && Number.isFinite(remaining)
          ? `${Math.min(100, 100 * remaining / maxDuration)}%` : '100%');
        fields[`time-${id}`].textContent = id === 'presence' ? `−${reduction}`
          : effect?.stacks > 0 ? `×${effect.stacks}` : Number.isFinite(remaining)
            ? `${id === 'cyclone' || id === 'feast' ? remaining.toFixed(1) : Math.ceil(remaining)}с` : '';
        fields[`effect-remaining-${id}`].textContent = Number.isFinite(remaining)
          ? `Осталось ${remaining.toFixed(1)} с` : '';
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
        fields[`item-${index}`].textContent = spec?.name ?? '';
        fields[`item-type-${index}`].textContent = spec ? itemType(spec) : '';
        fields[`item-detail-${index}`].textContent = item?.treadAttr?.toUpperCase() ?? item?.charges ?? '';
        button.dataset.treadAttr = item?.treadAttr ?? '';
        button.draggable = Boolean(item && !readOnly);
        button.setAttribute('aria-disabled', String(readOnly));
        button.classList.toggle('filled', Boolean(item));
        button.classList.toggle('backpack-locked', delay > 0);
        const reserved = item && isItemReserved(hero, item, engine.state);
        const details = spec ? [treadDescription(item), itemStatsText(spec), spec.description] : [];
        const sale = fields[`item-sale-${index}`];
        sale.textContent = !item || readOnly ? '' : reserved ? 'Компонент ожидает доставки' : saleLabel(item);
        const seconds = !readOnly && !reserved && item?.fullSellTimer > 0 ? Math.ceil(item.fullSellTimer) : '';
        button.dataset.sellSeconds = seconds;
        sale.classList.toggle('full-price', Boolean(seconds));
        if (delay) details.unshift(`Неактивен ещё ${Math.ceil(delay)} с`);
        if (rune) details.unshift(`${RUNE_LABELS[item.storedRune]} · ${Math.ceil(item.storedRuneTimer)}s`);
        fields[`item-description-${index}`].textContent = details.filter(Boolean).join('\n');
        drawAttributes(fields[`attributes-item-${index}`], spec, item?.treadAttr);
        button.setAttribute('aria-label', spec?.name ?? `Пустой слот ${index + 1}`);
      });
      drawQuickbuy(player);
      const hasStash = player.stash.some(Boolean);
      stashPanel.hidden = !hasStash && !shopOpen;
      drawStoredSlots(backpack, hero, 'backpack', readOnly);
      if (!stashPanel.hidden) drawStoredSlots(stash, player, 'stash');
      fields['tp-count'].textContent = hero.tpSlot.charges;
      drawCooldown(tpButton, fields['tp-cooldown'], hero.tpSlot.cooldown, TP_COOLDOWN);
      tpButton.classList.toggle('aiming', !readOnly && isTpAiming());
      tpButton.classList.toggle('low-mana', hero.mana < TP_MANA && !isWtfMode(engine.state, hero));
      const glyphRemaining = glyphCooldown(engine.state, player.team);
      fields['glyph-charges'].textContent = teamGlyph.charges;
      glyphButton.style.setProperty('--glyph-progress', `${100 * (1 - glyphRemaining / GLYPH_COOLDOWN)}%`);
      glyphButton.classList.toggle('active', fortifying);
      glyphButton.disabled = !canActivateGlyph(engine.state, player.team) || engine.paused || Boolean(engine.state.matchResult);
      tpButton.disabled = readOnly || !canCastTp(engine.state, hero);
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
      courierButton.classList.toggle('active', courier.alive && (hasStash || courier.status !== 'idle_base'));
      if (shopOpen) {
        fields['shop-destination'].textContent = engine.state.mode === 'sandbox' || isInBaseShop(player)
          ? 'Покупка в инвентарь или рюкзак' : 'Покупка в стеш · доставьте курьером';
        drawShop(player);
        const { stock, nextAt } = engine.state.wardShop[player.team];
        fields['ward-stock'].textContent = stock ? `В наличии: ${stock}`
          : `В наличии: 0 · пополнение через ${Math.ceil(Math.max(0, nextAt - engine.state.matchTime - 1e-8))} с`;
      }
      resource(resources[0], unit.hp, unit.maxHp, `${Math.ceil(unit.hp)} / ${unit.maxHp}`);
      if (lastMaxHp !== unit.maxHp) {
        lastMaxHp = unit.maxHp;
        health.style.setProperty('--hp-segment', `${250 / unit.maxHp * 100}%`);
      }
      resource(resources[1], unit.mana ?? 0, unit.maxMana ?? 1, unit.maxMana ? `${Math.ceil(unit.mana)} / ${Math.ceil(unit.maxMana)}` : '');
      fields['hp-regen'].textContent = isHero ? `+${getEffectiveHpRegen(hero).toFixed(1)}/с` : '';
      fields['mana-regen'].textContent = `+${getEffectiveManaRegen(hero).toFixed(1)}/с`;
      const wtf = isWtfMode(engine.state, hero);
      for (const { slot, wrapper, icon, upgrade, timer, rank, tooltip, manaCost } of slots) {
        const stats = getAbilityStats(hero, slot);
        const cooldown = hero.abilityCooldowns[slot] ?? 0;
        const lowMana = !wtf && stats.rank > 0 && hero.mana < stats.mana;
        const lowSouls = slot === 'D' && stats.rank > 0 && hero.souls < stats.souls;
        wrapper.classList.toggle('unlearned', stats.rank === 0);
        wrapper.classList.toggle('low-mana', lowMana);
        wrapper.classList.toggle('low-souls', lowSouls);
        wrapper.classList.toggle('casting', hero.casting?.slot === slot);
        icon.setAttribute('aria-disabled', String(readOnly || slot === 'P' || !hero.alive || !stats.rank || lowMana || lowSouls
          || cooldown > 0 || Boolean(hero.casting || hero.tpChannel || hero.modifiers.cyclone || hero.modifiers.fear)));
        const key = ABILITY_KEYS[slot];
        upgrade.hidden = readOnly || !canLevelUpAbility(hero, key);
        drawCooldown(icon, timer, cooldown);
        const rankState = `${stats.rank}/${stats.maxRank}`;
        if (rank.dataset.rank !== rankState) {
          rank.dataset.rank = rankState;
          rank.innerHTML = '<i class="learned"></i>'.repeat(stats.rank) + '<i></i>'.repeat(stats.maxRank - stats.rank);
        }
        if (manaCost) {
          manaCost.textContent = wtf ? 0 : stats.mana;
          fields[`mana-tip-${slot}`].textContent = `${wtf ? 0 : stats.mana} маны`;
          fields[`cooldown-tip-${slot}`].textContent = `${wtf ? 0 : stats.cooldown} с`;
        }
        const requiredLevel = nextAbilityLevelRequirement(hero, key);
        const next = requiredLevel && hero.level < requiredLevel ? `\nСледующий ранг с уровня ${requiredLevel}` : '';
        const shortage = lowSouls ? `\nНужно ${stats.souls} душ · сейчас ${hero.souls}` : '';
        tooltip.textContent = describe(slot, stats) + next + shortage;
      }
    },
  };
}
