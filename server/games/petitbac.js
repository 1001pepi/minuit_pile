import { bare, clean, normalize, shuffle } from '../util.js';

export const meta = {
  id: 'petitbac', name: 'Petit bac', emoji: '🔤', min: 2, kind: 'Solo',
  tagline: 'Une lettre, cinq catégories, vite !',
  rules: "Trouve un mot par catégorie, tous avec la même lettre. 10 points si tu es seul à l'avoir, 5 si d'autres l'ont aussi. Le premier qui remplit tout peut crier stop. Ensuite, on vérifie ensemble : une réponse contestée par la majorité ne compte pas.",
  options: [
    { id: 'count', label: 'Manches', choices: [['3', '3'], ['5', '5'], ['2', '2']] },
    { id: 'time', label: 'Temps par manche', choices: [['60', '1 min'], ['90', '1 min 30'], ['45', '45 s']] },
  ],
};

const LETTERS = [...'ABCDEFGILMNOPRST'];
const CATEGORIES = ['Prénom', 'Pays ou ville', 'Plat ou aliment', 'Animal', 'Artiste ou groupe', 'Métier', 'Objet de la maison', 'Sport ou jeu', 'Marque', 'Film ou série', 'Partie du corps', 'Vêtement ou accessoire'];
const PER_ROUND = 5;
const AFTER_STOP = 10;

const starts = (text, letter) => [normalize(text), bare(text)].some((t) => t.startsWith(letter.toLowerCase()));
// « Mangues » et « mangue » comptent comme la même réponse.
const key = (text) => bare(text).replace(/s\b/g, '');

export function create(ctx, { count, time }) {
  const letters = shuffle(LETTERS).slice(0, Number(count));
  const scores = Object.fromEntries(ctx.players.map((id) => [id, 0]));
  let deck = [];
  let index = -1, letter, categories, texts, done, stopper, step, contests, ready, gains;

  function write() {
    if (++index >= letters.length) return ctx.finish(scores);
    letter = letters[index];
    if (deck.length < PER_ROUND) deck = [...deck, ...shuffle(CATEGORIES.filter((c) => !deck.includes(c)))];
    categories = deck.splice(0, PER_ROUND);
    texts = Object.fromEntries(ctx.players.map((id) => [id, Array(PER_ROUND).fill('')]));
    done = {};
    stopper = null;
    gains = Object.fromEntries(ctx.players.map((id) => [id, 0]));
    step = -1;
    ctx.phase('write', Number(time), review);
  }

  /** Une catégorie à la fois ; celles que personne n'a remplies sont sautées. */
  function review() {
    if (step >= 0) for (const e of entries()) { gains[e.pid] += e.points; scores[e.pid] += e.points; }
    do step++; while (step < PER_ROUND && !ctx.players.some((id) => texts[id][step]));
    contests = {};
    ready = {};
    if (step >= PER_ROUND) return ctx.phase('recap', 9, write);
    ctx.phase('review', 25, review);
  }

  function entries() {
    const list = ctx.players.filter((id) => texts[id][step]).map((pid) => {
      const text = texts[pid][step];
      const against = contests[pid] ?? [];
      const voters = ctx.active().filter((id) => id !== pid && ctx.isOnline(id)).length;
      const wrong = !starts(text, letter);
      return { pid, text, against, wrong, valid: !wrong && !(against.length && against.length > voters / 2) };
    });
    return list.map((e) => ({ ...e, points: !e.valid ? 0 : list.some((o) => o.valid && o.pid !== e.pid && key(o.text) === key(e.text)) ? 5 : 10 }));
  }

  const full = (pid) => texts[pid].every((t) => t && starts(t, letter));
  const pending = () => (ctx.current() === 'write' ? done : ctx.current() === 'review' ? ready : {});

  return {
    start: write,
    left: () => ctx.allDone(pending()) && ctx.end(),
    input(pid, { answers, stop, contest, ok }) {
      if (ctx.current() === 'write') {
        if (Array.isArray(answers)) texts[pid] = texts[pid].map((old, i) => (typeof answers[i] === 'string' ? clean(answers[i], 40) : old));
        if (!stop) { delete done[pid]; return; }
        if (!full(pid)) return `Il faut ${PER_ROUND} mots en ${letter} pour dire stop.`;
        done[pid] = true;
        stopper ??= pid;
        ctx.hurry(AFTER_STOP);
      } else if (ctx.current() === 'review') {
        if (contest !== undefined) {
          if (contest === pid || !texts[contest]?.[step]) return 'Vote invalide.';
          const list = (contests[contest] ??= []);
          contests[contest] = list.includes(pid) ? list.filter((id) => id !== pid) : [...list, pid];
          return;
        }
        if (ok) ready[pid] = true;
      } else return 'Trop tard !';
      if (ctx.allDone(pending())) ctx.end();
    },
    view(pid) {
      const phase = ctx.current();
      return {
        index, total: letters.length, letter, categories, scores, stopper, answered: Object.keys(pending()),
        mine: texts[pid] ?? null, stopped: Boolean(done[pid]),
        ...(phase === 'review' && { step, entries: entries(), ready: Boolean(ready[pid]) }),
        ...(phase === 'recap' && { gains }),
      };
    },
  };
}
