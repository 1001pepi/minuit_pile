import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Banque du quiz : un fichier texte par domaine dans content/quiz/.
 *   # Nom du domaine
 *   ? Question | bonne réponse | fausse | fausse | fausse
 *   ---                        commence une autre série de questions (le tirage alterne les séries)
 *   @ Modèle avec {}            puis   élément = réponse ; élément = réponse
 *   ~ fausse | fausse           fausses réponses en plus pour le modèle en cours
 * Dans un modèle, les fausses réponses sont tirées parmi les autres réponses du groupe.
 */
export function parseQuiz(text, file = '') {
  let domain = null, group = null, plain = [];
  const groups = [plain];
  text.split('\n').forEach((raw, i) => {
    const line = raw.trim();
    const fail = (why) => { throw new Error(`${file} ligne ${i + 1} : ${why}`); };
    if (!line || line.startsWith('//')) return;
    const body = line.slice(1).trim();
    if (line[0] === '#') domain = body;
    else if (line === '---') groups.push((plain = []));
    else if (line[0] === '?') {
      const parts = body.split('|').map((x) => x.trim());
      if (parts.length < 5 || parts.some((x) => !x)) fail('il faut une question, la bonne réponse et trois fausses, séparées par |');
      plain.push(parts);
    } else if (line[0] === '@') {
      if (!body.includes('{}')) fail('le modèle doit contenir {}');
      groups.push((group = Object.assign([], { template: body, extra: [], facts: [] })));
    } else if (line[0] === '~') group.extra.push(...body.split('|').map((x) => x.trim()));
    else {
      if (!group) fail('élément sans modèle @ au-dessus');
      for (const pair of line.split(';').map((x) => x.trim()).filter(Boolean)) {
        const at = pair.indexOf('=');
        if (at < 1 || !pair.slice(at + 1).trim()) fail(`« ${pair} » : il manque « = réponse »`);
        group.facts.push([pair.slice(0, at).trim(), pair.slice(at + 1).trim()]);
      }
    }
  });
  if (!domain) throw new Error(`${file} : la première ligne doit être « # Nom du domaine »`);
  const questions = groups.flatMap((g, n) => {
    if (!g.template) return g.map((q) => Object.assign(q, { group: n, plain: true }));
    const answers = [...new Set([...g.facts.map((f) => f[1]), ...g.extra])];
    if (answers.length < 4) throw new Error(`${file} : pas assez de réponses différentes pour « ${g.template} »`);
    return g.facts.map(([item, good]) => Object.assign([g.template.replace('{}', item), good, ...closest(good, answers)], { group: n }));
  });
  return { domain, questions };
}

/** Pour des nombres ou des années, on garde des fausses réponses proches de la bonne. */
function closest(good, answers) {
  const others = answers.filter((a) => a !== good);
  const value = (s) => (/^-?[\d\s]+([.,]\d+)?(\s?\D{0,12})?$/.test(s) ? parseFloat(s.replace(/\s/g, '').replace(',', '.')) : NaN);
  if (answers.some((a) => Number.isNaN(value(a)))) return others;
  return others.sort((a, b) => Math.abs(value(a) - value(good)) - Math.abs(value(b) - value(good))).slice(0, 6);
}

export function loadQuiz(dir) {
  const files = readdirSync(dir).filter((f) => f.endsWith('.txt'));
  return Object.fromEntries(files.map((f) => {
    const { domain, questions } = parseQuiz(readFileSync(join(dir, f), 'utf8'), f);
    return [domain, questions];
  }));
}
