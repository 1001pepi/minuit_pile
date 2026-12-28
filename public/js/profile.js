import { html, useEffect, useRef, useState } from '/vendor/htm/standalone.module.js';
import { act, request, toast } from './net.js';

const SIZE = 320; // côté de la photo envoyée, en pixels
const VIEW = 220; // côté du cadre à l'écran

const load = (blob) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(blob), img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error()); };
  img.src = url;
});

/** Place l'image dans le cadre : toujours couvert, quel que soit le zoom ou le déplacement. */
function place(img, { zoom, x, y }) {
  const scale = (VIEW / Math.min(img.naturalWidth, img.naturalHeight)) * zoom;
  const w = img.naturalWidth * scale, h = img.naturalHeight * scale;
  const hold = (v, over) => Math.max(-over / 2, Math.min(over / 2, v));
  return { w, h, x: hold(x, w - VIEW), y: hold(y, h - VIEW) };
}

export function Profile({ me, onClose }) {
  const [name, setName] = useState(me.name);
  const [img, setImg] = useState(null);
  const [crop, setCrop] = useState({ zoom: 1, x: 0, y: 0 });
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const drag = useRef(null);
  useEffect(() => { document.body.classList.add('locked'); return () => document.body.classList.remove('locked'); }, []);
  useEffect(() => () => { if (img) URL.revokeObjectURL(img.src); }, [img]);

  const use = async (blob) => {
    try {
      const next = await load(blob);
      setImg(next);
      setCrop({ zoom: 1, x: 0, y: 0 });
      setError('');
      return true;
    } catch { setError("Ton téléphone n'arrive pas à lire cette image. Essaie avec une autre."); return false; }
  };
  const choose = async (e) => { const [file] = e.target.files; e.target.value = ''; if (file) use(file); };
  const open = async (e) => {
    e.preventDefault();
    const text = link.trim();
    if (!text) return;
    setBusy('lien');
    // Les vignettes copiées depuis un moteur de recherche contiennent directement l'image.
    const r = /^data:image\//.test(text) ? await fetch(text).then((x) => x.blob()).then((data) => ({ data }), () => ({ error: "Ce lien n'est pas valable." })) : await request('photo.link', { url: text });
    if (r.error) setError(r.error);
    else if (await use(r.data instanceof Blob ? r.data : new Blob([r.data]))) setLink('');
    setBusy('');
  };

  const at = img && place(img, crop);
  const move = {
    onPointerDown: (e) => { if (!img) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { px: e.clientX, py: e.clientY, x: at.x, y: at.y }; },
    onPointerMove: (e) => { const d = drag.current; if (d) setCrop({ ...crop, x: d.x + e.clientX - d.px, y: d.y + e.clientY - d.py }); },
    onPointerUp: () => { drag.current = null; },
    onPointerCancel: () => { drag.current = null; },
  };

  const save = async () => {
    setBusy('envoi');
    let ok = name.trim() === me.name || await act('player.rename', { name });
    if (ok && img) {
      const c = document.createElement('canvas'), k = SIZE / VIEW;
      c.width = c.height = SIZE;
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; // derrière une image transparente
      g.fillRect(0, 0, SIZE, SIZE);
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, ((VIEW - at.w) / 2 + at.x) * k, ((VIEW - at.h) / 2 + at.y) * k, at.w * k, at.h * k);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.86));
      ok = await act('player.photo', { photo: await blob.arrayBuffer() });
    }
    setBusy('');
    if (!ok) return;
    toast('Profil enregistré');
    onClose();
  };
  const animal = async () => { if (img) return setImg(null); if (await act('player.photo', { photo: null })) toast('Ton animal est de retour'); };

  return html`<div class="profile" role="dialog" aria-label="Mon profil">
    <div class="row"><h2>Mon profil</h2><button type="button" class="ghost mini" onClick=${onClose}>Fermer</button></div>
    <label class="field"><small>Ton nom</small><input maxlength="18" autocomplete="off" enterkeyhint="done" value=${name} onInput=${(e) => setName(e.target.value)} onKeyDown=${(e) => e.key === 'Enter' && e.target.blur()} /></label>
    <div class=${`photo ${img ? 'moving' : ''}`} style=${{ background: me.color, width: `${VIEW}px`, height: `${VIEW}px` }} ...${move}>
      ${img ? html`<img src=${img.src} alt="Ta photo" draggable=${false} style=${{ width: `${at.w}px`, height: `${at.h}px`, transform: `translate(${(VIEW - at.w) / 2 + at.x}px, ${(VIEW - at.h) / 2 + at.y}px)` }} />`
        : me.face ? html`<img class="whole" src=${me.face} alt="Ta photo" />` : html`<span>${me.emoji}</span>`}</div>
    ${img && html`<label class="zoom"><small>Glisse la photo pour la cadrer, et zoome ici</small><input type="range" min="1" max="4" step="0.01" value=${crop.zoom} onInput=${(e) => { const zoom = Number(e.target.value), r = zoom / crop.zoom; setCrop({ zoom, x: at.x * r, y: at.y * r }); }} /></label>`}
    <label class="secondary file">📷 ${img || me.face ? 'Choisir une autre photo' : 'Choisir une photo'}<input type="file" accept="image/*" onChange=${choose} /></label>
    <form class="search" onSubmit=${open}><label class="field"><input type="text" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck=${false} aria-label="Lien d'une image" placeholder="Ou colle le lien d'une image" value=${link} onInput=${(e) => { setLink(e.target.value); setError(''); }} /></label><button class="secondary" disabled=${!link.trim() || Boolean(busy)}>${busy === 'lien' ? '…' : 'Voir'}</button></form>
    ${error && html`<p class="error" role="alert">${error}</p>`}
    ${(img || me.face) && html`<button type="button" class="ghost" onClick=${animal}>${img ? 'Annuler cette photo' : `Revenir à mon animal ${me.emoji}`}</button>`}
    <button type="button" class="primary huge" disabled=${Boolean(busy) || !name.trim()} onClick=${save}>${busy === 'envoi' ? 'Envoi…' : 'Enregistrer'}</button>
  </div>`;
}
