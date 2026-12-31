import { play } from './bluff.js';

export const meta = {
  id: 'dico', name: 'Le Dictionnaire', emoji: '📖', min: 3, kind: 'Tous ensemble',
  tagline: 'Un mot rare, une seule vraie définition.',
  rules: 'Invente une définition crédible pour un mot que personne ne connaît, puis retrouve la vraie. 1 point si tu la trouves, 1 point par personne que tu pièges.',
  options: [{ id: 'count', label: 'Mots', choices: [['5', '5'], ['8', '8'], ['10', '10'], ['15', '15']] }],
};

/** Majuscule au début, pas de point à la fin : la vraie définition ne doit pas se reconnaître à sa mise en forme. */
export const tidy = (text) => {
  const t = text.replace(/[\s.]+$/, '');
  return t.charAt(0).toUpperCase() + t.slice(1);
};

export function create(ctx, { count }) {
  const rounds = ctx.draw('dico', ctx.content.dico, Number(count));
  return play(ctx, rounds.map(([question, hint, truth]) => ({ question, hint, truth })), { found: 1, max: 120, write: 120, vote: 60, tidy });
}
