import { html, useEffect, useRef } from '/vendor/htm/standalone.module.js';
import { Face, Who } from './ui.js';

const COLORS = ['#ff7a5c', '#ffe14d', '#6ff0b8', '#fff3d9', '#8fc7ff', '#ff9edb', '#c79bff'];
const REVEAL = 3300; // instant où le vainqueur apparaît, comme dans style.css

/** Confettis : trois éclats à l'arrivée du vainqueur, puis une pluie qui se calme. */
function Confetti({ tv }) {
  const ref = useRef();
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const c = ref.current, g = c.getContext('2d');
    let parts = [], raf, last = 0, bursts = 0;
    const start = performance.now(), end = tv ? 45_000 : 16_000, max = tv ? 420 : 200;
    const size = () => { c.width = c.offsetWidth; c.height = c.offsetHeight; };
    size();
    addEventListener('resize', size);
    const paper = (x, y, vx, vy) => parts.length < max && parts.push({ x, y, vx, vy, a: Math.random() * 6, va: (Math.random() - 0.5) * 0.3, w: 5 + Math.random() * 6, h: 8 + Math.random() * 7, color: COLORS[Math.floor(Math.random() * COLORS.length)], round: Math.random() < 0.25 });
    const burst = (x, y, n) => { const k = Math.min(c.width, 900) / 60; for (let i = 0; i < n; i++) { const a = -Math.PI * Math.random(), v = k * (0.35 + Math.random() * 0.75); paper(x, y, Math.cos(a) * v, Math.sin(a) * v); } };
    const frame = (now) => {
      const t = now - start, dt = Math.min(3, (now - (last || now)) / 16.7);
      last = now;
      const times = [REVEAL, REVEAL + 450, REVEAL + 900, REVEAL + 3000, REVEAL + 6000];
      while (bursts < times.length && t > times[bursts]) { burst(c.width * [0.5, 0.18, 0.82, 0.3, 0.7][bursts], c.height * 0.45, tv ? 110 : 60); bursts++; }
      if (t > REVEAL && t < end && Math.random() < 0.35 * dt * (1 - t / end)) paper(Math.random() * c.width, -12, (Math.random() - 0.5) * 2, 1 + Math.random() * 2);
      g.clearRect(0, 0, c.width, c.height);
      parts = parts.filter((p) => p.y < c.height + 20);
      for (const p of parts) {
        p.vx *= 0.985 ** dt; p.vy = Math.min(p.vy + 0.16 * dt, 3.4); p.x += (p.vx + Math.sin(p.a) * 0.6) * dt; p.y += p.vy * dt; p.a += p.va * dt;
        g.save(); g.translate(p.x, p.y); g.rotate(p.a); g.scale(1, Math.cos(p.a * 2)); g.fillStyle = p.color;
        if (p.round) { g.beginPath(); g.arc(0, 0, p.w / 2, 0, 7); g.fill(); } else g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        g.restore();
      }
      if (t < end || parts.length) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); removeEventListener('resize', size); };
  }, []);
  return html`<canvas ref=${ref} class="confetti" aria-hidden="true" />`;
}

/** Guirlande d'ampoules et de fanions. */
const SPAN = 150, SWAGS = 8;
const curve = (t, depth) => 8 + depth * 4 * t * (1 - t);
const Garland = () => html`<svg class="garland" viewBox=${`0 0 ${SPAN * SWAGS} 80`} preserveAspectRatio="xMidYMin slice" aria-hidden="true">
  ${Array.from({ length: SWAGS }, (_, s) => html`<g key=${s} transform=${`translate(${s * SPAN} 0)`}>
    <path d=${`M0 8Q${SPAN / 2} ${8 + 44 * 2} ${SPAN} 8`} class="wire" transform="scale(1 .5) translate(0 8)" />
    ${[0.12, 0.31, 0.5, 0.69, 0.88].map((t, i) => { const x = t * SPAN, y = curve(t, 22), color = COLORS[(s * 5 + i) % COLORS.length]; return i % 2
      ? html`<path key=${i} d=${`M${x - 9} ${y - 1}H${x + 9}L${x} ${y + 21}Z`} fill=${color} class="flag" style=${{ transformOrigin: `${x}px ${y}px`, animationDelay: `${-(s + i) * 0.37}s` }} />`
      : html`<g key=${i} class="bulb" style=${{ animationDelay: `${-((s * 5 + i) % 4) * 0.4}s` }}><circle cx=${x} cy=${y + 9} r="11" fill=${color} opacity=".3" /><rect x=${x - 3} y=${y - 1} width="6" height="5" fill="#fff3d9" /><circle cx=${x} cy=${y + 9} r="6.500" fill=${color} /></g>`; })}
  </g>`)}
</svg>`;

const Crown = () => html`<svg class="crown" viewBox="0 0 60 40" aria-hidden="true"><path d="M6 36 2 10 18 21 30 3 42 21 58 10 54 36Z" fill="#ffd21f" stroke="#a8720a" stroke-width="2.500" stroke-linejoin="round" /><circle cx="30" cy="28" r="4" fill="#ff4d8d" /><circle cx="16" cy="29" r="2.600" fill="#35c759" /><circle cx="44" cy="29" r="2.600" fill="#2f6bff" /></svg>`;

const points = (n) => n.toLocaleString('fr-FR');

/** Résultats d'une partie : le podium se dévoile du troisième au premier, puis la liste complète. */
export function Podium({ g, find, me, tv }) {
  const people = g.ranking.filter((r) => find(r.id));
  if (!people.length) return html`<h2 class="question">Partie terminée</h2>`;
  const units = g.teamRanking
    ? g.teamRanking.map((r) => ({ ...r, name: `${g.teams[r.id].emoji} ${g.teams[r.id].name}`, faces: g.teams[r.id].members.map(find).filter(Boolean) }))
    : people.map((r) => ({ ...r, name: find(r.id).name, faces: [find(r.id)] }));
  const top = units.slice(0, 3);
  const winners = units.filter((u) => u.rank === 1);
  return html`<div class="results">
    <${Garland} /><${Confetti} tv=${tv} />
    <h2 class="question winner">${g.teamRanking ? `${winners.map((w) => w.name).join(' et ')} ${winners.length > 1 ? 'à égalité' : 'gagnent'} !` : `Bravo ${winners.map((w) => w.name).join(' et ')} !`}</h2>
    <ol class=${`podium n${top.length}`}>${top.map((u, i) => html`<li key=${u.id} class=${`pod pos${i + 1} rank${u.rank} ${u.id === me ? 'me' : ''}`}>
      ${u.rank === 1 && html`<span class="rays" />`}
      <div class="pod-who"><div class=${`pod-faces ${u.faces.length > 1 ? 'many' : ''}`}>${u.rank === 1 && html`<${Crown} />`}${u.faces.map((p) => html`<span key=${p.id} class="pod-face" style=${{ background: p.color }}><${Face} p=${p} /></span>`)}</div>
        <b>${u.name}</b><small>${points(u.score)} pts</small></div>
      <div class="pod-step"><strong>${u.rank}</strong></div></li>`)}</ol>
    <ol class="final">${people.map((r, i) => html`<li key=${r.id} class=${`${r.rank === 1 ? 'first' : ''} ${r.id === me ? 'me' : ''}`} style=${{ animationDelay: `${3.9 + i * 0.09}s` }}>
      <b class="place">${r.rank}</b><${Who} p=${find(r.id)} sub=${`${points(r.score)} pts dans la partie`} /><span class="pts">+${r.points}</span></li>`)}</ol>
    <p class="muted">Les points à droite s'ajoutent au classement de la soirée.</p>
  </div>`;
}
