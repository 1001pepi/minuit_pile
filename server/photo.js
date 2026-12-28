import { lookup as dnsLookup } from 'node:dns';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';
import { join } from 'node:path';

const MAX_LINK = 12_000_000; // image d'origine, réduite ensuite par le téléphone
const MAX_PHOTO = 300_000; // photo déjà réduite
const TIMEOUT = 10_000;

/** Photos des invités : un petit JPEG par personne, à côté du fichier de la soirée. */
export function openPhotos(dir) {
  const file = (id) => join(dir, `${id}.jpg`);
  return {
    save(id, data) {
      if (!Buffer.isBuffer(data) || data.length < 3 || data.length > MAX_PHOTO || data.readUIntBE(0, 3) !== 0xffd8ff) return false;
      mkdirSync(dir, { recursive: true });
      writeFileSync(file(id), data);
      return true;
    },
    read(id) { try { return readFileSync(file(id)); } catch { return null; } },
    remove(id) { rmSync(file(id), { force: true }); },
  };
}

// Un lien ne doit jamais faire lire au PC une adresse de la maison (box, imprimante, lui-même…).
const local = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) local.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [['::', 96], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) local.addSubnet(net, bits, 'ipv6');
export const isPrivate = (ip) => {
  const mapped = /^::ffff:/i.test(ip);
  return mapped || local.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4');
};

const signature = (b) => {
  const head = b.subarray(0, 12).toString('latin1');
  return head.startsWith('\xff\xd8\xff') || head.startsWith('\x89PNG') || head.startsWith('GIF8') || (head.startsWith('RIFF') && head.slice(8) === 'WEBP') || /^ftyp(avif|avis)/.test(head.slice(4));
};

class LinkError extends Error {}
const NOT_IMAGE = "Ce lien ne mène pas à une image. Appuie longuement sur l'image, puis « Copier l'adresse de l'image ».";

function get(url, blocked) {
  return new Promise((resolve, reject) => {
    // L'adresse vérifiée est celle qui sert à la connexion : pas de second passage par le DNS.
    const lookup = (host, options, done) => dnsLookup(host, { ...options, all: true }, (e, list) => {
      if (e) return done(e);
      if (list.some((a) => blocked(a.address))) return done(new LinkError('Ce lien est refusé.'));
      return options.all ? done(null, list) : done(null, list[0].address, list[0].family);
    });
    const signal = AbortSignal.timeout(TIMEOUT);
    const req = (url.protocol === 'https:' ? https : http).get(url, { lookup, signal, agent: false, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; image-fetch)', Accept: 'image/avif,image/webp,image/*;q=0.9' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) { res.destroy(); return resolve({ next: res.headers.location }); }
      if (res.statusCode !== 200) { res.destroy(); return reject(new LinkError(`Le site refuse de donner cette image (${res.statusCode}). Essaie un autre lien.`)); }
      const parts = [];
      let size = 0;
      res.on('data', (d) => {
        size += d.length;
        parts.push(d);
        if (size > MAX_LINK) { res.destroy(); reject(new LinkError('Cette image est trop lourde.')); }
        else if (size >= 12 && size - d.length < 12 && !signature(Buffer.concat(parts))) { res.destroy(); reject(new LinkError(NOT_IMAGE)); }
      });
      res.on('end', () => resolve({ data: Buffer.concat(parts) }));
      res.on('error', reject);
    });
    req.on('error', reject);
  });
}

/** Télécharge l'image d'un lien. Renvoie { data } ou { error }. */
export async function fetchImage(link, blocked = isPrivate) {
  try {
    let url = new URL(/^[a-z][a-z\d+.-]*:/i.test(link) ? link : `https://${link}`);
    // Lien d'un résultat Google Images : l'adresse de l'image est dedans.
    const inner = /(^|\.)google\.[a-z.]+$/.test(url.hostname) && url.searchParams.get('imgurl');
    if (inner) url = new URL(inner);
    for (let hop = 0; hop < 5; hop++) {
      if (!/^https?:$/.test(url.protocol)) return { error: 'Colle un lien qui commence par https://' };
      const host = url.hostname.replace(/^\[|\]$/g, '');
      if (isIP(host) && blocked(host)) return { error: 'Ce lien est refusé.' };
      const { next, data } = await get(url, blocked);
      if (data) return signature(data) ? { data } : { error: NOT_IMAGE };
      url = new URL(next, url);
    }
    return { error: NOT_IMAGE };
  } catch (e) {
    if (e instanceof LinkError) return { error: e.message };
    return { error: e.code === 'ERR_INVALID_URL' ? "Ce lien n'est pas valable." : "Impossible d'ouvrir ce lien. Vérifie-le et réessaie." };
  }
}
