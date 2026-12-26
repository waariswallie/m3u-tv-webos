# Test status

Last updated 26 December 2026, for 1.5.0 revision 1.

**Nothing here has run on a TV yet.** "Simulated" means the packaged files ran
on a PC in Edge 159 at 1920x1080: the real launcher, service and app, with a
stand-in for the TV's system bus, LG key codes sent as key presses, and
upstream's [mock API](https://github.com/m3ue/api-tester) as the server.

| What | Automated | Simulated | On a TV |
| --- | --- | --- | --- |
| Package builds, and LG's `ares-package --info` reads it | yes | – | – |
| Installs through Dev Manager | – | – | **no** |
| Starts, including the service | – | yes | **no** |
| Server address: asked once, checked, remembered | partly | yes | **no** |
| Sign in with username and password; still signed in after a restart | – | yes | **no** |
| Pair with a code | link only | screen opens | **no** |
| Works with a real M3U Editor | – | **no** | **no** |
| Dutch titles in the channel list and guide (ë, ï, é, û, ç, ’, –) | bytes | yes | **no** |
| Live TV, HLS | – | yes, 720p | **no** |
| Live TV, MPEG-TS | – | yes, 720p | **no** |
| Closing the player ends the editor's stream | yes | yes | **no** |
| Movies and series, MKV, AC-3 audio | – | **no** | **no** |
| 25 fps and 50 fps | – | **no** | **no** |
| Arrows, OK, Back, exit dialog | – | yes | **no** |
| Play, Pause, Stop, Channel up | – | yes | **no** |
| Rewind, Fast-forward, Channel down | – | **no** | **no** |
| Magic Remote pointer | – | mouse clicks | **no** |
| Magic Remote wheel | – | **no** | **no** |
| Returning after the app was in the background | – | **no** | **no** |

## Assumptions to check on the TV

- A Developer Mode app may run a service that listens on `127.0.0.1`.
- The page at `127.0.0.1` can still reach the system bus, which it needs to
  restart the service after a long time in the background.
- The remote sends the key codes LG documents. Channel up/down aren't
  documented as available to apps.
- Video shows through behind the player controls.
- Memory use and scrolling speed are acceptable with a full-size playlist.

## Checklist for the TV

1. Install the package and start it. Note how long it takes to reach Home.
2. Enter the server, then pair or sign in. Close the app, start it again, and
   check that it goes straight to Home.
3. Open Live TV and the guide. Compare titles such as "Eén tegen 100" and
   "België" with M3U Editor.
4. Play a 25 fps and a 50 fps channel for five minutes each. Watch for stutter
   and for sound running out of sync.
5. Press Back in the player, in a menu and at the top level.
6. Try the pointer, the wheel, and Channel up/down.
7. Leave the app for ten minutes, come back and play a channel.

To see errors, connect the browser's developer tools:

```bash
npx -p @webos-tools/cli@3.2.6 ares-inspect -d <tv> -a io.github.waariswallie.m3utv -o
```
