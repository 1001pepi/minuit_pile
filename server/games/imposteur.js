import { shuffle } from '../util.js';

export const meta = {
  id: 'imposteur', name: "L'Imposteur", emoji: '🕵️', min: 4, kind: 'Tous ensemble',
  tagline: 'Un mot secret. Quelqu’un n’a pas le même.',
  rules: "Tout le monde reçoit le même mot, sauf l'imposteur, qui reçoit un mot voisin sans le savoir. À voix haute, chacun donne un indice en un mot, deux tours de suite. Puis on vote. Démasqué : 3 points pour les autres. Sinon : 5 points pour l'imposteur. À partir de 8 joueurs, il y a deux imposteurs.",
  options: [{ id: 'count', label: 'Manches', choices: [['3', '3'], ['5', '5'], ['1', '1']] }],
};

export function create(ctx, { count }) {
  const pairs = ctx.draw('imposteur', ctx.content.imposteur, Number(count));
  const scores = Object.fromEntries(ctx.players.map((id) => [id, 0]));
  let index = -1, words, impostors, order, votes, result;

  function deal() {
    if (++index >= pairs.length) return ctx.finish(scores);
    const alive = ctx.active();
    const [common, odd] = shuffle(pairs[index]);
    impostors = shuffle(alive).slice(0, alive.length >= 8 ? 2 : 1);
    words = Object.fromEntries(alive.map((id) => [id, impostors.includes(id) ? odd : common]));
    order = shuffle(alive);
    votes = {};
    result = { common, odd };
    ctx.phase('clues', null, () => ctx.phase('vote', 60, reveal)); // la discussion dure le temps qu'il faut
  }

  function reveal() {
    const tally = {};
    for (const v of Object.values(votes)) tally[v] = (tally[v] ?? 0) + 1;
    const max = Math.max(0, ...Object.values(tally));
    const top = Object.keys(tally).filter((id) => tally[id] === max);
    const accused = top.length === 1 ? top[0] : null; // égalité : personne n'est accusé
    const caught = impostors.includes(accused);
    for (const id of order) {
      if (impostors.includes(id)) scores[id] += caught ? 0 : 5;
      else scores[id] += (caught ? 3 : 0) + (impostors.includes(votes[id]) ? 1 : 0);
    }
    Object.assign(result, { accused, caught, impostors, votes });
    ctx.phase('reveal', 20, deal);
  }

  return {
    start: deal,
    left: () => ctx.current() === 'vote' && ctx.allDone(votes) && ctx.end(),
    input(pid, { target }) {
      if (ctx.current() !== 'vote') return "Le vote n'est pas ouvert.";
      if (!order.includes(target) || target === pid) return 'Vote invalide.';
      votes[pid] = target;
      if (ctx.allDone(votes)) ctx.end();
    },
    view(pid) {
      return {
        index, total: pairs.length, word: words[pid] ?? null, order, count: impostors.length, mine: votes[pid] ?? null, answered: Object.keys(votes),
        ...(ctx.current() === 'reveal' && { result, scores }),
      };
    },
  };
}
