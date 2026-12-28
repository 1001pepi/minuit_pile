import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fetchImage, isPrivate, openPhotos } from '../server/photo.js';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

test('photos : seul un petit JPEG est gardé', () => {
  const dir = mkdtempSync(join(tmpdir(), 'photos-'));
  const photos = openPhotos(join(dir, 'p'));
  assert.equal(photos.save('a', JPEG), true);
  assert.deepEqual(photos.read('a'), JPEG);
  for (const bad of [undefined, 'texte', Buffer.alloc(0), Buffer.from('<svg onload=x>'), Buffer.concat([JPEG, Buffer.alloc(400_000)])]) assert.equal(photos.save('b', bad), false);
  photos.remove('a');
  photos.remove('a');
  assert.equal(photos.read('a'), null);
  rmSync(dir, { recursive: true });
});

test('lien d’image : jamais vers le réseau de la maison', async () => {
  for (const ip of ['127.0.0.1', '192.168.1.1', '10.0.0.4', '172.20.0.1', '169.254.169.254', '0.0.0.0', '::1', '::ffff:192.168.1.1', 'fe80::1', 'fd00::1']) assert.ok(isPrivate(ip), ip);
  for (const ip of ['8.8.8.8', '172.32.0.1', '2606:4700::1111']) assert.ok(!isPrivate(ip), ip);
  for (const url of ['http://127.0.0.1:2027/', 'http://localhost:2027/', 'http://2130706433/', 'http://[::1]/', 'http://192.168.1.1/x.jpg']) assert.match((await fetchImage(url)).error, /refusé/, url);
  assert.match((await fetchImage('file:///etc/passwd')).error, /https/);
});

test('lien d’image : redirections suivies, pages web refusées', async () => {
  const server = createServer((req, res) => {
    if (req.url === '/image') return res.end(JPEG);
    if (req.url === '/saut') return res.writeHead(302, { location: '/image' }).end();
    if (req.url === '/boucle') return res.writeHead(302, { location: '/boucle' }).end();
    if (req.url === '/piege') return res.writeHead(302, { location: 'http://10.0.0.1/' }).end();
    if (req.url === '/page') return res.end('<!doctype html><title>Une page</title>');
    res.writeHead(404).end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const at = (path) => fetchImage(`http://127.0.0.1:${server.address().port}${path}`, (ip) => ip !== '127.0.0.1' && isPrivate(ip));
  assert.deepEqual((await at('/image')).data, JPEG);
  assert.deepEqual((await at('/saut')).data, JPEG);
  assert.match((await at('/boucle')).error, /image/);
  assert.match((await at('/piege')).error, /refusé/);
  assert.match((await at('/page')).error, /ne mène pas à une image/);
  assert.match((await at('/rien')).error, /404/);
  server.close();
});
