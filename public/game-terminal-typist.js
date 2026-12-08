// Terminal Typist: type each shell command exactly, as fast as you can. 45 seconds; score is correct characters per minute.
import { daily, frame, h, shuffle, startButton } from './game-kit.js';

const COMMANDS = ['ls -la', 'cd ~/src', 'git status', 'git commit -m "fix"', 'git pull --rebase', 'curl -sI https://pit.world',
  'grep -rn todo src', 'cat README.md', 'mkdir -p build/out', 'chmod +x run.sh', 'tail -f app.log', 'ps aux | grep node',
  'df -h /', 'du -sh *', 'ssh bbs.profullstack.com', 'tar -czf site.tgz public', 'echo $PATH', 'which bun', 'top -o cpu',
  'kill -9 4242', 'man rsync', 'rsync -av src/ backup/', 'find . -name "*.ts"', 'head -n 20 data.csv', 'sort names.txt | uniq',
  'wc -l *.md', 'ping -c 3 pit.world', 'dig +short pit.world', 'history | tail', 'export EDITOR=vim', 'npm run build', 'bun test'];

const f = frame('terminal-typist', { unit: ' cpm' });
if (f) {
  const SECONDS = 45;
  const intro = () => { f.say('Type each command exactly, then press Enter. 45 seconds. Score: correct characters per minute.'); startButton(f, 'Start', play); };
  function play() {
    const list = shuffle(daily('terminal-typist'), COMMANDS);
    let i = 0, chars = 0, left = SECONDS;
    const prompt = h('pre', { class: 'typist' }, '');
    const input = h('input', { type: 'text', class: 'mono', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', 'aria-label': 'Type the command' });
    const form = h('form', {}, [input]);
    f.area.replaceChildren(prompt, form);
    const show = () => { prompt.textContent = `$ ${list[i % list.length]}`; input.value = ''; input.focus(); };
    const status = () => f.say(`${chars} correct characters · ${left}s`);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const want = list[i % list.length];
      if (input.value === want) { chars += want.length; i++; show(); }
      else input.classList.add('wrong'), setTimeout(() => input.classList.remove('wrong'), 300);
      status();
    });
    show(); status();
    const timer = setInterval(() => {
      left--; status();
      if (left > 0) return;
      clearInterval(timer);
      input.disabled = true;
      const cpm = Math.round(chars * (60 / SECONDS));
      const best = f.finish(cpm);
      f.say(`Time! ${cpm} characters per minute over ${i} commands.${best ? ' New best.' : ''}`);
      startButton(f, 'Play again', play);
    }, 1000);
  }
  intro();
}
