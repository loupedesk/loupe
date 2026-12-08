// Mac updates in place. The Mac build is unsigned, so Squirrel.Mac (electron-updater's Mac path) refuses it; this
// takes its place. Trust is the same as Windows: the release's latest-mac.yml carries a .sig from a release key
// (update-signature.js, signed text "LOUPE <version> <sha256 of latest-mac.yml>"), and the zip must match the
// sha512 that signed file lists. No .sig yet (the Mac zips are built on GitHub after the release goes public):
// nothing downloads, and the next check (every 4 h) tries again.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { signed } = require('./update-signature');

const BASE = 'https://github.com/loupedesk/loupe/releases/download';
const zipName = (v, arch) => `LOUPE-${v}-${arch === 'arm64' ? 'arm64-' : ''}mac.zip`; // electron-builder's names
const httpGet = async url => {
  const r = await fetch(url, { headers: { 'User-Agent': 'LOUPE' }, signal: AbortSignal.timeout(600e3) });
  if (!r.ok) throw new Error(`download failed (${r.status})`);
  return Buffer.from(await r.arrayBuffer());
};
const run = (cmd, args) => new Promise((res, rej) => execFile(cmd, args, { timeout: 120e3 }, e => (e ? rej(e) : res())));

// the zip's sha512 from a latest-mac.yml whose signature checks out, else throws
function checkYml(v, yml, sig, arch, key) {
  const sha = crypto.createHash('sha256').update(yml).digest('hex');
  if (!signed('LOUPE', v, sha, sig, key)) throw new Error('latest-mac.yml signature does not match');
  const text = String(yml), name = zipName(v, arch);
  if (!new RegExp(`^version: ${v.replace(/\./g, '\\.')}$`, 'm').test(text)) throw new Error('latest-mac.yml is for another version');
  const m = text.match(new RegExp(`- url: ${name.replace(/\./g, '\\.')}\\s+sha512: (\\S+)`));
  if (!m) throw new Error(`latest-mac.yml has no ${name}`);
  return m[1];
}

// download, check and unpack LOUPE <v> into dir/LOUPE.app; returns that path
async function prepare(v, { dir, get = httpGet, arch = process.arch, key, sh = run }) {
  const yml = await get(`${BASE}/v${v}/latest-mac.yml`), sig = String(await get(`${BASE}/v${v}/latest-mac.yml.sig`));
  const want = checkYml(v, yml, sig, arch, key);
  const zip = await get(`${BASE}/v${v}/${zipName(v, arch)}`);
  if (crypto.createHash('sha512').update(zip).digest('base64') !== want) throw new Error('the zip does not match latest-mac.yml');
  const out = path.join(dir, 'LOUPE.app'), file = path.join(dir, 'update.zip');
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, zip);
  await sh('/usr/bin/ditto', ['-x', '-k', file, dir]);
  fs.rmSync(file, { force: true });
  if (!fs.existsSync(path.join(out, 'Contents', 'MacOS', 'LOUPE'))) throw new Error('the zip has no LOUPE.app');
  await sh('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', out]); // ad-hoc, as the install prompt does
  return out;
}

// the running LOUPE.app, if it can be swapped in place: not translocated (run from a quarantined download), and its
// folder writable
function appPath(exe = process.execPath) {
  const app = exe.replace(/\/Contents\/MacOS\/[^/]+$/, '');
  if (!app.endsWith('.app') || app.includes('/AppTranslocation/')) return null;
  try { fs.accessSync(path.dirname(app), fs.constants.W_OK); return app; } catch { return null; }
}

// after LOUPE quits: swap the new app in (the old one moves aside until the new one is in place) and open it
function install(staged, app, pid = process.pid) {
  const q = s => `'${s.replace(/'/g, `'\\''`)}'`, old = `${app}.old`;
  const script = `while kill -0 ${pid} 2>/dev/null; do sleep 0.2; done
rm -rf ${q(old)}; mv ${q(app)} ${q(old)} && { mv ${q(staged)} ${q(app)} || mv ${q(old)} ${q(app)}; }
rm -rf ${q(old)}; xattr -dr com.apple.quarantine ${q(app)} 2>/dev/null; open ${q(app)}`;
  spawn('/bin/sh', ['-c', script], { detached: true, stdio: 'ignore' }).unref();
}

module.exports = { checkYml, prepare, appPath, install, zipName };
