'use strict';
// Serves the bundled web build at /m3u-tv/ and proxies every other path to
// the configured M3U Editor. To the web build this looks like the editor
// hosting it, which is the setup upstream supports: one origin, so no CORS.
//
// No dependencies, and Node 16 syntax (webOS TV 24 and 25 run Node 16).

const fs = require('fs');
const http = require('http');
const https = require('https');
const path = require('path');
const { Transform } = require('stream');

// Fixed: the browser keeps sign-in and settings per origin, port included.
const PORT = 38417;

const APP_PATH = '/m3u-tv/';
const LOCAL_PATH = '/__webos/';
const CONNECT_TIMEOUT_MS = 10000;
const MAX_CONFIG_BYTES = 4096;
const MAX_REWRITE_REQUEST_BYTES = 8 * 1024 * 1024;

const CONTENT_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.otf': 'font/otf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
};

const HOP_BY_HOP = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
];

/** The http(s) origin of what the user typed, or null when it isn't one. */
function parseServer(input) {
  let text = String(input || '').trim();
  if (!text) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = 'http://' + text;
  let url;
  try {
    url = new URL(text);
  } catch (error) {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (!url.hostname || url.username || url.password) return null;
  return url.origin;
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');
}

/**
 * Replaces the origin [from] with [to] in a byte stream, also in the
 * `http:\/\/` form PHP's json_encode writes. Works on latin1 strings, which
 * map one to one to bytes, so UTF-8 text passes through untouched even when
 * a character is split over two chunks.
 */
class OriginRewriter extends Transform {
  constructor(from, to) {
    super();
    const escape = (origin) => origin.replace(/\//g, '\\/');
    this._to = to;
    this._toEscaped = escape(to);
    this._hold = escape(from).length;
    // The lookahead keeps http://host from matching in http://host:8080 or
    // http://host.example.
    this._pattern = new RegExp(
      '(' + escapeRegExp(from) + '|' + escapeRegExp(escape(from)) + ')(?![\\w.:-])',
      'gi',
    );
    this._tail = '';
  }

  _rewrite(text, isEnd) {
    let out = '';
    let last = 0;
    let match;
    this._pattern.lastIndex = 0;
    while ((match = this._pattern.exec(text)) !== null) {
      const end = match.index + match[0].length;
      // What follows decides whether this is a match: wait for it.
      if (end === text.length && !isEnd) break;
      out += text.slice(last, match.index);
      out += match[0].indexOf('\\/') === -1 ? this._to : this._toEscaped;
      last = end;
    }
    const rest = text.slice(last);
    const keep = isEnd ? 0 : Math.min(rest.length, this._hold);
    this._tail = keep ? rest.slice(rest.length - keep) : '';
    return out + rest.slice(0, rest.length - keep);
  }

  _transform(chunk, encoding, callback) {
    const out = this._rewrite(this._tail + chunk.toString('latin1'), false);
    callback(null, Buffer.from(out, 'latin1'));
  }

  _flush(callback) {
    callback(null, Buffer.from(this._rewrite(this._tail, true), 'latin1'));
  }
}

function rewriteBuffer(buffer, from, to) {
  const rewriter = new OriginRewriter(from, to);
  return Buffer.from(rewriter._rewrite(buffer.toString('latin1'), true), 'latin1');
}

function send(res, status, type, body, headers) {
  res.writeHead(
    status,
    Object.assign(
      { 'Content-Type': type, 'Cache-Control': 'no-store' },
      headers || {},
    ),
  );
  res.end(body);
}

function sendJson(res, status, value) {
  send(res, status, 'application/json; charset=utf-8', JSON.stringify(value));
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('Request too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/** Whether an HTTP server answers at [origin]. Any status will do. */
function probe(origin) {
  return new Promise((resolve) => {
    const client = origin.startsWith('https:') ? https : http;
    const request = client.get(origin + '/player_api.php', (response) => {
      response.resume();
      resolve(null);
    });
    request.setTimeout(CONNECT_TIMEOUT_MS, () => {
      request.destroy(new Error('No answer from the server'));
    });
    request.on('error', (error) => resolve(error.message));
  });
}

/**
 * [root] is the directory with the web build. [port] is only overridden by
 * tests.
 */
function createServer(options) {
  const root = path.resolve(options.root);
  const agents = {
    'http:': new http.Agent({ keepAlive: true }),
    'https:': new https.Agent({ keepAlive: true }),
  };
  let upstream = null;
  let lastUsed = Date.now();
  let openRequests = 0;

  const server = http.createServer((req, res) => {
    lastUsed = Date.now();
    openRequests += 1;
    res.on('close', () => {
      openRequests -= 1;
      lastUsed = Date.now();
    });
    handle(req, res).catch((error) => {
      if (res.headersSent) res.destroy();
      else sendJson(res, 500, { error: error.message });
    });
  });

  function localOrigin() {
    return 'http://127.0.0.1:' + server.address().port;
  }

  async function handle(req, res) {
    const origin = localOrigin();
    // Other pages in the TV's browser could reach this port too. A foreign
    // Host is DNS rebinding, a foreign Origin a cross-site request.
    if (
      'http://' + req.headers.host !== origin ||
      (req.headers.origin && req.headers.origin !== origin)
    ) {
      return sendJson(res, 403, { error: 'Forbidden' });
    }
    // Not new URL(): that would normalize what goes to the editor.
    const pathname = req.url.split('?')[0];

    if (pathname === '/') return serveFile(res, __dirname, 'setup.html');
    if (pathname.startsWith(LOCAL_PATH)) {
      return handleLocal(req, res, pathname.slice(LOCAL_PATH.length));
    }
    if (pathname.startsWith(APP_PATH)) {
      const name = pathname.slice(APP_PATH.length) || 'index.html';
      return serveFile(res, root, name, req.headers['if-none-match']);
    }
    if (!upstream) {
      return sendJson(res, 503, { error: 'No M3U Editor server configured' });
    }
    return proxy(req, res, origin);
  }

  async function handleLocal(req, res, name) {
    if (name === 'ping') {
      return sendJson(res, 200, { ok: true, server: upstream });
    }
    if (name === 'bridge.js' || name === 'setup.js') {
      return serveFile(res, __dirname, name);
    }
    if (name === 'config' && req.method === 'POST') {
      // Not a CORS-safelisted type, so a cross-site page can't send it
      // without a preflight, which this server never grants.
      if (!/^application\/json/i.test(req.headers['content-type'] || '')) {
        return sendJson(res, 415, { error: 'Expected JSON' });
      }
      let body;
      try {
        body = JSON.parse((await readBody(req, MAX_CONFIG_BYTES)).toString());
      } catch (error) {
        return sendJson(res, 400, { error: 'invalid' });
      }
      const target = parseServer(body && body.server);
      if (!target) return sendJson(res, 400, { error: 'invalid' });
      const problem = await probe(target);
      if (problem) {
        return sendJson(res, 502, { error: 'unreachable', detail: problem });
      }
      upstream = target;
      return sendJson(res, 200, { server: target });
    }
    return sendJson(res, 404, { error: 'Not found' });
  }

  async function serveFile(res, directory, name, ifNoneMatch) {
    let file;
    try {
      file = path.resolve(directory, decodeURIComponent(name));
    } catch (error) {
      return sendJson(res, 400, { error: 'Bad path' });
    }
    if (!file.startsWith(directory + path.sep)) {
      return sendJson(res, 404, { error: 'Not found' });
    }
    let stat;
    try {
      stat = await fs.promises.stat(file);
    } catch (error) {
      stat = null;
    }
    if (!stat || !stat.isFile()) {
      return sendJson(res, 404, { error: 'Not found' });
    }

    const extension = path.extname(file);
    const type = CONTENT_TYPES[extension] || 'application/octet-stream';
    if (extension === '.html') {
      let html = await fs.promises.readFile(file, 'utf8');
      if (directory === root) {
        html = html.replace(
          '<head>',
          '<head>\n  <script src="' + LOCAL_PATH + 'bridge.js"></script>',
        );
      }
      return send(res, 200, type, html, {
        // Cross-origin isolation, as the editor sends it: Flutter's
        // renderer needs it to use threads.
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'credentialless',
      });
    }

    const etag = '"' + stat.size + '-' + Math.floor(stat.mtimeMs) + '"';
    const headers = {
      ETag: etag,
      // Flutter puts a content hash in the names of files that change.
      'Cache-Control': /\.[0-9a-f]{8,}\.[a-z0-9]+$/i.test(file)
        ? 'public, max-age=31536000, immutable'
        : 'no-cache',
    };
    if (ifNoneMatch === etag) {
      res.writeHead(304, headers);
      return res.end();
    }
    headers['Content-Type'] = type;
    headers['Content-Length'] = stat.size;
    res.writeHead(200, headers);
    const stream = fs.createReadStream(file);
    stream.on('error', () => res.destroy());
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  }

  async function proxy(req, res, origin) {
    const target = new URL(upstream);
    const from = upstream;
    const headers = Object.assign({}, req.headers);
    for (const name of HOP_BY_HOP) delete headers[name];
    headers.host = target.host;
    if (headers.origin) headers.origin = from;
    delete headers.referer;
    // Compression costs the TV more than it saves on a home network, and
    // bodies must be readable to rewrite.
    headers['accept-encoding'] = 'identity';

    // URLs the app got from a rewritten response must not be stored on the
    // editor as 127.0.0.1.
    let body = null;
    if (/^application\/json/i.test(headers['content-type'] || '')) {
      body = rewriteBuffer(
        await readBody(req, MAX_REWRITE_REQUEST_BYTES),
        origin,
        from,
      );
      headers['content-length'] = body.length;
    }

    const client = target.protocol === 'https:' ? https : http;
    const request = client.request({
      protocol: target.protocol,
      hostname: target.hostname.replace(/^\[|\]$/g, ''),
      port: target.port || undefined,
      method: req.method,
      path: req.url,
      headers,
      agent: agents[target.protocol],
    });

    // Only for connecting: a live stream or a slow guide may stay quiet
    // much longer.
    const connectTimer = setTimeout(() => {
      request.destroy(new Error('Timed out connecting to M3U Editor'));
    }, CONNECT_TIMEOUT_MS);
    request.on('socket', (socket) => {
      if (!socket.connecting) clearTimeout(connectTimer);
      else socket.once('connect', () => clearTimeout(connectTimer));
    });

    // Closing the player must also end the editor's stream.
    res.on('close', () => {
      clearTimeout(connectTimer);
      request.destroy();
    });

    request.on('error', (error) => {
      clearTimeout(connectTimer);
      if (res.headersSent) res.destroy();
      else if (!res.destroyed) sendJson(res, 502, { error: error.message });
    });

    request.on('response', (response) => {
      const responseHeaders = Object.assign({}, response.headers);
      for (const name of HOP_BY_HOP) delete responseHeaders[name];
      if (responseHeaders.location) {
        responseHeaders.location = rewriteBuffer(
          Buffer.from(responseHeaders.location, 'latin1'),
          from,
          origin,
        ).toString('latin1');
      }
      response.on('error', () => res.destroy());
      response.on('aborted', () => res.destroy());

      const type = String(responseHeaders['content-type'] || '');
      const encoded = responseHeaders['content-encoding'];
      // Pairing answers hold a link for the user's phone, which must keep
      // the editor's real address.
      const rewrite =
        /json|mpegurl/i.test(type) &&
        (!encoded || encoded === 'identity') &&
        !/\/device/i.test(req.url.split('?')[0]);
      if (!rewrite) {
        res.writeHead(response.statusCode, responseHeaders);
        response.pipe(res);
        return;
      }
      delete responseHeaders['content-length'];
      delete responseHeaders.etag;
      res.writeHead(response.statusCode, responseHeaders);
      response.pipe(new OriginRewriter(from, origin)).pipe(res);
    });

    if (body) request.end(body);
    else req.pipe(request);
  }

  server.on('close', () => {
    agents['http:'].destroy();
    agents['https:'].destroy();
  });

  return {
    server,
    touch() {
      lastUsed = Date.now();
    },
    idleFor() {
      return openRequests > 0 ? 0 : Date.now() - lastUsed;
    },
  };
}

module.exports = { createServer, parseServer, rewriteBuffer, OriginRewriter, PORT };
