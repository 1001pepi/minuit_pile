import { html, useEffect, useRef, useState } from '/vendor/htm/standalone.module.js';
import { useNow } from './net.js';

const COLORS = ['#ff7a5c', '#ffe14d', '#6ff0b8', '#fff3d9', '#8fc7ff', '#ff9edb'];

function Fireworks() {
  const ref = useRef();
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const c = ref.current, g = c.getContext('2d');
    let parts = [], raf, last = 0;
    const size = () => { c.width = innerWidth; c.height = innerHeight; };
    size();
    addEventListener('resize', size);
    const frame = (t) => {
      raf = requestAnimationFrame(frame);
      if (t - last > 420) {
        last = t;
        const x = c.width * (0.1 + Math.random() * 0.8), y = c.height * (0.08 + Math.random() * 0.45);
        const color = COLORS[Math.floor(Math.random() * COLORS.length)], power = Math.min(c.width, c.height) / 110;
        for (let i = 0; i < 60; i++) {
          const a = Math.random() * 7, v = power * (0.3 + Math.random());
          parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, color });
        }
      }
      g.clearRect(0, 0, c.width, c.height);
      parts = parts.filter((p) => (p.life -= 0.012) > 0);
      for (const p of parts) {
        p.x += p.vx; p.y += p.vy; p.vx *= 0.975; p.vy = p.vy * 0.975 + 0.05;
        g.globalAlpha = p.life; g.fillStyle = p.color;
        g.fillRect(p.x, p.y, 5, 5);
      }
      g.globalAlpha = 1;
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); removeEventListener('resize', size); };
  }, []);
  return html`<canvas ref=${ref} class="fireworks" />`;
}

/** Prend tout l'écran de la dernière minute jusqu'à 45 s après minuit. */
export function Midnight({ target, year }) {
  const now = useNow(100);
  const [closed, close] = useState(false);
  const left = target - now;
  if (left > 60_000 || left <= -45_000 || closed) return null;
  if (left <= 0) {
    return html`<div class="midnight party" role="alert">
      <${Fireworks} />
      <p>Bonne année</p><strong>${year}</strong>
      <button class="ghost" onClick=${() => close(true)}>Continuer la soirée</button>
    </div>`;
  }
  const s = Math.ceil(left / 1000);
  return html`<div class=${`midnight ${s <= 10 ? 'final' : ''}`}>
    <p>${s <= 10 ? 'Tous ensemble !' : 'Posez les téléphones, prenez un verre'}</p>
    <strong key=${s}>${s}</strong>
  </div>`;
}
