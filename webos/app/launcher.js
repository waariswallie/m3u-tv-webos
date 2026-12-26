// Starts the bundled JS service and moves to the page it serves. The app
// can't run from file://: ES modules and Wasm need an HTTP origin.
(function () {
  'use strict';
  var SERVICE = 'luna://io.github.waariswallie.m3utv.server/start';
  var status = document.getElementById('status');
  var Bridge = window.WebOSServiceBridge || window.PalmServiceBridge;
  var attempts = 0;
  var done = false;

  function fail(message) {
    if (done) return;
    attempts += 1;
    // The first call after an install or a TV start can beat the service
    // registration.
    if (attempts < 5) {
      setTimeout(start, 1000);
      return;
    }
    status.textContent = 'The local M3U TV service did not start: ' + message;
  }

  function start() {
    if (!Bridge) {
      status.textContent = 'This app only runs on LG webOS TV.';
      return;
    }
    var settled = false;
    var timer = setTimeout(function () {
      settled = true;
      fail('no reply');
    }, 8000);
    var bridge = new Bridge();
    bridge.onservicecallback = function (text) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      var reply;
      try {
        reply = JSON.parse(text);
      } catch (e) {
        return fail('unreadable reply');
      }
      if (!reply.returnValue || !reply.port) {
        return fail(reply.errorText || 'unknown error');
      }
      done = true;
      window.location.replace('http://127.0.0.1:' + reply.port + '/');
    };
    bridge.call(SERVICE, '{}');
  }

  document.addEventListener('keydown', function (event) {
    if (event.keyCode === 461) window.close();
  });
  start();
})();
