import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';

const blank = () => ({
  players: {}, // id -> { id, token, name, emoji, color, turnSeq, host, lastSeen }
  results: [], // une entrée par partie terminée
  used: {}, // contenu déjà joué, pour ne pas retomber sur les mêmes questions
  music: { seq: 0, queues: {}, current: null, history: [], turnId: null, votes: [], paused: false, position: 0 },
  hostPin: String(Math.floor(1000 + Math.random() * 9000)),
});

/** La soirée vit en mémoire et est recopiée sur disque, pour survivre à un redémarrage. */
export function openStore(file) {
  let party = blank();
  if (existsSync(file)) party = { ...party, ...JSON.parse(readFileSync(file, 'utf8')) };
  let timer = null;
  const flush = () => {
    clearTimeout(timer);
    timer = null;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file + '.tmp', JSON.stringify(party));
    renameSync(file + '.tmp', file);
  };
  return { party, flush, save: () => { timer ??= setTimeout(flush, 500); } };
}
