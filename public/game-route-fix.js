// Route Fix: today's 5x5 network is scrambled. Tap a tile to rotate it until every node links back to the hub.
// Score is taps (fewer is better).
import { daily, frame, h, startButton } from './game-kit.js';

const f = frame('route-fix', { higher: false, unit: ' taps' });
if (f) {
  const N = 5, UP = 1, RIGHT = 2, DOWN = 4, LEFT = 8;
  const DIRS = [[UP, -1, 0, DOWN], [RIGHT, 0, 1, LEFT], [DOWN, 1, 0, UP], [LEFT, 0, -1, RIGHT]];
  const rot = (m) => ((m << 1) | (m >> 3)) & 15; // clockwise
  const HUB = Math.floor(N / 2) * N + Math.floor(N / 2);
  const glyph = (m) => ({ 1: '╵', 2: '╶', 4: '╷', 8: '╴', 3: '└', 6: '┌', 12: '┐', 9: '┘', 5: '│', 10: '─', 7: '├', 14: '┬', 13: '┤', 11: '┴', 15: '┼' })[m] ?? ' ';
  const build = (rand) => {
    // A random spanning tree from the hub (randomised depth-first search): every tile is needed.
    const mask = Array(N * N).fill(0), seen = new Set([HUB]), stack = [HUB];
    while (stack.length) {
      const c = stack[stack.length - 1], r = Math.floor(c / N), col = c % N;
      const opts = DIRS.filter(([, dr, dc]) => { const rr = r + dr, cc = col + dc; return rr >= 0 && rr < N && cc >= 0 && cc < N && !seen.has(rr * N + cc); });
      if (!opts.length) { stack.pop(); continue; }
      const [bit, dr, dc, back] = opts[Math.floor(rand() * opts.length)];
      const n = (r + dr) * N + col + dc;
      mask[c] |= bit; mask[n] |= back; seen.add(n); stack.push(n);
    }
    const scrambled = mask.map((m) => { let x = m; for (let k = Math.floor(rand() * 4); k > 0; k--) x = rot(x); return x; });
    return scrambled;
  };
  const linked = (mask) => {
    const seen = new Set([HUB]), q = [HUB];
    while (q.length) {
      const c = q.shift(), r = Math.floor(c / N), col = c % N;
      for (const [bit, dr, dc, back] of DIRS) {
        const rr = r + dr, cc = col + dc, n = rr * N + cc;
        if (rr < 0 || rr >= N || cc < 0 || cc >= N || seen.has(n)) continue;
        if (mask[c] & bit && mask[n] & back) { seen.add(n); q.push(n); }
      }
    }
    return seen;
  };
  const intro = () => { f.say('Rotate tiles until every node links back to the hub in the middle. Fewest taps wins.'); startButton(f, 'Start', play); };
  function play() {
    const mask = build(daily('route-fix'));
    let taps = 0;
    const tiles = mask.map((_, i) => h('button', { type: 'button', class: i === HUB ? 'tile hub' : 'tile', 'aria-label': `Tile ${i + 1}` }));
    const draw = () => {
      const on = linked(mask);
      tiles.forEach((t, i) => { t.textContent = glyph(mask[i]); t.classList.toggle('on', on.has(i)); });
      return on.size === N * N;
    };
    tiles.forEach((t, i) => t.addEventListener('click', () => {
      mask[i] = rot(mask[i]); taps++;
      const done = draw();
      f.say(done ? '' : `${taps} taps · ${linked(mask).size} of ${N * N} nodes linked`);
      if (!done) return;
      const best = f.finish(taps);
      f.say(`Network restored in ${taps} taps.${best ? ' New best.' : ''}`);
      tiles.forEach((b) => { b.disabled = true; });
      f.area.append(h('button', { type: 'button', class: 'btn', onclick: play }, 'Play again'));
    }));
    f.area.replaceChildren(h('div', { class: 'game-grid g5 route' }, tiles));
    if (draw()) { mask[0] = rot(mask[0]); draw(); }
    f.say(`0 taps · ${linked(mask).size} of ${N * N} nodes linked`);
  }
  intro();
}
