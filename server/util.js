import { randomBytes } from 'node:crypto';
import { networkInterfaces } from 'node:os';

export const uid = (n = 6) => randomBytes(n).toString('hex');

export function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const normalize = (s) =>
  String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

const addresses = () => Object.entries(networkInterfaces()).flatMap(([name, list]) => list.map((a) => ({ name, ...a })));

/** Adresse du PC sur le réseau de la maison : on écarte Docker, VPN et machines virtuelles. */
export function lanAddress() {
  const found = addresses().filter((a) => a.family === 'IPv4' && !a.internal && !/^(docker|br-|veth|virbr|tun|tap|vmnet|vboxnet|tailscale|zt)/.test(a.name));
  const rank = (a) => (/^(wl|en|eth)/.test(a.name) ? 0 : 1);
  return found.sort((a, b) => rank(a) - rank(b))[0]?.address ?? '127.0.0.1';
}

/** Vrai si la connexion vient du PC lui-même. */
export function isLocal(address = '') {
  const ip = address.replace(/^::ffff:/, '');
  return addresses().some((a) => a.address === ip);
}

/** Minuit visé. Le 1er janvier, on reste sur le minuit qui vient de passer. */
export function midnightTarget(override, now = new Date()) {
  if (override?.startsWith('+')) return now.getTime() + Number(override.slice(1)) * 1000;
  if (override) return new Date(override).getTime();
  const passed = now.getMonth() === 0 && now.getDate() === 1;
  return new Date(now.getFullYear() + (passed ? 0 : 1), 0, 1).getTime();
}

/** Réponse sans accents ni article de tête, pour comparer ce que les gens écrivent. */
export const bare = (s) => normalize(s).replace(/^(un|une|des|de la|du|de|la|le|les|l|d|son|sa|ses) /, '');

/** Nombre de fautes de frappe entre deux mots. */
function typos(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** 'oui' si la proposition vaut la réponse (petites fautes tolérées), 'presque' si elle en est proche, sinon ''. */
export function matches(guess, answer) {
  const a = bare(guess), b = bare(answer);
  if (!a || !b) return '';
  if (a === b || ` ${a} `.includes(` ${b} `)) return 'oui';
  const [x, y] = [a.replace(/ /g, ''), b.replace(/ /g, '')];
  const n = typos(x, y);
  if (n <= (y.length >= 9 ? 2 : y.length >= 5 ? 1 : 0)) return 'oui';
  return n <= (y.length >= 5 ? 2 : 1) && y.length >= 3 ? 'presque' : '';
}
