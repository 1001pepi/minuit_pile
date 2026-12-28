import test from 'node:test';
import assert from 'node:assert/strict';
import { Music, SILENCE_MS, GONE_MS } from '../server/music.js';
import { makeParty } from './helpers.js';

const track = (n) => ({ videoId: `video${n}`, title: `T${n}` });
function setup(n) {
  const party = makeParty(n);
  const env = { party, m: party.music, clock: 0, offline: new Set() };
  env.music = new Music({ party, isOnline: (id) => !env.offline.has(id), change() {}, now: () => env.clock });
  env.music.sync();
  return env;
}

test('la main reste jusqu’à la fin du morceau, puis passe', () => {
  const { music, m } = setup(3);
  music.pick('p0', track(1));
  assert.equal(m.current.videoId, 'video1');
  assert.equal(m.turnId, 'p0');
  music.ended('autre'); // signal périmé ignoré
  assert.equal(m.turnId, 'p0');
  music.ended(m.current.id);
  assert.equal(m.current, null);
  assert.equal(m.turnId, 'p1');
});

test('aucune limite de temps pour choisir', () => {
  const env = setup(3);
  env.clock = 60 * 60_000;
  env.music.tick();
  env.music.sync();
  assert.equal(env.m.turnId, 'p0');
});

test('passer son tour, ou arrêter son morceau, donne la main au suivant', () => {
  const { music, m } = setup(3);
  music.pass('p0');
  assert.equal(m.turnId, 'p1');
  music.pick('p1', track(1));
  music.pass('p1');
  assert.equal(m.current, null);
  assert.equal(m.turnId, 'p2');
  music.pass('p2');
  assert.equal(m.turnId, 'p0');
});

test('un absent est sauté après dix minutes, jamais pendant son morceau', () => {
  const env = setup(2);
  env.music.pick('p0', track(1));
  env.offline.add('p0');
  env.clock = GONE_MS + 1;
  env.music.sync();
  assert.equal(env.m.turnId, 'p0');
  env.music.ended(env.m.current.id);
  env.music.pass('p1');
  assert.equal(env.m.turnId, 'p1');
});

test('vidéo illisible : la personne garde la main', () => {
  const { music, m } = setup(3);
  music.pick('p0', track(1));
  music.failed(m.current.id);
  assert.equal(m.current, null);
  assert.equal(m.turnId, 'p0');
});

test('après une minute de silence, un ancien choix meuble et cède la place', () => {
  const env = setup(3);
  env.music.pick('p0', track(1));
  env.music.ended(env.m.current.id);
  env.clock = SILENCE_MS - 1;
  env.music.tick();
  assert.equal(env.m.current, null);
  env.clock = SILENCE_MS;
  env.music.tick();
  assert.equal(env.m.current.replay, true);
  assert.equal(env.m.turnId, 'p1');
  env.music.pick('p1', track(2));
  assert.equal(env.m.current.videoId, 'video2');
});

test('morceau suivant demandé par l’hôte : le morceau s’arrête et la main passe', () => {
  const { music, m } = setup(3);
  music.pick('p0', track(1));
  music.advance();
  assert.equal(m.current, null);
  assert.equal(m.turnId, 'p1');
});

test('invité retiré pendant son morceau : la main passe', () => {
  const { music, m, party } = setup(2);
  music.pick('p0', track(1));
  delete party.players.p0;
  music.forget('p0');
  assert.equal(m.current, null);
  assert.equal(m.turnId, 'p1');
});

test('une soirée enregistrée avec l’ancienne file se recharge', () => {
  const party = makeParty(2);
  Object.assign(party.music, { queue: [track(3)], turnDeadline: 5, turnId: 'p1', current: { ...track(1), id: 'x', by: 'p0' } });
  const music = new Music({ party, isOnline: () => true, change() {} });
  music.sync();
  assert.equal(party.music.turnId, 'p0');
  assert.equal('queue' in party.music, false);
});

test('file d’attente : jouée dans l’ordre de la main, pas dans l’ordre d’ajout', () => {
  const { music, m } = setup(4);
  music.pick('p0', track(0));
  music.pick('p3', track(3));
  music.pick('p1', track(1));
  music.pick('p0', track(9)); // pour son prochain tour
  assert.match(music.pick('p3', track(3)), /déjà dans ta file/);
  assert.deepEqual(music.upcoming().map((u) => [u.by, u.track?.videoId]), [['p1', 'video1'], ['p2', undefined], ['p3', 'video3'], ['p0', 'video9']]);
  music.ended(m.current.id);
  assert.equal(m.current.videoId, 'video1');
  music.ended(m.current.id);
  assert.equal(m.current, null); // p2 n'a rien préparé : on l'attend
  assert.equal(m.turnId, 'p2');
  music.pass('p2');
  assert.equal(m.current.videoId, 'video3');
  music.ended(m.current.id);
  assert.equal(m.current.videoId, 'video9');
});

test('file d’attente : trois morceaux d’avance au plus, retrait réservé à l’auteur ou à l’hôte', () => {
  const { music, m } = setup(2);
  music.pick('p0', track(0));
  for (const i of [1, 2, 3]) assert.equal(music.pick('p1', track(i)), undefined);
  assert.match(music.pick('p1', track(4)), /avance/);
  const [first, second] = m.queues.p1;
  assert.match(music.remove(first.id, 'p0', false), /tien/);
  music.remove(first.id, 'p1', false);
  music.remove(second.id, 'p0', true);
  assert.deepEqual(m.queues.p1.map((t) => t.videoId), ['video3']);
  music.advance();
  assert.equal(m.current.videoId, 'video3');
});

test('un absent dont le morceau est prêt n’est pas sauté', () => {
  const env = setup(2);
  env.music.pick('p0', track(0));
  env.music.pick('p1', track(1));
  env.offline.add('p1');
  env.clock = GONE_MS + 1;
  env.music.ended(env.m.current.id);
  assert.equal(env.m.current.videoId, 'video1');
});

test('changer de morceau pendant son tour : il remplace, la main et la file restent', () => {
  const { music, m } = setup(3);
  assert.match(music.replace('p0', track(9)), /plus la main/); // rien ne joue encore
  music.pick('p0', track(1));
  music.pick('p0', track(2));
  music.pick('p0', track(3));
  music.pick('p1', track(4));
  m.paused = true;
  m.position = 50;
  assert.equal(music.replace('p0', track(5)), undefined);
  assert.equal(m.current.videoId, 'video5');
  assert.deepEqual([m.turnId, m.current.by, m.position, m.paused], ['p0', 'p0', 0, false]);
  assert.deepEqual(m.queues.p0.map((t) => t.videoId), ['video2', 'video3']);
  // Un morceau de sa propre file quitte la file ; celui d'un autre reste aussi dans la sienne.
  music.replace('p0', track(3));
  assert.deepEqual([m.current.videoId, ...m.queues.p0.map((t) => t.videoId)], ['video3', 'video2']);
  assert.match(music.replace('p0', track(3)), /en train de jouer/);
  assert.equal(music.replace('p0', track(4)), undefined);
  assert.equal(m.queues.p1[0].videoId, 'video4');
  assert.match(music.replace('p1', track(6)), /plus la main/);
  assert.equal(m.history.length, 0); // un choix annulé ne sera pas rejoué pour meubler
  music.ended(m.current.id);
  assert.equal(m.turnId, 'p1');
});

test('le même morceau peut être ajouté par plusieurs personnes, et joue pour chacune', () => {
  const { music, m } = setup(3);
  for (const id of ['p0', 'p1', 'p2']) assert.equal(music.pick(id, track(1)), undefined);
  for (const id of ['p0', 'p1', 'p2']) {
    assert.deepEqual([m.current.videoId, m.current.by], ['video1', id]);
    music.ended(m.current.id);
  }
});

test('invité masqué : hors du tour, sa musique finit en fond, puis il revient avec ses morceaux', () => {
  const { music, m, party } = setup(3);
  music.pick('p0', track(1));
  music.pick('p0', track(2));
  const { id } = m.current;
  party.players.p0.hidden = true;
  music.hide('p0');
  assert.deepEqual([m.current.id, m.current.replay, m.turnId], [id, true, 'p1']);
  assert.ok(!music.view().order.includes('p0') && !music.upcoming().some((u) => u.by === 'p0'));
  music.pick('p1', track(3));
  assert.equal(m.current.videoId, 'video3');
  party.players.p0.hidden = false;
  music.show('p0');
  assert.deepEqual(music.upcoming().map((u) => [u.by, u.track?.videoId]), [['p2', undefined], ['p0', 'video2']]);
});
