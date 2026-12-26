// Asks for the M3U Editor address once, then opens the app on every start.
// The username and password are entered in the app itself.
(function () {
  'use strict';
  var KEY = 'm3u_tv_webos/server';
  // Long enough to reach the button with the remote.
  var CHANGE_WINDOW_MS = 1500;

  var EN = {
    intro: 'Enter the address of your M3U Editor server.',
    connect: 'Connect',
    change: 'Change server',
    connecting: 'Connecting to ',
    invalid: 'That is not a valid server address.',
    unreachable: 'The server could not be reached.'
  };
  var NL = {
    intro: 'Vul het adres van je M3U Editor-server in.',
    connect: 'Verbinden',
    change: 'Andere server',
    connecting: 'Verbinden met ',
    invalid: 'Dit is geen geldig serveradres.',
    unreachable: 'De server is niet bereikbaar.'
  };
  var text = /^nl/i.test(navigator.language || '') ? NL : EN;

  function el(id) {
    return document.getElementById(id);
  }
  el('intro').textContent = text.intro;
  el('connect').textContent = text.connect;
  el('change').textContent = text.change;

  var attempt = 0;
  var busy = false;

  function showForm(error) {
    attempt += 1;
    busy = false;
    el('connecting').hidden = true;
    el('form').hidden = false;
    el('server').value = el('server').value || localStorage.getItem(KEY) || '';
    el('error').textContent = error || '';
    el(error ? 'connect' : 'server').focus();
  }

  function configure(server) {
    return fetch('/__webos/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ server: server })
    }).then(function (response) {
      return response.json().then(function (body) {
        if (!response.ok) throw new Error(body.error);
        return body.server;
      });
    });
  }

  function connect(server, minimumMs) {
    if (busy) return;
    busy = true;
    var current = ++attempt;
    el('form').hidden = true;
    el('connecting').hidden = false;
    el('connecting-text').textContent = text.connecting + server + '…';
    el('change').focus();
    var wait = new Promise(function (resolve) {
      setTimeout(resolve, minimumMs);
    });
    Promise.all([configure(server), wait]).then(
      function (results) {
        if (current !== attempt) return;
        localStorage.setItem(KEY, results[0]);
        window.location.replace('/m3u-tv/');
      },
      function (error) {
        if (current !== attempt) return;
        showForm(error.message === 'invalid' ? text.invalid : text.unreachable);
      }
    );
  }

  el('change').addEventListener('click', function () {
    showForm();
  });
  el('form').addEventListener('submit', function (event) {
    event.preventDefault();
    connect(el('server').value, 0);
  });

  document.addEventListener('keydown', function (event) {
    if (event.keyCode === 461) {
      var system = window.webOSSystem || window.PalmSystem;
      if (system && system.platformBack) system.platformBack();
      else window.close();
    } else if (event.keyCode === 40 && document.activeElement === el('server')) {
      event.preventDefault();
      el('connect').focus();
    } else if (event.keyCode === 38 && document.activeElement === el('connect')) {
      event.preventDefault();
      el('server').focus();
    }
  });

  var saved = localStorage.getItem(KEY);
  if (saved) connect(saved, CHANGE_WINDOW_MS);
  else showForm();
})();
