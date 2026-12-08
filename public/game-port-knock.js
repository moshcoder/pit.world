// Port Knock: the server knocks a sequence on its ports; knock it back. One more knock each round.
// Today's sequence is the same for everyone. Score is the longest sequence repeated.
import { daily, frame, h, startButton } from './game-kit.js';

const f = frame('port-knock');
if (f) {
  const PORTS = [22, 25, 53, 80, 443, 8080];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const intro = () => { f.say('Watch the knock sequence, then knock the same ports in order. It grows by one each round.'); startButton(f, 'Start', play); };
  async function play() {
    const rand = daily('port-knock');
    const seq = Array.from({ length: 40 }, () => Math.floor(rand() * PORTS.length));
    const pads = PORTS.map((p) => h('button', { type: 'button', class: 'pad', disabled: true }, `:${p}`));
    f.area.replaceChildren(h('div', { class: 'game-grid g3' }, pads));
    let length = 1;
    const flash = async (i, ms) => { pads[i].classList.add('on'); await wait(ms); pads[i].classList.remove('on'); };
    for (;;) {
      f.say(`Round ${length}: watch…`);
      pads.forEach((p) => { p.disabled = true; });
      await wait(500);
      const speed = Math.max(220, 520 - length * 18);
      for (let k = 0; k < length; k++) { await flash(seq[k], speed); await wait(140); }
      f.say(`Round ${length}: your turn`);
      pads.forEach((p) => { p.disabled = false; });
      const ok = await new Promise((resolve) => {
        let at = 0;
        const handlers = pads.map((p, i) => {
          const fn = () => {
            void flash(i, 150);
            if (i !== seq[at]) { cleanup(); resolve(false); return; }
            at++;
            if (at === length) { cleanup(); resolve(true); }
          };
          p.addEventListener('click', fn);
          return fn;
        });
        const cleanup = () => pads.forEach((p, i) => p.removeEventListener('click', handlers[i]));
      });
      if (!ok || length === seq.length) {
        const score = ok ? length : length - 1;
        const best = f.finish(score);
        f.say(`${ok ? 'Perfect run!' : 'Wrong port.'} You repeated ${score} knocks.${best ? ' New best.' : ''}`);
        return startButton(f, 'Play again', play);
      }
      length++;
    }
  }
  intro();
}
