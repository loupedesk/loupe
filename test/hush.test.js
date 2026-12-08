// Hush add-on: release lookup, signature gate, version order (hush.js)
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { latest, fetchSigned, newer } = require('../hush');

const rel = { tag_name: 'v1.6.0', assets: ['hush-v1.6.0.exe', 'hush-v1.6.0.exe.sig', 'hush-v1.6.0.zip'].map(name => ({ name, browser_download_url: 'u/' + name })) };

test('latest picks the signed exe, refuses a release without one', async () => {
  assert.deepStrictEqual(await latest(async () => JSON.stringify(rel)), { v: '1.6.0', exe: 'u/hush-v1.6.0.exe', sig: 'u/hush-v1.6.0.exe.sig' });
  await assert.rejects(latest(async () => JSON.stringify({ ...rel, assets: rel.assets.slice(0, 1) })), /no signed exe/);
});

test('fetchSigned writes only an exe signed for its version', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const key = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
  const exe = Buffer.from('MZ fake hush'), sha = crypto.createHash('sha256').update(exe).digest('hex');
  const sign = v => crypto.sign(null, Buffer.from(`Hush ${v} ${sha}\n`), privateKey).toString('base64');
  const to = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hush-')), 'Hush.exe.new');
  const r = { v: '1.6.0', exe: 'e', sig: 's' };
  await fetchSigned(r, to, async u => (u === 'e' ? exe : sign('1.6.0')), key);
  assert.deepStrictEqual(fs.readFileSync(to), exe);
  fs.rmSync(to);
  await assert.rejects(fetchSigned(r, to, async u => (u === 'e' ? exe : sign('1.5.0')), key), /not signed/); // old sig re-posted
  await assert.rejects(fetchSigned(r, to, async u => (u === 'e' ? exe : sign('1.6.0'))), /not signed/); // not the release key
  assert.ok(!fs.existsSync(to));
});

test('newer compares versions as numbers', () => {
  assert.ok(newer('1.10.0', '1.9.9') && newer('1.6.0', '') && !newer('1.6.0', '1.6.0') && !newer('1.5.9', '1.6.0'));
});

test('LOUPE marks Hush as taken in, and waits on the Hush app without starting a copy', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hush-')), flag = path.join(dir, 'state', 'loupe.json');
  fs.writeFileSync(path.join(dir, 'Hush.exe'), 'not run'); fs.writeFileSync(path.join(dir, 'version.txt'), '1.7.0');
  const seen = [];
  const h = require('../hush').create({ dir, flag, held: () => true, onChange: s => seen.push(s.phase),
    get: async () => { throw new Error('offline'); } });
  await h.enable();
  assert.strictEqual(JSON.parse(fs.readFileSync(flag, 'utf8')).pid, process.pid);
  assert.strictEqual(h.state().phase, 'standalone'); // the lock is held: no process started
  await h.disable();
  assert.ok(!fs.existsSync(flag) && h.state().phase === 'off');
  await h.enable(); await h.quit();
  assert.ok(!fs.existsSync(flag)); // quitting LOUPE lets the Hush app run again
  await h.disable();
});

// macOS: the signed source zip, unpacked and run on the Mac's own python3
const { findPython, unpack, saveMacKeys, MAC_MIN } = require('../hush');
const { execFileSync } = require('child_process');
const macRel = v => ({ tag_name: `v${v}`, assets: [`hush-v${v}.exe`, `hush-v${v}.exe.sig`, `hush-v${v}.zip`, `hush-v${v}.zip.sig`].map(name => ({ name, browser_download_url: 'u/' + name })) });

test('Mac: latest picks the signed zip, and nothing older than the first Hush that runs inside LOUPE there', async () => {
  assert.deepStrictEqual(await latest(async () => JSON.stringify(macRel('1.8.0')), true), { v: '1.8.0', exe: 'u/hush-v1.8.0.zip', sig: 'u/hush-v1.8.0.zip.sig' });
  assert.strictEqual(MAC_MIN, '1.8.0');
  await assert.rejects(latest(async () => JSON.stringify(macRel('1.7.0')), true), /older than 1\.8\.0/);
  const r = macRel('1.8.0'); r.assets = r.assets.filter(a => !a.name.endsWith('.zip.sig'));
  await assert.rejects(latest(async () => JSON.stringify(r), true), /no signed zip/);
  assert.strictEqual((await latest(async () => JSON.stringify(macRel('1.7.0')))).exe, 'u/hush-v1.7.0.exe'); // Windows unchanged
});

test('Mac: python3 only when it runs without an install prompt', async () => {
  const ok = async (p, a) => (a[0] === '-p' ? '/Library/Developer/CommandLineTools\n' : 'True\n');
  assert.strictEqual(await findPython(p => p === '/usr/bin/python3', ok), '/usr/bin/python3');
  const noTools = async (p, a) => { if (a[0] === '-p') throw new Error('no developer tools'); return 'True\n'; };
  assert.strictEqual(await findPython(p => p === '/usr/bin/python3', noTools), null); // the stub would pop up the installer
  assert.strictEqual(await findPython(() => true, async () => 'False\n'), null); // too old
  assert.strictEqual(await findPython(p => p !== '/opt/homebrew/bin/python3', ok), '/usr/local/bin/python3');
});

test('Mac: unpack swaps in the zip\'s hush/ folder whole, and keeps the old copy on a bad zip', { skip: process.platform !== 'darwin' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hush-')), src = path.join(dir, 'src', 'hush');
  fs.mkdirSync(path.join(src, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(src, 'hush.py'), 'new'); fs.writeFileSync(path.join(src, 'assets', 'icon.svg'), 'svg');
  const zip = path.join(dir, 'h.zip');
  execFileSync('/usr/bin/ditto', ['-c', '-k', '--keepParent', src, zip]);
  fs.mkdirSync(path.join(dir, 'app')); fs.writeFileSync(path.join(dir, 'app', 'hush.py'), 'old'); fs.writeFileSync(path.join(dir, 'app', 'gone.txt'), 'x');
  await unpack(zip, dir);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'app', 'hush.py'), 'utf8'), 'new');
  assert.ok(fs.existsSync(path.join(dir, 'app', 'assets', 'icon.svg')) && !fs.existsSync(path.join(dir, 'app', 'gone.txt')));
  assert.ok(!fs.existsSync(path.join(dir, 'app.new')) && !fs.existsSync(path.join(dir, 'app.old')));
  const bad = path.join(dir, 'bad.zip'); fs.mkdirSync(path.join(dir, 'b', 'other'), { recursive: true }); fs.writeFileSync(path.join(dir, 'b', 'other', 'x'), 'x');
  execFileSync('/usr/bin/ditto', ['-c', '-k', '--keepParent', path.join(dir, 'b', 'other'), bad]);
  await assert.rejects(unpack(bad, dir), /no hush\.py/);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'app', 'hush.py'), 'utf8'), 'new');
});

test('Mac: the Discord keys go to keys.json, readable only by you, other keys kept', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hush-')), 'Hush', 'keys.json');
  saveMacKeys(file, '123456789012345678', 'secret-one-abcdefgh');
  fs.chmodSync(file, 0o644); fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), OTHER: 'x' }));
  saveMacKeys(file, '223456789012345678', 'secret-two-abcdefgh');
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { DISCORD_CLIENT_ID: '223456789012345678', DISCORD_CLIENT_SECRET: 'secret-two-abcdefgh', OTHER: 'x' });
  if (process.platform !== 'win32') assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600);
});

test('Mac: LOUPE runs hush.py --headless on python3 -I, talks to it, and says so when there is no python3', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hush-'));
  fs.mkdirSync(path.join(dir, 'app')); fs.writeFileSync(path.join(dir, 'version.txt'), '1.8.0');
  // a stand-in hush.py: one status line, echoes each command, stops at quit
  fs.writeFileSync(path.join(dir, 'app', 'hush.py'), [
    'import json, sys',
    'print(json.dumps({"status": "connected to Discord", "holding": False, "argv": sys.argv[1:], "isolated": sys.flags.isolated}), flush=True)',
    'for l in sys.stdin:',
    '    if l.strip() == "quit": break',
    '    print(json.dumps({"status": "connected to Discord", "got": l.strip()}), flush=True)'].join('\n'));
  const seen = [];
  let h = require('../hush').create({ dir, mac: true, python: async () => null, get: async () => { throw new Error('offline'); }, onChange: s => seen.push(s) });
  await h.enable();
  await new Promise(r => setTimeout(r, 50));
  assert.strictEqual(h.state().phase, 'failed'); assert.match(h.state().note, /Python 3/);
  await h.disable();
  const py = ['/usr/bin/python3', '/opt/homebrew/bin/python3', 'python3'].find(p => { try { execFileSync(p, ['-c', '1']); return true; } catch { return false; } });
  if (!py) return; // no python3 on this machine: the stand-in cannot run
  h = require('../hush').create({ dir, mac: true, python: async () => py, get: async () => { throw new Error('offline'); }, onChange: () => {} });
  await h.enable();
  for (let i = 0; i < 100 && h.state().phase !== 'running'; i++) await new Promise(r => setTimeout(r, 50));
  assert.strictEqual(h.state().phase, 'running');
  assert.deepStrictEqual(h.state().argv, ['--headless']); assert.strictEqual(h.state().isolated, 1);
  h.send('pause');
  for (let i = 0; i < 100 && h.state().got !== 'pause'; i++) await new Promise(r => setTimeout(r, 50));
  assert.strictEqual(h.state().got, 'pause');
  await h.disable();
  assert.strictEqual(h.state().phase, 'off');
});
