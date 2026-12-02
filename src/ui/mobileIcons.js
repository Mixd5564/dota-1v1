const icon = (shape) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shape}</svg>`;

export const MOBILE_ICONS = {
  attack: icon('<path d="M7 16 17 6l4-3-3 5L8 18m-4-5 7 7m-5-3-3 3 1 1 3-3M4 4l5 5m6 6 5 5m-6-2 4-4"/>'),
  lastHit: icon('<circle cx="12" cy="12" r="8"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3m-13 0 2 2 4-4"/>'),
  deny: icon('<path d="M12 3 5 6v5c0 4 3 7 7 10 4-3 7-6 7-10V6l-7-3ZM9 12h6"/>'),
  center: icon('<path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4"/><circle cx="12" cy="12" r="3"/>'),
  pause: icon('<path d="M9 5H6v14h3zm9 0h-3v14h3z"/>'),
  pack: icon('<path d="M8 8V6a4 4 0 0 1 8 0v2m-9-.5h10l3 5V20H4v-7.5l3-5ZM4 13h16m-10 3h4"/>'),
  tools: icon('<path d="m6 4 4 4-2 2-4-4a5 5 0 0 0 6 6l7 7a2 2 0 0 0 3-3l-7-7a5 5 0 0 0-7-5Z"/>'),
  expand: icon('<path d="m9 6 6 6-6 6"/>'),
  courier: icon('<path d="m5 7 7-4 7 4v9l-7 5-7-5V7Zm0 0 7 5 7-5m-7 5v9M2 11h3m14 0h3"/>'),
  gold: icon('<circle cx="12" cy="12" r="8"/><path d="m12 7 3 5-3 5-3-5 3-5Z"/>'),
};
