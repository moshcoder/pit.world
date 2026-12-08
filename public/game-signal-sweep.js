// Signal Sweep: nodes on a 4x4 grid light up and fade; hit them before they go dark. 30 seconds.
import { daily, frame, h, startButton } from './game-kit.js';

const f = frame('signal-sweep');
if (f) {
  const SIZE = 16, SECONDS = 30;
  const intro = () => { f.say('Hit each lit node before it fades. Wrong taps cost a point. 30 seconds.'); startButton(f, 'Start sweep', play); };
  function play() {
    const rand = daily('signal-sweep');
    let score = 0, left = SECONDS, timer = 0, spawner = 0;
    const cells = Array.from({ length: SIZE }, (_, i) => h('button', { type: 'button', class: 'cell', 'aria-label': `Node ${i + 1}` }));
    const lit = new Map();
    const grid = h('div', { class: 'game-grid g4' }, cells);
    f.area.replaceChildren(grid);
    const update = () => f.say(`Score ${score} · ${left}s left`);
    cells.forEach((c, i) => c.addEventListener('pointerdown', () => {
      if (lit.has(i)) { clearTimeout(lit.get(i)); lit.delete(i); c.classList.remove('on'); score++; }
      else score = Math.max(0, score - 1);
      update();
    }));
    const spawn = () => {
      const free = cells.map((_, i) => i).filter((i) => !lit.has(i));
      if (free.length) {
        const i = free[Math.floor(rand() * free.length)];
        cells[i].classList.add('on');
        const life = Math.max(450, 1300 - (SECONDS - left) * 25);
        lit.set(i, setTimeout(() => { cells[i].classList.remove('on'); lit.delete(i); }, life));
      }
      spawner = setTimeout(spawn, Math.max(260, 700 - (SECONDS - left) * 12));
    };
    update(); spawn();
    timer = setInterval(() => {
      left--; update();
      if (left > 0) return;
      clearInterval(timer); clearTimeout(spawner); lit.forEach((t) => clearTimeout(t));
      const best = f.finish(score);
      f.say(`Time! You swept ${score} signals.${best ? ' New best.' : ''}`);
      startButton(f, 'Play again', play);
    }, 1000);
  }
  intro();
}
