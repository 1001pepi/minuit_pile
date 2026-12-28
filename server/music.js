import { uid } from './util.js';

export const SILENCE_MS = 60_000;
export const GONE_MS = 10 * 60_000;
export const AHEAD_MAX = 3;

/**
 * Tour de rôle musical, sans limite de temps. La personne qui a la main choisit un morceau et
 * garde la main jusqu'à la fin de celui-ci. Chaque joueur porte un numéro `turnSeq` : la main va
 * au plus petit ; rendre la main renvoie en fin de liste.
 * Chacun peut préparer des morceaux d'avance : ils partent tout seuls, un par tour, à l'arrivée de la main.
 */
export class Music {
  constructor({ party, isOnline, change, now = Date.now }) {
    Object.assign(this, { party, isOnline, change, now });
    const m = (this.m = party.music);
    // Soirée enregistrée avec l'ancienne file d'attente
    delete m.queue;
    delete m.turnDeadline;
    delete m.votes;
    m.queues ??= {};
    if (this.playing()) m.turnId = party.players[m.current.by] ? m.current.by : null;
    m.idleSince = now();
  }

  /** Un vrai choix est en cours (une rediffusion ne compte pas : elle ne fait que meubler). */
  playing() {
    return Boolean(this.m.current && !this.m.current.replay);
  }

  ahead(playerId) {
    return this.m.queues[playerId] ?? [];
  }

  /** Un téléphone en veille garde sa place dix minutes, ou tant qu'il lui reste des morceaux prêts. */
  order() {
    return Object.values(this.party.players)
      .filter((p) => !p.hidden)
      .filter((p) => this.isOnline(p.id) || this.now() - p.lastSeen < GONE_MS || this.ahead(p.id).length)
      .sort((a, b) => a.turnSeq - b.turnSeq);
  }

  sync() {
    const { m } = this;
    if (!this.playing()) {
      const order = this.order();
      if (!order.some((p) => p.id === m.turnId)) m.turnId = order[0]?.id ?? null;
      const ready = this.ahead(m.turnId).shift();
      if (ready) this.play(ready);
    }
    this.change();
  }

  play(item) {
    Object.assign(this.m, { current: { ...item, id: uid() }, position: 0, paused: false });
  }

  stop() {
    Object.assign(this.m, { current: null, position: 0, paused: false, idleSince: this.now() });
  }

  pick(playerId, track) {
    const { m } = this;
    // Deux personnes peuvent vouloir le même morceau ; seul un doublon dans sa propre file est refusé.
    if (this.ahead(playerId).some((t) => t.videoId === track.videoId)) return 'Ce morceau est déjà dans ta file.';
    const item = { ...track, id: uid(), by: playerId };
    if (m.turnId === playerId && !this.playing()) this.play(item);
    else if (this.ahead(playerId).length >= AHEAD_MAX) return `Tu as déjà ${AHEAD_MAX} morceaux d'avance.`;
    else (m.queues[playerId] ??= []).push(item);
    this.change();
  }

  /** Changer d'avis pendant son tour : le nouveau morceau prend la place de celui qui joue, sans rendre la main. */
  replace(playerId, track) {
    const { m } = this;
    if (m.turnId !== playerId || !this.playing()) return "Tu n'as plus la main. Ajoute-le plutôt à ta file.";
    if (m.current.videoId === track.videoId) return 'Ce morceau est déjà en train de jouer.';
    m.queues[playerId] = this.ahead(playerId).filter((t) => t.videoId !== track.videoId);
    this.play({ ...track, by: playerId });
    this.change();
  }

  remove(id, playerId, host) {
    for (const [owner, list] of Object.entries(this.m.queues)) {
      const i = list.findIndex((t) => t.id === id);
      if (i < 0) continue;
      if (owner !== playerId && !host) return "Ce morceau n'est pas le tien.";
      list.splice(i, 1);
    }
    this.change();
  }

  /** Suite prévue : un passage complet de la main (morceau prêt ou non), puis les morceaux des tours suivants. */
  upcoming() {
    const { m } = this;
    const cycle = this.order().map((p) => p.id).filter((id) => id !== m.turnId);
    const list = cycle.map((by) => ({ by, track: this.ahead(by)[0] ?? null }));
    if (m.turnId) cycle.push(m.turnId);
    const own = this.ahead(m.turnId)[0];
    if (own) list.push({ by: m.turnId, track: own });
    for (let i = 1; i < AHEAD_MAX; i++) for (const by of cycle) if (this.ahead(by)[i]) list.push({ by, track: this.ahead(by)[i] });
    return list;
  }

  /** Rend la main ; si son morceau joue encore, il s'arrête. */
  pass(playerId) {
    const { m } = this;
    if (m.turnId !== playerId) return "Ce n'est pas ton tour.";
    if (this.playing()) {
      m.history.push({ ...m.current, at: this.now() });
      this.stop();
    }
    const owner = this.party.players[playerId];
    if (owner) owner.turnSeq = ++m.seq;
    m.turnId = null;
    this.sync();
  }

  /** Meuble le silence avec un ancien choix ; coupé dès que quelqu'un choisit. */
  fill() {
    const { m } = this;
    const last = m.current?.videoId ?? m.history.at(-1)?.videoId;
    const all = [...new Map(m.history.map((t) => [t.videoId, t])).values()];
    const pool = all.length > 1 ? all.filter((t) => t.videoId !== last) : all;
    if (pool.length) this.play({ ...pool[Math.floor(Math.random() * pool.length)], replay: true });
    else this.stop();
    this.change();
  }

  tick() {
    const { m } = this;
    if (!m.current && m.history.length && this.now() - m.idleSince >= SILENCE_MS) this.fill();
  }

  /** Fin du morceau, naturelle ou décidée par l'hôte. */
  advance() {
    if (this.playing()) this.pass(this.m.turnId);
    else if (this.m.current) this.fill();
  }

  ended(id) {
    if (this.m.current?.id === id) this.advance();
  }

  /** Vidéo illisible : la personne garde la main et en choisit une autre. */
  failed(id) {
    const { m } = this;
    if (m.current?.id !== id) return null;
    const bad = m.current;
    m.history = m.history.filter((t) => t.videoId !== bad.videoId);
    this.stop();
    this.sync();
    return bad;
  }

  forget(playerId) {
    if (this.playing() && this.m.current.by === playerId) this.stop();
    if (this.m.turnId === playerId) this.m.turnId = null;
    delete this.m.queues[playerId];
    this.sync();
  }

  /** Personne masquée par l'hôte : elle quitte le tour. Son morceau continue en fond, jusqu'au prochain choix. */
  hide(playerId) {
    const { m } = this;
    if (this.playing() && m.current.by === playerId) {
      m.history.push({ ...m.current, at: this.now() });
      m.current.replay = true;
    }
    if (m.turnId === playerId) m.turnId = null;
    this.sync();
  }

  /** De retour : elle reprend la file en dernière position, avec les morceaux qu'elle avait préparés. */
  show(playerId) {
    this.party.players[playerId].turnSeq = ++this.m.seq;
    this.sync();
  }

  view() {
    const { m } = this;
    return {
      current: m.current, playing: this.playing(), paused: m.paused,
      turnId: m.turnId, order: this.order().map((p) => p.id).filter((id) => id !== m.turnId),
      upcoming: this.upcoming(), aheadMax: AHEAD_MAX,
    };
  }
}
