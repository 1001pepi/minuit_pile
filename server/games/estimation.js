export const meta = {
  id: 'estimation', name: 'Au plus proche', emoji: '🎯', min: 2, kind: 'Solo',
  tagline: "Personne ne sait. Tout le monde s'approche.",
  rules: "Une question chiffrée, une estimation chacun. Les trois plus proches marquent 5, 3 et 2 points, avec 2 points de bonus pour la réponse exacte.",
  options: [{ id: 'count', label: 'Questions', choices: [['6', '6'], ['10', '10'], ['4', '4']] }],
};

export function create(ctx, { count }) {
  const questions = ctx.draw('estimation', ctx.content.estimations, Number(count));
  const scores = Object.fromEntries(ctx.players.map((id) => [id, 0]));
  let index = -1, answers, rows;

  function ask() {
    if (++index >= questions.length) return ctx.finish(scores);
    answers = {};
    ctx.phase('question', 40, reveal);
  }

  function reveal() {
    const truth = questions[index][1];
    const gaps = Object.entries(answers).map(([id, value]) => ({ id, value, gap: Math.abs(value - truth) })).sort((a, b) => a.gap - b.gap);
    rows = gaps.map((r) => {
      const place = gaps.findIndex((x) => x.gap === r.gap);
      const gain = ([5, 3, 2][place] ?? 0) + (r.gap === 0 ? 2 : 0);
      scores[r.id] += gain;
      return { id: r.id, value: r.value, gain };
    });
    ctx.phase('reveal', 12, ask);
  }

  return {
    start: ask,
    left: () => ctx.current() === 'question' && ctx.allDone(answers) && ctx.end(),
    input(pid, { value }) {
      if (ctx.current() !== 'question') return 'Trop tard !';
      if (typeof value !== 'number' || !Number.isFinite(value)) return 'Entre un nombre.';
      answers[pid] = value;
      if (ctx.allDone(answers)) ctx.end();
    },
    view(pid) {
      const [question, truth, unit] = questions[index];
      return {
        index, total: questions.length, question, unit, mine: answers[pid] ?? null, answered: Object.keys(answers),
        ...(ctx.current() === 'reveal' && { truth, rows, scores }),
      };
    },
  };
}
