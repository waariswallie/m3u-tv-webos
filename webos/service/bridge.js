// Runs before the Flutter app: names the remote's keys the way browsers do,
// gives the app a way out, and keeps the local service running.
(function () {
  'use strict';

  // LG keyCode -> the standard key name Flutter knows.
  var KEYS = {
    461: 'GoBack',
    415: 'MediaPlay',
    19: 'MediaPause',
    413: 'MediaStop',
    417: 'MediaFastForward',
    412: 'MediaRewind',
    33: 'ChannelUp',
    34: 'ChannelDown'
  };

  function translate(event) {
    if (!event.isTrusted) return;
    var name = KEYS[event.keyCode];
    if (!name) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    var target = event.target || document;
    target.dispatchEvent(
      new KeyboardEvent(event.type, {
        key: name,
        code: name,
        repeat: event.repeat,
        bubbles: true,
        cancelable: true,
        composed: true
      })
    );
  }
  window.addEventListener('keydown', translate, true);
  window.addEventListener('keyup', translate, true);

  // Read by lib/shared/webos_platform_web.dart.
  window.m3uTvWebOs = {
    // The system's own "exit this app?" dialog (webOS TV 6 and later).
    platformBack: function () {
      var system = window.webOSSystem || window.PalmSystem;
      if (system && system.platformBack) system.platformBack();
      else window.close();
    }
  };

  function ping() {
    return fetch('/__webos/ping', { cache: 'no-store' }).then(function (r) {
      return r.json();
    });
  }

  function configure() {
    var server = localStorage.getItem('m3u_tv_webos/server');
    if (!server) return;
    fetch('/__webos/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ server: server })
    }).catch(function () {});
  }

  // The service stops when the app has been in the background for a while.
  function restart() {
    var Bridge = window.WebOSServiceBridge || window.PalmServiceBridge;
    if (!Bridge) return;
    var bridge = new Bridge();
    bridge.onservicecallback = configure;
    bridge.call('luna://io.github.waariswallie.m3utv.server/start', '{}');
  }

  function keepAlive() {
    if (document.visibilityState !== 'visible') return;
    ping().then(function (state) {
      if (!state.server) configure();
    }, restart);
  }
  setInterval(keepAlive, 20000);
  document.addEventListener('visibilitychange', keepAlive);
})();
