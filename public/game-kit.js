// Shared helpers for the pit.world arcade games (public/game-*.js, pages from src/html.ts gamePlayPage).
// Every game is seeded by the Pacific date and its own name, so everyone gets the same daily puzzle.

/** Today's date in Pacific time, YYYY-MM-DD (the same day boundary as the Daily Round). */
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());

/** A small deterministic PRNG (mulberry32) seeded from a string. */
export function rng(seedText) {
  let h = 1779033703 ^ seedText.length;
  for (let i = 0; i < seedText.length; i++) { h = Math.imul(h ^ seedText.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Today's PRNG for one game. */
export const daily = (game) => rng(`${today()}:${game}`);
export const pick = (rand, list) => list[Math.floor(rand() * list.length)];
export function shuffle(rand, list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

/** Build an element: h('button', { class: 'x', onclick: fn }, 'text' | node | [nodes]). */
export function h(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of [].concat(children)) if (c != null) node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return node;
}

/**
 * The page's game frame: root element, a status line, a play area and a best-score line.
 * `higher` says whether a bigger score is better.
 */
export function frame(game, { higher = true, unit = '' } = {}) {
  const root = document.querySelector(`[data-game="${game}"]`);
  if (!root) return null;
  const status = root.querySelector('[data-game-status]');
  const area = root.querySelector('[data-game-area]');
  const bestLine = root.querySelector('[data-game-best]');
  const key = `pw-game-best:${game}`;
  const read = () => { try { const v = localStorage.getItem(key); return v == null ? null : Number(v); } catch { return null; } };
  const showBest = () => { const b = read(); if (bestLine) bestLine.textContent = b == null ? 'No best score yet on this browser.' : `Your best: ${b}${unit}`; };
  showBest();
  return {
    root, area,
    say: (text) => { status.textContent = text; },
    /** Record a finished score; returns true when it beats the stored best. */
    finish(score) {
      const b = read();
      const better = b == null || (higher ? score > b : score < b);
      if (better) { try { localStorage.setItem(key, String(score)); } catch {} }
      showBest();
      return better;
    },
    clear: () => area.replaceChildren(),
  };
}

/** A start (or play again) button in the play area. */
export function startButton(f, label, onStart) {
  const b = h('button', { class: 'btn', type: 'button', onclick: () => onStart() }, label);
  f.area.replaceChildren(b);
  b.focus({ preventScroll: true });
  // The screenshot page (/games/shot/<slug>) starts the game once by itself, so the cover shows play.
  if (document.body.hasAttribute('data-autostart') && !autostarted) {
    autostarted = true;
    setTimeout(() => onStart(), 0);
  }
}
let autostarted = false;
