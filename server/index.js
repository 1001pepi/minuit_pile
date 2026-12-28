import express from 'express';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { Server } from 'socket.io';
import QRCode from 'qrcode';
import { openStore } from './store.js';
import { fetchImage, openPhotos } from './photo.js';
import { Music } from './music.js';
import { Engine, catalog } from './engine.js';
import { search } from './youtube.js';
import { loadContent } from './content.js';
import { clean, isLocal, lanAddress, midnightTarget, normalize, uid } from './util.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const json = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const PORT = Number(process.env.PORT ?? 2027);
const config = existsSync(join(root, 'config.json')) ? json('config.json') : {};
const content = loadContent(join(root, 'content'));

const target = midnightTarget(process.env.MINUIT);
const year = new Date(target + 60_000).getFullYear() + (process.env.MINUIT ? 1 : 0);
const dataFile = join(root, process.env.DATA_FILE ?? 'data/soiree.json');
const { party, save, flush } = openStore(dataFile);
const photos = openPhotos(dataFile.replace(/(\.json)?$/, '-photos'));

const EMOJIS = ['🦊', '🐼', '🦁', '🐸', '🦉', '🐙', '🦄', '🐯', '🐨', '🦩', '🐢', '🦝', '🐳', '🦜', '🐺', '🦔'];
const COLORS = ['#ff7a5c', '#ffe14d', '#6ff0b8', '#8fc7ff', '#ff9edb', '#c9a6ff', '#ffb545', '#a4e85a', '#5fe0e6', '#ffc9a8'];

const app = express();
const http = createServer(app);
const io = new Server(http, { pingInterval: 10_000, pingTimeout: 10_000 });

// --- Présence ---------------------------------------------------------------
const connections = new Map(); // id joueur -> nombre d'onglets ouverts
const isOnline = (id) => (connections.get(id) ?? 0) > 0;
let audioSocket = null; // l'unique écran qui joue le son

// --- Diffusion : un état personnalisé par personne, regroupé par tick ---------
let scheduled = false;
function change() {
  save();
  if (scheduled) return;
  scheduled = true;
  setImmediate(() => {
    scheduled = false;
    const shared = {
      now: Date.now(), target, year, catalog, join: joinInfo, audioReady: Boolean(audioSocket),
      players: Object.values(party.players).map((p) => ({ id: p.id, hidden: Boolean(p.hidden), name: p.name, emoji: p.emoji, color: p.color, online: isOnline(p.id), face: p.photo ? `/photo/${p.id}?v=${p.photo}` : null })),
      music: music.view(), board: engine.board(),
    };
    for (const socket of io.sockets.sockets.values()) socket.emit('state', personal(socket, shared));
  });
}

function personal(socket, shared) {
  const { pid, screen } = socket.data;
  const host = isHost(socket);
  return {
    ...shared,
    // Les personnes masquées n'existent que pour l'hôte, sur son téléphone, et pour elles-mêmes.
    players: shared.players.filter((p) => !p.hidden || (!screen && (host || p.id === pid))),
    me: pid ? { id: pid, host } : null,
    host, audio: socket.id === audioSocket,
    clip: socket.id === audioSocket ? engine.clip() : undefined, // extrait du blind test : seul l'écran qui joue le connaît
    hostPin: screen && host ? party.hostPin : undefined,
    position: screen ? party.music.position : undefined,
    game: engine.view(pid, host),
  };
}

const isHost = (socket) => (socket.data.screen ? socket.data.local : Boolean(party.players[socket.data.pid]?.host));

const music = new Music({ party, isOnline, change });
const engine = new Engine({ party, content, isOnline, change, save, audioReady: () => Boolean(audioSocket) });

// --- Actions ------------------------------------------------------------------
const HOST_ONLY = 'Réservé à l’hôte.';
const control = (fn) => (ctx) => (engine.canControl(ctx.pid, ctx.host) ? fn(ctx) : 'Seule la personne qui a lancé la partie peut faire ça.');
const host = (fn) => (ctx) => (ctx.host ? fn(ctx) : HOST_ONLY);
const player = (fn) => (ctx) => (ctx.pid ? fn(ctx) : 'Entre ton nom pour participer.');
const HIDDEN = "L'hôte t'a masqué : demande-lui de t'afficher pour participer.";
const shown = (fn) => (ctx) => (party.players[ctx.pid]?.hidden ? HIDDEN : fn(ctx));

const actions = {
  'music.pick': shown(player(({ pid, track, now }) => {
    if (!/^[\w-]{11}$/.test(track?.videoId ?? '')) return 'Morceau invalide.';
    return music[now === true ? 'replace' : 'pick'](pid, {
      videoId: track.videoId, title: clean(track.title, 140), artist: clean(track.artist, 80),
      duration: Number(track.duration) || null, thumb: `https://i.ytimg.com/vi/${track.videoId}/mqdefault.jpg`,
    });
  })),
  'music.pass': player(({ pid }) => music.pass(pid)),
  'music.remove': ({ pid, host, id }) => music.remove(id, pid, host),
  'music.skip': host(() => { music.advance(); }),
  'music.passTurn': host(() => { if (party.music.turnId) music.pass(party.music.turnId); }),
  'music.pause': ({ pid, host }) => {
    if (!host && !(music.playing() && party.music.turnId === pid)) return 'Seule la personne qui a la main peut faire ça.';
    party.music.paused = !party.music.paused;
    change();
  },
  'game.propose': shown(({ pid, host, gameId, options }) => (pid || host ? engine.propose(pid ?? null, gameId, options) : HOST_ONLY)),
  'game.join': shown(player(({ pid }) => engine.join(pid))),
  'game.picks': player(({ pid, list }) => engine.pick(pid, list)),
  'game.leave': player(({ pid }) => engine.leave(pid)),
  'game.start': control(() => engine.start()),
  'game.next': control(() => engine.next()),
  'game.cancel': control(() => engine.cancel()),
  'game.input': player(({ pid, data }) => engine.input(pid, data)),
  /** Tout est rattaché à l'identifiant : changer de nom ne touche ni aux points, ni à la main, ni à la partie. */
  'player.rename': player(({ pid, name }) => {
    name = clean(name, 18);
    if (!name) return 'Entre ton nom.';
    const same = named(name);
    if (same && same.id !== pid) return `${same.name} est déjà pris. Ajoute une initiale ?`;
    party.players[pid].name = name;
    change();
  }),
  /** Photo déjà réduite par le téléphone, ou null pour revenir à l'animal du départ. */
  'player.photo': player(({ pid, photo }) => {
    if (photo === null) photos.remove(pid);
    else if (!photos.save(pid, photo)) return 'Cette photo ne convient pas. Essaie avec une autre.';
    party.players[pid].photo = photo && Date.now();
    change();
  }),
  'host.claim': player(({ pid, pin }) => {
    if (String(pin) !== party.hostPin) return 'Code incorrect.';
    party.players[pid].host = true;
    change();
  }),
  /** Masquer n'efface rien : nom, points et morceaux préparés reviennent avec la personne. */
  'host.hide': host(({ pid, id, hidden }) => {
    const p = Object.hasOwn(party.players, id) && party.players[id];
    if (!p || Boolean(p.hidden) === Boolean(hidden)) return;
    if (id === pid) return 'Tu ne peux pas te masquer toi-même.';
    p.hidden = Boolean(hidden);
    if (hidden) { engine.leave(id); music.hide(id); } else music.show(id);
  }),
  'host.kick': host(({ id }) => {
    if (!party.players[id]) return;
    engine.leave(id);
    delete party.players[id];
    photos.remove(id);
    for (const s of io.sockets.sockets.values()) if (s.data.pid === id) { s.data.pid = null; s.emit('kicked'); }
    connections.delete(id);
    music.forget(id);
  }),
};

function attach(socket, p) {
  if (socket.data.pid === p.id) return;
  socket.data.pid = p.id;
  connections.set(p.id, (connections.get(p.id) ?? 0) + 1);
  p.lastSeen = Date.now();
  music.sync();
}

const nameKey = (name) => normalize(name) || name;
const named = (name) => Object.values(party.players).find((p) => nameKey(p.name) === nameKey(name));

function enter(socket, { name, reclaim }) {
  name = clean(name, 18);
  if (!name) return { error: 'Entre ton nom.' };
  const same = named(name);
  if (same) {
    if (isOnline(same.id)) return { error: `${same.name} est déjà dans la soirée. Ajoute une initiale ?` };
    if (!reclaim) return { reclaim: same.name };
    attach(socket, same);
    return { token: same.token };
  }
  const n = Object.keys(party.players).length;
  const free = EMOJIS.filter((e) => !Object.values(party.players).some((p) => p.emoji === e));
  const p = {
    id: uid(4), token: uid(16), name, emoji: free[Math.floor(Math.random() * free.length)] ?? '🥳',
    color: COLORS[n % COLORS.length], turnSeq: ++party.music.seq, host: false, lastSeen: Date.now(),
  };
  party.players[p.id] = p;
  attach(socket, p);
  return { token: p.token };
}

io.on('connection', (socket) => {
  const { token, screen } = socket.handshake.auth ?? {};
  socket.data = { pid: null, screen: Boolean(screen), local: isLocal(socket.handshake.address) };
  const known = !screen && token && Object.values(party.players).find((p) => p.token === token);
  if (known) attach(socket, known);
  else if (token && !screen) socket.emit('kicked');
  change();

  const on = (event, fn) => socket.on(event, async (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    try {
      reply((await fn(payload && typeof payload === 'object' ? payload : {})) ?? {});
    } catch (e) {
      console.error(`[${event}]`, e);
      reply({ error: 'Oups, ça a coincé. Réessaie.' });
    }
  });

  on('enter', (data) => enter(socket, data));

  on('action', ({ type, ...data }) => {
    if (!Object.hasOwn(actions, type)) return { error: 'Action inconnue.' };
    const error = actions[type]({ ...data, pid: socket.data.pid, host: isHost(socket) });
    return typeof error === 'string' ? { error } : {};
  });

  on('photo.link', ({ url }) => (socket.data.pid ? fetchImage(clean(url, 4000)) : { error: 'Entre ton nom pour participer.' }));

  on('search', async ({ q }) => {
    q = clean(q, 200);
    if (!socket.data.pid || q.length < 2) return { results: [] };
    try {
      return { results: await search(q) };
    } catch (e) {
      console.error('[recherche]', e.message);
      return { error: 'YouTube ne répond pas. Réessaie, ou colle le lien de la vidéo.' };
    }
  });

  // Dessin en direct : relayé trait par trait, sans renvoyer tout l'état à chaque point.
  on('ink', (op) => {
    const { pid } = socket.data;
    const sent = pid && engine.ink(pid, op);
    if (sent) socket.broadcast.emit('ink', sent);
    return { ok: Boolean(sent) };
  });
  on('ink.all', () => engine.sketch() ?? {});

  // Retours du lecteur, acceptés seulement depuis l'écran qui joue le son.
  const fromPlayer = (event, fn) => on(event, (data) => { if (socket.id === audioSocket) fn(data); });
  on('player.claim', () => {
    if (!socket.data.screen || !socket.data.local) return { error: 'Ouvre cet écran sur le PC qui joue la musique.' };
    audioSocket = socket.id;
    change();
  });
  fromPlayer('player.clip', ({ id, ok }) => engine.clipState(id, Boolean(ok)));
  fromPlayer('player.ended', ({ id }) => music.ended(id));
  fromPlayer('player.failed', ({ id }) => {
    const bad = music.failed(id);
    if (bad) io.emit('toast', { text: `« ${bad.title} » ne peut pas être lu ici.`, to: bad.by });
  });
  fromPlayer('player.position', ({ id, position }) => {
    if (party.music.current?.id === id && Number.isFinite(position)) { party.music.position = position; save(); }
  });

  socket.on('disconnect', () => {
    if (socket.id === audioSocket) audioSocket = null;
    const { pid } = socket.data;
    if (pid && party.players[pid]) {
      connections.set(pid, Math.max(0, (connections.get(pid) ?? 1) - 1));
      party.players[pid].lastSeen = Date.now();
    }
    change();
  });
});

// --- Horloge de la soirée -------------------------------------------------------
const FREEZE_BEFORE = 60_000;
const FREEZE_AFTER = 45_000;
setInterval(() => {
  const left = target - Date.now();
  engine.setPaused(left <= FREEZE_BEFORE && left > -FREEZE_AFTER);
  music.tick();
}, 1000);
setInterval(() => music.sync(), 30_000); // réévalue les absents

// --- Pages ------------------------------------------------------------------------
const url = process.env.PUBLIC_URL ?? `http://${lanAddress()}:${PORT}`;
const qr = (text) => QRCode.toString(text, { type: 'svg', margin: 1, color: { dark: '#14165a', light: '#fff3d9' } });
const escapeWifi = (s) => String(s).replace(/([\\;,:"])/g, '\\$1');
const { wifi } = config;
const joinInfo = {
  url,
  qr: await qr(url),
  wifi: wifi?.ssid
    ? { ssid: wifi.ssid, qr: await qr(`WIFI:T:${wifi.security ?? 'WPA'};S:${escapeWifi(wifi.ssid)};P:${escapeWifi(wifi.password ?? '')};;`) }
    : null,
};

app.disable('x-powered-by');
app.use('/vendor/htm', express.static(join(root, 'node_modules/htm/preact')));
app.use('/vendor/font', express.static(join(root, 'node_modules/@fontsource-variable/bricolage-grotesque/files'), { maxAge: '1d' }));
app.get('/photo/:id', (req, res) => {
  const { id } = req.params;
  const data = Object.hasOwn(party.players, id) && party.players[id].photo && photos.read(id);
  if (!data) return res.sendStatus(404);
  res.set({ 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=86400' }).send(data);
});
app.get('/ecran', (_, res) => res.sendFile(join(root, 'public/ecran.html')));
app.use(express.static(join(root, 'public')));
app.get(/.*/, (_, res) => res.redirect('/'));

http.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Le port ${PORT} est déjà pris. Essaie : PORT=2030 npm start` : e);
  process.exit(1);
});
http.listen(PORT, '0.0.0.0', () => {
  console.log(`
  🕛  Minuit pile

  Écran de la soirée (sur ce PC) : http://localhost:${PORT}/ecran
  Invités (même Wi-Fi)           : ${url}
  Code hôte                      : ${party.hostPin}
`);
});

// Une erreur isolée ne doit pas arrêter la fête.
process.on('uncaughtException', (e) => console.error('[erreur]', e));
process.on('unhandledRejection', (e) => console.error('[erreur]', e));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { flush(); process.exit(0); });
