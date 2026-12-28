import { html, render, useEffect, useRef, useState } from '/vendor/htm/standalone.module.js';
import { act, enter, request, toast, useNow, useStore } from './net.js';
import { Profile } from './profile.js';
import { Chip, Dial, Face, Ranking, Who, formatDuration, formatLeft } from './ui.js';
import { Midnight } from './midnight.js';
import { Catalog, Game } from './games.js';

function Countdown({ state, onProfile }) {
  const now = useNow();
  const left = state.target - now;
  const me = state.players.find((p) => p.id === state.me.id);
  return html`<header class="top">
    <${Dial} target=${state.target} now=${now} />
    <div><strong class="count">${left > 0 ? formatLeft(left) : `Bonne année ${state.year}`}</strong><small>${left > 0 ? 'avant minuit pile' : 'La soirée continue'}</small></div>
    ${me && html`<button class="my-name" aria-label=${`${me.name} : changer de nom ou de photo`} onClick=${onProfile}><${Face} p=${me} /><span>${me.name}</span></button>`}
  </header>`;
}

function Join() {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [reclaim, setReclaim] = useState(null);
  const [busy, setBusy] = useState(false);
  const go = async (claim) => {
    setBusy(true);
    const r = await enter(name, claim);
    setBusy(false);
    setError(r.error ?? '');
    setReclaim(r.reclaim ?? null);
  };
  return html`<form class="join stack" onSubmit=${(e) => { e.preventDefault(); go(false); }}>
    <h1>Minuit pile</h1>
    <p>Musique, jeux et décompte. Entre ton nom, c'est tout.</p>
    <label class="field"><input autofocus maxlength="18" autocomplete="given-name" aria-label="Ton nom" placeholder="Ton nom" value=${name} onInput=${(e) => { setName(e.target.value); setReclaim(null); setError(''); }} /></label>
    ${error && html`<p class="error" role="alert">${error}</p>`}
    ${reclaim
      ? html`<p>${reclaim} est déjà passé par ici. C'est toi ?</p><button type="button" class="primary" onClick=${() => go(true)}>Oui, c'est moi</button><button type="button" class="ghost" onClick=${() => { setReclaim(null); setName(''); }}>Non, changer de nom</button>`
      : html`<button class="primary" disabled=${!name.trim() || busy}>Entrer</button>`}
  </form>`;
}

function Track({ t, by, children }) {
  return html`<div class="track"><img src=${t.thumb} alt="" loading="lazy" />
    <div><b>${t.title}</b><small>${[by, t.artist, formatDuration(t.duration)].filter(Boolean).join(', ')}</small></div>${children}</div>`;
}

function Search({ choosing, playing, full }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const input = useRef();
  const go = async (e) => {
    e.preventDefault();
    input.current.blur();
    setBusy(true);
    setRes(await request('search', { q }));
    setBusy(false);
  };
  const pick = async (track, now = false) => {
    if (!await act('music.pick', { track, now })) return;
    setRes(null);
    setQ('');
    if (now) toast('C’est changé : ton nouveau morceau démarre.');
    else if (!choosing) toast(playing ? 'Ajouté à ta file. Il sera joué à ton prochain tour.' : 'Ajouté. Il sera joué quand la main arrivera à toi.');
  };
  return html`<form class="search" role="search" onSubmit=${go}>
      <label class="field"><input ref=${input} type="search" enterkeyhint="search" autocomplete="off" aria-label="Chercher un morceau" placeholder="Titre ou artiste" value=${q} onInput=${(e) => setQ(e.target.value)} /></label>
      <button class="secondary" disabled=${busy || q.trim().length < 2}>${busy ? '…' : 'Chercher'}</button></form>
    ${res?.error && html`<p class="error" role="alert">${res.error}</p>`}
    ${res?.results && !res.results.length && html`<p class="muted">Rien trouvé. Ajoute le nom de l'artiste, ou colle un lien YouTube.</p>`}
    ${playing && res?.results?.length > 0 && html`<p class="muted">Tu as la main : remplace le morceau en cours, ou garde celui-ci pour ton prochain tour.</p>`}
    ${playing ? res?.results?.map((t) => html`<div class="track-choice" key=${t.videoId}><${Track} t=${t} /><div class="row"><button class="primary mini" onClick=${() => pick(t, true)}>Jouer à la place</button><button class="secondary mini" disabled=${full} onClick=${() => pick(t)}>Ajouter à ma file</button></div></div>`)
      : res?.results?.map((t) => html`<${Track} key=${t.videoId} t=${t}><button class="primary mini" disabled=${full} onClick=${() => pick(t)}>${choosing ? 'Choisir' : 'Ajouter'}</button><//>`)}
    ${full && html`<p class="muted">Tu as ton maximum de morceaux d'avance. Retires-en un pour en ajouter un autre.</p>`}`;
}

function Musique({ state, find }) {
  const { music: m, me } = state;
  const hidden = find(me.id)?.hidden;
  const myTurn = m.turnId === me.id;
  const choosing = myTurn && !m.playing;
  const search = html`<${Search} key="search" choosing=${choosing} playing=${myTurn && m.playing} full=${!choosing && m.upcoming.filter((u) => u.by === me.id && u.track).length >= m.aheadMax} />`;
  const place = m.order.indexOf(me.id);
  const name = (id) => find(id)?.name;
  return html`<div class="stack">
    ${!hidden && html`<section class=${`turn ${myTurn ? 'mine' : ''}`}>
      ${myTurn
        ? m.playing
          ? html`<h2>Tu as la main</h2><p>Jusqu'à la fin de ton morceau. Tu t'es trompé, ou tu changes d'avis ? Cherche un autre morceau juste en dessous.</p>
              <div class="row"><button class="ghost" onClick=${() => act('music.pause')}>${m.paused ? 'Reprendre' : 'Pause'}</button><button class="ghost" onClick=${() => act('music.pass')}>Arrêter et passer la main</button></div>`
          : html`<h2>À toi de choisir</h2><p>Prends ton temps. Ton morceau sera joué en entier, puis la main passera.</p><button class="ghost" onClick=${() => act('music.pass')}>Passer mon tour</button>`
        : html`<h2>${name(m.turnId)} ${m.playing ? 'a la main' : 'choisit'}</h2><p>${place === 0 ? "C'est toi juste après." : `Puis ${place} autre${place > 1 ? 's' : ''} avant toi.`} ${m.upcoming.some((u) => u.by === me.id && u.track) ? 'Ton morceau est prêt.' : 'Tu peux déjà préparer ton morceau.'}</p>
            ${state.host && !m.playing && html`<button class="ghost" onClick=${() => act('music.passTurn')}>Passer le tour de ${name(m.turnId)}</button>`}`}
    </section>`}
    ${myTurn && search}
    <section><h3>En ce moment</h3>
      ${m.current ? html`<${Track} t=${m.current} by=${[m.current.replay && 'En attendant', name(m.current.by)].filter(Boolean).join(', ')} />
        ${state.host && !(myTurn && m.playing) && html`<div class="row"><button class="ghost" onClick=${() => act('music.pause')}>${m.paused ? 'Reprendre' : 'Pause'}</button><button class="ghost" onClick=${() => act('music.skip')}>Suivant</button></div>`}`
        : html`<p class="muted">Rien pour l'instant. Le prochain morceau choisi démarre aussitôt.</p>`}
      ${!state.audioReady && html`<p class="error">Le lecteur n'est pas lancé sur le PC.</p>`}
    </section>
    ${!myTurn && !hidden && search}
    ${m.upcoming.length > 0 && html`<section><h3>File d'attente</h3>${m.upcoming.map(({ by, track: t }) => (t
      ? html`<${Track} key=${t.id} t=${t} by=${name(by)}>${(by === me.id || state.host) && html`<button class="ghost mini" onClick=${() => act('music.remove', { id: t.id })}>Retirer</button>`}<//>`
      : html`<div class="track" key=${by}><${Chip} p=${find(by)} /><small>${by === me.id ? 'tu n’as rien préparé' : 'choisira à son tour'}</small></div>`))}</section>`}
  </div>`;
}

function Jeux({ state, find }) {
  if (state.game) return html`<${Game} g=${state.game} find=${find} me=${state.me.id} />`;
  return html`<div class="stack"><h2>On joue à quoi ?</h2><p class="muted">Propose un jeu, les autres le rejoignent depuis leur téléphone.</p><${Catalog} games=${state.catalog} /></div>`;
}

function Classement({ state, find }) {
  const [tab, setTab] = useState('total');
  const [pin, setPin] = useState(null);
  const [kick, setKick] = useState(null);
  const { board, me, host } = state;
  const visible = state.players.filter((p) => !p.hidden), hidden = state.players.filter((p) => p.hidden);
  const rows = tab === 'total' ? board.total : board.perGame[tab] ?? [];
  const played = state.catalog.filter((c) => board.perGame[c.id]);
  const person = (p) => html`<div key=${p.id} class=${p.online ? 'person' : 'person away'}><${Who} p=${p} sub=${p.online ? null : 'Téléphone en veille'} />
    ${host && p.id !== me.id && html`<button class="secondary mini" onClick=${() => act('host.hide', { id: p.id, hidden: !p.hidden })}>${p.hidden ? 'Afficher' : 'Masquer'}</button>
      <button class="ghost mini" onBlur=${() => setKick(null)} onClick=${() => (kick === p.id ? act('host.kick', { id: p.id }) : setKick(p.id))}>${kick === p.id ? 'Confirmer' : 'Supprimer'}</button>`}</div>`;
  return html`<div class="stack"><h2>Classement</h2>
    ${played.length > 0 && html`<div class="choices scroll"><button aria-pressed=${tab === 'total'} onClick=${() => setTab('total')}>Soirée</button>${played.map((c) => html`<button key=${c.id} aria-pressed=${tab === c.id} onClick=${() => setTab(c.id)}>${c.emoji} ${c.name}</button>`)}</div>`}
    ${rows.length ? html`<${Ranking} rows=${rows} find=${find} me=${me.id} />` : html`<p class="muted">Aucune partie jouée. Lancez un jeu pour ouvrir le classement.</p>`}
    <p class="muted">Première place 10 points, puis 7, 5, 3, 2, et 1 pour avoir joué.</p>
    <h3>Dans la soirée</h3>
    <div class=${host ? 'people manage' : 'people'}>${visible.map(person)}</div>
    ${host && hidden.length > 0 && html`<h3>Masqués</h3><p class="muted">Toi seul les vois ici. Leurs points et leurs morceaux sont gardés.</p><div class="people manage">${hidden.map(person)}</div>`}
    ${host ? html`<p class="muted">Tu es l'hôte : musique, jeux et invités sont sous ton contrôle.</p>`
      : pin === null ? html`<button class="ghost" onClick=${() => setPin('')}>Je suis l'hôte</button>`
      : html`<form class="search" onSubmit=${(e) => { e.preventDefault(); act('host.claim', { pin }); }}><label class="field"><input inputmode="numeric" maxlength="4" aria-label="Code hôte" placeholder="Code affiché sur le PC" value=${pin} onInput=${(e) => setPin(e.target.value)} /></label><button class="secondary">Valider</button></form>`}
  </div>`;
}

const TABS = [['musique', '🎵', 'Musique', Musique], ['jeux', '🎲', 'Jeux', Jeux], ['classement', '🏆', 'Classement', Classement]];

function App() {
  const { state, connected, toast } = useStore();
  const [tab, setTab] = useState('musique');
  const [profile, setProfile] = useState(false);
  const me = state?.me, game = state?.game;
  const find = (id) => state.players.find((p) => p.id === id);
  const myTurn = Boolean(me && state.music.turnId === me.id && !state.music.playing);
  const playing = Boolean(game?.playing && game.phase !== 'podium');

  useEffect(() => { if (myTurn) navigator.vibrate?.([120, 60, 120]); }, [myTurn]);
  useEffect(() => { if (playing) { setTab('jeux'); setProfile(false); } }, [playing, game?.key]);
  useEffect(() => { scrollTo(0, 0); }, [tab, game?.phase]);

  if (!state) return html`<div class="join"><h1>Minuit pile</h1><p>Connexion…</p></div>`;
  const View = TABS.find(([id]) => id === tab)[3];
  return html`${me ? html`<${Countdown} state=${state} onProfile=${() => setProfile(true)} />
      ${profile && find(me.id) && html`<${Profile} me=${find(me.id)} onClose=${() => setProfile(false)} />`}
      <main>
        ${tab !== 'musique' && myTurn && !playing && html`<button class="banner" onClick=${() => setTab('musique')}>À toi de choisir le prochain morceau</button>`}
        ${tab !== 'jeux' && game?.phase === 'lobby' && !game.playing && html`<button class="banner" onClick=${() => setTab('jeux')}>${game.emoji} ${game.by ? find(game.by)?.name : "L'hôte"} propose ${game.name}. Tu joues ?</button>`}
          ${find(me.id)?.hidden && html`<p class="muted">L'hôte t'a masqué : tu n'es plus dans le tour de musique, les jeux ni le classement. Demande-lui de t'afficher pour revenir.</p>`}
        <${View} state=${state} find=${find} />
      </main>
      <nav class="tabs">${TABS.map(([id, icon, label]) => html`<button key=${id} aria-current=${tab === id ? 'page' : null} onClick=${() => setTab(id)}>
        <span>${icon}</span>${label}${((id === 'musique' && myTurn) || (id === 'jeux' && game && game.phase !== 'podium')) && html`<i class="dot" />`}</button>`)}</nav>`
    : html`<${Join} />`}
    ${toast && html`<div class="toast" role="status" key=${toast.id}>${toast.text}</div>`}
    ${!connected && html`<div class="offline" role="alert">Connexion perdue. On réessaie…</div>`}
    <${Midnight} target=${state.target} year=${state.year} />`;
}

render(html`<${App} />`, document.getElementById('app'));
