export const UI_LABELS = {
  heroName: 'Shadow Fiend',
  innate: 'Necromastery',
  razeQ: 'Shadowraze (Near)',
  razeW: 'Shadowraze (Medium)',
  razeE: 'Shadowraze (Far)',
  auraD: 'Presence of the Dark Lord',
  ultR: 'Requiem of Souls',
};

export const ABILITY_LABELS = {
  Q: UI_LABELS.razeQ, W: UI_LABELS.razeW, E: UI_LABELS.razeE,
  D: UI_LABELS.auraD, R: UI_LABELS.ultR,
};

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

export function escapeLabel(label) {
  return label.replace(/[&<>"]/g, (char) => ENTITIES[char]);
}
