// Hush setup (hushsetup.js): clipboard classify, the two prompts, the terminal launch, the clipboard watcher
const test = require('node:test');
const assert = require('node:assert');
const { classify, prompts, launchArgs, findClaude, desktopUrl, watcher } = require('../hushsetup');

const ID = '1234567890123456789', SECRET = 'AbC_dEf-GhI0123456789jklMNOpqrst';

test('classify: an id, a secret, or nothing', () => {
  assert.deepStrictEqual(classify(` ${ID}\n`), { id: ID });
  assert.deepStrictEqual(classify(SECRET), { secret: SECRET });
  for (const t of ['', null, '12345', '1'.repeat(23), '1'.repeat(30), 'short', 'has space in it 123456', 'x'.repeat(65), 'a'.repeat(15)]) assert.strictEqual(classify(t), null, String(t));
  assert.deepStrictEqual(classify('1'.repeat(15)), { id: '1'.repeat(15) });
});

test('prompts.setup is the agreed text, with no dashes as asides', () => {
  const t = prompts.setup();
  assert.ok(t.startsWith('LOUPE needs Discord keys so its Hush add-on can mute Discord while I dictate.'));
  assert.ok(t.includes('3. Open OAuth2. Under Redirects, add http://localhost and click Save Changes.'));
  assert.ok(t.endsWith("Don't change anything else in my Discord account."));
  assert.ok(!t.includes('\u2014'));
});

test('prompts.fix fills every field', () => {
  const t = prompts.fix({ addon: 'dictation', error: 'whisper-server: spawn ENOENT', version: '0.3.11', os: 'Windows 10.0.26300', dir: 'C:/u/LOUPE', log: 'line1\nline2' });
  assert.ok(t.startsWith("LOUPE's Dictation add-on failed on this Windows 10.0.26300."));
  assert.ok(t.includes('Error: whisper-server: spawn ENOENT'));
  assert.ok(t.includes('LOUPE 0.3.11. Settings folder: C:/u/LOUPE. Log: C:/u/LOUPE/loupe.log (last 40 lines below).'));
  assert.ok(t.includes('press Retry on the Dictation tile'));
  assert.ok(t.endsWith('--- loupe.log, last 40 lines ---\nline1\nline2'));
  assert.ok(!/\{[A-Za-z]+\}|undefined/.test(t));
});

const dec = b64 => Buffer.from(b64, 'base64').toString('utf16le');

test('launchArgs Windows with wt: a new Windows Terminal window, prompt only through the file', () => {
  const r = launchArgs({ platform: 'win32', claudePath: "C:\\Users\\J O'B\\claude.exe", promptFile: 'C:\\u\\p.txt', chrome: true, cwd: 'C:\\u', wt: 'wt.exe' });
  assert.strictEqual(r.cmd, 'wt.exe');
  assert.deepStrictEqual(r.args.slice(0, 5), ['-d', 'C:\\u', 'powershell.exe', '-NoExit', '-EncodedCommand']);
  const ps = dec(r.args[5]);
  assert.match(ps, /Get-Content -Raw -LiteralPath 'C:\\u\\p\.txt'/);
  assert.match(ps, /& 'C:\\Users\\J O''B\\claude\.exe' --chrome \$p/);
  assert.ok(!r.args.join(' ').includes('Discord'));
});

test('launchArgs Windows without wt: cmd start, and no --chrome unless asked', () => {
  const r = launchArgs({ platform: 'win32', claudePath: 'claude.exe', promptFile: 'p.txt', chrome: false, wt: null });
  assert.deepStrictEqual(r.args.slice(0, 5), ['/c', 'start', '', 'powershell.exe', '-NoExit']);
  assert.strictEqual(r.cmd, 'cmd.exe');
  assert.ok(!/--chrome/.test(dec(r.args[6])));
});

test('launchArgs Mac: osascript tells Terminal, paths quoted, prompt read with cat', () => {
  const r = launchArgs({ platform: 'darwin', claudePath: '/opt/homebrew/bin/claude', promptFile: "/Users/j/Library/Application Support/LOUPE/it's.txt", chrome: true, cwd: '/Users/j/Library/Application Support/LOUPE' });
  assert.strictEqual(r.cmd, 'osascript');
  assert.strictEqual(r.args[0], '-e');
  assert.ok(r.args[1].startsWith('tell application "Terminal" to do script "'));
  assert.ok(r.args[1].includes(`'/opt/homebrew/bin/claude' --chrome \\"$(cat '/Users/j/Library/Application Support/LOUPE/it'\\\\''s.txt')\\"`), r.args[1]);
  assert.match(r.args[3], /activate/);
});

test('launchArgs never carries the prompt text', () => {
  const p = prompts.setup();
  for (const o of [{ platform: 'win32', wt: 'wt.exe' }, { platform: 'win32', wt: null }, { platform: 'darwin' }]) {
    const r = launchArgs({ ...o, claudePath: 'claude', promptFile: 'p.txt', chrome: true, cwd: 'd' });
    const all = [r.cmd, ...r.args, ...(o.platform === 'win32' ? [dec(r.args[r.args.length - 1])] : [])].join('\n');
    assert.ok(!all.includes('Discord keys') && !all.includes(p.slice(0, 20)));
  }
});

test('findClaude: .exe first on Windows, fallback folders, null when missing', () => {
  assert.strictEqual(findClaude({ platform: 'win32', run: () => 'C:\\n\\claude.cmd\r\nC:\\n\\claude.exe\r\n' }), 'C:\\n\\claude.exe');
  assert.strictEqual(findClaude({ platform: 'darwin', run: () => '/usr/local/bin/claude\n' }), '/usr/local/bin/claude');
  const boom = () => { throw new Error('none'); };
  assert.strictEqual(findClaude({ platform: 'win32', run: boom, exists: () => false, home: 'C:\\h' }), null);
  assert.ok(findClaude({ platform: 'win32', run: boom, exists: p => /claude\.exe$/.test(p), home: 'C:\\h' }).endsWith('claude.exe'));
});

test('watcher: ignores what was on the clipboard, takes id and secret in either order, saves once, clears the secret', async () => {
  let clip = SECRET; // old text at start: ignored
  const events = [], saved = [];
  let done = 0;
  const w = watcher({ read: () => clip, save: async (i, s) => (saved.push([i, s]), ''), emit: e => events.push(e), clear: () => { clip = ''; }, onSaved: () => done++ });
  w.start();
  await w.tick(); assert.deepStrictEqual(events, []);
  clip = 'not a key'; await w.tick();
  clip = SECRET + 'x'; await w.tick(); // a different secret-shaped text arrives first
  clip = ID; await w.tick();
  assert.deepStrictEqual(saved, [[ID, SECRET + 'x']]);
  assert.deepStrictEqual(events.map(e => e.step), ['secret', 'id', 'saved']);
  assert.strictEqual(done, 1); assert.ok(!w.active());
  assert.ok(!JSON.stringify(events).includes(SECRET));
});

test('watcher: a failed save reports and keeps watching', async () => {
  let clip = '', n = 0;
  const events = [];
  const w = watcher({ read: () => clip, save: async () => (++n === 1 ? 'Could not save the keys. Try again.' : ''), emit: e => events.push(e) });
  w.start();
  clip = ID; await w.tick(); clip = SECRET; await w.tick();
  assert.deepStrictEqual(events.map(e => e.step), ['id', 'secret', 'error']);
  assert.ok(w.active());
  clip = ID + '1'; await w.tick(); clip = SECRET + 'y'; await w.tick();
  assert.strictEqual(events.at(-1).step, 'saved');
  w.stop();
});

test('desktopUrl: a new Claude Desktop Code session with the prompt and folder, both encoded', () => {
  const u = desktopUrl({ text: 'Mute "Discord" & go?\nnext', folder: "C:\\Users\\J O'B\\AppData\\Roaming\\LOUPE" });
  assert.ok(u.startsWith('claude://code/new?q='));
  const q = new URL(u).searchParams;
  assert.equal(q.get('q'), 'Mute "Discord" & go?\nnext');
  assert.equal(q.get('folder'), "C:\\Users\\J O'B\\AppData\\Roaming\\LOUPE");
  assert.equal(desktopUrl({ text: 'x' }), 'claude://code/new?q=x');
});
