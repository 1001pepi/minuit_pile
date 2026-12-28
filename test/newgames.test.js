import test from 'node:test';
import assert from 'node:assert/strict';
import { matches } from '../server/util.js';
import { launch, makeEngine } from './helpers.js';

const data = (env, pid) => env.engine.view(pid, false).data;
const phase = (env) => env.engine.s?.phase;

test('réponses écrites : accents, articles et petites fautes tolérés', () => {
  assert.equal(matches('elephan', 'éléphant'), 'oui');
  assert.equal(matches('c’est un lion', 'lion'), 'oui');
  assert.equal(matches('Burna Boi', 'Burna Boy'), 'oui');
  assert.equal(matches('chien', 'chat'), '');
  assert.equal(matches('lyon', 'lion'), 'presque');
  assert.equal(matches('', 'lion'), '');
});

test('contenu : morceaux du blind test et mots à dessiner', () => {
  const { content } = makeEngine(1).engine;
  for (const style of ['Cameroun', 'Rétro', 'Afrique', 'Pop', 'Films', 'Animés', 'Monde']) assert.ok(content.blindtest.filter((t) => t.style === style).length >= 26, style);
  assert.equal(new Set(content.blindtest.map((t) => t.videoId)).size, content.blindtest.length);
  assert.ok(content.dessin.length >= 300);
});

test('blind test : le chrono attend le son, la réponse et la vidéo restent cachées', () => {
  const env = makeEngine(2);
  const { engine } = env;
  launch(env, 'blindtest', { count: '5' });
  assert.equal(phase(env), 'load');
  assert.match(engine.input('p0', { choice: 0 }), /Attends/);
  engine.clipState('autre', true);
  assert.equal(phase(env), 'load');
  // Vidéo refusée : on passe à une autre sans perdre l'extrait.
  const refused = engine.clip().id;
  engine.clipState(refused, false);
  assert.notEqual(engine.clip().id, refused);
  assert.equal(data(env, 'p0').index, 0);
  engine.clipState(engine.clip().id, true);
  assert.equal(phase(env), 'question');
  const track = engine.content.blindtest.find((t) => t.videoId === engine.clip().videoId);
  const view = JSON.stringify(engine.view('p0', true));
  assert.ok(!view.includes(track.videoId) && !('correct' in data(env, 'p0')));
  assert.equal(new Set(data(env, 'p0').choices).size, 4);
  const right = data(env, 'p0').choices.indexOf(track.artist ? `${track.artist} : ${track.title}` : track.title);
  engine.input('p0', { choice: right });
  engine.input('p1', { choice: (right + 1) % 4 });
  engine.next();
  assert.equal(data(env, 'p0').correct, right);
  assert.ok(data(env, 'p0').scores.p0 > 900 && data(env, 'p0').scores.p1 === 0);
  engine.setPaused(true);
  assert.equal(engine.clip(), null);
  engine.setPaused(false);
  engine.clear();
});

test('blind test : un générique se trouve par le nom de l’œuvre seul, pour tous les points', () => {
  const env = makeEngine(2);
  const { engine } = env;
  launch(env, 'blindtest', { style: 'Animés', answer: 'texte', count: '5' });
  engine.clipState(engine.clip().id, true);
  const track = engine.content.blindtest.find((t) => t.videoId === engine.clip().videoId);
  assert.equal(track.artist, '');
  assert.match(data(env, 'p0').ask, /animé/);
  env.ids.forEach((id) => engine.input(id, { text: track.title }));
  assert.equal(phase(env), 'reveal');
  assert.ok(data(env, 'p0').scores.p0 > 980);
  engine.clear();
  const choix = makeEngine(2);
  launch(choix, 'blindtest', { style: 'Films', count: '5' });
  choix.engine.clipState(choix.engine.clip().id, true);
  const { choices } = data(choix, 'p0');
  assert.equal(new Set(choices).size, 4);
  assert.ok(choices.every((c) => !c.startsWith(' :')));
  choix.engine.clear();
});

test('blind test : à écrire, titre et artiste comptent pour moitié ; rien ne part sans lecteur', () => {
  const env = makeEngine(2);
  const { engine } = env;
  engine.audioReady = () => false;
  assert.match(launch(env, 'blindtest', {}), /musique/);
  engine.cancel();
  engine.audioReady = () => true;
  launch(env, 'blindtest', { style: 'Afrique', answer: 'texte', count: '5' });
  engine.clipState(engine.clip().id, true);
  const track = engine.content.blindtest.find((t) => t.videoId === engine.clip().videoId);
  assert.ok(track.artist);
  assert.deepEqual(data(env, 'p0').choices, []);
  assert.match(engine.input('p0', { text: 'zzzzzz' }), /pas ça/);
  assert.equal(engine.input('p0', { text: track.title }), undefined);
  assert.equal(engine.input('p1', { text: `${track.artist} ${track.title}` }), undefined);
  assert.equal(phase(env), 'question');
  engine.input('p0', { text: track.artist });
  assert.equal(phase(env), 'reveal');
  assert.ok(data(env, 'p0').scores.p1 > 980);
  // Plus de connexion : la partie s'arrête au lieu de tourner à vide.
  for (let i = 0; i < 60 && engine.s && phase(env) !== 'podium'; i++) engine.next();
  assert.ok(!engine.s || phase(env) === 'podium');
  engine.clear();
});

test('petit bac : lettre imposée, unique 10, partagé 5, contestation à la majorité', () => {
  const env = makeEngine(3);
  const { engine } = env;
  launch(env, 'petitbac', { count: '2' });
  const { letter, categories } = data(env, 'p0');
  assert.equal(new Set(categories).size, 5);
  const word = (s) => `${letter.toLowerCase()}${s}`;
  assert.match(engine.input('p0', { stop: true }), /Il faut/);
  engine.input('p0', { answers: [word('abc'), word('aaa'), word('bbb'), word('ccc'), word('ddd')], stop: true });
  assert.equal(data(env, 'p1').stopper, 'p0');
  assert.ok(engine.s.deadline - Date.now() <= 10_000);
  assert.equal(data(env, 'p1').entries, undefined);
  engine.input('p1', { answers: [`Le ${word('abcs')}`, '9faux', '', '', ''] });
  engine.input('p2', { answers: [word('xyz'), '', '', '', ''] });
  engine.next();
  const by = () => Object.fromEntries(data(env, 'p0').entries.map((e) => [e.pid, e.points]));
  assert.deepEqual(by(), { p0: 5, p1: 5, p2: 10 });
  engine.input('p0', { contest: 'p1' });
  assert.equal(by().p1, 5);
  engine.input('p2', { contest: 'p1' });
  assert.deepEqual(by(), { p0: 10, p1: 0, p2: 10 });
  assert.equal(engine.input('p1', { contest: 'p1' }), 'Vote invalide.');
  env.ids.forEach((id) => engine.input(id, { ok: true }));
  assert.equal(data(env, 'p0').step, 1);
  assert.deepEqual(data(env, 'p0').scores, { p0: 10, p1: 0, p2: 10 });
  assert.equal(by().p1, 0); // mauvaise lettre
  for (let i = 0; i < 4; i++) engine.next();
  assert.equal(phase(env), 'recap');
  assert.deepEqual(data(env, 'p0').gains, { p0: 50, p1: 0, p2: 10 });
  engine.next();
  assert.equal(phase(env), 'write');
  assert.equal(new Set([...categories, ...data(env, 'p0').categories]).size, 10);
  engine.next();
  engine.next();
  assert.equal(phase(env), 'podium');
  engine.clear();
});

test('dessin : mot secret, plus on trouve vite plus on gagne, dessinateur compris', () => {
  const env = makeEngine(4);
  const { engine } = env;
  launch(env, 'dessin', { time: '80' });
  const { drawer } = data(env, 'p0');
  const others = env.ids.filter((id) => id !== drawer);
  const first = data(env, drawer).word;
  assert.ok(first && others.every((id) => data(env, id).word === null) && data(env, null).word === null);
  engine.input(drawer, { swap: true });
  const { word } = data(env, drawer);
  assert.notEqual(word, first);
  assert.match(engine.input(drawer, { swap: true }), /Trop tard/);
  assert.equal(engine.ink(drawer, { t: 'start', c: 0, w: 0, p: [1, 1] }), null);
  engine.next();
  assert.equal(phase(env), 'draw');
  assert.equal(engine.ink(others[0], { t: 'start', c: 0, w: 0, p: [1, 1] }), null);
  assert.ok(engine.ink(drawer, { t: 'start', c: 1, w: 2, p: [1, 1] }));
  assert.ok(engine.ink(drawer, { t: 'more', p: [5, 5, 9, 9] }));
  for (const bad of [{ t: 'more', p: [1] }, { t: 'more', p: ['x', 2] }, { t: 'start', c: 99, w: 0, p: [1, 1] }, { t: 'x' }, {}]) assert.equal(engine.ink(drawer, bad), null);
  assert.deepEqual(engine.sketch().strokes, [{ c: 1, w: 2, p: [1, 1, 5, 5, 9, 9] }]);
  assert.ok(engine.ink(drawer, { t: 'undo' }));
  assert.equal(engine.sketch().strokes.length, 0);
  assert.match(engine.input(drawer, { text: word }), /Tu dessines/);
  engine.input(others[0], { text: 'zzzzqqqq' });
  assert.equal(data(env, others[1]).guesses.at(-1).text, 'zzzzqqqq');
  const at = (seconds, id) => { engine.s.deadline = Date.now() + seconds * 1000; engine.input(id, { text: word }); };
  at(70, others[0]);
  assert.ok(data(env, others[0]).word === word && data(env, others[1]).word === null);
  assert.ok(!JSON.stringify(data(env, others[1])).includes(`"${word}"`));
  at(40, others[1]);
  at(10, others[2]);
  assert.equal(phase(env), 'reveal');
  const { gains } = data(env, 'p0');
  assert.ok(gains[others[0]] > gains[others[1]] + 100 && gains[others[1]] > gains[others[2]]);
  assert.equal(gains[drawer], Math.round((gains[others[0]] + gains[others[1]] + gains[others[2]]) / 3));
  engine.next();
  assert.notEqual(data(env, 'p0').drawer, drawer);
  // Le dessinateur s'en va, le suivant est éteint : on passe au dernier.
  const second = data(env, 'p0').drawer;
  engine.leave(second);
  assert.notEqual(data(env, 'p0').drawer, second);
  while (phase(env) !== 'podium') engine.next();
  assert.equal(env.party.results.at(-1).gameId, 'dessin');
  engine.clear();
});
