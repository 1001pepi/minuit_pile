import { clean, matches, shuffle } from '../util.js';

export const meta = {
  id: 'blindtest', name: 'Blind test', emoji: '🎧', min: 2, kind: 'Solo ou équipes', audio: true,
  tagline: 'Un extrait, quatre secondes, et tu sais.',
  rules: "Un extrait passe sur le PC : trouve le morceau. Plus tu réponds vite, plus tu marques. En mode « À écrire », le titre et l'artiste comptent chacun pour moitié. Pour un générique, trouve le film, la série ou l'animé. La musique de la soirée reprend ensuite où elle en était.",
  options: [
    { id: 'style', label: 'Musiques', choices: [['tout', 'Mélange'], ['Cameroun', 'Cameroun actuel'], ['Rétro', 'Makossa et anciennes'], ['Afrique', 'Afrique'], ['Pop', 'Pop'], ['Films', 'Films et séries'], ['Animés', 'Animés'], ['Monde', 'Monde']] },
    { id: 'answer', label: 'Réponses', choices: [['choix', '4 choix'], ['texte', 'À écrire']] },
    { id: 'mode', label: 'Format', choices: [['solo', 'Chacun pour soi'], ['2', '2 équipes'], ['3', '3 équipes']] },
    { id: 'count', label: 'Extraits', initial: '10', choices: [['5', '5'], ['10', '10'], ['15', '15'], ['20', '20']] },
  ],
};

const SPARE = 6; // extraits de secours, si YouTube refuse une vidéo
const LOADING = 12;
const LAST_CALL = 5;
// Un générique n'a pas d'artiste : la réponse est le nom du film, de la série ou de l'animé.
const label = (t) => (t.artist ? `${t.artist} : ${t.title}` : t.title);
const who = (t) => t.artist || t.title;
const QUESTIONS = { Films: 'De quel film ou quelle série vient cette musique ?', Animés: 'De quel animé vient ce générique ?' };

export function create(ctx, { style, answer, mode, count }) {
  const total = Number(count), typed = answer === 'texte', seconds = typed ? 30 : 20;
  const all = ctx.content.blindtest;
  const pool = style === 'tout' ? all : all.filter((t) => t.style === style);
  const tracks = ctx.draw('blindtest', pool.map((t) => Object.assign([t.videoId], t, { group: t.style })), Math.min(pool.length, total + SPARE));
  const teams = mode === 'solo' ? null : ctx.teams(Number(mode));
  const scores = Object.fromEntries(ctx.players.map((id) => [id, 0]));
  let index = -1, next = 0, track, choices, answers, found, gains, cut;

  const teamScores = () => Object.fromEntries(teams.map((t) => [t.id, t.members.reduce((sum, id) => sum + scores[id], 0) / t.members.length]));
  const speed = () => Math.min(1, (ctx.left() + cut) / (seconds * 1000));

  function round() {
    if (++index >= total) return ctx.finish(teams ? teamScores() : scores, teams);
    load();
  }

  /** Le chrono ne part qu'au premier son : la connexion ne pénalise personne. */
  function load() {
    track = tracks[next++];
    if (!track) return index ? ctx.finish(teams ? teamScores() : scores, teams) : ctx.abort();
    answers = {};
    found = {};
    gains = {};
    cut = 0;
    const others = shuffle(all.filter((t) => who(t) !== who(track)));
    const wrong = [...others.filter((t) => t.style === track.style), ...others.filter((t) => t.style !== track.style)];
    const artists = new Set();
    choices = shuffle([track, ...wrong.filter((t) => !artists.has(who(t)) && artists.add(who(t))).slice(0, 3)]);
    ctx.phase('load', LOADING, load);
  }

  const ask = () => ctx.phase('question', seconds, reveal);

  function reveal() {
    if (!typed) {
      for (const [id, a] of Object.entries(answers)) gains[id] = choices[a.choice] === track ? Math.round(500 + 500 * a.speed) : 0;
    }
    for (const id in gains) scores[id] += gains[id];
    ctx.phase('reveal', 9, round);
  }

  const complete = () => (typed ? Object.fromEntries(Object.entries(found).filter(([, f]) => f.title && (f.artist || !track.artist))) : answers);

  function check() {
    if (!ctx.allDone(complete())) return;
    if (typed) return ctx.end();
    const before = ctx.left();
    ctx.hurry(LAST_CALL);
    cut += before - ctx.left();
  }

  return {
    start: round,
    left: () => ctx.current() === 'question' && check(),
    clip: () => track && { id: `${index}-${track.videoId}`, videoId: track.videoId, start: track.start },
    clipState(id, ok) {
      if (ctx.current() !== 'load') return;
      if (ok) ask();
      else load();
    },
    input(pid, { choice, text }) {
      if (ctx.current() !== 'question') return "Attends l'extrait.";
      if (!typed) {
        if (!Number.isInteger(choice) || !choices[choice]) return 'Réponse invalide.';
        if (answers[pid]?.choice === choice) return;
        answers[pid] = { choice, speed: speed() };
        return check();
      }
      const guess = clean(text, 80);
      if (!guess) return 'Écris quelque chose.';
      const f = (found[pid] ??= {});
      const hits = [];
      if (!f.title && track.titles.some((t) => matches(guess, t) === 'oui')) hits.push('title');
      if (track.artist && !f.artist && matches(guess, track.artist) === 'oui') hits.push('artist');
      if (!hits.length) return "Ce n'est pas ça.";
      for (const part of hits) {
        f[part] = true;
        gains[pid] = (gains[pid] ?? 0) + Math.round((250 + 250 * speed()) * (track.artist ? 1 : 2));
      }
      check();
    },
    view(pid) {
      const shown = ctx.current() === 'reveal';
      return {
        index, total, typed, scores, ask: QUESTIONS[track.style] ?? 'Quel est ce morceau ?', solo: !track.artist, teamScores: teams ? teamScores() : null,
        choices: typed || ctx.current() === 'load' ? [] : choices.map(label),
        mine: answers[pid]?.choice ?? null, found: found[pid] ?? {}, answered: Object.keys(complete()),
        ...(shown && {
          correct: choices.indexOf(track), title: track.title, artist: track.artist, gain: gains[pid] ?? 0,
          picks: choices.map((_, i) => Object.keys(answers).filter((id) => answers[id].choice === i)),
          finders: Object.keys(gains).filter((id) => gains[id]).sort((a, b) => gains[b] - gains[a]),
        }),
      };
    },
  };
}
