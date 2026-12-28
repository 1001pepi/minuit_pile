import { shuffle } from '../util.js';

/** Domaines proposés dans le salon. Les noms sont ceux des fichiers de content/quiz/. */
export const DOMAINS = [
  ['Cameroun', '🇨🇲'], ['Actualité 2026', '📰'], ['Football', '⚽'], ['Autres sports', '🏀'], ['Musique', '🎶'], ['Cuisine', '🍲'],
  ['Géographie africaine', '🌍'], ["Histoire de l'Afrique", '🏛️'], ['Langues et cultures', '🗣️'], ['Littérature', '📚'], ['Cinéma et séries', '🎬'], ['Sciences', '🔬'],
  ['Nature et animaux', '🦁'], ['Technologie', '💻'], ['Économie', '💰'], ['Monde et personnalités', '🌐'], ['Logique et calcul', '🧮'], ['Mangas et jeux vidéo', '🎮'],
];

export const meta = {
  id: 'quiz', name: 'Quiz', emoji: '🧠', min: 2, kind: 'Solo ou équipes',
  tagline: 'Culture générale : chacun choisit ses domaines.',
  rules: 'Chaque joueur choisit 3 domaines. Les questions sont partagées équitablement entre les domaines choisis. Tu peux changer de réponse jusqu’à la fin du chrono ; plus ta réponse finale est rapide, plus tu marques. En équipe, on fait la moyenne des membres.',
  picks: { count: 3, label: 'domaines', choices: DOMAINS },
  options: [
    { id: 'mode', label: 'Format', choices: [['solo', 'Chacun pour soi'], ['2', '2 équipes'], ['3', '3 équipes']] },
    { id: 'total', label: 'Nombre de questions', initial: '15', choices: [['10', '10'], ['15', '15'], ['20', '20'], ['30', '30'], ['40', '40']] },
  ],
};

/**
 * Partage équitablement les questions de la partie entre les domaines distincts choisis.
 * S'il y a un reste, les domaines choisis par le plus de joueurs ont une question de plus.
 */
export function plan(picks, { total }) {
  const votes = {};
  for (const name of Object.values(picks).flat()) votes[name] = (votes[name] ?? 0) + 1;
  const names = Object.keys(votes).sort((a, b) => votes[b] - votes[a]);
  if (!names.length) return { counts: {}, total: 0 };
  const count = Number(total);
  const base = Math.floor(count / names.length);
  const rest = count % names.length;
  return { counts: Object.fromEntries(names.map((name, i) => [name, base + (i < rest ? 1 : 0)])), total: count };
}

const SECONDS = 15;
const RESULT = 3; // la bonne réponse reste affichée, puis on enchaîne
const LAST_CALL = 3; // compte à rebours final une fois que tout le monde a répondu

export function create(ctx, options) {
  const { mode } = options;
  const { counts } = plan(ctx.picks, options);
  const questions = shuffle(Object.entries(counts).flatMap(([theme, n]) =>
    ctx.draw('quiz', ctx.content.quiz[theme], n).map((q) => Object.assign([...q], { theme }))));
  const teams = mode === 'solo' ? null : ctx.teams(Number(mode));
  const scores = Object.fromEntries(ctx.players.map((id) => [id, 0]));
  let index = -1, choices, correct, answers, gains, cut;

  const teamScores = () => Object.fromEntries(teams.map((t) => [t.id, t.members.reduce((sum, id) => sum + scores[id], 0) / t.members.length]));

  function ask() {
    if (++index >= questions.length) return ctx.finish(teams ? teamScores() : scores, teams);
    const [, good, ...wrong] = questions[index];
    choices = shuffle([good, ...shuffle(wrong).slice(0, 3)]);
    correct = choices.indexOf(good);
    answers = {};
    gains = {};
    cut = 0;
    ctx.phase('question', SECONDS, reveal);
  }

  function reveal() {
    for (const [id, a] of Object.entries(answers)) {
      gains[id] = a.choice === correct ? Math.round(500 + 500 * a.speed) : 0;
      scores[id] += gains[id];
    }
    ctx.phase('reveal', RESULT, ask);
  }

  /** Tout le monde a répondu : plus que 3 secondes, pendant lesquelles on peut encore changer. */
  function lastCall() {
    if (!ctx.allDone(answers)) return;
    const before = ctx.left();
    ctx.hurry(LAST_CALL);
    cut += before - ctx.left(); // le temps coupé ne pénalise pas ceux qui changent d'avis
  }

  return {
    start: ask,
    left: () => ctx.current() === 'question' && lastCall(),
    input(pid, { choice, index: asked = index }) {
      if (asked !== index) return; // touche partie juste au changement de question
      if (!Number.isInteger(choice) || !choices[choice]) return 'Réponse invalide.';
      if (gainsShown()) return 'Trop tard, le temps est écoulé.';
      if (answers[pid]?.choice === choice) return;
      // Changer de réponse remet la rapidité à l'instant du changement.
      answers[pid] = { choice, speed: Math.min(1, (ctx.left() + cut) / (SECONDS * 1000)) };
      lastCall();
    },
    view(pid) {
      const shown = gainsShown();
      return {
        index, total: questions.length, theme: questions[index].theme, question: questions[index][0], choices,
        mine: answers[pid]?.choice ?? null, answered: Object.keys(answers),
        scores, teamScores: teams ? teamScores() : null,
        ...(shown && {
          correct, gain: gains[pid] ?? 0,
          picks: choices.map((_, i) => Object.keys(answers).filter((id) => answers[id].choice === i)),
        }),
      };
    },
  };

  function gainsShown() {
    return ctx.current() === 'reveal';
  }
}
