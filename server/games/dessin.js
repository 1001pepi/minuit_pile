import { clean, matches, shuffle, uid } from '../util.js';

export const meta = {
  id: 'dessin', name: 'Dessiné, deviné', emoji: '🎨', min: 3, kind: 'Solo',
  tagline: 'Dessine sur ton téléphone, les autres devinent.',
  rules: 'À tour de rôle, chacun reçoit un mot et le dessine ; le dessin apparaît en direct sur le PC. Plus tu trouves vite, plus tu marques, avec un bonus pour le premier. Celui qui dessine marque aussi : plus les autres trouvent vite, plus il gagne.',
  options: [
    { id: 'turns', label: 'Dessins par personne', choices: [['1', '1'], ['2', '2'], ['3', '3']] },
    { id: 'time', label: 'Temps par dessin', initial: '80', choices: [['60', '1 min'], ['80', '1 min 20'], ['100', '1 min 40']] },
  ],
};

const FIRST_BONUS = 100;
const MAX_POINTS = 60_000; // nombres gardés par dessin
export const COLORS = 9, WIDTHS = 4;

export function create(ctx, { turns, time }) {
  const order = shuffle(ctx.players);
  const queue = Array.from({ length: Number(turns) }, () => order).flat();
  const scores = Object.fromEntries(ctx.players.map((id) => [id, 0]));
  let index = -1, id, drawer, word, swapped, strokes, size, found, guesses, close, gains;

  const newWord = () => { [word] = ctx.draw('dessin', ctx.content.dessin, 1); };
  const guessers = () => ctx.active().filter((p) => p !== drawer);

  function turn() {
    // On saute ceux qui sont partis ou dont le téléphone est éteint.
    do index++; while (index < queue.length && !(ctx.active().includes(queue[index]) && ctx.isOnline(queue[index])));
    if (index >= queue.length) return ctx.finish(scores);
    drawer = queue[index];
    id = uid(3);
    newWord();
    swapped = false;
    strokes = [];
    size = 0;
    found = {};
    guesses = [];
    close = {};
    gains = {};
    ctx.phase('ready', 6, () => ctx.phase('draw', Number(time), reveal));
  }

  function reveal() {
    const others = guessers();
    gains = { ...found };
    // La personne qui dessine gagne la moyenne des autres : un mot trouvé tard ou par peu de monde rapporte peu.
    gains[drawer] = others.length ? Math.round(others.reduce((sum, p) => sum + (found[p] ?? 0), 0) / others.length) : 0;
    for (const p in gains) scores[p] += gains[p];
    ctx.phase('reveal', 9, turn);
  }

  const numbers = (p) => Array.isArray(p) && p.length > 0 && p.length <= 600 && p.length % 2 === 0 && p.every((n) => Number.isInteger(n) && n >= -50 && n <= 1050);

  return {
    start: turn,
    left(pid) {
      if (ctx.current() === 'reveal') return;
      if (pid === drawer) { if (ctx.current() === 'ready') turn(); else ctx.end(); } else if (ctx.current() === 'draw' && ctx.allDone({ ...found, [drawer]: 1 })) ctx.end();
    },
    ink(pid, { t, c, w, p }) {
      if (ctx.current() !== 'draw' || pid !== drawer) return null;
      if (t === 'start' || t === 'more') {
        if (!numbers(p) || size + p.length > MAX_POINTS) return null;
        if (t === 'start') {
          if (!(Number.isInteger(c) && c >= 0 && c < COLORS && Number.isInteger(w) && w >= 0 && w < WIDTHS)) return null;
          strokes.push({ c, w, p: [...p] });
        } else if (strokes.length) strokes.at(-1).p.push(...p);
        else return null;
        size += p.length;
        return t === 'start' ? { id, t, c, w, p } : { id, t, p };
      }
      if (t === 'undo') size -= strokes.pop()?.p.length ?? 0;
      else if (t === 'clear') { strokes = []; size = 0; } else return null;
      return { id, t };
    },
    sketch: () => ({ id, strokes }),
    input(pid, { text, swap }) {
      if (swap) {
        if (pid !== drawer || !['ready', 'draw'].includes(ctx.current())) return 'Trop tard !';
        if (swapped || strokes.length || guesses.length) return 'Trop tard pour changer de mot.';
        swapped = true;
        return newWord();
      }
      if (ctx.current() !== 'draw') return 'Trop tard !';
      if (pid === drawer) return 'Tu dessines : pas un mot !';
      if (pid in found) return 'Tu as déjà trouvé.';
      const guess = clean(text, 40);
      if (!guess) return 'Écris un mot.';
      const result = matches(guess, word);
      if (result === 'oui') {
        const first = !Object.keys(found).length;
        found[pid] = Math.round(200 + 800 * Math.min(1, ctx.left() / (time * 1000))) + (first ? FIRST_BONUS : 0);
        delete close[pid];
        if (ctx.allDone({ ...found, [drawer]: 1 })) ctx.end();
        return;
      }
      if (result === 'presque') close[pid] = guess;
      else {
        delete close[pid];
        guesses.push({ pid, text: guess });
        guesses = guesses.slice(-8);
      }
    },
    view(pid) {
      const phase = ctx.current(), shown = phase === 'reveal';
      const knows = shown || pid === drawer || pid in found;
      return {
        index, total: queue.length, sketch: id, drawer, canSwap: pid === drawer && !swapped && !strokes.length && !guesses.length,
        word: knows ? word : null, blanks: phase === 'ready' ? null : word.replace(/[^\s'’-]/g, '_'),
        guesses, close: close[pid] ?? null, mineFound: pid in found, answered: Object.keys(found), scores,
        ...(shown && { gains, gain: gains[pid] ?? 0 }),
      };
    },
  };
}
