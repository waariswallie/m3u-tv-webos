# Technical assessment: M3U TV on LG webOS

Written 26 December 2026 against upstream v1.5.0.

## Conclusion

Package upstream's web build in an IPK, and serve it on the TV itself from a
small webOS JS service that also proxies M3U Editor. That reuses the whole
app: the port changes a few lines of shared Dart code, and
everything else lives in `webos/`.

## State of upstream

- M3U TV is a Flutter app. It has had a web build since v1.3
  ([#341](https://github.com/m3ue/m3u-tv/pull/341)), which M3U Editor serves at
  `/m3u-tv/`.
- webOS isn't supported or planned: the maintainer declined it in
  [#307](https://github.com/m3ue/m3u-tv/issues/307). No branch or public fork
  we checked contains webOS work.
- On the web, video plays in a `<video>` element through
  [M3U Web](https://github.com/m3ue/m3u-web): hls.js for HLS, mpegts.js for
  MPEG-TS, Mediabunny for MKV, and the browser's own player for the rest.
- Multiview, the guide's preview player and online subtitle search are off in
  upstream's web build, so they are off here too.
- `LICENSE` is GPL-3.0 with an additional permission. The README still says
  CC BY-NC-SA 4.0. This port keeps the `LICENSE` file and follows it.

## What the TV offers

| webOS TV | Chromium | Node.js for services |
| --- | --- | --- |
| 24 | 108 | 16.19 |
| 25 | 120 | 16.20 |
| 26 | 132 | 20.12 |

Sources: LG's [web engine](https://webostv.developer.lge.com/develop/specifications/web-api-and-web-engine)
and [JS service](https://webostv.developer.lge.com/develop/guides/js-service-basics)
pages. Flutter's Wasm build needs WasmGC, which arrived in Chromium 119; older
versions fall back to the JavaScript build in the same package.

## Options compared

| Option | Verdict |
| --- | --- |
| Packaged app running from `file://` | Doesn't work. ES modules don't load from `file://` ([LG's answer](https://forum.webostv.developer.lge.com/t/28351)), and both Flutter's renderer and M3U Web are modules. The editor's API also sent no CORS headers when we checked. |
| Hosted app opening the editor's `/m3u-tv/` | Works in principle and is the smallest option. It needs the web app installed on the editor, and that copy lacks TV mode, the remote's Back key and the exit dialog. |
| **Packaged app with a local service** | **Chosen.** A real HTTP origin, no CORS, nothing to install on the editor, and the IPK holds the exact version that was tested. |
| Native app with [LG's Flutter SDK](https://webostv.developer.lge.com/develop/guides/flutter-for-webos) | Too large for a port. It needs a new video backend and webOS versions of the app's native plugins, runs only on webOS 26 and later, and builds only on Ubuntu. Worth another look if the web renderer proves too slow. |

## How it works

1. `webos/app` is what the TV launches. It starts the service and opens
   `http://127.0.0.1:38417/`.
2. `webos/service/setup.html` asks once for the editor's address and keeps it
   in localStorage.
3. `webos/service/server.js` serves the web build at `/m3u-tv/` and forwards
   every other path to the editor. The app then behaves as if the editor
   hosted it, which upstream already supports.
4. `webos/service/bridge.js` gives the remote's keys their standard names and
   opens the TV's exit dialog.

The service listens on loopback only, refuses other hosts and origins, and
stops three minutes after the app was last used.

## Known risks

- **Speed and memory.** A developer reports sluggish Flutter web apps on
  recent LG TVs ([thread](https://forum.webostv.developer.lge.com/t/28019)).
  Only a test on the TV can settle this.
- **webOS 27** makes `requiredACG` mandatory in `appinfo.json`. It is left out
  for now, because declaring it turns on permission checks in webOS 26 that
  haven't been tested with this app's own service.
- **Codecs.** The TV's browser decides what plays. If a channel doesn't,
  choose an In-App Player Transcoding profile in M3U Editor.
