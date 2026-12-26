'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');
const {
  createServer,
  OriginRewriter,
  parseServer,
  rewriteBuffer,
} = require('../service/server');

const TITLE = 'Één tegen 100 – Café België: ’s-Hertogenbosch, reünie & crème brûlée €5 😀';

let editor;
let editorOrigin;
let app;
let origin;
let root;
let seen = [];
let streamClosed;

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () =>
      resolve('http://127.0.0.1:' + server.address().port),
    );
  });
}

function call(url, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, options, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () =>
        resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }),
      );
    });
    req.on('error', reject);
    req.end(options.body);
  });
}

function configure(server) {
  return call(origin + '/__webos/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ server }),
  });
}

before(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'm3u-tv-webos-'));
  fs.writeFileSync(path.join(root, 'index.html'), '<html><head></head><body></body></html>');
  fs.writeFileSync(path.join(root, 'main.dart.0123abcd.wasm'), 'wasm');
  fs.writeFileSync(path.join(root, 'app.mjs'), 'export {}');

  streamClosed = new Promise((resolve) => {
    editor = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        seen.push({ url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString() });
        if (req.url.startsWith('/live/')) {
          res.writeHead(302, { Location: editorOrigin + '/m3u-proxy/stream/1' });
          return res.end();
        }
        if (req.url === '/elsewhere') {
          res.writeHead(302, { Location: 'http://other.example/x' });
          return res.end();
        }
        if (req.url === '/m3u-proxy/stream/1') {
          res.writeHead(200, { 'Content-Type': 'video/mp2t' });
          res.write(Buffer.from([0x47, 0xff, 0x00]));
          res.on('close', resolve);
          return undefined;
        }
        if (req.url === '/api/device/code') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ verification_uri: editorOrigin + '/pair' }));
        }
        const json = Buffer.from(
          JSON.stringify({ title: TITLE, icon: editorOrigin + '/logo.png' }).replace(/\//g, '\\/'),
        );
        res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': json.length });
        // One byte at a time, so every multi-byte character is split.
        for (const byte of json) res.write(Buffer.from([byte]));
        return res.end();
      });
    });
  });
  editorOrigin = await listen(editor);
  app = createServer({ root });
  origin = await listen(app.server);
});

after(() => {
  app.server.close();
  app.server.closeAllConnections();
  editor.close();
  editor.closeAllConnections();
  fs.rmSync(root, { recursive: true });
});

test('parses what people type as a server address', () => {
  assert.equal(parseServer('192.168.1.10:36400'), 'http://192.168.1.10:36400');
  assert.equal(parseServer(' http://tv.lan:36400/m3u-tv/ '), 'http://tv.lan:36400');
  assert.equal(parseServer('https://tv.example'), 'https://tv.example');
  for (const bad of ['', 'ftp://x', 'http://u:p@host', 'http://', null]) {
    assert.equal(parseServer(bad), null);
  }
});

test('answers 503 until a server is configured, and rejects bad ones', async () => {
  assert.equal((await call(origin + '/player_api.php')).status, 503);
  assert.equal((await configure('ftp://x')).status, 400);
  assert.equal((await configure('http://127.0.0.1:1')).status, 502);
  assert.equal((await configure(editorOrigin)).status, 200);
});

test('serves the web build with the bridge and isolation headers', async () => {
  const page = await call(origin + '/m3u-tv/');
  assert.match(page.body.toString(), /\/__webos\/bridge\.js/);
  assert.equal(page.headers['cross-origin-opener-policy'], 'same-origin');
  const wasm = await call(origin + '/m3u-tv/main.dart.0123abcd.wasm');
  assert.equal(wasm.headers['content-type'], 'application/wasm');
  assert.match(wasm.headers['cache-control'], /immutable/);
  const mjs = await call(origin + '/m3u-tv/app.mjs');
  assert.match(mjs.headers['content-type'], /javascript/);
  const again = await call(origin + '/m3u-tv/app.mjs', {
    headers: { 'If-None-Match': mjs.headers.etag },
  });
  assert.equal(again.status, 304);
});

test('does not serve files outside the web build', async () => {
  for (const name of ['../server.js', '..%2fserver.js', '..%5cserver.js', '%00', '%']) {
    const { port } = new URL(origin);
    const res = await call(origin, { port, path: '/m3u-tv/' + name });
    assert.ok(res.status >= 400, name);
  }
});

test('refuses other hosts, origins and form posts', async () => {
  assert.equal((await call(origin + '/', { headers: { Host: 'evil.example' } })).status, 403);
  assert.equal(
    (await call(origin + '/', { headers: { Origin: 'http://evil.example' } })).status,
    403,
  );
  const form = await call(origin + '/__webos/config', { method: 'POST', body: '{}' });
  assert.equal(form.status, 415);
});

test('keeps guide text intact and makes editor URLs local', async () => {
  const res = await call(origin + '/player_api.php?action=x');
  assert.deepEqual(JSON.parse(res.body.toString('utf8')), {
    title: TITLE,
    icon: origin + '/logo.png',
  });
});

test('sends the editor its own address and URLs', async () => {
  seen = [];
  await call(origin + '/api/progress?a=%C3%A9', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ title: TITLE, icon: origin + '/logo.png' }),
  });
  const [req] = seen;
  assert.equal(req.url, '/api/progress?a=%C3%A9');
  assert.equal('http://' + req.headers.host, editorOrigin);
  assert.equal(req.headers.origin, editorOrigin);
  assert.deepEqual(JSON.parse(req.body), { title: TITLE, icon: editorOrigin + '/logo.png' });
});

test('leaves the pairing link for the phone alone', async () => {
  const res = await call(origin + '/api/device/code', { method: 'POST' });
  assert.equal(JSON.parse(res.body.toString()).verification_uri, editorOrigin + '/pair');
});

test('keeps stream redirects local, and only those', async () => {
  const live = await call(origin + '/live/u/p/1.m3u8');
  assert.equal(live.headers.location, origin + '/m3u-proxy/stream/1');
  const other = await call(origin + '/elsewhere');
  assert.equal(other.headers.location, 'http://other.example/x');
});

test('streams at once, and ends the editor stream when the player stops', async () => {
  await new Promise((resolve) => {
    http.get(origin + '/m3u-proxy/stream/1', (res) => {
      res.once('data', (chunk) => {
        assert.deepEqual([...chunk], [0x47, 0xff, 0x00]);
        assert.equal(app.idleFor(), 0);
        res.destroy();
        resolve();
      });
    });
  });
  await streamClosed;
});

test('rewrites whole origins only', () => {
  const run = (text) =>
    rewriteBuffer(Buffer.from(text), 'http://tv.lan', 'http://127.0.0.1:1').toString();
  assert.equal(run('"http://tv.lan/a"'), '"http://127.0.0.1:1/a"');
  assert.equal(run('http://tv.lan:8080/a'), 'http://tv.lan:8080/a');
  assert.equal(run('http://tv.lan.example/a'), 'http://tv.lan.example/a');
});

test('rewrites the same however the stream is split', async () => {
  const text = '["http://tv.lan/é","http:\\/\\/tv.lan\\/b","http://tv.lan:81/c","http://tv.lan"]';
  const expected = rewriteBuffer(Buffer.from(text), 'http://tv.lan', 'http://127.0.0.1:1');
  const bytes = Buffer.from(text);
  for (let size = 1; size <= bytes.length; size += 1) {
    const rewriter = new OriginRewriter('http://tv.lan', 'http://127.0.0.1:1');
    const out = [];
    rewriter.on('data', (c) => out.push(c));
    const ended = new Promise((resolve) => rewriter.on('end', resolve));
    for (let i = 0; i < bytes.length; i += size) rewriter.write(bytes.subarray(i, i + size));
    rewriter.end();
    await ended;
    assert.equal(Buffer.concat(out).toString(), expected.toString(), 'chunk size ' + size);
  }
});
