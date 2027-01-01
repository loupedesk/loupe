// Hush add-on: LOUPE runs Hush (loupedesk/hush) headless, so one tray or menu bar icon covers both.
// Windows: LOUPE fetches the release exe and runs `Hush.exe --headless`. macOS: it fetches the release zip, unpacks it and
// runs `python3 hush.py --headless` (Hush 1.8.0 and later need nothing but the standard library there). Either way the
// download's .sig is checked against the release keys (Windows Hello, or the ed25519 recovery key) before it is kept, and
// Hush now ships inside LOUPE (hush/ in this repo, resources/hush in the install): when `bundled` points at an existing file,
// LOUPE runs that and skips the download, the signature check and the daily update, since the signed LOUPE installer covers it.
// Without it (a dev run, an old install) everything above applies. LOUPE talks to Hush over stdio: JSON status lines out, commands in. Hush holds a per-login lock (a named mutex on
// Windows, an flock on the Mac), so Discord is never muted twice. While LOUPE runs Hush it writes flag ({"pid"}), and the
// Hush app (1.7.0 on Windows, 1.8.0 on the Mac) steps aside within 5 s, so one icon covers both. Until it has, LOUPE
// checks the lock with held() (no process started) every 5 s.
const { spawn, execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { signed, HELLO, RECOVERY } = require('./update-signature');

const API = 'https://api.github.com/repos/loupedesk/hush/releases/latest';
const DAY = 24 * 3600e3, RETRY = 60e3, ASIDE = 5e3;
const MAC_MIN = '1.8.0'; // the first Hush whose headless copy runs on the Mac's own python3 and that steps aside on the Mac
const newer = (a, b) => { // 'x.y.z' strings: is a newer than b
  const x = a.split('.').map(Number), y = (b || '0').split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};

// get(url) -> Buffer; injectable for the self-check. mac: the signed source zip, else the signed exe.
async function latest(get, mac = false) {
  const rel = JSON.parse(await get(API));
  const v = String(rel.tag_name || '').replace(/^v/, ''), a = n => (rel.assets || []).find(x => x.name === n);
  const name = `hush-v${v}.${mac ? 'zip' : 'exe'}`, file = a(name), sig = a(`${name}.sig`);
  if (!v || !file || !sig) throw new Error(`Hush ${v || '?'} has no signed ${mac ? 'zip' : 'exe'}`);
  if (mac && newer(MAC_MIN, v)) throw new Error(`Hush ${v} is older than ${MAC_MIN}`);
  return { v, exe: file.browser_download_url, sig: sig.browser_download_url };
}

// download rel's file to `to` only if its signature checks out
async function fetchSigned(rel, to, get, key = [HELLO, RECOVERY]) {
  const data = await get(rel.exe), sig = String(await get(rel.sig));
  const sha = crypto.createHash('sha256').update(data).digest('hex');
  if (!signed('Hush', rel.v, sha, sig, key)) throw new Error(`Hush ${rel.v} is not signed`);
  fs.writeFileSync(to, data);
}

const httpGet = async url => {
  const r = await fetch(url, { headers: { 'User-Agent': 'LOUPE' }, signal: AbortSignal.timeout(120e3) });
  if (!r.ok) throw new Error(`download failed (${r.status})`);
  return Buffer.from(await r.arrayBuffer());
};

const run = (cmd, args) => new Promise((res, rej) => execFile(cmd, args, { timeout: 60e3 }, (e, out) => (e ? rej(e) : res(String(out)))));

// Mac: a python3 (3.9 or later) that runs without asking for anything. /usr/bin/python3 is a stub that pops up an install
// dialog until the Xcode command line tools are in, so it counts only once xcode-select has a folder.
async function findPython(exists = fs.existsSync, sh = run) {
  for (const p of ['/opt/homebrew/bin/python3', '/usr/local/bin/python3', '/usr/bin/python3']) {
    if (!exists(p)) continue;
    if (p === '/usr/bin/python3') try { await sh('/usr/bin/xcode-select', ['-p']); } catch { continue; }
    try { if ((await sh(p, ['-I', '-c', 'import sys; print(sys.version_info >= (3, 9))'])).trim() === 'True') return p; } catch {}
  }
  return null;
}

// rename, or copy then delete when the two paths sit on different volumes as Windows sees them (EXDEV): a LOUPE
// started from a Claude app shell has its AppData writes redirected, so even a rename inside one folder can fail (#81)
function move(from, to) {
  try { fs.renameSync(from, to); } catch (e) {
    if (e.code !== 'EXDEV') throw e;
    fs.copyFileSync(from, to); fs.rmSync(from, { force: true });
  }
}

// Mac: unpack the signed zip (root folder hush/) into dir/app, swapping out the old copy only once the new one is whole
async function unpack(zip, dir, sh = run) {
  const tmp = path.join(dir, 'app.new'), app = path.join(dir, 'app'), old = path.join(dir, 'app.old');
  fs.rmSync(tmp, { recursive: true, force: true });
  await sh('/usr/bin/ditto', ['-x', '-k', zip, tmp]);
  const root = path.join(tmp, 'hush');
  if (!fs.existsSync(path.join(root, 'hush.py'))) throw new Error('the Hush zip has no hush.py');
  fs.rmSync(old, { recursive: true, force: true });
  if (fs.existsSync(app)) fs.renameSync(app, old);
  fs.renameSync(root, app);
  fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(old, { recursive: true, force: true });
}

// the version of the bundled copy: VERSION out of hush.py (Mac), or the VERSION.txt the release script wrote beside Hush.exe; '' if unknown
function bundledVersion(file) {
  try {
    const py = file.endsWith('.py'), t = fs.readFileSync(py ? file : path.join(path.dirname(file), 'VERSION.txt'), 'utf8');
    return (py ? (t.match(/^VERSION = "([^"]+)"/m) || [])[1] : t.trim()) || '';
  } catch { return ''; }
}

function create({ dir, onChange, log = () => {}, get = httpGet, flag = null, held = () => false, mac = false, python = findPython,
  sh = run, bundled = null, bundledVersion: bver = '' }) {
  const packed = !!bundled && fs.existsSync(bundled); // the copy inside LOUPE wins over any download
  const exe = packed ? bundled : path.join(dir, mac ? path.join('app', 'hush.py') : 'Hush.exe'), verFile = path.join(dir, 'version.txt');
  const dl = path.join(dir, mac ? 'hush.zip.new' : 'Hush.exe.new');
  const have = () => { if (packed) return bver; try { return fs.existsSync(exe) && fs.readFileSync(verFile, 'utf8').trim(); } catch { return ''; } };
  // phase: off | installing | running | standalone | failed. The rest comes from Hush's own status line.
  let st = { phase: 'off', version: have() }, child = null, want = false, retry = null, daily = null, busy = false;
  let py = null, finding = false; // Mac: the python3 that runs Hush, looked up once
  const set = p => { st = { ...st, ...p }; if (p.phase === 'failed' && p.note) st.lastError = p.note; onChange(st); }; // lastError: what the add-on fix prompt quotes

  async function start() {
    if (child || finding || !want || !fs.existsSync(exe)) return;
    if (held()) { set({ phase: 'standalone' }); clearTimeout(retry); retry = setTimeout(start, ASIDE); return; } // the Hush app is handing over
    if (mac && !py) {
      finding = true;
      try { py = await python(); } finally { finding = false; }
      if (child || !want) return;
      if (!py) return set({ phase: 'failed', note: 'Hush needs Python 3: install the Xcode command line tools' });
    }
    // Mac, -I: Hush's own folder and the standard library only, never PYTHONPATH or user site-packages
    const c = child = mac ? spawn(py, ['-I', exe, '--headless'], { stdio: ['pipe', 'pipe', 'ignore'], cwd: path.dirname(exe) })
      : spawn(exe, ['--headless'], { stdio: ['pipe', 'pipe', 'ignore'], cwd: path.dirname(exe), windowsHide: true });
    let buf = '';
    c.stdout.on('data', d => {
      buf += d;
      for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) {
        try {
          const m = JSON.parse(buf.slice(0, i));
          if (m.status !== 'standalone') set({ phase: 'running', ...m, note: st.note, lastError: '' }); // it runs again: an old error is no longer true
        } catch {}
      }
    });
    c.on('error', e => { log(`hush: ${e.message}`); if (child === c) child = null; });
    c.on('exit', code => {
      if (child === c) child = null;
      st.holding = false; // a dead Hush holds nothing; Hush restores what it can at its next start
      if (!want || c.stopped) return; // LOUPE asked it to stop (update, quit, off)
      // 3: the standalone Hush holds the lock. Anything else is a crash: start again, a minute later either way.
      set(code === 3 ? { phase: 'standalone' } : { phase: 'failed', note: 'Hush stopped, starting again' });
      clearTimeout(retry); retry = setTimeout(start, code === 3 ? ASIDE : RETRY);
    });
  }

  // ask Hush to quit, so it gives back any mute it holds; a hard kill only if it does not answer
  const stop = () => new Promise(res => {
    const c = child; child = null;
    if (!c || c.exitCode !== null) return res();
    c.stopped = true;
    const t = setTimeout(() => { c.kill(); res(); }, 8000); // Hush waits up to 5 s for Discord to take the unmute
    c.once('exit', () => { clearTimeout(t); res(); });
    try { c.stdin.end('quit\n'); } catch { c.kill(); }
  });

  // fetch a newer signed release; swap it in only while Hush is not holding a mute
  async function update(manual) {
    if (busy) return; busy = true;
    try {
      const rel = packed ? { v: have() } : await latest(get, mac); // bundled: LOUPE's own release is the update
      if (packed || !newer(rel.v, have())) { if (manual) { set({ note: `Hush ${have()} is up to date` }); setTimeout(() => st.note.endsWith('up to date') && set({ note: '' }), 10e3); } return; }
      if (have()) set({ note: `Downloading Hush ${rel.v}` });
      fs.mkdirSync(dir, { recursive: true });
      await fetchSigned(rel, dl, get);
      while (want && child && st.holding) await new Promise(r => setTimeout(r, 1000));
      await stop();
      if (mac) { await unpack(dl, dir, sh); fs.rmSync(dl, { force: true }); }
      else move(dl, exe); // replaces in place, so a locked file keeps the old exe
      fs.writeFileSync(verFile, rel.v);
      set({ version: rel.v, note: '' });
      log(`hush: updated to ${rel.v}`);
    } catch (e) {
      log(`hush: ${e.message}`); st.lastError = e.message;
      fs.rmSync(dl, { force: true });
      if (have()) set({ note: /not signed/.test(e.message) ? `${e.message}, kept ${have()}` : manual ? 'Hush update check failed' : st.note });
      else throw e;
    } finally { busy = false; start(); }
  }

  // the flag tells the Hush app to step aside; gone (or its pid dead), the Hush app runs as usual
  const own = on => { if (!flag) return; try { on ? (fs.mkdirSync(path.dirname(flag), { recursive: true }), fs.writeFileSync(flag, JSON.stringify({ pid: process.pid }))) : fs.rmSync(flag, { force: true }); } catch (e) { log(`hush flag: ${e.message}`); } };

  async function enable() {
    want = true; own(true);
    const had = have();
    if (!had && !packed) {
      set({ phase: 'installing', note: '' });
      try { await update(false); } catch (e) {
        want = false; own(false);
        const why = /not signed/.test(e.message) ? ': not signed' : /older than/.test(e.message) ? `: the Mac needs Hush ${MAC_MIN}` : '';
        return set({ phase: 'failed', note: `Hush could not be installed${why}` });
      }
      if (!want) return; // unticked while it downloaded
    }
    start();
    clearInterval(daily); daily = setInterval(() => update(false).catch(() => {}), DAY);
    if (had) update(false).catch(() => {});
  }

  async function disable() {
    want = false; own(false); clearTimeout(retry); clearInterval(daily);
    await stop();
    set({ phase: 'off', note: '', lastError: '' });
  }

  const send = cmd => { try { child && child.stdin.write(cmd + '\n'); } catch {} };
  // LOUPE is quitting: let the Hush app run again next time it starts, then stop ours
  const quit = () => { own(false); return stop(); };
  return { enable, disable, stop, quit, send, update, state: () => st };
}

// Mac: the Discord keys Hush reads, in the same file and mode its install.sh writes. Other keys in the file are kept.
function saveMacKeys(file, id, secret) {
  let k = {};
  try { k = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch {}
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.new';
  fs.writeFileSync(tmp, JSON.stringify({ ...k, DISCORD_CLIENT_ID: id, DISCORD_CLIENT_SECRET: secret }), { mode: 0o600 });
  fs.chmodSync(tmp, 0o600); // mode applies only to a new file
  fs.renameSync(tmp, file);
}

module.exports = { create, bundledVersion, latest, fetchSigned, newer, findPython, unpack, saveMacKeys, move, MAC_MIN };
