import { uid, shuffle } from './util.js';
import { games } from './games/index.js';

const RANK_POINTS = [10, 7, 5, 3, 2];
const TEAM_POINTS = [10, 4, 2];
const TEAM_NAMES = [['Les Bulles', '🫧'], ['Les Cotillons', '🎊'], ['Les Serpentins', '🎉']];

/** Classe des scores ; les ex æquo partagent le rang et les points. */
export function rank(scores, table = RANK_POINTS) {
  const sorted = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  return sorted.map(([id, score]) => {
    const place = sorted.findIndex(([, s]) => s === score);
    return { id, score: Math.round(score), rank: place + 1, points: table[place] ?? 1 };
  });
}

/**
 * Une seule partie à la fois : salon, phases, podium.
 * Un jeu fournit create(ctx, options) -> { start, view(pid), input(pid, data) }.
 */
export class Engine {
  constructor({ party, content, isOnline, change, save, audioReady = () => true }) {
    Object.assign(this, { party, content, isOnline, change, save, audioReady });
    this.s = null;
    this.paused = false;
  }

  canControl(pid, host) {
    if (!this.s) return false;
    if (host || (pid && this.s.by === pid)) return true;
    // Si la personne qui a lancé la partie a disparu, n'importe quel joueur prend le relais.
    return Boolean(this.s.by && !this.isOnline(this.s.by) && this.s.players.includes(pid));
  }

  propose(pid, gameId, options = {}) {
    const game = games.find((g) => g.meta.id === gameId);
    if (!game) return 'Jeu inconnu.';
    if (this.s && this.s.phase !== 'podium') return 'Une partie est déjà en cours.';
    if (this.paused) return 'On se retrouve après minuit !';
    const clean = {};
    for (const o of game.meta.options ?? []) {
      clean[o.id] = o.choices.some(([v]) => v === options[o.id]) ? options[o.id] : o.initial ?? o.choices[0][0];
    }
    this.clear();
    this.s = { id: uid(), game, options: clean, by: pid, players: pid ? [pid] : [], left: [], picks: {}, phase: 'lobby', deadline: null };
    this.change();
  }

  join(pid) {
    if (this.s?.phase !== 'lobby') return 'La partie a déjà commencé.';
    if (!this.s.players.includes(pid)) this.s.players.push(pid);
    this.change();
  }

  /** Choix personnels dans le salon (domaines du quiz). */
  pick(pid, list) {
    const { s } = this;
    const rule = s?.game.meta.picks;
    if (s?.phase !== 'lobby' || !rule) return 'Trop tard, la partie a commencé.';
    if (!s.players.includes(pid)) return "Rejoins d'abord la partie.";
    const valid = Array.isArray(list) ? [...new Set(list)].filter((x) => rule.choices.some(([v]) => v === x)) : [];
    if (valid.length > rule.count) return `${rule.count} ${rule.label} au maximum.`;
    s.picks[pid] = valid;
    this.change();
  }

  /** Joueurs qui n'ont pas fini de choisir. */
  undecided() {
    const { s } = this;
    const rule = s.game.meta.picks;
    return rule ? s.players.filter((id) => (s.picks[id]?.length ?? 0) < rule.count) : [];
  }

  leave(pid) {
    const { s } = this;
    if (!s?.players.includes(pid)) return;
    if (s.phase === 'lobby') {
      s.players = s.players.filter((id) => id !== pid);
      delete s.picks[pid];
      if (!s.players.length && s.by) return this.cancel();
    } else if (!s.left.includes(pid)) {
      s.left.push(pid);
      if (s.phase !== 'podium' && s.players.length - s.left.length < 1) return this.cancel();
      s.instance.left?.(pid);
    }
    // La partie de quelqu'un que l'hôte retire passe à un autre joueur.
    if (s.by === pid) s.by = s.players.find((id) => !s.left.includes(id)) ?? null;
    this.change();
  }

  start() {
    const { s } = this;
    if (s?.phase !== 'lobby') return 'Aucune partie à lancer.';
    if (this.paused) return 'On se retrouve après minuit !';
    if (s.game.meta.audio && !this.audioReady()) return "Démarre d'abord la musique sur l'écran du PC.";
    // Un téléphone déconnecté qui n'a pas choisi ne bloque pas les autres : il est retiré.
    const undecided = this.undecided();
    if (undecided.some((id) => this.isOnline(id))) return `Tout le monde doit choisir ses ${s.game.meta.picks.count} ${s.game.meta.picks.label}.`;
    const players = s.players.filter((id) => !undecided.includes(id));
    if (players.length < s.game.meta.min) return `Il faut au moins ${s.game.meta.min} joueurs.`;
    s.players = players;
    for (const id of undecided) delete s.picks[id];
    s.instance = s.game.create(this.context(s), s.options);
    s.instance.start();
    this.change();
  }

  context(s) {
    const engine = this;
    return {
      players: [...s.players],
      picks: s.picks,
      active: () => s.players.filter((id) => !s.left.includes(id)),
      isOnline: this.isOnline,
      content: this.content,
      phase: (name, seconds, onEnd) => engine.phase(name, seconds, onEnd),
      current: () => s.phase,
      end: () => engine.endPhase(),
      hurry: (seconds) => engine.hurry(seconds * 1000),
      left: () => Math.max(0, engine.paused ? s.remaining ?? 0 : (s.deadline ?? Date.now()) - Date.now()),
      abort: () => engine.cancel(),
      finish: (scores, teams) => engine.finish(scores, teams),
      /** Tout le monde a répondu ? Les téléphones déconnectés ne bloquent pas la partie. */
      allDone(done) {
        const waiting = this.active().filter((id) => engine.isOnline(id) && !(id in done));
        return !waiting.length && Object.keys(done).length > 0;
      },
      teams(n) {
        const count = Math.max(2, Math.min(n, Math.floor(s.players.length / 2)));
        const teams = TEAM_NAMES.slice(0, count).map(([name, emoji], id) => ({ id, name, emoji, members: [] }));
        shuffle(s.players).forEach((pid, i) => teams[i % count].members.push(pid));
        s.teams = teams;
        return teams;
      },
      /** Tire n éléments jamais vus ce soir ; recommence le paquet quand il est épuisé. */
      draw(pack, items, n) {
        const key = (x) => (Array.isArray(x) ? x[0] : x);
        const used = (engine.party.used[pack] ??= []);
        let fresh = shuffle(items.filter((x) => !used.includes(key(x))));
        if (fresh.length < n) {
          const drop = new Set(items.map(key));
          engine.party.used[pack] = used.filter((k) => !drop.has(k));
          fresh = [...fresh, ...shuffle(items.filter((x) => !fresh.includes(x)))];
        }
        const picked = spread(fresh, n);
        engine.party.used[pack].push(...picked.map(key));
        engine.save();
        return picked;
      },
    };
  }

  phase(name, seconds, onEnd) {
    const { s } = this;
    clearTimeout(this.timer);
    Object.assign(s, { phase: name, onEnd, deadline: null, remaining: null, length: seconds ? seconds * 1000 : null });
    if (seconds) {
      if (this.paused) s.remaining = seconds * 1000;
      else this.arm(seconds * 1000);
    }
    this.change();
  }

  arm(ms) {
    this.s.deadline = Date.now() + ms;
    this.timer = setTimeout(() => this.endPhase(), ms);
  }

  /** Raccourcit la phase en cours, sans jamais la rallonger. */
  hurry(ms) {
    const { s } = this;
    if (this.paused) { if (s.remaining > ms) s.remaining = ms; return; }
    if (!s.deadline || s.deadline - Date.now() <= ms) return;
    clearTimeout(this.timer);
    this.arm(ms);
  }

  endPhase() {
    clearTimeout(this.timer);
    const cb = this.s?.onEnd;
    if (!cb) return;
    this.s.onEnd = null;
    cb();
    this.change();
  }

  next() {
    if (!this.paused) this.endPhase();
  }

  input(pid, data) {
    const { s } = this;
    if (!s?.instance || s.phase === 'podium' || !s.players.includes(pid) || s.left.includes(pid)) return "Tu ne participes pas à cette partie.";
    if (this.paused) return 'Pause : minuit arrive !';
    const error = s.instance.input(pid, data ?? {});
    this.change();
    return error;
  }

  /** Extrait à jouer sur l'écran du PC ; rien pendant la pause de minuit. */
  clip() {
    return (!this.paused && this.s?.phase !== 'podium' && this.s?.instance?.clip?.()) || null;
  }

  clipState(id, ok) {
    if (this.clip()?.id === id) this.s.instance.clipState(id, ok);
  }

  /** Trait de dessin ; renvoie ce qu'il faut relayer aux autres, ou null s'il est refusé. */
  ink(pid, op) {
    return (!this.paused && this.s?.phase !== 'podium' && this.s?.instance?.ink?.(pid, op)) || null;
  }

  sketch() {
    return this.s?.instance?.sketch?.() ?? null;
  }

  finish(scores, teams) {
    const { s } = this;
    let ranking;
    if (teams) {
      s.teamRanking = rank(scores, TEAM_POINTS);
      ranking = s.teamRanking.flatMap((r) => teams[r.id].members.map((id) => ({ ...r, id })));
    } else ranking = rank(scores);
    s.ranking = ranking;
    this.party.results.push({ gameId: s.game.meta.id, at: Date.now(), ranking });
    this.save();
    this.phase('podium', 60, () => this.clear());
  }

  cancel() {
    this.clear();
    this.change();
  }

  clear() {
    clearTimeout(this.timer);
    this.s = null;
  }

  /** Autour de minuit, la partie se fige et reprend où elle en était. */
  setPaused(on) {
    if (on === this.paused) return;
    this.paused = on;
    const { s } = this;
    if (s && on && s.deadline) {
      clearTimeout(this.timer);
      s.remaining = Math.max(1000, s.deadline - Date.now());
      s.deadline = null;
    } else if (s && !on && s.remaining) {
      this.arm(s.remaining);
      s.remaining = null;
    }
    this.change();
  }

  view(pid, host) {
    const { s } = this;
    if (!s) return null;
    return {
      key: s.id, id: s.game.meta.id, name: s.game.meta.name, emoji: s.game.meta.emoji, rules: s.game.meta.rules, min: s.game.meta.min,
      options: s.options, by: s.by, players: s.players.filter((id) => !s.left.includes(id)), phase: s.phase, deadline: s.deadline, remaining: s.remaining, length: s.length, paused: this.paused,
      picks: s.game.meta.picks && s.phase === 'lobby' ? { ...s.game.meta.picks, chosen: s.picks, waiting: this.undecided().filter((id) => this.isOnline(id)), plan: s.game.plan(s.picks, s.options) } : null,
      canControl: this.canControl(pid, host), playing: s.players.includes(pid) && !s.left.includes(pid),
      teams: s.teams ?? null, ranking: s.ranking ?? null, teamRanking: s.teamRanking ?? null,
      data: s.instance && s.phase !== 'podium' ? s.instance.view(pid) : null,
    };
  }

  board() {
    const total = {};
    const perGame = {};
    const add = (table, r) => {
      const row = (table[r.id] ??= { id: r.id, points: 0, wins: 0, played: 0 });
      row.points += r.points;
      row.played += 1;
      if (r.rank === 1) row.wins += 1;
    };
    for (const g of this.party.results) {
      for (const r of g.ranking) {
        const p = this.party.players[r.id];
        if (!p || p.hidden) continue;
        add(total, r);
        add((perGame[g.gameId] ??= {}), r);
      }
    }
    const sort = (t) => Object.values(t).sort((a, b) => b.points - a.points || b.wins - a.wins);
    return { total: sort(total), perGame: Object.fromEntries(Object.entries(perGame).map(([k, t]) => [k, sort(t)])), games: this.party.results.length };
  }
}

export const catalog = games.map((g) => g.meta);

/**
 * Tire n éléments en variant les séries : quarante « Quelle est la capitale de… »
 * ne doivent pas écraser les autres questions du domaine.
 */
function spread(fresh, n) {
  if (!fresh.some((x) => x.group !== undefined)) return fresh.slice(0, n);
  const picked = [];
  let rest = [...fresh];
  while (picked.length < n && rest.length) {
    const seen = new Set(picked.map((x) => x.group));
    const other = rest.filter((x) => x.plain || !seen.has(x.group));
    const sizes = new Map();
    for (const x of other.length ? other : rest) sizes.set(x.group, [...(sizes.get(x.group) ?? []), x]);
    const weights = [...sizes.values()].map((list) => [list, Math.sqrt(list.length) * (list[0].plain ? 2 : 1)]);
    let roll = Math.random() * weights.reduce((sum, [, w]) => sum + w, 0);
    const [list] = weights.find(([, w]) => (roll -= w) < 0) ?? weights[0];
    picked.push(list[0]); // déjà mélangés, jamais vus en premier
    rest = rest.filter((x) => x !== list[0]);
  }
  return picked;
}
