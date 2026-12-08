// Packet Dodge: steer a packet left and right past falling firewall blocks. It speeds up; score is seconds survived.
// Arrow keys or A/D, or hold the left or right half of the board on a touch screen.
import { daily, frame, h, startButton } from './game-kit.js';

const f = frame('packet-dodge', { unit: 's' });
if (f) {
  const W = 320, H = 400, P = 18;
  const intro = () => { f.say('Dodge the firewalls. Arrow keys or A and D; on a phone, hold the left or right side.'); startButton(f, 'Start', play); };
  function play() {
    const rand = daily('packet-dodge');
    const canvas = h('canvas', { width: W, height: H, class: 'dodge', 'aria-label': 'Packet Dodge board' });
    f.area.replaceChildren(canvas);
    const ctx = canvas.getContext('2d');
    const css = getComputedStyle(document.body);
    const fg = css.color || '#eee';
    let x = W / 2, dir = 0, blocks = [], t0 = performance.now(), last = t0, spawnIn = 0, alive = true;
    const keys = new Set();
    const onKey = (e) => {
      const k = e.key.toLowerCase();
      if (!['arrowleft', 'arrowright', 'a', 'd'].includes(k)) return;
      e.preventDefault();
      if (e.type === 'keydown') keys.add(k); else keys.delete(k);
    };
    const onTouch = (e) => {
      const t = e.touches?.[0] ?? e;
      if (e.type === 'pointerup' || e.type === 'pointercancel') { dir = 0; return; }
      const r = canvas.getBoundingClientRect();
      dir = t.clientX - r.left < r.width / 2 ? -1 : 1;
    };
    addEventListener('keydown', onKey); addEventListener('keyup', onKey);
    for (const ev of ['pointerdown', 'pointerup', 'pointercancel']) canvas.addEventListener(ev, onTouch);
    canvas.focus();
    const step = (now) => {
      if (!alive) return;
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const secs = (now - t0) / 1000;
      const kd = (keys.has('arrowleft') || keys.has('a') ? -1 : 0) + (keys.has('arrowright') || keys.has('d') ? 1 : 0);
      x = Math.max(P, Math.min(W - P, x + (kd || dir) * 240 * dt));
      spawnIn -= dt;
      if (spawnIn <= 0) {
        const w = 40 + rand() * 70;
        blocks.push({ x: rand() * (W - w), y: -20, w, h: 14 });
        spawnIn = Math.max(0.28, 0.9 - secs * 0.02);
      }
      const speed = 140 + secs * 9;
      for (const b of blocks) b.y += speed * dt;
      blocks = blocks.filter((b) => b.y < H + 20);
      const py = H - 30;
      if (blocks.some((b) => b.y + b.h > py - P / 2 && b.y < py + P / 2 && b.x < x + P / 2 && b.x + b.w > x - P / 2)) alive = false;
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = '#e4572e';
      for (const b of blocks) ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = fg;
      ctx.fillRect(x - P / 2, py - P / 2, P, P);
      ctx.font = '14px monospace';
      ctx.fillText(`${secs.toFixed(1)}s`, 8, 18);
      if (alive) return requestAnimationFrame(step);
      removeEventListener('keydown', onKey); removeEventListener('keyup', onKey);
      const score = Math.floor(secs);
      const best = f.finish(score);
      f.say(`Blocked after ${secs.toFixed(1)} seconds.${best ? ' New best.' : ''}`);
      const again = h('button', { type: 'button', class: 'btn', onclick: play }, 'Play again');
      f.area.append(again);
    };
    f.say('Go!');
    requestAnimationFrame(step);
  }
  intro();
}
