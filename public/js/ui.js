import { html } from '/vendor/htm/standalone.module.js';
import { useNow } from './net.js';

const pad = (n) => String(n).padStart(2, '0');

export function formatLeft(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60;
  if (d) return `${d} j ${pad(h)}:${pad(m)}:${pad(s % 60)}`;
  return h ? `${pad(h)}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
}

export const formatDuration = (s) => (s ? `${Math.floor(s / 60)}:${pad(s % 60)}` : '');

/** Cadran dont la part jaune, entre la petite aiguille et le XII, est la nuit qui reste. */
export function Dial({ target, now }) {
  const left = Math.max(0, target - now);
  const midnight = left === 0;
  const hour = midnight ? 0 : (360 - (left / 43_200_000) * 360) % 360;
  const minute = midnight ? 0 : (360 - ((left / 3_600_000) % 1) * 360) % 360;
  const second = midnight ? 0 : (360 - (Math.ceil(left / 1000) % 60) * 6) % 360;
  const point = (deg, r) => [100 + r * Math.sin((deg * Math.PI) / 180), 100 - r * Math.cos((deg * Math.PI) / 180)];
  const [x, y] = point(hour, 78);
  const wedge = left && left < 43_200_000 ? `M100 100L${x} ${y}A78 78 0 ${360 - hour > 180 ? 1 : 0} 1 100 22Z` : null;
  return html`<svg class="dial" viewBox="0 0 200 200" role="img" aria-label="Horloge avant minuit">
    <circle cx="100" cy="100" r="97" class="dial-face" />
    ${wedge && html`<path d=${wedge} class="dial-wedge" />`}
    ${Array.from({ length: 60 }, (_, i) => {
      const [x1, y1] = point(i * 6, i % 5 ? 88 : 83), [x2, y2] = point(i * 6, 92);
      return html`<line key=${i} x1=${x1} y1=${y1} x2=${x2} y2=${y2} class=${i % 5 ? 'tick' : 'tick big'} />`;
    })}
    <g transform=${`rotate(${hour} 100 100)`}><line x1="100" y1="100" x2="100" y2="54" class="hand hour" /></g>
    <g transform=${`rotate(${minute} 100 100)`}><line x1="100" y1="100" x2="100" y2="30" class="hand minute" /></g>
    <g transform=${`rotate(${second} 100 100)`}><line x1="100" y1="112" x2="100" y2="24" class="hand second" /></g>
    <circle cx="100" cy="100" r="5" class="dial-pin" />
  </svg>`;
}

/** La photo choisie, ou l'animal reçu en arrivant. */
export const Face = ({ p }) => (p ? (p.face ? html`<img class="face" src=${p.face} alt="" />` : html`<span class="animal">${p.emoji}</span>`) : null);

export function Who({ p, sub, children, tone }) {
  if (!p) return null;
  return html`<div class=${`who ${tone ?? ''}`}>
    <span class="avatar" style=${{ background: p.color }}><${Face} p=${p} /></span>
    <span class="who-name">${p.name}${sub && html`<small>${sub}</small>`}</span>${children}
  </div>`;
}

export function Chip({ p, dim }) {
  return p ? html`<span class=${`chip ${dim ? 'dim' : ''}`} style=${{ '--c': p.color }}><${Face} p=${p} /> ${p.name}</span>` : null;
}

const RING = 2 * Math.PI * 44;

/** Anneau qui se vide avec le temps : jaune, puis rouge clignotant à la fin. Vert (`calm`) : la suite arrive. */
export function Timer({ g, calm }) {
  const now = useNow(100);
  const { deadline, length, paused } = g;
  const left = paused ? g.remaining : deadline && Math.max(0, deadline - now);
  if (left == null) return paused ? html`<span class="timer">Pause</span>` : null;
  const s = Math.ceil(left / 1000);
  const hot = !calm && !paused && s <= (length > 40_000 ? 10 : 5);
  return html`<span class=${`ring ${calm ? 'calm' : hot ? 'hot' : ''}`} role="timer" aria-label=${paused ? 'Pause' : `${calm ? 'Suite dans ' : ''}${s} secondes`}>
    <svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="44" /><circle class="ring-left" cx="50" cy="50" r="44"
      stroke-dasharray=${RING} stroke-dashoffset=${RING * (1 - Math.min(1, left / length))} /></svg>
    <b class=${paused || s >= 60 ? 'small' : ''}>${paused ? 'Pause' : s >= 60 ? `${Math.floor(s / 60)}:${pad(s % 60)}` : s}</b></span>`;
}

export function Ranking({ rows, find, me, limit = 99, unit = 'pts' }) {
  return html`<ol class="ranking">${rows.slice(0, limit).map((r, i) => {
    const place = r.rank ?? rows.findIndex((x) => x.points === r.points && x.wins === r.wins) + 1;
    const p = find(r.id);
    return p && html`<li key=${r.id} class=${`${place === 1 && r.points > 0 ? 'first' : ''} ${r.id === me ? 'me' : ''}`}>
      <b class="place">${place}</b>
      <${Who} p=${p} sub=${r.played ? `${r.played} partie${r.played > 1 ? 's' : ''}${r.wins ? `, ${r.wins} gagnée${r.wins > 1 ? 's' : ''}` : ''}` : null} />
      <span class="pts">${r.points}<small> ${unit}</small></span>
    </li>`;
  })}</ol>`;
}
