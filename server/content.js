import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadQuiz } from './questions.js';

/** Tout le contenu des jeux. Les fichiers texte ignorent les lignes vides et celles qui commencent par # ou //. */
export function loadContent(dir) {
  const read = (file) => readFileSync(join(dir, file), 'utf8');
  const lines = (file) => read(file).split('\n').map((l) => l.trim()).filter((l) => l && !/^(#|\/\/)/.test(l));
  const content = { imposteur: JSON.parse(read('imposteur.json')) };
  // Rangées par thème : chaque partie pioche dans tous les thèmes.
  for (const name of ['estimations', 'bluff']) content[name] = Object.entries(JSON.parse(read(`${name}.json`))).flatMap(([group, list]) => list.map((q) => Object.assign(q, { group })));
  content.quiz = loadQuiz(join(dir, 'quiz'));
  content.dessin = [...new Set(lines('dessin.txt').flatMap((l) => l.split(',').map((w) => w.trim()).filter(Boolean)))];
  content.dico = lines('dico.txt').map((l) => {
    const row = l.split('|').map((x) => x.trim());
    if (row.length !== 3 || row.some((x) => !x) || row[2].length > 120) throw new Error(`dico.txt : ligne incorrecte « ${l} »`);
    return row;
  });
  content.blindtest = lines('blindtest.txt').map((l) => {
    const [style, artist, title, videoId, start] = l.split('|').map((x) => x.trim());
    if (!/^[\w-]{11}$/.test(videoId ?? '')) throw new Error(`blindtest.txt : ligne incorrecte « ${l} »`);
    const titles = title.split(' / ');
    return { style, artist: artist === '-' ? '' : artist, title: titles[0], titles, videoId, start: Number(start) || 0 };
  });
  return content;
}
