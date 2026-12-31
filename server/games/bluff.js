import { bare, clean, shuffle, uid } from '../util.js';

export const meta = {
  id: 'bluff', name: 'Le Bluff', emoji: '🃏', min: 3, kind: 'Tous ensemble',
  tagline: 'Invente une fausse réponse, piège tes amis.',
  rules: 'Écris une réponse fausse mais crédible, puis retrouve la vraie. 2 points si tu la trouves, 1 point par personne que tu pièges.',
  options: [{ id: 'count', label: 'Manches', choices: [['4', '4'], ['6', '6'], ['3', '3']] }],
};

export function create(ctx, { count }) {
  const rounds = ctx.draw('bluff', ctx.content.bluff, Number(count));
  return play(ctx, rounds.map(([question, truth, ...decoys]) => ({ question, truth, decoys })));
}

/**
 * Écrire un faux, voter, révéler. Partagé avec le Dictionnaire.
 * `rounds` : { question, truth, hint?, decoys? } ; `tidy` met en forme ce que les joueurs écrivent.
 */
export function play(ctx, rounds, { found = 2, max = 60, write: writeTime = 75, vote: voteTime = 40, tidy = (t) => t } = {}) {
  const scores = Object.fromEntries(ctx.players.map((id) => [id, 0]));
  let index = -1, texts, choices, votes, gains;

  function write() {
    if (++index >= rounds.length) return ctx.finish(scores);
    texts = {};
    votes = {};
    ctx.phase('write', writeTime, vote);
  }

  function vote() {
    const { truth, decoys = [] } = rounds[index];
    choices = [{ id: uid(3), text: truth, truth: true, authors: [] }];
    for (const [pid, text] of Object.entries(texts)) {
      const same = choices.find((c) => bare(c.text) === bare(text));
      if (same) same.authors.push(pid);
      else choices.push({ id: uid(3), text, authors: [pid] });
    }
    for (const text of decoys) {
      if (choices.length < 4 && !choices.some((c) => bare(c.text) === bare(text))) choices.push({ id: uid(3), text, authors: [] });
    }
    choices = shuffle(choices);
    ctx.phase('vote', voteTime, reveal);
  }

  function reveal() {
    gains = {};
    const add = (id, n) => { gains[id] = (gains[id] ?? 0) + n; scores[id] += n; };
    for (const [pid, cid] of Object.entries(votes)) {
      const c = choices.find((x) => x.id === cid);
      if (c.truth) add(pid, found);
      else c.authors.forEach((a) => add(a, 1));
    }
    ctx.phase('reveal', 18, write);
  }

  const pending = () => (ctx.current() === 'write' ? texts : ctx.current() === 'vote' ? votes : {});

  return {
    start: write,
    left: () => ctx.allDone(pending()) && ctx.end(),
    input(pid, { text, vote: cid }) {
      if (ctx.current() === 'write') {
        const t = tidy(clean(text, max));
        if (!t) return 'Écris quelque chose.';
        if (bare(t) === bare(rounds[index].truth)) return "Trop proche de la vérité ! Trouve autre chose.";
        texts[pid] = t;
      } else if (ctx.current() === 'vote') {
        const c = choices.find((x) => x.id === cid);
        if (!c) return 'Vote invalide.';
        if (c.authors.includes(pid)) return "C'est ta propre réponse.";
        votes[pid] = cid;
      } else return 'Trop tard !';
      if (ctx.allDone(pending())) ctx.end();
    },
    view(pid) {
      const phase = ctx.current();
      const base = { index, total: rounds.length, question: rounds[index].question, hint: rounds[index].hint ?? null, max, answered: Object.keys(pending()) };
      if (phase === 'write') return { ...base, mine: texts[pid] ?? null };
      if (phase === 'vote') return { ...base, mine: votes[pid] ?? null, choices: choices.map((c) => ({ id: c.id, text: c.text, own: c.authors.includes(pid) })) };
      return { ...base, gain: gains[pid] ?? 0, scores, choices: choices.map((c) => ({ ...c, voters: Object.keys(votes).filter((id) => votes[id] === c.id) })) };
    },
  };
}
