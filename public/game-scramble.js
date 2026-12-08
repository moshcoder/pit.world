// Scramble: five scrambled words from the open web and the terminal. 90 seconds; skip any you like.
import { daily, frame, h, shuffle, startButton } from './game-kit.js';

const WORDS = ['browser', 'protocol', 'terminal', 'compiler', 'packet', 'router', 'kernel', 'domain', 'server', 'cookie', 'script',
  'gateway', 'firewall', 'network', 'archive', 'bitrate', 'cursor', 'daemon', 'encrypt', 'hostname', 'keyboard', 'library',
  'monitor', 'pixel', 'process', 'refresh', 'sandbox', 'signal', 'syntax', 'thread', 'upload', 'virtual', 'website', 'widget',
  'backup', 'binary', 'buffer', 'cipher', 'console', 'debug', 'emoji', 'folder', 'hyperlink', 'modem', 'offline', 'podcast'];

const f = frame('scramble');
if (f) {
  const ROUNDS = 5, SECONDS = 90;
  const intro = () => { f.say('Unscramble five words in 90 seconds. Skips are free; each solve is 10 points plus time left.'); startButton(f, 'Start', play); };
  function play() {
    const rand = daily('scramble');
    const words = shuffle(rand, WORDS).slice(0, ROUNDS);
    const scrambled = words.map((w) => { let s = w; for (let k = 0; k < 8 && s === w; k++) s = shuffle(rand, [...w]).join(''); return s; });
    let i = 0, score = 0, left = SECONDS;
    const tiles = h('p', { class: 'tiles' });
    const input = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', 'aria-label': 'Your answer', maxlength: 20 });
    const skip = h('button', { type: 'button', class: 'btn' }, 'Skip');
    const form = h('form', { class: 'field-group' }, [input, h('button', { type: 'submit', class: 'btn' }, 'Guess'), skip]);
    f.area.replaceChildren(tiles, form);
    const show = () => { tiles.textContent = scrambled[i].toUpperCase().split('').join(' '); input.value = ''; input.focus(); f.say(`Word ${i + 1} of ${ROUNDS} · ${score} points · ${left}s`); };
    const end = () => {
      clearInterval(timer);
      const best = f.finish(score);
      f.say(`Done: ${score} points. Today's words: ${words.join(', ')}.${best ? ' New best.' : ''}`);
      startButton(f, 'Play again', play);
    };
    const advance = () => { i++; if (i >= ROUNDS) end(); else show(); };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (input.value.trim().toLowerCase() === words[i]) { score += 10 + Math.floor(left / 10); advance(); }
      else { input.select(); f.say(`Not it. Word ${i + 1} of ${ROUNDS} · ${score} points · ${left}s`); }
    });
    skip.addEventListener('click', advance);
    const timer = setInterval(() => { left--; if (left <= 0) end(); else f.say(`Word ${i + 1} of ${ROUNDS} · ${score} points · ${left}s`); }, 1000);
    show();
  }
  intro();
}
