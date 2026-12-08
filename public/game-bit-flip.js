// Bit Flip: turn the register into today's target byte. Flipping a bit also flips its two neighbours.
// Five daily puzzles; the score is total moves (fewer is better).
import { daily, frame, h, startButton } from './game-kit.js';

const f = frame('bit-flip', { higher: false, unit: ' moves' });
if (f) {
  const BITS = 8, ROUNDS = 5;
  const press = (bits, i) => { for (const j of [i - 1, i, i + 1]) if (j >= 0 && j < BITS) bits[j] ^= 1; };
  const puzzles = () => {
    const rand = daily('bit-flip');
    return Array.from({ length: ROUNDS }, (_, r) => {
      const target = Array(BITS).fill(0);
      const presses = 2 + r; // reachable by construction, harder each round
      for (let k = 0; k < presses; k++) press(target, Math.floor(rand() * BITS));
      if (target.every((b) => b === 0)) press(target, 3);
      return target;
    });
  };
  const intro = () => { f.say('Match the target byte. Each flip also flips the bits next to it. Five puzzles, fewest moves wins.'); startButton(f, 'Start', play); };
  function play() {
    const list = puzzles();
    let round = 0, moves = 0;
    const next = () => {
      if (round >= ROUNDS) {
        const best = f.finish(moves);
        f.say(`Solved all five in ${moves} moves.${best ? ' New best.' : ''}`);
        return startButton(f, 'Play again', play);
      }
      const target = list[round];
      const bits = Array(BITS).fill(0);
      const row = (arr, cls) => h('div', { class: `bit-row ${cls}` }, arr.map((b) => h('span', { class: b ? 'bit on' : 'bit' }, b)));
      const targetRow = row(target, 'target');
      const buttons = bits.map((_, i) => h('button', { type: 'button', class: 'bit', 'aria-label': `Flip bit ${BITS - 1 - i}` }, '0'));
      const draw = () => buttons.forEach((b, i) => { b.textContent = bits[i]; b.classList.toggle('on', bits[i] === 1); });
      buttons.forEach((b, i) => b.addEventListener('click', () => {
        press(bits, i); moves++; draw();
        f.say(`Puzzle ${round + 1} of ${ROUNDS} · ${moves} moves`);
        if (bits.every((v, k) => v === target[k])) { round++; setTimeout(next, 350); }
      }));
      f.area.replaceChildren(h('p', { class: 'muted' }, 'Target'), targetRow, h('p', { class: 'muted' }, 'Register'), h('div', { class: 'bit-row' }, buttons));
      draw();
      f.say(`Puzzle ${round + 1} of ${ROUNDS} · ${moves} moves`);
    };
    next();
  }
  intro();
}
