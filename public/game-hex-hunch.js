// Hex Hunch: a colour swatch appears; set three sliders to its short hex code (#rgb, 0-f each).
// Five daily colours, up to 100 points each for how close you get.
import { daily, frame, h, startButton } from './game-kit.js';

const f = frame('hex-hunch');
if (f) {
  const ROUNDS = 5;
  const hex = (n) => n.toString(16);
  const intro = () => { f.say('Guess each colour as a short hex code: one digit, 0 to f, for red, green and blue.'); startButton(f, 'Start', play); };
  function play() {
    const rand = daily('hex-hunch');
    const colours = Array.from({ length: ROUNDS }, () => [0, 0, 0].map(() => Math.floor(rand() * 16)));
    let round = 0, total = 0;
    const next = () => {
      if (round >= ROUNDS) {
        const best = f.finish(total);
        f.say(`Final score ${total} of ${ROUNDS * 100}.${best ? ' New best.' : ''}`);
        return startButton(f, 'Play again', play);
      }
      const target = colours[round];
      const guess = [8, 8, 8];
      const swatch = h('div', { class: 'swatch', role: 'img', 'aria-label': 'Colour to guess' });
      swatch.style.background = `#${target.map(hex).join('')}`;
      const mine = h('div', { class: 'swatch small', role: 'img', 'aria-label': 'Your guess' });
      const code = h('code', {}, '');
      const draw = () => { const c = `#${guess.map(hex).join('')}`; mine.style.background = c; code.textContent = c; };
      const sliders = ['Red', 'Green', 'Blue'].map((name, i) => {
        const s = h('input', { type: 'range', min: 0, max: 15, value: 8, 'aria-label': name });
        s.addEventListener('input', () => { guess[i] = Number(s.value); draw(); });
        return h('label', { class: 'slider' }, [name, s]);
      });
      const lock = h('button', { type: 'button', class: 'btn' }, 'Lock it in');
      lock.addEventListener('click', () => {
        const off = target.reduce((s, v, i) => s + Math.abs(v - guess[i]), 0); // 0..45
        const pts = Math.max(0, Math.round(100 - off * (100 / 24)));
        total += pts; round++;
        f.say(`It was #${target.map(hex).join('')}. You scored ${pts}. Total ${total}.`);
        lock.disabled = true;
        setTimeout(next, 1200);
      }, { once: true });
      f.area.replaceChildren(h('div', { class: 'swatches' }, [swatch, mine]), code, ...sliders, lock);
      draw();
      f.say(`Colour ${round + 1} of ${ROUNDS} · total ${total}`);
    };
    next();
  }
  intro();
}
