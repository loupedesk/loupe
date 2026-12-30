// The island's promise: nothing is approved that Julian didn't see or didn't mean to click.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { apply, reply, settle, view } = require('../sessions');

const src = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const perm = (session_id, orb_req, orb_ts, x = {}) => ({ session_id, cwd: `/x/${session_id}`, hook_event_name: 'PermissionRequest',
  tool_name: 'Bash', tool_input: { command: `cmd ${orb_req}` }, orb_wait: true, orb_req, orb_ts, ...x });
const askOf = x => { const m = new Map(); apply(m, perm('a', '1', 1, x)); return m.get('a').ask; };

test('the card on screen stays until it is settled, whatever arrives after it', () => {
  // the renderer's own two lines (it is a page module, so it can't be required here)
  const r = src('renderer.js');
  const pickAsk = vm.runInNewContext(`${r.match(/const askId = [^\n]+/)[0]}\n${r.match(/const pickAsk = [^\n]+/)[0]}\npickAsk`);
  const m = new Map(), asking = () => view(m, 10).filter(s => s.ask);
  apply(m, perm('a', '1', 1)); apply(m, perm('b', '2', 2));
  assert.strictEqual(asking()[0].id, 'b'); // newest first: the card used to be this one
  assert.strictEqual(pickAsk(asking(), 'a:1').id, 'a');
  m.get('a').ask.req = undefined; // handed back to the thread: still the same prompt
  assert.strictEqual(pickAsk(asking(), 'a:1').id, 'a');
  m.get('a').ask = null; // answered or withdrawn: the next one shows
  assert.strictEqual(pickAsk(asking(), 'a:1').id, 'b');
  assert.strictEqual(pickAsk([], 'a:1'), undefined);
});

test('a second held prompt from the same session does not replace the first', () => {
  const m = new Map();
  apply(m, perm('a', '1', 1)); apply(m, perm('a', '2', 2));
  assert.strictEqual(m.get('a').ask.req, '1');
  apply(m, { ...perm('a', '3', 3), hook_event_name: 'PreToolUse', tool_name: 'AskUserQuestion', tool_input: { questions: [] } });
  assert.strictEqual(m.get('a').ask.req, '1');
  settle(m, '1'); apply(m, perm('a', '4', 4));
  assert.strictEqual(m.get('a').ask.req, '4');
});

test('a decoy that names a real prompt gets a card that answers nothing', () => {
  assert.strictEqual(askOf({ orb_wait: false, orb_req: '7' }).req, undefined);
  assert.strictEqual(askOf({ orb_wait: undefined, orb_req: '7' }).req, undefined);
  assert.strictEqual(askOf({ orb_wait: false, orb_req: '7', hook_event_name: 'PreToolUse', tool_name: 'AskUserQuestion' }).req, undefined);
});

test('the card carries everything the tool was given', () => {
  const mail = { to: 'a@b.c', subject: 'Hi', body: 'Line 1\n\nLine 2' };
  assert.deepStrictEqual(askOf({ tool_name: 'mcp__jg-mail__send_draft', tool_input: mail }).fields,
    [['tool', 'mcp__jg-mail__send_draft'], ...Object.entries(mail)]);
  assert.deepStrictEqual(askOf({ tool_name: 'Edit', tool_input: { file_path: 'x', old_string: 'a', new_string: '', replace_all: false } }).fields,
    [['file_path', 'x'], ['old_string', 'a'], ['new_string', '""'], ['replace_all', 'false']]);
  assert.deepStrictEqual(askOf({ tool_input: undefined }).fields, []);
});

test('a request too big to read here is cut, says so, and can only be answered in the thread', () => {
  const a = askOf({ tool_name: 'Write', tool_input: { file_path: 'x', content: 'y'.repeat(200e3) } });
  assert.strictEqual(a.long, true); assert.strictEqual(a.req, undefined);
  assert.ok(JSON.stringify(a).length < 10e3);
});

test('Always lists every change it would make, and one it can not word as raw JSON', () => {
  const odd = { type: 'removeRules', rules: [{ toolName: 'Bash' }], behavior: 'deny', destination: 'userSettings' };
  const sug = [
    { type: 'addRules', behavior: 'allow', destination: 'projectSettings', rules: [{ toolName: 'Bash', ruleContent: 'npm test:*' }, { toolName: 'mcp__mail__send' }] },
    { type: 'setMode', mode: 'plan', destination: 'session' },
    { type: 'addDirectories', directories: ['C:/x'], destination: 'userSettings' },
    odd, { type: 'addRules', behavior: 'allow', destination: 'elsewhere', rules: [{ toolName: 'Bash' }] }, { type: 'addRules', behavior: 'allow', destination: 'session', rules: [] }, null];
  const a = askOf({ permission_suggestions: sug }).always;
  assert.deepStrictEqual(a.slice(0, 3), [
    ['Always allows, this project, for everyone who uses it', 'Bash(npm test:*)\nmcp__mail__send, every call'],
    ['Always sets the mode, this session only', 'plan'],
    ['Always opens these folders, every project on this computer', 'C:/x']]);
  assert.deepStrictEqual(a.slice(3).map(r => JSON.parse(r[1])), sug.slice(3));
  assert.strictEqual(a.length, reply(perm('a', '1', 1, { permission_suggestions: sug }), 'always').hookSpecificOutput.decision.updatedPermissions.length);
});

test('the released app has no hook that can click the card', () => {
  const main = src('main.js'), gate = main.indexOf('if (process.env.LOUPE_SNAP && !app.isPackaged) {');
  assert.ok(gate > 0 && main.indexOf('process.env.LOUPE_CLICK') > gate);
});
