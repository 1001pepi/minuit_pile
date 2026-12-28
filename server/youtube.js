// Recherche YouTube sans clé d'API. Seul fichier à remplacer pour changer de plateforme.
const TIMEOUT = 6000;
const cache = new Map();

const seconds = (t) => t.split(':').reduce((acc, n) => acc * 60 + Number(n), 0);

export function videoIdFrom(text) {
  const m = String(text).match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/))([\w-]{11})/);
  return m?.[1] ?? null;
}

/** Infos publiques d'une vidéo, ou null si elle ne peut pas être lue hors de YouTube. */
async function oembed(id) {
  const url = encodeURIComponent(`https://www.youtube.com/watch?v=${id}`);
  const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${url}`, { signal: AbortSignal.timeout(TIMEOUT) });
  return r.ok ? r.json() : null;
}

function collect(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (node.videoRenderer) out.push(node.videoRenderer);
  else for (const v of Object.values(node)) collect(v, out);
  return out;
}

const thumb = (id) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

export async function search(query) {
  const direct = videoIdFrom(query);
  if (direct) {
    const info = await oembed(direct);
    return info ? [{ videoId: direct, title: info.title, artist: info.author_name, duration: null, thumb: thumb(direct) }] : [];
  }
  const key = query.toLowerCase();
  if (cache.has(key)) return cache.get(key);
  const r = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT),
    body: JSON.stringify({
      context: { client: { clientName: 'WEB', clientVersion: '2.20250101.00.00', hl: 'fr', gl: 'FR' } },
      query,
      params: 'EgIQAQ==', // vidéos uniquement
    }),
  });
  if (!r.ok) throw new Error(`YouTube a répondu ${r.status}`);
  const found = collect(await r.json())
    .filter((v) => v.lengthText?.simpleText) // écarte les directs
    .map((v) => ({
      videoId: v.videoId,
      title: v.title?.runs?.map((x) => x.text).join('') ?? '',
      artist: v.ownerText?.runs?.[0]?.text ?? '',
      duration: seconds(v.lengthText.simpleText),
      thumb: thumb(v.videoId),
    }))
    .filter((v) => v.duration <= 600)
    .slice(0, 12);
  const playable = await Promise.all(found.map((v) => oembed(v.videoId).then(Boolean, () => true)));
  const results = found.filter((_, i) => playable[i]);
  cache.set(key, results);
  return results;
}
