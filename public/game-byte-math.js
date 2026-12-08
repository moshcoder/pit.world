// Byte Math: ten quick questions in hex, binary and decimal, four choices each. Faster answers score more.
import { daily, frame, h, shuffle, startButton } from './game-kit.js';

const f = frame('byte-math');
if (f) {
  const ROUNDS = 10;
  const bin = (n) => n.toString(2).padStart(8, '0');
  const hx = (n) => `0x${n.toString(16).toUpperCase().padStart(2, '0')}`;
  const make = (rand) => {
    const n = Math.floor(rand() * 256), m = Math.floor(rand() * 64);
    const kinds = [
      () => ({ q: `${hx(n)} in decimal?`, a: String(n), wrong: (d) => String((n + d + 256) % 256) }),
      () => ({ q: `${n} in hex?`, a: hx(n), wrong: (d) => hx((n + d + 256) % 256) }),
      () => ({ q: `${bin(n)} in decimal?`, a: String(n), wrong: (d) => String((n ^ (1 << (Math.abs(d) % 8))) % 256) }),
      () => ({ q: `${hx(n)} + ${m}?`, a: String(n + m), wrong: (d) => String(n + m + d) }),
      () => ({ q: `${hx(n)} AND 0x0F?`, a: String(n & 15), wrong: (d) => String(((n & 15) + d + 16) % 16) }),
      () => ({ q: `${n} shifted left by 1?`, a: String(n << 1), wrong: (d) => String((n << 1) + d * 2) }),
    ];
    const k = kinds[Math.floor(rand() * kinds.length)]();
    const choices = new Set([k.a]);
    for (const d of [1, -1, 2, -2, 16, -16, 3, 8, -8]) { if (choices.size >= 4) break; choices.add(k.wrong(d)); }
    return { q: k.q, a: k.a, choices: shuffle(rand, [...choices]) };
  };
  const intro = () => { f.say('Ten questions on hex, binary and decimal. Up to 10 points each; faster answers score more.'); startButton(f, 'Start', play); };
  function play() {
    const rand = daily('byte-math');
    const qs = Array.from({ length: ROUNDS }, () => make(rand));
    let i = 0, score = 0, started = 0;
    const next = () => {
      if (i >= ROUNDS) {
        const best = f.finish(score);
        f.say(`Score ${score} of ${ROUNDS * 10}.${best ? ' New best.' : ''}`);
        return startButton(f, 'Play again', play);
      }
      const q = qs[i];
      started = performance.now();
      const buttons = q.choices.map((c) => h('button', { type: 'button', class: 'mono' }, c));
      buttons.forEach((b) => b.addEventListener('click', () => {
        const secs = (performance.now() - started) / 1000;
        const pts = b.textContent === q.a ? Math.max(3, 10 - Math.floor(secs / 1.5)) : 0;
        score += pts; i++;
        f.say(pts ? `Right, +${pts}. Total ${score}.` : `It was ${q.a}. Total ${score}.`);
        setTimeout(next, 600);
      }, { once: true }));
      f.area.replaceChildren(h('h3', { class: 'mono' }, q.q), h('div', { class: 'games-options' }, buttons));
      buttons[0].focus({ preventScroll: true });
    };
    next();
  }
  intro();
}
