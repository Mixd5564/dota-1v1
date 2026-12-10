import { ITEMS } from '../src/engine/items.js';
import { WORLD } from '../src/engine/config.js';

const coord = (v) => Number.isFinite(v) && Math.abs(v) <= Math.max(WORLD.width, WORLD.height) * 2;
const slot = (v) => Number.isInteger(v) && v >= 0 && v < 6;
const id = (v) => typeof v === 'string' && /^[a-z\d_-]{1,60}$/i.test(v);
const item = (v) => id(v) && Object.hasOwn(ITEMS, v);
const storage = (v) => ['inventory', 'backpack', 'stash'].includes(v);
const ref = (v) => v && storage(v.storage) && slot(v.slot);
const choice =
  (...list) =>
  (v) =>
    list.includes(v);
const schemas = {
  issueMoveCommand: [coord, coord, choice(true, false)],
  issueAttackMoveCommand: [coord, coord],
  issueAttackCommand: [id, choice(true, false)],
  issueRuneCommand: [id],
  issueFaceCommand: [coord, coord],
  issueMobileAttack: [choice('attack', 'lastHit', 'deny')],
  issueJoystick: [v => Number.isFinite(v) && Math.abs(v) <= 1, v => Number.isFinite(v) && Math.abs(v) <= 1],
  issueStopCommand: [],
  issueHoldCommand: [],
  castAbility: [choice('Q', 'W', 'E', 'D', 'R')],
  issueHookCommand: [coord, coord],
  issueDismemberCommand: [id],
  levelUpAbility: [id],
  learnTalent: [choice(10, 15, 20, 25), choice('left', 'right')],
  learnNextTalent: [choice('left', 'right')],
  buyItem: [item],
  buyShopItem: [item],
  collectStash: [],
  sellItem: [slot, storage],
  useItem: [slot],
  moveItem: [ref, ref],
  pinQuickbuy: [item],
  buyQuickbuy: [(v) => v === null || item(v)],
  clearQuickbuy: [],
  issueWardCommand: [slot, coord, coord],
  issueGrenadeCommand: [slot, coord, coord],
  issueCycloneCommand: [slot, (v) => v === null || id(v)],
  issueBlinkCommand: [slot, coord, coord],
  issuePlantCommand: [slot, coord, coord],
  issueQuickPlantCommand: [slot],
  issueTangoCommand: [slot, id],
  issueQuellingCommand: [slot, id],
  issueTpCommand: [coord, coord],
  issueTpToFountain: [],
  triggerGlyph: [],
  commandCourierDeliver: [],
  commandCourierReturn: [],
  commandCourierBoost: [],
};
export function applyCommand(engine, side, name, args) {
  if (!Object.hasOwn(schemas, name) || !Array.isArray(args)) return;
  const schema = schemas[name];
  if (args.length !== schema.length || !schema.every((valid, i) => valid(args[i]))) return;
  const hero = side + 'Hero';
  switch (name) {
    case 'levelUpAbility':
      if (!Object.hasOwn(engine.state.entities[hero].abilities, args[0])) return;
    // falls through
    case 'castAbility':
    case 'issueHookCommand':
    case 'buyItem':
    case 'buyShopItem':
    case 'collectStash':
    case 'sellItem':
    case 'moveItem':
    case 'useItem':
    case 'issueFaceCommand':
    case 'issueMobileAttack':
    case 'issueJoystick':
    case 'learnTalent':
    case 'learnNextTalent':
      return engine[name](hero, ...args);
    case 'issueMoveCommand':
      return engine[name](args[0], args[1], hero, { directional: args[2] });
    case 'triggerGlyph':
    case 'commandCourierDeliver':
    case 'commandCourierReturn':
    case 'commandCourierBoost':
      return engine[name](side);
    default:
      return engine[name](...args, hero);
  }
}
