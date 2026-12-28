import { html, render, useEffect, useRef, useState } from '/vendor/htm/standalone.module.js';
import { act, request, serverNow, toast, useNow, useStore } from './net.js';
import { Chip, Dial, Ranking, formatLeft } from './ui.js';
import { Midnight } from './midnight.js';
import { Catalog, Game } from './games.js';

let apiReady;
const loadApi = () => (apiReady ??= new Promise((resolve, reject) => {
  window.onYouTubeIframeAPIReady = () => resolve(window.YT);
  const s = document.createElement('script');
  s.src = 'https://www.youtube.com/iframe_api';
  s.onerror = () => { apiReady = null; reject(new Error('YouTube inaccessible')); };
  document.head.append(s);
}));

const EARLY = 15; // départ de secours d'un extrait, en secondes

/** Lecteur YouTube : l'iframe ne change jamais de parent, sinon la vidéo se recharge. */
function Player({ state, onReady }) {
  const box = useRef(), yt = useRef(), loaded = useRef(null), latest = useRef(state), stall = useRef({ key: null, n: 0 }), early = useRef(false);
  latest.current = state;
  const [error, setError] = useState('');
  const [blocked, setBlocked] = useState(false);
  const { current, paused } = state.music;
  const { clip } = state;
  const inClip = () => Boolean(loaded.current?.startsWith('clip:'));

  useEffect(() => {
    let alive = true;
    loadApi().then((YT) => {
      if (!alive) return;
      const el = document.createElement('div');
      box.current.append(el);
      const player = new YT.Player(el, {
        width: '100%', height: '100%',
        playerVars: { autoplay: 1, playsinline: 1, rel: 0, origin: location.origin },
        events: {
          onReady: () => { yt.current = player; onReady(player); sync(); },
          onStateChange: ({ data }) => { if (data === YT.PlayerState.PLAYING) { setBlocked(false); if (inClip()) request('player.clip', { id: loaded.current.slice(5), ok: true }); } if (data === YT.PlayerState.ENDED && loaded.current && !inClip()) request('player.ended', { id: loaded.current }); },
          onError: ({ data }) => {
            // 2, 5, 100, 101, 150 : cette vidéo. Le reste (153…) vient de la page : ne pas vider la file.
            if (inClip()) request('player.clip', { id: loaded.current.slice(5), ok: false });
            else if ([2, 5, 100, 101, 150].includes(data)) request('player.failed', { id: loaded.current });
            else setError(`YouTube refuse la lecture (erreur ${data}). Ouvre cette page avec l'adresse localhost.`);
          },
        },
      });
    }).catch(() => setError('YouTube est inaccessible. Vérifie la connexion internet, puis recharge la page.'));
    const timer = setInterval(() => {
      const p = yt.current;
      if (p?.getPlayerState?.() === 1 && loaded.current && !inClip()) request('player.position', { id: loaded.current, position: p.getCurrentTime() });
    }, 5000);
    const watch = setInterval(rescue, 1000);
    return () => { alive = false; clearInterval(timer); clearInterval(watch); };
  }, []);

  /** YouTube reste parfois muet quand on démarre loin dans un morceau : on le relance près du début, une seule fois. */
  function rescue() {
    const p = yt.current, { music, position, audio, clip } = latest.current, key = loaded.current, s = stall.current;
    if (!p || !audio || !key || (!clip && (music.paused || !position))) return;
    if (s.key !== key) stall.current = { key, n: 0 };
    else if (s.done || ![-1, 3].includes(p.getPlayerState())) s.n = 0;
    else if (++s.n >= (clip ? 4 : 8)) {
      s.done = true;
      if (clip) early.current = true; // les extraits suivants partiront tout de suite près du début
      p.loadVideoById({ videoId: clip ? clip.videoId : music.current.videoId, startSeconds: clip ? Math.min(clip.start, EARLY) : 0 });
    }
  }

  function sync() {
    const p = yt.current, { music, position, audio, clip } = latest.current;
    if (!p) return;
    if (!audio) return p.pauseVideo();
    if (clip) {
      const key = `clip:${clip.id}`;
      if (loaded.current === key) return;
      // On note où en est la musique de la soirée, pour la reprendre au même endroit.
      if (loaded.current && loaded.current === music.current?.id) request('player.position', { id: loaded.current, position: p.getCurrentTime() });
      loaded.current = key;
      return p.loadVideoById({ videoId: clip.videoId, startSeconds: early.current ? Math.min(clip.start, EARLY) : clip.start });
    }
    if (!music.current) { loaded.current = null; return p.stopVideo(); }
    if (loaded.current !== music.current.id) {
      loaded.current = music.current.id;
      p.loadVideoById({ videoId: music.current.videoId, startSeconds: position ?? 0 });
    }
    if (music.paused) p.pauseVideo();
    // Sans se fier à l'état : une pause demandée juste avant peut ne pas être encore visible.
    else if (p.getPlayerState() !== 0) p.playVideo();
  }
  useEffect(sync, [current?.id, paused, state.audio, clip?.id]);
  // Toujours « non démarrée » après 6 s : le navigateur bloque la lecture automatique.
  useEffect(() => {
    setBlocked(false);
    if (!current || paused || !state.audio || clip) return;
    const t = setTimeout(() => setBlocked([-1, 5].includes(yt.current?.getPlayerState?.())), 6000);
    return () => clearTimeout(t);
  }, [current?.id, paused, state.audio, clip?.id]);

  return html`<div class="player"><div class="player-box" ref=${box}></div>
    ${clip && state.game?.phase !== 'reveal' && html`<div class="player-empty hush"><span>🎧</span>Écoutez bien…</div>`}
    ${!current && !clip && html`<div class="player-empty">${state.music.turnId ? `${state.players.find((p) => p.id === state.music.turnId)?.name} choisit le prochain morceau` : 'Scannez le QR code pour rejoindre la soirée'}</div>`}
    ${error && html`<div class="player-empty error">${error}</div>`}
    ${blocked && !clip && !error && html`<p class="player-hint">Clique sur la vidéo pour lancer le son</p>`}</div>`;
}

/** Baisse la musique et bat les dix dernières secondes, puis sonne minuit. */
function useBells(target, player, audio) {
  useEffect(() => {
    if (!audio) return;
    const ctx = audio.ctx;
    const ring = (freq, length, gain) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = freq;
      g.gain.setValueAtTime(gain, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + length);
      o.connect(g).connect(ctx.destination);
      o.start();
      o.stop(ctx.currentTime + length);
    };
    let last = null, volume = null;
    const t = setInterval(() => {
      const left = target - serverNow();
      if (left > 12_000 || left < -10_000) return;
      const s = Math.ceil(left / 1000);
      if (s === last) return;
      const first = last === null;
      last = s;
      if (s > 0 && volume === null) { volume = player.current?.getVolume?.() ?? null; player.current?.setVolume?.(15); }
      if (s > 0 && s <= 10) ring(s <= 3 ? 880 : 660, 0.25, 0.4);
      if (s === 0 && !first) [196, 392, 523, 784].forEach((f) => ring(f, 5, 0.25));
      if (s <= -4 && volume !== null) { player.current?.setVolume?.(volume); volume = null; }
    }, 50);
    return () => clearInterval(t);
  }, [target, audio]);
}

/** Classement complet : les invités qui n'ont pas encore joué y figurent avec 0 point. */
function standings({ board, players }) {
  const ranked = new Set(board.total.map((r) => r.id));
  return [...board.total, ...players.filter((p) => !ranked.has(p.id)).map((p) => ({ id: p.id, points: 0, wins: 0, played: 0 }))];
}

function Idle({ state, find }) {
  const now = useNow();
  const left = state.target - now;
  return html`<div class="idle"><${Dial} target=${state.target} now=${now} />
    <div class="idle-side"><strong class="count">${left > 0 ? formatLeft(left) : state.year}</strong><p>${left > 0 ? 'avant minuit pile' : 'Bonne année à tous'}</p>
      <h2>Classement</h2>
      ${state.players.length ? html`<${Ranking} rows=${standings(state)} find=${find} limit=${12} />` : html`<p class="muted">Scannez le QR code pour entrer dans la soirée.</p>`}
    </div></div>`;
}

function MiniClock({ state }) {
  const left = state.target - useNow();
  return html`<b class="mini-clock">${left > 0 ? formatLeft(left) : state.year}</b>`;
}

function App() {
  const { state, connected, toast: message } = useStore();
  const [audio, setAudio] = useState(null);
  const [panel, setPanel] = useState(false);
  const player = useRef(null);
  useBells(state?.target, player, audio);
  // Après une coupure du serveur, cet écran reprend le son tout seul.
  useEffect(() => { if (audio && connected) request('player.claim', {}); }, [connected]);
  if (!state) return html`<div class="join"><h1>Minuit pile</h1><p>Connexion…</p></div>`;

  const find = (id) => state.players.find((p) => p.id === id);
  const { music: m, game, join } = state;
  const start = async () => {
    const Ctx = window.AudioContext ?? window.webkitAudioContext;
    const ctx = new Ctx();
    ctx.resume();
    const r = await request('player.claim', {});
    if (r.error) return toast(r.error);
    setAudio({ ctx });
  };

  return html`<div class="screen">
    <main class="stage">${game ? html`<${Game} g=${game} find=${find} me=${null} tv />` : html`<${Idle} state=${state} find=${find} />`}</main>
    <aside class="side">
      ${audio ? html`<${Player} state=${state} onReady=${(p) => { player.current = p; }} />`
        : html`<div class="player"><div class="player-empty">${state.host
            ? html`<button class="primary huge" onClick=${start}>${state.audioReady ? 'Reprendre le son ici' : 'Démarrer la soirée'}</button><small>Un clic suffit pour autoriser le son.</small>`
            : 'La musique se lance depuis le PC.'}</div></div>`}
      <div class="now">
        ${state.game?.id === 'blindtest' && !['lobby', 'podium'].includes(state.game.phase) ? html`<p class="muted">La musique de la soirée reprendra après le blind test.</p>` : m.current && html`<p class="now-title">${m.current.title}<small>${find(m.current.by) ? `${m.current.replay ? 'En attendant, un choix de' : 'Choisi par'} ${find(m.current.by).name}` : 'En attendant le prochain choix'}</small></p>`}
        ${m.turnId && html`<p class="hand"><${Chip} p=${find(m.turnId)} /> ${m.playing ? 'a la main' : 'choisit un morceau'}</p>`}
        ${m.upcoming.length > 0 && html`<ol class="queue">${m.upcoming.slice(0, game ? 2 : 6).map(({ by, track }) => html`<li key=${track?.id ?? by}><b>${find(by)?.name}</b><span>${track?.title ?? 'choisira à son tour'}</span></li>`)}</ol>`}
        ${game && html`<section class="side-board"><h3>Classement de la soirée</h3><${Ranking} rows=${standings(state)} find=${find} /></section>`}
      </div>
      <div class=${game ? 'base compact' : 'base'}><div class="qrs">
        ${join.wifi && html`<div><div class="qr" dangerouslySetInnerHTML=${{ __html: join.wifi.qr }} /><small>1. Wi-Fi ${join.wifi.ssid}</small></div>`}
        <div><div class="qr" dangerouslySetInnerHTML=${{ __html: join.qr }} /><small>${join.wifi ? '2. ' : ''}${join.url.replace('http://', '')}</small></div>
      </div>
      <footer>${game && html`<${MiniClock} state=${state} />`}${state.host && html`<button class="ghost mini" onClick=${() => setPanel(!panel)}>Commandes</button>`}</footer></div>
    </aside>
    ${panel && html`<div class="panel stack" role="dialog" aria-label="Commandes de l'hôte">
      <div class="row"><h2>Commandes</h2><button class="ghost mini" onClick=${() => setPanel(false)}>Fermer</button></div>
      <p>Code hôte pour ton téléphone : <b>${state.hostPin}</b></p>
      <div class="row"><button class="secondary" onClick=${() => act('music.pause')}>${m.paused ? 'Reprendre' : 'Pause'}</button><button class="secondary" onClick=${() => act('music.skip')}>Morceau suivant</button><button class="secondary" disabled=${!m.turnId} onClick=${() => act('music.passTurn')}>Passer le tour</button>
      <button class="secondary" onClick=${() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())}>Plein écran</button></div>
      ${!game && html`<h3>Lancer un jeu</h3><${Catalog} games=${state.catalog} />`}
    </div>`}
    ${message && html`<div class="toast" key=${message.id}>${message.text}</div>`}
    ${!connected && html`<div class="offline">Serveur injoignable. On réessaie…</div>`}
    <${Midnight} target=${state.target} year=${state.year} />
  </div>`;
}

render(html`<${App} />`, document.getElementById('app'));
