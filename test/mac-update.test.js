// Mac in-place updates (mac-update.js): a signed latest-mac.yml, a zip that matches it, a swap after quit
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { checkYml, prepare, appPath, install, zipName } = require('../mac-update');

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const key = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
const sign = (v, data) => crypto.sign(null, Buffer.from(`LOUPE ${v} ${crypto.createHash('sha256').update(data).digest('hex')}\n`), privateKey).toString('base64');
const yml = (v, arm, x64 = 'xx==') => Buffer.from(`version: ${v}\nfiles:\n  - url: LOUPE-${v}-mac.zip\n    sha512: ${x64}\n    size: 1\n  - url: LOUPE-${v}-arm64-mac.zip\n    sha512: ${arm}\n    size: 1\npath: LOUPE-${v}-mac.zip\n`);

test('zip names follow electron-builder', () => {
  assert.strictEqual(zipName('0.3.11', 'arm64'), 'LOUPE-0.3.11-arm64-mac.zip');
  assert.strictEqual(zipName('0.3.11', 'x64'), 'LOUPE-0.3.11-mac.zip');
});

test('latest-mac.yml counts only signed with a release key, for its own version', () => {
  const y = yml('0.3.11', 'ARM==');
  assert.strictEqual(checkYml('0.3.11', y, sign('0.3.11', y), 'arm64', key), 'ARM==');
  assert.strictEqual(checkYml('0.3.11', y, sign('0.3.11', y), 'x64', key), 'xx==');
  assert.throws(() => checkYml('0.3.11', y, sign('0.3.10', y), 'arm64', key), /signature/); // an old signature re-posted
  assert.throws(() => checkYml('0.3.11', Buffer.concat([y, Buffer.from(' ')]), sign('0.3.11', y), 'arm64', key), /signature/);
  assert.throws(() => checkYml('0.3.11', y, sign('0.3.11', y), 'arm64'), /signature/); // not the release key
  const other = yml('0.3.9', 'ARM==');
  assert.throws(() => checkYml('0.3.11', other, sign('0.3.11', other), 'arm64', key), /another version/);
});

test('prepare unpacks only a zip that matches the signed yml', { skip: process.platform !== 'darwin' }, async () => {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'loupe-up-')), src = path.join(t, 'src', 'LOUPE.app', 'Contents', 'MacOS');
  fs.mkdirSync(src, { recursive: true }); fs.writeFileSync(path.join(src, 'LOUPE'), '#!/bin/sh\n', { mode: 0o755 });
  execFileSync('/usr/bin/ditto', ['-c', '-k', '--keepParent', path.join(t, 'src', 'LOUPE.app'), path.join(t, 'z.zip')]);
  const zip = fs.readFileSync(path.join(t, 'z.zip')), y = yml('0.3.11', crypto.createHash('sha512').update(zip).digest('base64'));
  const files = { 'latest-mac.yml': y, 'latest-mac.yml.sig': Buffer.from(sign('0.3.11', y)), 'LOUPE-0.3.11-arm64-mac.zip': zip };
  const get = async u => { const f = files[u.split('/').pop()]; if (!f) throw new Error('download failed (404)'); return f; };
  const dir = path.join(t, 'update'), sh = async (c, a) => { if (c.endsWith('ditto')) execFileSync(c, a); }; // codesign skipped here
  const out = await prepare('0.3.11', { dir, get, arch: 'arm64', key, sh });
  assert.ok(fs.existsSync(path.join(out, 'Contents', 'MacOS', 'LOUPE')) && !fs.existsSync(path.join(dir, 'update.zip')));
  files['LOUPE-0.3.11-arm64-mac.zip'] = Buffer.concat([zip, Buffer.from('x')]);
  await assert.rejects(prepare('0.3.11', { dir, get, arch: 'arm64', key, sh }), /does not match/);
  delete files['latest-mac.yml.sig'];
  await assert.rejects(prepare('0.3.11', { dir, get, arch: 'arm64', key, sh }), /404/); // not signed yet: nothing downloads
});

test('appPath: only a copy that can be swapped in place', { skip: process.platform === 'win32' }, () => {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'loupe-up-'));
  assert.strictEqual(appPath(path.join(t, 'LOUPE.app/Contents/MacOS/LOUPE')), path.join(t, 'LOUPE.app'));
  assert.strictEqual(appPath('/private/var/folders/x/T/AppTranslocation/ABC/d/LOUPE.app/Contents/MacOS/LOUPE'), null);
  assert.strictEqual(appPath('/usr/local/bin/node'), null);
  if (process.getuid && process.getuid() !== 0) { fs.chmodSync(t, 0o555); assert.strictEqual(appPath(path.join(t, 'LOUPE.app/Contents/MacOS/LOUPE')), null); fs.chmodSync(t, 0o755); }
});

test('install swaps the new app in once LOUPE has quit, quotes included', { skip: process.platform !== 'darwin' }, async () => {
  const t = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'loupe-up-')), "it's here");
  const app = path.join(t, 'Apps', 'LOUPE.app'), staged = path.join(t, 'update', 'LOUPE.app');
  for (const [d, v] of [[app, 'old'], [staged, 'new']]) { fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'v'), v); }
  const fake = spawnSync('/bin/sh', ['-c', 'sleep 1 & echo $!'], { encoding: 'utf8' }).stdout.trim(); // stands in for LOUPE
  const realOpen = process.env.PATH; process.env.PATH = `${t}:${realOpen}`;
  fs.writeFileSync(path.join(t, 'open'), `#!/bin/sh\necho "$1" > '${t.replace(/'/g, `'\\''`)}/opened'\n`, { mode: 0o755 }); // no real launch
  install(staged, app, Number(fake));
  process.env.PATH = realOpen;
  assert.strictEqual(fs.readFileSync(path.join(app, 'v'), 'utf8'), 'old'); // waits for the pid
  for (let i = 0; i < 60 && !fs.existsSync(path.join(t, 'opened')); i++) await new Promise(r => setTimeout(r, 100));
  assert.strictEqual(fs.readFileSync(path.join(app, 'v'), 'utf8'), 'new');
  assert.ok(!fs.existsSync(`${app}.old`) && !fs.existsSync(staged));
  assert.strictEqual(fs.readFileSync(path.join(t, 'opened'), 'utf8').trim(), app);
});
