#!/usr/bin/env node
// Builds the web app and packages it with the webOS shell and service.
//
//   node webos/scripts/build.mjs [--revision N] [--skip-web]
//
// Needs Flutter (the version in .github/workflows/webos.yml), bash and
// Node 20+. LG's CLI is fetched through npx.
//
// The result is webos/dist/m3u-tv-v<upstream>-<revision>-webos.ipk, with its
// .sha256. --skip-web reuses the last web build.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ARES = '@webos-tools/cli@3.2.6';

const webos = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const client = path.resolve(webos, '../flutter_client');
const stage = path.join(webos, 'build');
const dist = path.join(webos, 'dist');

const args = process.argv.slice(2);
const revision = Number(args[args.indexOf('--revision') + 1] ?? 0) || 0;
if (args.includes('--revision') && !(revision >= 1 && revision <= 99)) {
  throw new Error('--revision takes a number from 1 to 99');
}

const windows = process.platform === 'win32';
function run(command, commandArgs, options = {}) {
  console.log('>', command, ...commandArgs);
  // Windows needs a shell to start the .bat/.cmd wrappers. The arguments
  // are all fixed strings and paths, quoted here.
  const quoted = windows
    ? commandArgs.map((a) => (/[\s&()^]/.test(a) ? `"${a}"` : a))
    : commandArgs;
  execFileSync(command, quoted, { stdio: 'inherit', shell: windows, ...options });
}

const pubspec = fs.readFileSync(path.join(client, 'pubspec.yaml'), 'utf8');
const [, upstream, buildNumber] = /^version: (\d+\.\d+\.\d+)\+(\d+)/m.exec(pubspec);
// webOS wants x.y.z and only updates to a higher one, so the port's revision
// goes into the last number: 1.5.0 revision 2 is 1.5.2, 1.5.1 revision 1 is
// 1.5.101.
const [major, minor, patch] = upstream.split('.').map(Number);
const packageVersion = `${major}.${minor}.${patch * 100 + revision}`;
const name = `m3u-tv-v${upstream}-${revision}-webos.ipk`;

if (!args.includes('--skip-web')) {
  run('bash', ['scripts/fetch-web-assets.sh'], { cwd: client });
  // The flags of upstream's scripts/package-web.sh.
  run(
    'flutter',
    [
      'build', 'web', '--release', '--wasm', '--no-web-resources-cdn',
      '--web-content-hash', '--no-source-maps', '--base-href', '/m3u-tv/',
      '--build-name', upstream, '--build-number', buildNumber,
    ],
    { cwd: client },
  );
}

fs.rmSync(stage, { recursive: true, force: true });
fs.cpSync(path.join(webos, 'app'), path.join(stage, 'app'), { recursive: true });
fs.cpSync(path.join(webos, 'service'), path.join(stage, 'service'), { recursive: true });
fs.cpSync(path.join(client, 'build/web'), path.join(stage, 'service/www'), {
  recursive: true,
  // Not loaded at runtime (see package-web.sh).
  filter: (file) => !/\.symbols$|\.last_build_id$|\.web_assets$/.test(file),
});
fs.copyFileSync(path.join(webos, '../LICENSE'), path.join(stage, 'app/LICENSE'));

for (const file of ['app/appinfo.json', 'service/package.json']) {
  const target = path.join(stage, file);
  const json = JSON.parse(fs.readFileSync(target, 'utf8'));
  json.version = packageVersion;
  fs.writeFileSync(target, `${JSON.stringify(json, null, 2)}\n`);
}

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });
run('npx', [
  '--yes', '-p', ARES, 'ares-package',
  path.join(stage, 'app'), path.join(stage, 'service'), '-o', dist,
]);

const [built] = fs.readdirSync(dist).filter((file) => file.endsWith('.ipk'));
if (!built) throw new Error('ares-package made no .ipk');
fs.renameSync(path.join(dist, built), path.join(dist, name));
const sha256 = createHash('sha256')
  .update(fs.readFileSync(path.join(dist, name)))
  .digest('hex');
fs.writeFileSync(path.join(dist, `${name}.sha256`), `${sha256}  ${name}\n`);
console.log(`\n${path.join(dist, name)} (package version ${packageVersion})`);
