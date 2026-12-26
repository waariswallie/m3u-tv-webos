# M3U TV for LG webOS

An unofficial LG webOS package of [M3U TV](https://github.com/m3ue/m3u-tv) by
Shaun Parkison and contributors. It is the upstream web app with a small webOS
shell around it, and it needs an [M3U Editor](https://github.com/m3ue/m3u-editor)
server. No root is required.

- [Technical assessment](assessment.md): why it is built this way
- [Test status](testing.md): what has and hasn't been verified

## Install

1. Install the **Developer Mode** app on the TV, sign in with an LG developer
   account, and turn on Developer Mode and Key Server.
2. Add the TV in [webOS Dev Manager](https://github.com/webosbrew/dev-manager-desktop),
   using the passphrase that the Developer Mode app shows.
3. Download the `.ipk` from this repository's
   [Releases](https://github.com/waariswallie/m3u-tv-webos/releases). In
   Dev Manager, open **Apps**, choose **Install** and pick the file.
4. Start **M3U TV** and enter your M3U Editor address, for example
   `http://192.168.1.10:36400`.
5. Open Settings in the app and pair with a code, or sign in with the
   playlist's Xtream username and password. Your M3U Editor login won't work
   here.

LG's Developer Mode session expires. Renew it in the Developer Mode app or Dev
Manager before it does, or the TV removes the app.

To use another server, choose **Change server** on the screen that shows
briefly when the app starts.

## Remote

| Button | Does |
| --- | --- |
| Arrows, OK, pointer | Move and select |
| Back | Goes back; at the top level it opens the TV's exit dialog |
| Channel up/down | Changes channel, if the TV passes these keys to apps |
| Play, Pause, Stop, Rewind, Fast-forward | Control the player, on remotes that have them |

## If a channel doesn't play

Choose an In-App Player Transcoding profile in M3U Editor under **Settings >
Proxy**. The TV's browser can't decode every format.

## Build

You need Flutter 3.50.4, Node 20 or later, and bash (Git Bash on Windows).

```bash
(cd flutter_client && flutter pub get)
node --test webos/test/server.test.js
node webos/scripts/build.mjs --revision 1
```

The package lands in `webos/dist/`. To install it from the command line, after
adding the TV with `ares-setup-device`:

```bash
npx -p @webos-tools/cli@3.2.6 ares-install -d <tv> webos/dist/<file>.ipk
```

## Release

The branch `webos` holds this port. A tag `webos-v<upstream version>-<revision>`
builds the package and publishes it:

```bash
git tag webos-v1.5.0-2 && git push origin webos-v1.5.0-2
```

webOS wants a plain `x.y.z` version that only goes up, so the TV shows
1.5.0 revision 2 as `1.5.2`, and 1.5.1 revision 1 as `1.5.101`.

Releases are marked as pre-releases until the checklist in
[testing.md](testing.md) has been completed on a TV.

## Follow upstream

`master` mirrors upstream and gets no commits of its own.

```bash
git remote add upstream https://github.com/m3ue/m3u-tv.git   # once
git fetch upstream --no-tags
git push origin upstream/master:master
git switch webos
git merge v1.6.0   # after: git fetch upstream tag v1.6.0 --no-tags
```

Then check that the Flutter version in `.github/workflows/webos.yml` matches
upstream's `release.yml`, and that the workflow passes. Outside `webos/` and
`docs/webos/`, the port only touches:

- `lib/shared/webos_platform*.dart` (new): detects webOS
- `lib/app/device_type_resolver.dart`: uses the TV layout
- `lib/app/app_shell.dart`: Back at the top level opens the exit dialog
- `lib/app/app_locales.dart`: English instead of German for languages the app
  isn't translated to

## License

GPL-3.0 with upstream's additional permission; see [LICENSE](../../LICENSE).
Licenses of the bundled playback libraries are in the package under
`www/m3u-web/licenses/`.
