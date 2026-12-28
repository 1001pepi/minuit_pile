import { html, useEffect, useRef, useState } from '/vendor/htm/standalone.module.js';
import { request, socket } from './net.js';

const COLORS = ['#14165a', '#e0362c', '#ff9a1f', '#ffd400', '#1f9d55', '#1e7bff', '#8b45d6', '#7a4a24', '#ffffff'];
const NAMES = ['Noir', 'Rouge', 'Orange', 'Jaune', 'Vert', 'Bleu', 'Violet', 'Marron', 'Gomme'];
const WIDTHS = [6, 14, 30, 60];
const ERASER = COLORS.length - 1;
const W = 1000, H = 750;

/** Feuille partagée. `draw` : on dessine dessus ; sinon on regarde les traits arriver. */
export function Sketch({ id, draw }) {
  const canvas = useRef(), strokes = useRef([]), pen = useRef({ c: 0, w: 1 });
  const [tool, setTool] = useState({ c: 0, w: 1 });
  const [drawn, setDrawn] = useState(false);
  pen.current = tool;

  function line(s, from) {
    const g = canvas.current.getContext('2d');
    const p = s.p, i = Math.max(0, from - 2);
    g.strokeStyle = g.fillStyle = COLORS[s.c];
    g.lineWidth = WIDTHS[s.w];
    g.lineCap = g.lineJoin = 'round';
    g.beginPath();
    if (p.length === 2) { g.arc(p[0], p[1], WIDTHS[s.w] / 2, 0, 7); return g.fill(); }
    g.moveTo(p[i], p[i + 1]);
    for (let k = i + 2; k < p.length; k += 2) g.lineTo(p[k], p[k + 1]);
    g.stroke();
  }
  function redraw() {
    const g = canvas.current.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, W, H);
    strokes.current.forEach((s) => line(s, 0));
  }
  function apply({ t, c, w, p }) {
    const list = strokes.current;
    if (t === 'start') { list.push({ c, w, p: [...p] }); line(list.at(-1), 0); }
    else if (t === 'more' && list.length) { const s = list.at(-1), n = s.p.length; s.p.push(...p); line(s, n); }
    else if (t === 'undo') { list.pop(); redraw(); }
    else if (t === 'clear') { list.length = 0; redraw(); }
    setDrawn(list.length > 0);
  }

  // Au premier affichage et après chaque reconnexion, on redemande le dessin entier.
  useEffect(() => {
    let alive = true, ready = false, early = [];
    const load = async () => {
      ready = false;
      const r = await request('ink.all', {});
      if (!alive) return;
      strokes.current = r.id === id ? r.strokes ?? [] : [];
      redraw();
      setDrawn(strokes.current.length > 0);
      ready = true;
      early = [];
    };
    const receive = (op) => { if (op.id !== id) return; if (ready) apply(op); else early.push(op); };
    redraw();
    load();
    socket.on('ink', receive);
    socket.on('connect', load);
    return () => { alive = false; socket.off('ink', receive); socket.off('connect', load); };
  }, [id]);

  useEffect(() => {
    if (!draw) return;
    const el = canvas.current;
    let finger = null, waiting = [];
    const send = (op) => { apply(op); request('ink', op); };
    const flush = () => { if (waiting.length) { request('ink', { t: 'more', p: waiting }); waiting = []; } };
    const at = (e) => {
      const b = el.getBoundingClientRect();
      const fit = (v, max) => Math.max(0, Math.min(max, Math.round(v)));
      return [fit(((e.clientX - b.left) / b.width) * W, W), fit(((e.clientY - b.top) / b.height) * H, H)];
    };
    const down = (e) => {
      if (finger !== null) return;
      e.preventDefault();
      finger = e.pointerId;
      try { el.setPointerCapture(finger); } catch { /* doigt déjà levé */ }
      send({ t: 'start', ...pen.current, p: at(e) });
    };
    const move = (e) => {
      if (e.pointerId !== finger) return;
      const p = (e.getCoalescedEvents?.() ?? []).concat(e).flatMap(at);
      const last = strokes.current.at(-1)?.p.slice(-2) ?? [];
      const kept = [];
      let [x, y] = last;
      for (let i = 0; i < p.length; i += 2) if (Math.hypot(p[i] - x, p[i + 1] - y) >= 3) { kept.push(p[i], p[i + 1]); [x, y] = [p[i], p[i + 1]]; }
      if (!kept.length) return;
      apply({ t: 'more', p: kept });
      waiting.push(...kept);
      if (waiting.length > 400) flush();
    };
    const up = (e) => { if (e.pointerId === finger) { finger = null; flush(); } };
    const timer = setInterval(flush, 50);
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    return () => {
      flush();
      clearInterval(timer);
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
  }, [draw, id]);

  const order = (t) => { apply({ t }); request('ink', { t }); };
  return html`<div class="sketch"><canvas ref=${canvas} width=${W} height=${H} class=${draw ? 'drawing' : ''} aria-label=${draw ? 'Ta feuille' : 'Dessin en cours'} />
    ${draw && html`<div class="palette" role="group" aria-label="Couleurs">${COLORS.map((c, i) => html`<button key=${c} class=${i === ERASER ? 'ink eraser' : 'ink'} style=${{ '--ink': c }} aria-label=${NAMES[i]} aria-pressed=${tool.c === i} onClick=${() => setTool({ c: i, w: i === ERASER ? Math.max(2, tool.w) : tool.w })}>${i === ERASER ? 'Gomme' : ''}</button>`)}</div>
      <div class="palette tools">${WIDTHS.map((w, i) => html`<button key=${w} class="nib" aria-label=${`Trait ${i + 1} sur ${WIDTHS.length}`} aria-pressed=${tool.w === i} onClick=${() => setTool({ ...tool, w: i })}><i style=${{ width: `${6 + i * 5}px`, height: `${6 + i * 5}px` }} /></button>`)}
        <button class="ghost mini" disabled=${!drawn} onClick=${() => order('undo')}>Annuler</button><button class="ghost mini" disabled=${!drawn} onClick=${() => order('clear')}>Effacer</button></div>`}</div>`;
}
