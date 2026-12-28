import test from 'node:test';
import assert from 'node:assert/strict';
import { rank } from '../server/engine.js';
import { DOMAINS, plan } from '../server/games/quiz.js';
import { midnightTarget } from '../server/util.js';
import { launch, makeEngine } from './helpers.js';

const data = (env, pid) => env.engine.view(pid, false).data;
const done = (env) => { env.engine.clear(); };

test('ex æquo : même rang, mêmes points', () => {
  assert.deepEqual(rank({ a: 5, b: 5, c: 1 }).map((r) => [r.rank, r.points]), [[1, 10], [1, 10], [3, 5]]);
});

test('minuit visé, y compris après minuit', () => {
  const next = new Date(2027, 0, 1).getTime();
  assert.equal(midnightTarget(undefined, new Date(2026, 11, 31, 23, 59)), next);
  assert.equal(midnightTarget(undefined, new Date(2027, 0, 1, 1, 30)), next);
});

test('quiz : bonne réponse cachée, puis points et classement', () => {
  const env = makeEngine(3);
  launch(env, 'quiz', { total: '10', mode: 'solo' });
  for (let i = 0; i < 10; i++) {
    assert.equal(data(env, 'p0').correct, undefined);
    env.ids.forEach((id) => env.engine.input(id, { choice: id === 'p0' ? 0 : 1 }));
    assert.equal(env.engine.s.phase, 'question');
    env.engine.next();
    assert.equal(env.engine.s.phase, 'reveal');
    assert.equal(env.engine.view('p0', false).length, 3000);
    assert.ok(Number.isInteger(data(env, 'p0').correct));
    env.engine.next();
  }
  assert.equal(env.engine.s.phase, 'podium');
  assert.equal(env.engine.board().total.length, 3);
  done(env);
});

test('quiz en équipes : tous les membres reçoivent les points', () => {
  const env = makeEngine(7);
  launch(env, 'quiz', { total: '10', mode: '3' });
  assert.equal(env.engine.s.teams.length, 3);
  while (env.engine.s.phase !== 'podium') env.engine.next();
  assert.equal(env.party.results[0].ranking.length, 7);
  done(env);
});

test('estimation : le plus proche gagne', () => {
  const env = makeEngine(3);
  launch(env, 'estimation', { count: '4' });
  env.ids.forEach((id, i) => env.engine.input(id, { value: 1e6 * (i + 1) }));
  assert.deepEqual(data(env, 'p0').rows.map((r) => [r.id, r.gain]), [['p0', 5], ['p1', 3], ['p2', 2]]);
  done(env);
});

test('bluff : vérité refusée, pièges et bonnes réponses comptés', () => {
  const env = makeEngine(3);
  launch(env, 'bluff');
  const truth = env.party && env.engine.content.bluff.find((b) => b[0] === data(env, 'p0').question)[1];
  assert.match(env.engine.input('p0', { text: truth.toUpperCase() }), /vérité/);
  env.ids.forEach((id) => env.engine.input(id, { text: `faux ${id}` }));
  assert.equal(env.engine.s.phase, 'vote');
  const { choices } = data(env, 'p0');
  assert.ok(choices.every((c) => !('truth' in c)));
  const find = (t) => choices.find((c) => c.text === t).id;
  assert.match(env.engine.input('p0', { vote: find('faux p0') }), /propre/);
  env.engine.input('p0', { vote: find(truth) });
  env.engine.input('p1', { vote: find('faux p0') });
  env.engine.input('p2', { vote: find('faux p0') });
  assert.deepEqual(data(env, 'p0').scores, { p0: 4, p1: 0, p2: 0 });
  done(env);
});

test('imposteur : rôle jamais révélé avant le vote, écran compris', () => {
  const env = makeEngine(5);
  launch(env, 'imposteur', { count: '1' });
  assert.equal(data(env, null).word, null);
  const words = env.ids.map((id) => data(env, id).word);
  const odd = env.ids.find((_, i) => words.filter((w) => w === words[i]).length === 1);
  env.engine.next();
  assert.equal(data(env, odd).result, undefined);
  for (const id of env.ids) env.engine.input(id, { target: id === odd ? env.ids.find((x) => x !== odd) : odd });
  assert.equal(data(env, odd).result.caught, true);
  assert.equal(data(env, odd).scores[odd], 0);
  done(env);
});

test('au plus proche et bluff : banques valides, et chaque partie mêle Cameroun, Afrique et culture générale', () => {
  const { content } = makeEngine(1).engine;
  for (const q of content.estimations) assert.ok(Number.isFinite(q[1]) && typeof q[2] === 'string' && q.length === 3, q[0]);
  for (const q of content.bluff) assert.ok(q.length === 4 && new Set(q).size === 4 && q.slice(1).every((t) => t.length <= 60), q[0]);
  for (const [game, pack, count] of [['estimation', 'estimations', '4'], ['bluff', 'bluff', '3']]) {
    const bank = content[pack];
    assert.equal(new Set(bank.map((q) => q[0])).size, bank.length);
    assert.ok(bank.length >= 60, pack);
    for (let i = 0; i < 20; i++) {
      const env = makeEngine(3);
      launch(env, game, { count });
      const drawn = env.party.used[game].map((k) => bank.find((q) => q[0] === k).group);
      assert.equal(new Set(drawn).size, 3, drawn.join());
      env.engine.cancel();
    }
  }
});

test('minuit : la partie se fige puis reprend ; un téléphone absent ne bloque pas', () => {
  const env = makeEngine(3, new Set(['p2']));
  launch(env, 'estimation');
  env.engine.setPaused(true);
  assert.equal(env.engine.s.deadline, null);
  assert.match(env.engine.input('p0', { value: 10 }), /minuit/i);
  env.engine.setPaused(false);
  assert.ok(env.engine.s.deadline > Date.now() + 25_000);
  env.engine.input('p0', { value: 10 });
  env.engine.input('p1', { value: 20 });
  assert.equal(env.engine.s.phase, 'reveal');
  done(env);
});

test('quiz : questions partagées entre les domaines choisis, et aucun autre', () => {
  assert.deepEqual(DOMAINS.map(([d]) => d).sort(), Object.keys(makeEngine(1).engine.content.quiz).sort());
  const env = makeEngine(2);
  const { engine } = env;
  engine.propose('p0', 'quiz', { total: '15' });
  engine.join('p1');
  assert.match(engine.start(), /choisir/);
  assert.match(engine.pick('p0', DOMAINS.slice(0, 4).map(([d]) => d)), /maximum/);
  engine.pick('p0', ['Cameroun', 'Football', 'Musique']);
  engine.pick('p1', ['Cameroun', 'Sciences', 'Inconnu']);
  assert.match(engine.start(), /choisir/);
  engine.pick('p1', ['Cameroun', 'Sciences', 'Cuisine']);
  assert.equal(engine.start(), undefined);
  const seen = {};
  while (engine.s.phase !== 'podium') {
    if (engine.s.phase === 'question') seen[data(env, 'p0').theme] = (seen[data(env, 'p0').theme] ?? 0) + 1;
    engine.next();
  }
  assert.deepEqual(seen, { Cameroun: 3, Football: 3, Musique: 3, Sciences: 3, Cuisine: 3 });
  done(env);
});

test('quiz : un téléphone déconnecté sans choix est retiré, il ne bloque pas', () => {
  const env = makeEngine(3);
  env.engine.propose('p0', 'quiz');
  env.ids.forEach((id) => env.engine.join(id));
  for (const id of ['p0', 'p1']) env.engine.pick(id, ['Cameroun', 'Football', 'Musique']);
  env.offline.add('p2');
  assert.equal(env.engine.start(), undefined);
  assert.deepEqual(env.engine.s.players, ['p0', 'p1']);
  done(env);
});

test('quiz : au moins 200 questions différentes par domaine, avec trois fausses réponses valables', () => {
  for (const [domain, questions] of Object.entries(makeEngine(1).engine.content.quiz)) {
    const texts = new Set(questions.map(([q]) => q.toLowerCase()));
    assert.equal(texts.size, questions.length, `${domain} : question en double`);
    assert.ok(texts.size >= 200, `${domain} : ${texts.size} questions`);
    for (const [q, good, ...wrong] of questions) {
      assert.ok(new Set(wrong).size === wrong.length && wrong.length >= 3 && !wrong.includes(good), q);
      assert.ok(!q.includes('{}') && q.length < 190 && [good, ...wrong].every((a) => a && a.length < 75), q);
    }
  }
});

test('quiz : partage équitable, le reste aux domaines les plus choisis', () => {
  const names = DOMAINS.map(([d]) => d);
  for (let round = 0; round < 500; round++) {
    const picks = {};
    for (let p = 0; p < 2 + (round % 9); p++) picks[p] = [...names].sort(() => Math.random() - 0.5).slice(0, 3);
    const votes = {};
    Object.values(picks).flat().forEach((d) => { votes[d] = (votes[d] ?? 0) + 1; });
    for (const total of ['10', '15', '20', '30', '40']) {
      const { counts } = plan(picks, { total });
      assert.equal(Object.values(counts).reduce((a, b) => a + b, 0), Number(total));
      for (const d in votes) {
        assert.ok(Math.abs(counts[d] - total / Object.keys(votes).length) < 1, JSON.stringify({ votes, counts }));
        for (const e in votes) if (votes[d] > votes[e]) assert.ok(counts[d] >= counts[e]);
      }
    }
  }
  const two = { a: ['Cameroun', 'Football', 'Musique'], b: ['Sciences', 'Cuisine', 'Musique'] };
  assert.deepEqual(plan(two, { total: '15' }).counts, { Musique: 3, Cameroun: 3, Football: 3, Sciences: 3, Cuisine: 3 });
  const three = { a: ['Cameroun', 'Football', 'Musique'], b: ['Cameroun', 'Football', 'Musique'] };
  assert.deepEqual(plan(three, { total: '30' }).counts, { Cameroun: 10, Football: 10, Musique: 10 });
  const four = { a: ['Cameroun', 'Football', 'Musique'], b: ['Sciences', 'Football', 'Musique'] };
  assert.deepEqual(plan(four, { total: '10' }).counts, { Football: 3, Musique: 3, Cameroun: 2, Sciences: 2 });
  assert.equal(plan({}, { total: '15' }).total, 0);
});

test('quiz : 15 s, réponse modifiable, 3 s quand tout le monde a répondu, points toujours visibles', () => {
  const env = makeEngine(2);
  const { engine } = env;
  const left = () => Math.round((engine.s.deadline - Date.now()) / 1000);
  launch(env, 'quiz', { total: '10', mode: 'solo' });
  assert.equal(left(), 15);
  assert.deepEqual(data(env, 'p0').scores, { p0: 0, p1: 0 });
  engine.input('p0', { choice: 0 });
  assert.equal(left(), 15);
  engine.input('p1', { choice: 1 });
  assert.equal(left(), 3);
  // On change d'avis pendant le compte à rebours : il ne repart pas, et la coupe ne coûte rien.
  assert.equal(engine.input('p0', { choice: 2 }), undefined);
  assert.equal(engine.input('p1', { choice: 2 }), undefined);
  assert.equal(data(env, 'p0').mine, 2);
  assert.equal(left(), 3);
  engine.next();
  const { correct, scores } = data(env, 'p0');
  assert.ok(correct === 2 ? scores.p0 > 990 && scores.p1 > 990 : scores.p0 + scores.p1 === 0);
  assert.match(engine.input('p0', { choice: 1 }), /Trop tard/);
  engine.next();
  assert.deepEqual(data(env, 'p1').scores, scores);
  // Une réponse partie juste avant le changement ne compte pas pour la nouvelle question.
  engine.input('p0', { choice: 1, index: 0 });
  assert.equal(data(env, 'p0').mine, null);
  engine.input('p0', { choice: 1, index: 1 });
  assert.equal(data(env, 'p0').mine, 1);
  assert.deepEqual(data(env, 'p1').scores, scores);
  // Moins de 3 s restantes : le chrono n'est pas rallongé.
  engine.s.deadline = Date.now() + 2000;
  env.ids.forEach((id) => engine.input(id, { choice: 0 }));
  assert.equal(left(), 2);
  done(env);
});

test('invité masqué : absent du classement, points retrouvés au retour, partie transmise', () => {
  const { engine, party } = makeEngine(3);
  party.results.push({ gameId: 'quiz', at: 0, ranking: [{ id: 'p0', rank: 1, points: 10 }, { id: 'p1', rank: 2, points: 7 }] });
  party.players.p0.hidden = true;
  assert.deepEqual([engine.board().total.map((r) => r.id), engine.board().perGame.quiz.length], [['p1'], 1]);
  party.players.p0.hidden = false;
  assert.equal(engine.board().total[0].points, 10);
  engine.propose('p0', 'quiz');
  engine.join('p1');
  engine.leave('p0');
  assert.equal(engine.s.by, 'p1');
  engine.cancel();
});
