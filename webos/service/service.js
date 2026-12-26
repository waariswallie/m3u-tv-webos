'use strict';
// webOS wrapper around server.js: starts it on request, and keeps the
// service alive only while the app uses it.

const path = require('path');
const Service = require('webos-service');
const { createServer, PORT } = require('./server');

// bridge.js pings every 20 seconds while the app is on screen.
const IDLE_MS = 3 * 60 * 1000;

const service = new Service('io.github.waariswallie.m3utv.server');
let app = null;
let starting = null;
let keepAlive = null;

function holdService() {
  if (keepAlive) return;
  service.activityManager.create('m3utv-server', (activity) => {
    keepAlive = activity;
  });
}

function releaseService() {
  if (!keepAlive) return;
  const activity = keepAlive;
  keepAlive = null;
  service.activityManager.complete(activity, () => {});
}

function start() {
  if (app) return Promise.resolve();
  if (starting) return starting;
  starting = new Promise((resolve, reject) => {
    const candidate = createServer({ root: path.join(__dirname, 'www') });
    candidate.server.once('error', reject);
    // Loopback only: nothing on the network can reach it.
    candidate.server.listen(PORT, '127.0.0.1', () => {
      app = candidate;
      resolve();
    });
  }).then(
    () => {
      starting = null;
    },
    (error) => {
      starting = null;
      throw error;
    },
  );
  return starting;
}

setInterval(() => {
  if (app && app.idleFor() > IDLE_MS) {
    app.server.close();
    app = null;
    releaseService();
  }
}, 30 * 1000).unref();

service.register('start', (message) => {
  holdService();
  start().then(
    () => {
      app.touch();
      message.respond({ returnValue: true, port: PORT });
    },
    (error) => {
      releaseService();
      message.respond({ returnValue: false, errorText: error.message });
    },
  );
});
