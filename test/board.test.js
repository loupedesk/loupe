// The optional task board: a question waits in the thread, on LOUPE and on the board at once, and the first answer wins.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { apply, reply, settle, explain, lastNote } = require('../sessions');
const { address, rows, link } = require('../board');

const QS = [{ question: 'Gifts can be worth more. Where does the rest go?', options: [{ label: 'Code', description: 'next time' }, { label: 'Balance' }] },
  { question: 'Which days?', multiSelect: true, options: [{ label: 'Mon' }, { label: 'Tue' }] }];
const ev = (name, x = {}) => ({ session_id: 's', cwd: '/x/app', hook_event_name: name, tool_name: 'AskUserQuestion', tool_input: { questions: QS }, orb_ts: 1, ...x });
const held = (x = {}) => ev('PermissionRequest', { orb_ts: 2, orb_wait: true, orb_both: true, orb_req: '7', orb_qid: 'b-7', ...x });
const asked = () => { const m = new Map(); apply(m, ev('PreToolUse')); apply(m, held()); return m; };

test('the why: split from the question, or the note before it, and nothing lost when unclear', () => {
  assert.deepStrictEqual(explain('Gifts can be worth more. Where does the rest go?'), { q: 'Where does the rest go?', why: 'Gifts can be worth more.' });
  assert.deepStrictEqual(explain('Which one do you mean? Two are open: #1 and #2.'), { q: 'Which one do you mean?', why: 'Two are open: #1 and #2.' });
  for (const q of ['Do A? Or do B?', 'Fix it. OK?', 'No question mark here. Pick one.', 'Use v1.2 or v1.3?', '']) assert.deepStrictEqual(explain(q), { q, why: '' }, q);
  assert.strictEqual(explain('Go?', '**The build** is red.\n\n- see [log](http://x/y)').why, 'The build is red. see log');
  const l = (type, content, x = {}) => JSON.stringify({ type, message: { content }, ...x });
  const say = l('assistant', [{ type: 'text', text: 'Red.' }]), use = l('assistant', [{ type: 'tool_use', name: 'AskUserQuestion' }]);
  assert.strictEqual(lastNote(['cut off li', l('user', 'hi'), say, use].join('\n')), 'Red.');
  assert.strictEqual(lastNote([say, l('user', 'go on'), use].join('\n')), '', 'a note from an older turn is not the reason');
  assert.strictEqual(lastNote([say, l('assistant', [{ type: 'text', text: 'helper' }], { isSidechain: true }), use].join('\n')), 'Red.');
  assert.strictEqual(lastNote([say, l('user', [{ type: 'tool_result', content: 'x' }]), use].join('\n')), '', 'a tool ran in between: stale');
});

test('PreToolUse then PermissionRequest is one question: the card keeps its place', () => {
  const a = asked().get('s').ask;
  assert.deepStrictEqual([a.req, a.at, a.both, a.qid], ['7', 1, true, 'b-7']);
  const m = new Map(); apply(m, held({ orb_both: false })); assert.strictEqual(m.get('s').ask.qid, undefined); // no board: nothing to list
});

test('an open question stays while other tools of its session come and go', () => {
  const m = asked(), bash = n => ({ ...ev(n), tool_name: 'Bash', tool_input: { command: 'ls' } });
  for (const n of ['PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest']) { apply(m, bash(n)); assert.strictEqual(m.get('s').ask.req, '7', n); assert.strictEqual(m.get('s').state, 'need', n); }
  apply(m, ev('PostToolUse')); assert.strictEqual(m.get('s').ask, null, 'answered');
  const n = asked(); settle(n, '7'); assert.strictEqual(n.get('s').ask, null);
});

test('a question is answered only with an answer, never a bare Allow', () => {
  const pick = { 'Which days?': 'Mon, Tue' }, d = reply(held(), pick).hookSpecificOutput;
  assert.strictEqual(d.hookEventName, 'PermissionRequest');
  assert.deepStrictEqual(d.decision, { behavior: 'allow', updatedInput: { questions: QS, answers: pick } });
  for (const c of ['allow', 'always', 'deny', 'app', null, undefined, ['x'], { q: 1 }]) assert.strictEqual(reply(held(), c), null, String(c));
});

test('what the board is told', () => {
  const a = asked().get('s').ask, l = rows(a, { who: 'QA', project: 'app' });
  assert.deepStrictEqual(l.map(q => [q.id, q.head, q.why, q.multi, q.options.length]), [['q-b-7-0', 'Where does the rest go?', 'Gifts can be worth more.', false, 2], ['q-b-7-1', 'Which days?', '', true, 2]]);
  assert.strictEqual(l[0].question, QS[0].question); // the answer is keyed by the whole text
  assert.deepStrictEqual(rows(a, { got: { 0: 'Code' } }).map(q => q.id), ['q-b-7-1']);
  assert.deepStrictEqual(['http://127.0.0.1:7780/x', 'https://a.b', 'file:///x', 'nope', '', undefined].map(address), ['http://127.0.0.1:7780', 'https://a.b', '', '', '', '']);
});

test('quiet while nothing is open, one call at a time, says an outage once', async () => {
  let t = 0, list = [], calls = [], res = () => ({ ok: true, json: async () => ({ answers: { a: 'Yes', b: '', c: 5, z: 'not asked' } }) });
  const got = [], logs = [];
  const kick = link({ url: 'http://h', from: 'me', list: () => list, answer: (i, v) => got.push([i, v]), log: (_, e) => logs.push(e.message), now: () => t,
    fetch: async (u, o) => { calls.push([u, o.headers.origin, JSON.parse(o.body).list.length]); return res(); } });
  await kick(); assert.deepStrictEqual(calls, []);
  list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]; await Promise.all([kick(), kick()]); await kick();
  assert.deepStrictEqual(calls, [['http://h/api/questions', 'http://h', 3]]); assert.deepStrictEqual(got, [['a', 'Yes']]);
  t = 2000; list = []; await kick(); t = 4000; await kick(); assert.strictEqual(calls.length, 2, 'the empty list goes once, so the board clears');
  list = [{ id: 'a' }]; res = () => { throw new Error('down'); }; for (t = 6000; t < 12000; t += 2000) await kick();
  assert.deepStrictEqual(logs, ['down']);
});

test('the relay: with a board the question waits at PermissionRequest, without one nothing changes', async () => {
  const run = async (cfg, name) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'loupe-home-')), mac = process.platform === 'darwin';
    const dir = mac ? path.join(home, 'Library', 'Application Support', 'LOUPE') : path.join(home, 'AppData', 'loupe');
    fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(cfg));
    const addr = require('../pipe').open(path.join(home, '.loupe')); let seen;
    const srv = net.createServer(s => { s.on('error', () => {}); s.on('data', d => { seen = JSON.parse(d); s.end('null\n'); }); });
    await new Promise(r => srv.listen(addr, r));
    const p = spawn(process.execPath, [path.join(__dirname, '..', 'relay.js')], { env: { ...process.env, USERPROFILE: home, HOME: home, APPDATA: path.join(home, 'AppData') } });
    p.stdin.end(JSON.stringify(ev(name))); await new Promise(r => p.on('exit', r)); srv.close();
    return seen.orb_wait;
  };
  const board = { board: 'http://127.0.0.1:1', answerQuestions: true };
  assert.deepStrictEqual(await Promise.all([run(board, 'PreToolUse'), run(board, 'PermissionRequest'), run({ ...board, board: '127.0.0.1:1' }, 'PreToolUse'), run({ board: board.board }, 'PermissionRequest'),
    run({ answerQuestions: true }, 'PreToolUse'), run({ answerQuestions: true }, 'PermissionRequest'), run({}, 'PreToolUse')]), [false, true, true, false, true, false, false]);
});
