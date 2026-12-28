import { io } from '/socket.io/socket.io.esm.min.js';
import { useEffect, useState } from '/vendor/htm/standalone.module.js';

const KEY = 'minuit-pile';
const storage = {
  get: () => { try { return localStorage.getItem(KEY); } catch { return null; } },
  set: (v) => { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { /* navigation privée */ } },
};

const screen = document.body.classList.contains('tv');
export const socket = io({ auth: (cb) => cb({ token: storage.get(), screen }) });

let state = null;
let skew = 0; // écart entre l'horloge du téléphone et celle du PC
let toastId = 0;
const listeners = new Set();
const ui = { connected: false, toast: null };
const emit = () => listeners.forEach((fn) => fn({}));

/** Heure du PC : tout le monde bascule à minuit en même temps. */
export const serverNow = () => Date.now() + skew;

export function toast(text) {
  const id = ++toastId;
  ui.toast = { id, text };
  emit();
  setTimeout(() => { if (ui.toast?.id === id) { ui.toast = null; emit(); } }, 3500);
}

socket.on('state', (s) => { state = s; skew = s.now - Date.now(); emit(); });
socket.on('connect', () => { ui.connected = true; emit(); });
socket.on('disconnect', () => { ui.connected = false; emit(); });
socket.on('kicked', () => { storage.set(null); });
socket.on('toast', ({ text, to }) => { if (screen) toast(text); else if (state?.me?.id === to) toast(`${text} Choisis-en un autre.`); });
// Au réveil du téléphone, on se reconnecte sans attendre.
document.addEventListener('visibilitychange', () => { if (!document.hidden && !socket.connected) socket.connect(); });

export function request(event, data) {
  return new Promise((resolve) => socket.timeout(15000).emit(event, data, (err, r) => resolve(err ? { error: 'Connexion perdue. Es-tu bien sur le Wi-Fi ?' } : r)));
}

export async function act(type, data = {}) {
  const r = await request('action', { type, ...data });
  if (r.error) toast(r.error);
  return !r.error;
}

export async function enter(name, reclaim) {
  const r = await request('enter', { name, reclaim });
  if (r.token) storage.set(r.token);
  return r;
}

export function useStore() {
  const [, set] = useState({});
  useEffect(() => { listeners.add(set); set({}); return () => listeners.delete(set); }, []);
  return { state, ...ui };
}

export function useNow(ms = 250) {
  const [, set] = useState(0);
  useEffect(() => { const t = setInterval(() => set((n) => n + 1), ms); return () => clearInterval(t); }, [ms]);
  return serverNow();
}
