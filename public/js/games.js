import { html, useEffect, useRef, useState } from '/vendor/htm/standalone.module.js';
import { act } from './net.js';
import { Sketch } from './sketch.js';
import { Podium } from './podium.js';
import { Chip, Face, Ranking, Timer, Who } from './ui.js';

const send = (data) => act('game.input', { data });
const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
const number = (n) => n.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
// Une année ne prend pas d'espace de milliers.
const value = (n, unit) => (unit ? `${number(n)} ${unit}` : String(n));

function Answered({ g, find }) {
  const missing = g.players.filter((id) => !g.data.answered.includes(id));
  return html`<p class="muted">${missing.length ? html`On attend ${missing.map((id) => html`<${Chip} key=${id} p=${find(id)} dim />`)}` : 'Tout le monde a répondu.'}</p>`;
}

const Gain = ({ n }) => html`<p class=${`gain ${n ? 'good' : ''}`}>${n ? `+${n}` : 'Rien cette fois'}</p>`;

const Scores = ({ scores, find, me, unit }) => html`<${Ranking} find=${find} me=${me} unit=${unit}
  rows=${Object.entries(scores).map(([id, points]) => ({ id, points })).sort((a, b) => b.points - a.points)} />`;

/** Points de la partie, toujours visibles. `found` : les cochés ont trouvé (coche verte). Sinon ils ont seulement répondu : une bulle, qui ne dit rien du résultat. */
const LiveScores = ({ scores, answered, find, me, found }) => html`<ol class="live" aria-label="Points de la partie">${Object.entries(scores).sort((a, b) => b[1] - a[1]).map(([id, points]) => {
  const p = find(id);
  return p && html`<li key=${id} class=${id === me ? 'me' : ''}><span class="live-name"><${Face} p=${p} /> ${p.name}</span>${answered.includes(id) && (found ? html`<i role="img" aria-label="a trouvé">✓</i>` : html`<i role="img" aria-label="a répondu">💬</i>`)}<b>${points}</b></li>`;
})}</ol>`;

function TeamScores({ g, scores }) {
  return html`<div class="teams">${g.teams.map((t) => html`<div key=${t.id} class="team"><b>${t.emoji} ${t.name}</b><span class="pts">${Math.round(scores[t.id])}</span></div>`)}</div>`;
}

function People({ ids, find, me, mine, onPick }) {
  return html`<div class="people">${ids.map((id) => html`<button key=${id} class=${mine === id ? 'pick on' : 'pick'} disabled=${id === me} onClick=${() => onPick(id)}><${Who} p=${find(id)} /></button>`)}</div>`;
}

function Quiz({ g, find, me, tv }) {
  const d = g.data, shown = g.phase === 'reveal', can = g.playing && !shown;
  return html`<p class="kicker">${d.theme}</p><h2 class=${`question ${d.question.length > 110 ? 'long xl' : d.question.length > 48 ? 'long' : ''}`}>${d.question}</h2>
    <div class="answers">${d.choices.map((c, i) => {
      const cls = shown ? (i === d.correct ? 'right' : i === d.mine ? 'wrong' : 'off') : d.mine === i ? 'on' : '';
      return html`<button key=${`${d.index}-${i}`} class=${`answer ${cls}`} disabled=${!can && !tv} onClick=${() => can && send({ choice: i, index: d.index })}>
        <b>${'ABCD'[i]}</b><span>${c}</span>${shown && html`<span class="voters">${d.picks[i].map((id) => html`<${Face} key=${id} p=${find(id)} />`)}</span>`}
      </button>`;
    })}</div>
    ${shown && g.playing && html`<${Gain} n=${d.gain} />`}
    ${can && !tv && d.mine !== null && html`<p class="muted">Tu peux encore changer de réponse.</p>`}
    ${g.teams && html`<${TeamScores} g=${g} scores=${d.teamScores} />`}
    <${LiveScores} scores=${d.scores} answered=${shown ? [] : d.answered} find=${find} me=${me} />`;
}

function Estimation({ g, find, me, tv }) {
  const d = g.data;
  const [text, setText] = useState('');
  const parsed = Number(text.replace(/\s/g, '').replace(',', '.'));
  const submit = (e) => { e.preventDefault(); if (text.trim()) { send({ value: parsed }); setText(''); } };
  if (g.phase === 'reveal') {
    return html`<h2 class=${`question ${d.question.length > 110 ? 'long xl' : d.question.length > 48 ? 'long' : ''}`}>${d.question}</h2><p class="truth">${value(d.truth, d.unit)}</p>
      <ol class="ranking">${d.rows.map((r) => html`<li key=${r.id} class=${r.id === me ? 'me' : ''}><${Who} p=${find(r.id)} sub=${value(r.value, d.unit)} /><span class="pts">${r.gain ? `+${r.gain}` : '0'}</span></li>`)}</ol>
      ${!d.rows.length && html`<p class="muted">Personne n'a osé répondre.</p>`}`;
  }
  return html`<h2 class=${`question ${d.question.length > 110 ? 'long xl' : d.question.length > 48 ? 'long' : ''}`}>${d.question}</h2>
    ${g.playing && (d.mine === null
      ? html`<form class="stack" onSubmit=${submit}>
          <label class="field"><input inputmode="decimal" autocomplete="off" aria-label="Ton estimation" placeholder="Ton estimation" value=${text} onInput=${(e) => setText(e.target.value)} />${d.unit && html`<span>${d.unit}</span>`}</label>
          <button class="primary" disabled=${!text.trim() || !Number.isFinite(parsed)}>Valider</button></form>`
      : html`<p class="truth">${value(d.mine, d.unit)}</p>`)}
    ${(tv || !g.playing || d.mine !== null) && html`<${Answered} g=${g} find=${find} />`}`;
}

function Bluff({ g, find, me, tv }) {
  const d = g.data;
  const [text, setText] = useState('');
  // Le Dictionnaire donne la nature du mot : on demande alors une définition.
  const label = d.hint ? 'Ta fausse définition' : 'Ta fausse réponse';
  const title = html`<h2 class=${`question ${d.question.length > 110 ? 'long xl' : d.question.length > 48 ? 'long' : ''}`}>${d.question}</h2>${d.hint && html`<p class="muted">${d.hint}</p>`}`;
  const submit = async (e) => { e.preventDefault(); if (await send({ text })) setText(''); };
  if (g.phase === 'write') {
    return html`${title}
      ${g.playing && (d.mine === null
        ? html`<form class="stack" onSubmit=${submit}>
            <label class="field"><input maxlength=${d.max} autocomplete="off" aria-label=${label} placeholder=${label} value=${text} onInput=${(e) => setText(e.target.value)} /></label>
            <button class="primary" disabled=${!text.trim()}>Envoyer mon bluff</button></form>`
        : html`<p class="truth small">« ${d.mine} »</p>`)}
      ${(tv || !g.playing || d.mine !== null) && html`<${Answered} g=${g} find=${find} />`}`;
  }
  const shown = g.phase === 'reveal';
  // Sur la TV, à partir de 7 réponses, on ne révèle que celles qui ont compté.
  const choices = shown && tv && d.choices.length > 6 ? d.choices.filter((c) => c.truth || c.voters.length) : d.choices;
  return html`${title}
    <div class="answers one">${choices.map((c) => html`<button key=${c.id} class=${`answer ${shown ? (c.truth ? 'right' : 'off') : d.mine === c.id ? 'on' : ''}`}
      disabled=${!tv && (shown || !g.playing || c.own)} onClick=${() => !tv && send({ vote: c.id })}>
      <span>${c.text}${c.own && html`<small>Ton bluff</small>`}
        ${shown && html`<small>${c.truth ? 'La vérité' : c.authors.length ? `Bluff de ${c.authors.map((id) => find(id)?.name).join(', ')}` : 'Bluff de la maison'}</small>`}</span>
      ${shown && html`<span class="voters">${c.voters.map((id) => html`<${Face} key=${id} p=${find(id)} />`)}</span>`}
    </button>`)}</div>
    ${shown && g.playing && html`<${Gain} n=${d.gain} />`}
    ${shown && tv && html`<${Scores} scores=${d.scores} find=${find} me=${me} />`}
    ${!shown && (tv || d.mine) && html`<${Answered} g=${g} find=${find} />`}`;
}

function Imposteur({ g, find, me, tv }) {
  const d = g.data;
  const [seen, setSeen] = useState(false);
  const hold = { onPointerDown: () => setSeen(true), onPointerUp: () => setSeen(false), onPointerLeave: () => setSeen(false), onPointerCancel: () => setSeen(false), onContextMenu: (e) => e.preventDefault() };
  const secret = d.word && html`<button class=${`secret ${seen ? 'seen' : ''}`} ...${hold}>${seen ? d.word : 'Maintiens pour voir ton mot'}</button>`;
  if (g.phase === 'clues') {
    return html`<h2 class="question">${d.count > 1 ? 'Deux imposteurs sont parmi vous' : 'Un imposteur est parmi vous'}</h2>${secret}
      <p>Dans cet ordre, chacun donne un indice en un mot. Faites deux tours.</p>
      <ol class="order">${d.order.map((id) => html`<li key=${id}><${Chip} p=${find(id)} /></li>`)}</ol>`;
  }
  if (g.phase === 'vote') {
    return html`<h2 class="question">Qui n'a pas le même mot ?</h2>
      ${g.playing && !tv && html`${secret}<${People} ids=${d.order} find=${find} me=${me} mine=${d.mine} onPick=${(target) => send({ target })} />`}
      <${Answered} g=${g} find=${find} />`;
  }
  const r = d.result;
  return html`<h2 class="question">${r.caught ? 'Imposteur démasqué !' : r.accused ? `${find(r.accused)?.name} était innocent. Raté !` : 'Pas de majorité : l’imposteur s’en sort !'}</h2>
    <div class="elected">${r.impostors.map((id) => html`<${Who} key=${id} p=${find(id)} sub=${`Mot : ${r.odd}`} />`)}</div>
    <p>Le mot des autres : <b>${r.common}</b></p>
    <${Scores} scores=${d.scores} find=${find} me=${me} />`;
}

/** Choix des domaines dans le salon ; `tv` montre seulement ce que chacun a retenu. */
function Picks({ g, find, me, tv }) {
  const { count, label, choices, chosen, waiting, plan } = g.picks;
  const mine = chosen[me] ?? [];
  const full = mine.length === count;
  const toggle = (v) => act('game.picks', { list: mine.includes(v) ? mine.filter((x) => x !== v) : [...mine, v] });
  const fans = (v) => Object.keys(chosen).filter((id) => chosen[id].includes(v)).map((id) => html`<${Face} key=${id} p=${find(id)} />`);
  return html`${g.playing && !tv && html`<h3 class="picks-title">Tes ${count} ${label}<span class="timer">${mine.length}/${count}</span></h3>
      <div class="domains">${choices.filter(([v]) => !full || mine.includes(v)).map(([v, icon]) => html`<button key=${v} aria-pressed=${mine.includes(v)} onClick=${() => toggle(v)}><span>${icon}</span>${v}${full && ` × ${plan.counts[v]}`}</button>`)}</div>
      <p class="muted">${full ? 'Les questions sont partagées entre les domaines choisis par tous. Touche un domaine pour le changer.' : 'Touche les domaines qui te plaisent.'}</p>`}
    ${plan.total > 0 && (tv || full) && html`<div class="stack"><h3>${plural(plan.total, 'question')} dans la partie</h3>
      ${tv && html`<div class="chips">${choices.filter(([v]) => v in plan.counts).sort(([a], [b]) => plan.counts[b] - plan.counts[a]).map(([v, icon]) => html`<span key=${v} class="chip dim">${icon} ${v} <b>× ${plan.counts[v]}</b> ${fans(v)}</span>`)}</div>`}</div>`}
    ${waiting.length > 0 && html`<p class="muted">Choisissent encore ${waiting.map((id) => html`<${Chip} key=${id} p=${find(id)} dim />`)}</p>`}`;
}

/** Petit formulaire d'une ligne, vidé après chaque essai accepté. */
function Guess({ label, onSend, disabled }) {
  const [text, setText] = useState('');
  const input = useRef();
  const submit = async (e) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    setText('');
    input.current?.focus(); // le clavier reste ouvert pour l'essai suivant
    await onSend(t);
  };
  return html`<form class="search" onSubmit=${submit}><label class="field"><input ref=${input} maxlength="80" enterkeyhint="send" autocomplete="off" autocapitalize="off" spellcheck=${false} aria-label=${label} placeholder=${label} value=${text} onInput=${(e) => setText(e.target.value)} /></label>
    <button class="primary" disabled=${disabled || !text.trim()}>OK</button></form>`;
}

function BlindTest({ g, find, me, tv }) {
  const d = g.data, shown = g.phase === 'reveal', open = g.phase === 'question', can = g.playing && open;
  const both = d.found.title && (d.found.artist || d.solo);
  const title = shown ? d.title : g.phase === 'load' ? 'Prépare tes oreilles…' : d.ask;
  return html`${shown && d.artist && html`<p class="kicker">${d.artist}</p>`}<h2 class=${`question ${title.length > 48 ? 'long' : ''}`}>${title}</h2>
    ${open && tv && html`<div class="bars" aria-hidden="true">${[1, 2, 3, 4, 5, 6, 7].map((i) => html`<i key=${i} />`)}</div>`}
    ${d.choices.length > 0 && html`<div class="answers">${d.choices.map((c, i) => {
      const cls = shown ? (i === d.correct ? 'right' : i === d.mine ? 'wrong' : 'off') : d.mine === i ? 'on' : '';
      return html`<button key=${`${d.index}-${i}`} class=${`answer ${cls}`} disabled=${!can && !tv} onClick=${() => can && send({ choice: i })}>
        <b>${'ABCD'[i]}</b><span>${c}</span>${shown && html`<span class="voters">${d.picks[i].map((id) => html`<${Face} key=${id} p=${find(id)} />`)}</span>`}</button>`;
    })}</div>`}
    ${d.typed && !tv && can && html`${both ? html`<p class="truth small">Tout trouvé !</p>` : html`<${Guess} label=${d.solo ? 'Ta réponse' : d.found.title ? "Et l'artiste ?" : d.found.artist ? 'Et le titre ?' : 'Titre ou artiste'} onSend=${(text) => send({ text })} />`}
      ${!d.solo && html`<p class="muted">${d.found.title ? 'Titre trouvé ✓' : 'Titre ?'}  ${d.found.artist ? 'Artiste trouvé ✓' : 'Artiste ?'}</p>`}`}
    ${shown && d.typed && d.finders.length > 0 && html`<p>Trouvé par ${d.finders.map((id) => html`<${Chip} key=${id} p=${find(id)} />`)}</p>`}
    ${shown && g.playing && html`<${Gain} n=${d.gain} />`}
    ${g.teams && html`<${TeamScores} g=${g} scores=${d.teamScores} />`}
    <${LiveScores} scores=${d.scores} answered=${open ? d.answered : []} found=${d.typed} find=${find} me=${me} />`;
}

function BacForm({ d }) {
  const [texts, setTexts] = useState(d.mine);
  const latest = useRef(texts), timer = useRef();
  const push = () => { clearTimeout(timer.current); return send({ answers: latest.current }); };
  const edit = (i, v) => {
    latest.current = latest.current.map((t, k) => (k === i ? v : t));
    setTexts(latest.current);
    clearTimeout(timer.current);
    timer.current = setTimeout(push, 200); // tout ce qui est écrit compte, même sans valider
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  const stop = () => { clearTimeout(timer.current); send({ answers: latest.current, stop: true }); };
  const next = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const all = [...e.target.closest('.bac').querySelectorAll('input')];
    (all[all.indexOf(e.target) + 1] ?? e.target).focus();
  };
  return html`<div class="bac">${d.categories.map((c, i) => html`<label key=${c} class="field"><small>${c}</small><input maxlength="40" autocomplete="off" spellcheck=${false} enterkeyhint="next" placeholder=${`${d.letter}…`} value=${texts[i]} onInput=${(e) => edit(i, e.target.value)} onKeyDown=${next} /></label>`)}</div>
    <button class="primary huge" disabled=${d.stopped || texts.some((t) => !t.trim())} onClick=${stop}>${d.stopped ? 'C’est envoyé' : d.stopper ? 'J’ai fini' : 'Stop !'}</button>`;
}

function PetitBac({ g, find, me, tv }) {
  const d = g.data;
  const live = html`<${LiveScores} scores=${d.scores} answered=${d.answered} find=${find} me=${me} />`;
  if (g.phase === 'write') {
    return html`<div class="letter-row"><strong class="letter">${d.letter}</strong><p>${d.stopper ? html`<b>${find(d.stopper)?.name} a dit stop !</b>` : `Des mots qui commencent par ${d.letter}`}</p></div>
      ${g.playing && !tv ? html`<${BacForm} d=${d} />` : html`<ul class="cats">${d.categories.map((c) => html`<li key=${c}>${c}</li>`)}</ul>`}
      ${(tv || !g.playing) && live}`;
  }
  if (g.phase === 'review') {
    return html`<p class="kicker">Lettre ${d.letter}</p><h2 class="question">${d.categories[d.step]}</h2>
      <ul class="entries">${d.entries.map((e) => html`<li key=${e.pid} class=${e.valid ? '' : 'refused'}>
        <span class="entry"><small><${Face} p=${find(e.pid)} /> ${find(e.pid)?.name}</small><b>${e.text}</b></span>
        ${e.wrong ? html`<small>Mauvaise lettre</small>` : e.against.length > 0 && html`<small>${plural(e.against.length, 'contre')}</small>`}
        <span class="pts">${e.points}</span>
        ${g.playing && !tv && !e.wrong && e.pid !== me && html`<button class="ghost mini" aria-pressed=${e.against.includes(me)} onClick=${() => send({ contest: e.pid })}>${e.against.includes(me) ? 'Contesté' : 'Contester'}</button>`}</li>`)}</ul>
      ${g.playing && !tv && html`<button class="primary huge" disabled=${d.ready} onClick=${() => send({ ok: true })}>${d.ready ? 'On attend les autres' : "C'est bon pour moi"}</button>`}
      ${tv && live}`;
  }
  return html`<h2 class="question">Fin de la manche ${d.index + 1}</h2>
    ${g.playing && html`<${Gain} n=${d.gains[me]} />`}
    <${LiveScores} scores=${d.scores} answered=${[]} find=${find} me=${me} />`;
}

function Dessin({ g, find, me, tv }) {
  const d = g.data, artist = find(d.drawer), drawing = me === d.drawer, shown = g.phase === 'reveal';
  const swap = d.canSwap && html`<button class="ghost mini" onClick=${() => send({ swap: true })}>Changer de mot</button>`;
  if (g.phase === 'ready') {
    return drawing ? html`<h2 class="question">À toi de dessiner</h2><p class="word small-word">${d.word}</p>${swap}`
      : html`<h2 class="question">${artist?.name} va dessiner</h2><p>Prépare-toi à deviner.</p><${LiveScores} scores=${d.scores} answered=${[]} find=${find} me=${me} />`;
  }
  const log = html`<ul class="guesses">${d.guesses.slice(tv ? -7 : -3).map((x, i) => html`<li key=${i}><${Face} p=${find(x.pid)} /> ${x.text}</li>`)}</ul>`;
  const head = drawing && !shown ? html`<div class="draw-head"><p>Dessine : <b>${d.word}</b></p>${swap}</div>`
    : shown ? html`<h2 class="question">C'était : ${d.word}</h2>`
    : d.mineFound ? html`<p class="truth small">Trouvé : ${d.word}</p>`
    : html`<p class="blanks" aria-label=${`Mot de ${d.blanks.replace(/[^_]/g, '').length} lettres`}>${[...d.blanks].map((c, i) => html`<span key=${i} class=${c === '_' ? 'blank' : c === ' ' ? 'gap' : ''}>${c === '_' ? '' : c}</span>`)}</p>`;
  return html`${head}
    <div class="draw-area"><${Sketch} key=${d.sketch} id=${d.sketch} draw=${drawing && !shown} />
      ${tv && html`<div class="draw-side"><p><${Chip} p=${artist} /> dessine</p>${log}</div>`}</div>
    ${!tv && g.playing && !drawing && !shown && !d.mineFound && html`<${Guess} label="C'est quoi ?" onSend=${(text) => send({ text })} />
      ${d.close && html`<p class="kicker">« ${d.close} » : tu y es presque !</p>`}`}
    ${!tv && !shown && log}
    ${shown && g.playing && html`<${Gain} n=${d.gain} />`}
    ${(!drawing || shown) && html`<${LiveScores} scores=${d.scores} answered=${shown ? [] : d.answered} found find=${find} me=${me} />`}`;
}

const VIEWS = { blindtest: BlindTest, petitbac: PetitBac, dessin: Dessin, quiz: Quiz, estimation: Estimation, bluff: Bluff, dico: Bluff, imposteur: Imposteur };
const NEXT = { clues: 'Passer au vote', podium: 'Fermer', reveal: 'Suite', recap: 'Suite', load: null, ready: null };

// Phases où il n'y a rien à faire : anneau vert, la suite arrive.
const CALM = ['reveal', 'recap', 'ready'];

/** Une partie, du salon au podium. `tv` : version grand écran, sans saisie. */
export function Game({ g, find, me, tv }) {
  const [sure, setSure] = useState(false);
  const View = VIEWS[g.id];
  const next = g.phase in NEXT ? NEXT[g.phase] : 'Passer';
  const lobby = g.phase === 'lobby', missing = g.min - g.players.length;
  return html`<section class="game" key=${g.key}>
    <header class="game-head"><span>${g.emoji} ${g.name}</span>${g.data?.total && html`<span>${g.data.index + 1}/${g.data.total}</span>`}${g.phase !== 'podium' && (g.phase === 'load' && !g.paused ? html`<span class="timer">Chargement</span>` : html`<${Timer} g=${g} calm=${CALM.includes(g.phase)} />`)}</header>
    <div class="game-body">
      ${lobby && html`<h2 class="question">Qui joue ?</h2>${!(g.picks && (g.playing || tv)) && html`<p>${g.rules}</p>`}
        <div class="chips">${g.players.map((id) => html`<${Chip} key=${id} p=${find(id)} />`)}</div>
        ${missing > 0 && html`<p class="muted">Encore ${plural(missing, 'joueur')} pour commencer.</p>`}
        ${me && !g.playing && html`<button class="primary huge" onClick=${() => act('game.join')}>J'en suis</button>`}
        ${g.picks && html`<${Picks} g=${g} find=${find} me=${me} tv=${tv} />`}`}
      ${g.phase === 'podium' ? html`<${Podium} key=${g.key} g=${g} find=${find} me=${me} tv=${tv} />`
        : g.data && html`<${View} key=${`${g.data.index}`} g=${g} find=${find} me=${me} tv=${tv} />`}
      ${!lobby && !tv && !g.playing && g.phase !== 'podium' && html`<p class="muted">Tu regardes cette partie. Tu pourras rejoindre la prochaine.</p>`}
    </div>
    <footer class="game-foot">
      ${g.canControl && lobby && html`<button class="primary" disabled=${missing > 0 || g.picks?.waiting.length > 0} onClick=${() => act('game.start')}>Lancer la partie</button>`}
      ${g.canControl && !lobby && next && html`<button class="secondary" onClick=${() => act('game.next')}>${next}</button>`}
      ${g.phase !== 'podium' && (g.canControl || g.playing) && html`<button class="ghost" onBlur=${() => setSure(false)}
        onClick=${() => { if (!lobby && !sure) return setSure(true); setSure(false); act(g.canControl ? 'game.cancel' : 'game.leave'); }}>
        ${sure ? (g.canControl ? 'Confirmer : arrêter sans points' : 'Confirmer : quitter') : g.canControl ? (lobby ? 'Annuler' : 'Arrêter') : 'Quitter'}</button>`}
    </footer>
  </section>`;
}

export function Catalog({ games }) {
  const [open, setOpen] = useState(null);
  const [options, setOptions] = useState({});
  return html`<div class="catalog">${games.map((m) => {
    const on = open === m.id;
    return html`<article key=${m.id} class=${on ? 'card on' : 'card'}>
      <button class="card-head" aria-expanded=${on} onClick=${() => { setOpen(on ? null : m.id); setOptions({}); }}>
        <span class="card-emoji">${m.emoji}</span><span><b>${m.name}</b><small>${m.tagline}</small></span><span class="tag">${m.kind}, dès ${m.min}</span>
      </button>
      ${on && html`<div class="stack"><p>${m.rules}</p>
        ${m.options.map((o) => html`<fieldset key=${o.id}><legend>${o.label}</legend><div class="choices">${o.choices.map(([v, l]) => html`<button key=${v} aria-pressed=${(options[o.id] ?? o.initial ?? o.choices[0][0]) === v} onClick=${() => setOptions({ ...options, [o.id]: v })}>${l}</button>`)}</div></fieldset>`)}
        <button class="primary" onClick=${() => act('game.propose', { gameId: m.id, options })}>Proposer ${m.name}</button></div>`}
    </article>`;
  })}</div>`;
}
