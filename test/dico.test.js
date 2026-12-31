import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, makeEngine } from './helpers.js';

const data = (env, pid) => env.engine.view(pid, false).data;

test('dictionnaire : 1 point la vraie, 1 par piégé, pas de vote pour soi, vérité cachée', () => {
  const env = makeEngine(4);
  const { engine } = env;
  assert.equal(new Set(engine.content.dico.map((w) => w[0])).size, 15);
  launch(env, 'dico', { count: '15' });
  const { question, hint } = data(env, 'p0');
  const [, nature, truth] = engine.content.dico.find((w) => w[0] === question);
  assert.equal(hint, nature);
  assert.ok(!JSON.stringify(data(env, 'p0')).includes(truth));
  assert.match(engine.input('p0', { text: truth }), /vérité/);
  env.ids.forEach((id) => engine.input(id, { text: `petit outil de jardin numéro ${id}.` }));
  assert.equal(engine.s.phase, 'vote');
  const { choices } = data(env, 'p0');
  assert.equal(choices.length, 5);
  assert.ok(choices.every((c) => /^\p{Lu}/u.test(c.text) && !c.text.endsWith('.') && !('truth' in c)));
  const of = (id) => choices.find((c) => c.text.endsWith(id)).id;
  const right = choices.find((c) => c.text === truth).id;
  assert.match(engine.input('p0', { vote: of('p0') }), /propre/);
  engine.input('p0', { vote: right });
  for (const id of ['p1', 'p2', 'p3']) engine.input(id, { vote: of('p0') });
  assert.equal(engine.s.phase, 'reveal');
  assert.deepEqual(data(env, 'p0').scores, { p0: 4, p1: 0, p2: 0, p3: 0 });
  const seen = new Set();
  while (engine.s.phase !== 'podium') { seen.add(data(env, 'p0').question); engine.next(); }
  assert.equal(seen.size, 15);
  engine.clear();
});
