import { AGHANIM, HERO } from './heroes/shadowFiend.js';
import { BOT_PROFILES } from './botProfiles.js';
export {
  AGHANIM, FEAST, HERO, HERO_ATTRIBUTES, HERO_ATTRIBUTE_GROWTH, NECROMASTERY, PRESENCE, RAZE, REQUIEM_FEAR, REQUIEM_LEVELS,
} from './heroes/shadowFiend.js';

export const GLYPH = { buildingDuration: 7, creepDuration: 3, maxCharges: 2, initialCharges: 1, rechargeTime: 360 };
export const GAME_VERSION = '5.1.0';
export const PREMATCH_DURATION = 90;
export const BOT_THINK_INTERVALS = Object.fromEntries(Object.entries(BOT_PROFILES).map(([id, profile]) => [id, profile.think]));
export const SANDBOX_RESPAWN_TIME = 3;

export function isWtfMode(state, hero) {
  return state.mode === 'sandbox' && state.sandbox.wtfMode && hero.team === 'radiant';
}
export const WORLD = { width: 5800, height: 5800 };
export const MS_TO_PX = 0.55;
export const MIN_MOVE_SPEED = 100;
export const MAX_MOVE_SPEED = 550;
export const HASTE_MOVE_SPEED = 550;
export const LANE_CREEP_MOVE_SPEED = 325;
export const UNIT_VISION = { hero: 620, tower: 560, creep: 360, courier: 220 };
export const scaledVision = (distance) => Number((distance * UNIT_VISION.hero / 1800).toFixed(2));
export const WARD_VISION = scaledVision(1600);
export const BLINK_COOLDOWN = 15;
export const BLINK_DAMAGE_LOCK = 3;
export const ITEM_EFFECT_DURATION = 0.4;
export const TANGO = { hpRegen: 7, duration: 16, plantedDuration: 32, charges: 3 };
export const HEALING_SALVE = { hpRegen: 30, duration: 13 };
export const ATTRIBUTE_STATS = {
  str: { maxHp: 22, hpRegen: 0.1 },
  agi: { attackDamage: 1, armor: 1 / 6, attackSpeed: 1 },
  int: { maxMana: 12, manaRegen: 0.05 },
};
export const BASE_ATTACK_SPEED = 100;
export const BASE_HERO_MR = .25;
export const MR_PER_INT = .001;

export const ITEM_RANGE_SCALE = HERO.attackRange / 500;
const scaledRange = (distance) => Number((distance * ITEM_RANGE_SCALE).toFixed(2));
export const ITEM_CAST_RANGE = {
  blink_dagger: scaledRange(1200), blood_grenade: scaledRange(900), cyclone: scaledRange(550),
  observer_ward: scaledRange(500), ward_sentry: scaledRange(500),
  quelling_blade: scaledRange(350), iron_branch: scaledRange(200), tango: scaledRange(165),
};
export const BLINK_RANGE = ITEM_CAST_RANGE.blink_dagger;
export const BLINK_OVERSHOOT_RANGE = scaledRange(960);
export const BLOOD_GRENADE_RADIUS = scaledRange(300);

export const TOWER = {
  radius: 27,
  maxHp: 1800,
  armor: 12,
  attackDamage: 90,
  attackRange: 400,
  attackCooldown: 1,
  attackPoint: 0.2,
  projectileSpeed: 620,
};

export const WIN_CONDITIONS = {
  classic: { label: 'Классика 1v1', kills: 2, objective: 'T1' },
  ancient: { label: 'До падения Трона', kills: 0, objective: 'Ancient' },
  tower: { label: 'Снос башни T1', kills: 0, objective: 'T1' },
  blitz: { label: 'Блиц 1v1', kills: 1, objective: 'T1' },
};

export const normalizeWinCondition = (id) => typeof id === 'string' && Object.hasOwn(WIN_CONDITIONS, id) ? id : 'classic';

export const HERO_RESPAWN_TIME = 4;
export const STARTING_GOLD = 600;
export const PASSIVE_GOLD_PER_SECOND = 1.5;
export const HERO_KILL_GOLD = 200;
export const INVENTORY_SIZE = 6;
export const BACKPACK_SIZE = 3;
export const BACKPACK_ACTIVATION_DELAY = 6;
export const BACKPACK_COOLDOWN_RATE = 0.5;
export const isItemEnabled = (item) => Boolean(item && !(item.backpackCooldown > 0));
export const hasActiveScepter = (hero) => Boolean(hero?.inventory?.some(
  (item) => item?.id === AGHANIM.scepter.id && isItemEnabled(item),
));
export const FOUNTAIN_REJUVENATION = { duration: 3, hpRate: 0.05, manaRate: 0.06 };
export const HIGH_GROUND_MISS_CHANCE = 0.25;
export const MOVE_MARKER_DURATION = 0.42; // Seconds.
export const COMBAT_TEXT_DURATION = 0.9;

const XP_PER_LEVEL = [
  240, 400, 520, 600, 680, 760, 800, 820, 840, 860,
  880, 1000, 1050, 1100, 1150, 1200, 1250, 1300, 1350, 1500,
  1750, 2000, 2250, 2500, 3500, 4500, 5500, 6500, 7500,
];
export const LEVEL_THRESHOLDS = XP_PER_LEVEL.reduce((thresholds, xp) => {
  thresholds.push(thresholds.at(-1) + xp);
  return thresholds;
}, [0]);
