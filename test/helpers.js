import { Engine } from '../server/engine.js';
import { loadContent } from '../server/content.js';

const content = loadContent(new URL('../content', import.meta.url).pathname);

export function makeParty(n) {
  const players = {};
  for (let i = 0; i < n; i++) players[`p${i}`] = { id: `p${i}`, name: `P${i}`, turnSeq: i + 1, lastSeen: 0 };
  return { players, results: [], used: {}, music: { seq: n, current: null, history: [], turnId: null } };
}

export function makeEngine(n, offline = new Set()) {
  const party = makeParty(n);
  const engine = new Engine({ party, content, isOnline: (id) => !offline.has(id), change() {}, save() {} });
  return { party, engine, ids: Object.keys(party.players), offline };
}

export function launch(env, game, options) {
  const { engine, ids } = env;
  engine.propose(ids[0], game, options);
  ids.forEach((id) => engine.join(id));
  const rule = engine.s.game.meta.picks;
  if (rule) ids.forEach((id, i) => engine.pick(id, [0, 1, 2].map((k) => rule.choices[(i + k) % rule.choices.length][0])));
  return engine.start();
}
