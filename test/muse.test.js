// Muse's status file -> session events: the mapping, the file watcher, and the island's states through sessions.js.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { toEvents, watchMuse } = require('../muse');
const { apply, view } = require('../sessions');

const T = '2026-12-20T18:50:38-08:00', T0 = Date.parse(T);
const L = (event, x = {}) => ({ t: T, session: 'e0c8', chat: 'Muse: Main', event, task: 'status writer', text: 'hello', ...x });
const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'loupe-muse-')), 'status.jsonl');
const line = (o, at = T0) => JSON.stringify({ ...o, t: new Date(at).toISOString() }) + '\n';

test('each event maps to the hook events sessions.apply reads', () => {
  const now = T0 + 5000;
  const s = toEvents(L('turn_start'), now);
  assert.deepStrictEqual(s.map(e => e.hook_event_name), ['UserPromptSubmit', 'PreToolUse']);
  assert.strictEqual(s[1].tool_name, 'Muse');
  assert.strictEqual(s[1].tool_input.description, 'status writer');
  assert.strictEqual(toEvents(L('turn_start', { task: '' }), now)[1].tool_input.description, 'hello'); // no task: the text
  assert.ok(s.every(e => e.session_id === 'muse:e0c8' && e.cwd === 'muse\\Muse: Main' && e.orb_ts === T0 && !('orb_req' in e)));
  assert.deepStrictEqual(toEvents(L('turn_end'), now).map(e => e.hook_event_name), ['Stop']);
  const q = toEvents(L('question', { text: 'which?' }), now)[0];
  assert.strictEqual(q.hook_event_name, 'PreToolUse');
  assert.strictEqual(q.tool_name, 'AskUserQuestion');
  assert.deepStrictEqual(q.tool_input.questions, [{ question: 'which?', header: 'Muse', options: [] }]);
  assert.ok(!('orb_req' in q));
  const p = toEvents(L('permission'), now)[0];
  assert.deepStrictEqual([p.hook_event_name, p.tool_name, p.tool_input.description], ['PermissionRequest', 'Muse', 'hello']);
  assert.deepStrictEqual(toEvents(L('answered'), now).map(e => e.hook_event_name), ['PostToolUse']);
});

test('bad lines map to nothing; text is cut and never becomes a path', () => {
  for (const bad of [null, 'x', 7, [], {}, L('nope'), L('turn_end', { session: '' }), L('turn_end', { session: 5 })]) assert.deepStrictEqual(toEvents(bad), []);
  const long = toEvents(L('turn_start', { text: 'x'.repeat(500), task: 'y'.repeat(500), chat: 'z'.repeat(500) }), T0);
  assert.strictEqual(long[1].tool_input.description.length, 200);
  assert.strictEqual(long[0].cwd.length, 'muse\\'.length + 200);
  assert.strictEqual(toEvents(L('turn_end', { chat: 'a\\..\\b/c' }), T0)[0].cwd, 'muse\\a-..-b-c'); // a chat name is one path part
  assert.strictEqual(toEvents(L('turn_end', { chat: 7 }), T0)[0].cwd, 'muse\\Muse');
  assert.strictEqual(toEvents(L('turn_end', { t: 'nonsense' }), T0)[0].orb_ts, T0); // no usable time: now
  assert.strictEqual(toEvents(L('turn_end', { t: '2999-01-01T00:00:00Z' }), T0)[0].orb_ts, T0); // never from the future
});

test('through sessions.apply: think, work, need, work, done', () => {
  const m = new Map(), now = Date.now();
  const run = o => toEvents({ ...o, t: new Date(now).toISOString() }, now).forEach(e => apply(m, e));
  const id = 'muse:e0c8', st = () => m.get(id).state;
  apply(m, toEvents(L('turn_start', { t: new Date(now).toISOString() }), now)[0]);
  assert.strictEqual(st(), 'think');
  run(L('turn_start')); // both events again: the second is the row line
  assert.strictEqual(st(), 'work');
  assert.strictEqual(m.get(id).name, 'Muse: Main');
  assert.strictEqual(m.get(id).line.row, 'status writer');
  run(L('question', { text: 'should the writer run everywhere?' }));
  assert.strictEqual(st(), 'need');
  assert.strictEqual(m.get(id).ask.kind, 'question');
  assert.strictEqual(m.get(id).ask.req, undefined); // mirrored: no Allow/Submit that answers nothing
  assert.strictEqual(m.get(id).ask.questions[0].question, 'should the writer run everywhere?');
  assert.strictEqual(view(m, now)[0].state, 'need');
  run(L('answered'));
  assert.strictEqual(st(), 'work'); assert.strictEqual(m.get(id).ask, null);
  run(L('permission', { text: 'post the reel?' }));
  assert.strictEqual(st(), 'need');
  assert.deepStrictEqual([m.get(id).ask.kind, m.get(id).ask.tool, m.get(id).ask.detail, m.get(id).ask.req], ['perm', 'Muse', 'post the reel?', undefined]);
  run(L('answered'));
  run(L('turn_end'));
  assert.strictEqual(st(), 'done'); assert.strictEqual(m.get(id).ask, null);
  assert.strictEqual(view(m, now + 6000).find(s => s.id === id).state, 'idle');
});

test('watcher: bad, blank and overlong lines are skipped', () => {
  const f = tmpFile(), t0 = Date.now(), evs = [];
  fs.writeFileSync(f, line(L('turn_start'), t0) + 'not json\n\n' + '{"x":"' + 'a'.repeat(5000) + '"}\n' + '[1]\n' + line(L('turn_end'), t0));
  watchMuse({ file: f, apply: e => evs.push(e.hook_event_name), now: () => t0, every: 1e9 })();
  assert.deepStrictEqual(evs, ['UserPromptSubmit', 'PreToolUse', 'Stop']);
});

test('watcher: polls append only what is new, and holds a partial last line', async () => {
  const f = tmpFile(), t0 = Date.now(), evs = [];
  fs.writeFileSync(f, line(L('turn_start'), t0 - 1000));
  const stop = watchMuse({ file: f, apply: e => evs.push(e.hook_event_name), now: () => t0, every: 20 });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  assert.deepStrictEqual(evs, ['UserPromptSubmit', 'PreToolUse']);
  const full = line(L('question'), t0);
  fs.appendFileSync(f, full.slice(0, 30)); await wait(80);
  assert.strictEqual(evs.length, 2); // half a line: nothing yet
  fs.appendFileSync(f, full.slice(30)); await wait(80);
  assert.deepStrictEqual(evs.slice(2), ['PreToolUse']); // once, not replayed
  fs.appendFileSync(f, 'x'.repeat(6000)); await wait(60); // an overlong line with no end yet
  fs.appendFileSync(f, 'tail\n' + line(L('turn_end'), t0)); await wait(80);
  assert.deepStrictEqual(evs.slice(3), ['Stop']); // the long line and its tail are dropped
  stop();
});

test('watcher: on start only recent lines replay; a shrunk file starts over; a missing file is quiet', async () => {
  const f = tmpFile(), t0 = Date.now(), evs = [];
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const stop = watchMuse({ file: f, apply: e => evs.push(e), now: () => t0, every: 20 }); // missing: no throw
  await wait(50);
  assert.strictEqual(evs.length, 0);
  stop();
  fs.writeFileSync(f, line(L('turn_start', { session: 'old' }), t0 - 11 * 60e3) + line(L('turn_start', { session: 'new' }), t0 - 60e3));
  const s2 = watchMuse({ file: f, apply: e => evs.push(e), now: () => t0, every: 20 });
  assert.deepStrictEqual([...new Set(evs.map(e => e.session_id))], ['muse:new']); // the 11-minute-old turn stays history
  fs.writeFileSync(f, line(L('turn_end', { session: 'after' }), t0)); // shorter than before
  await wait(80);
  assert.strictEqual(evs.at(-1).session_id, 'muse:after');
  assert.strictEqual(evs.at(-1).hook_event_name, 'Stop');
  s2();
  // a big file: only the last 64 KB is read, and its cut first line is skipped
  const g = tmpFile(), many = [];
  fs.writeFileSync(g, Array.from({ length: 2000 }, (_, i) => line(L('turn_end', { session: 's' + i }), t0)).join(''));
  watchMuse({ file: g, apply: e => many.push(e), now: () => t0, every: 1e9 })();
  assert.ok(many.length > 0 && many.length < 2000);
  assert.strictEqual(many.at(-1).session_id, 'muse:s1999');
  assert.ok(many.every(e => /^muse:s\d+$/.test(e.session_id)));
});

test('watchdog: no line for 10 minutes ends an open turn, once', async () => {
  const f = tmpFile(), t0 = Date.now(), evs = [];
  let t = t0, changes = 0;
  fs.writeFileSync(f, line(L('turn_start'), t0) + line(L('turn_end', { session: 'fin' }), t0));
  const stop = watchMuse({ file: f, apply: e => evs.push(e), onChange: () => { changes++; }, now: () => t, every: 20 });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  await wait(60);
  assert.ok(!evs.some(e => e.hook_event_name === 'Stop' && e.session_id === 'muse:e0c8'));
  t = t0 + 9 * 60e3; await wait(60);
  assert.ok(!evs.some(e => e.hook_event_name === 'Stop' && e.session_id === 'muse:e0c8'));
  fs.appendFileSync(f, line(L('question'), t)); // a line resets the clock
  await wait(60);
  t = t0 + 18 * 60e3; await wait(60);
  assert.ok(!evs.some(e => e.hook_event_name === 'Stop' && e.session_id === 'muse:e0c8'));
  t = t0 + 20 * 60e3; await wait(60);
  const stops = evs.filter(e => e.hook_event_name === 'Stop' && e.session_id === 'muse:e0c8');
  assert.strictEqual(stops.length, 1);
  assert.strictEqual(stops[0].cwd, 'muse\\Muse: Main');
  t = t0 + 40 * 60e3; await wait(60);
  assert.strictEqual(evs.filter(e => e.hook_event_name === 'Stop' && e.session_id === 'muse:e0c8').length, 1);
  assert.ok(changes > 0);
  stop();
});

test('a throwing apply never reaches the caller', () => {
  const f = tmpFile();
  fs.writeFileSync(f, line(L('turn_end'), Date.now()));
  watchMuse({ file: f, apply: () => { throw new Error('boom'); }, now: Date.now, every: 1e9 })();
});
