// Windows: which app controls sit under a part of the screen, through UI Automation (koffi, no extra dependency).
// Runs in a worker thread (main.js) so a slow or hung app never blocks LOUPE; main treats no answer as "clear".
// Request: { id, rows: [y, ...], x0, x1, step } in physical screen px. Reply: { id, runs: [[left, right], ...] }, the
// x extent of each control (Button, Edit, TabItem, ...) hit along those rows, or { id, error }.
const { parentPort } = require('worker_threads');

// UIA control type ids for things you click or type in (UIAutomationClient.h)
const CONTROLS = new Set([50000 /* Button */, 50002 /* CheckBox */, 50003 /* ComboBox */, 50004 /* Edit */, 50005 /* Hyperlink */,
  50011 /* MenuItem */, 50013 /* RadioButton */, 50015 /* Slider */, 50019 /* TabItem */, 50031 /* SplitButton */]);
// a hit on these is often the label or icon inside a control: look at the parent, then its parent
const INNER = new Set([50006 /* Image */, 50020 /* Text */, 50025 /* Custom */]);

let uia = null;
function init() {
  const koffi = require('koffi');
  const ole = koffi.load('ole32.dll');
  koffi.struct('UIA_GUID', { a: 'uint32', b: 'uint16', c: 'uint16', d: koffi.array('uint8', 8) });
  const guid = s => { const h = s.replace(/-/g, ''); return { a: parseInt(h.slice(0, 8), 16), b: parseInt(h.slice(8, 12), 16), c: parseInt(h.slice(12, 16), 16), d: [...Buffer.from(h.slice(16), 'hex')] }; };
  ole.func('int32 __stdcall CoInitializeEx(void *r, uint32 f)')(null, 0); // MTA: UIA objects are free-threaded
  const create = ole.func('int32 __stdcall CoCreateInstance(UIA_GUID *clsid, void *outer, uint32 ctx, UIA_GUID *iid, _Out_ void **out)');
  const out = [null];
  // CUIAutomation8 / IUIAutomation2 (Windows 8+), which has the timeouts. Without them a hung app could hold the probe.
  const hr = create(guid('e22ad333-b25f-460c-83d0-0581107395c9'), null, 1 /* INPROC */, guid('34723aff-0c9d-49d0-9896-7ab52df8cd8a'), out);
  if (hr !== 0 || !out[0]) throw new Error(`UIA unavailable (0x${(hr >>> 0).toString(16)})`);
  const self = out[0];
  // COM: an object's first field points at its vtable; method n is the n-th pointer in it
  const vt = (obj, n) => koffi.decode(koffi.decode(obj, 'void *'), koffi.sizeof('void *') * n, 'void *');
  koffi.struct('UIA_POINT', { x: 'int32', y: 'int32' });
  koffi.struct('UIA_RECT', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' });
  const P = s => koffi.proto(`int32 __stdcall ${s}`);
  const tObjAt = P('UiaFromPoint(void *self, UIA_POINT pt, _Out_ void **el)');
  const tObj = P('UiaGetObj(void *self, _Out_ void **o)');
  const tObjOf = P('UiaObjOf(void *self, void *el, _Out_ void **o)');
  const tInt = P('UiaGetInt(void *self, _Out_ int32 *v)');
  const tUint = P('UiaPutUint(void *self, uint32 v)');
  const tRect = P('UiaGetRect(void *self, _Out_ UIA_RECT *r)');
  const tRelease = P('UiaRelease(void *self)');
  const call = (obj, n, t, ...a) => koffi.call(vt(obj, n), t, obj, ...a);
  const release = o => o && call(o, 2, tRelease);
  // vtable slots, in UIAutomationClient.h order. IUIAutomation: ElementFromPoint 7, get_ControlViewWalker 14;
  // IUIAutomation2: put_ConnectionTimeout 61, get_TransactionTimeout 62, put_TransactionTimeout 63.
  // IUIAutomationElement: get_CurrentProcessId 20, get_CurrentControlType 21, get_CurrentBoundingRectangle 43.
  // IUIAutomationTreeWalker: GetParentElement 3.
  if (call(self, 61, tUint, 250) !== 0 || call(self, 63, tUint, 250) !== 0) throw new Error('UIA timeouts not set');
  const back = [0];
  if (call(self, 62, tInt, back) !== 0 || back[0] !== 250) throw new Error(`UIA timeout reads ${back[0]}`); // proves the slots line up
  const walker = [null];
  if (call(self, 14, tObj, walker) !== 0 || !walker[0]) throw new Error('UIA walker unavailable');
  const pid = process.pid;
  const typeOf = el => { const v = [0]; return call(el, 21, tInt, v) === 0 ? v[0] : 0; };
  const at = (x, y) => {
    const got = [null];
    if (call(self, 7, tObjAt, { x, y }, got) !== 0 || !got[0]) return null;
    let el = got[0];
    try {
      const v = [0];
      if (call(el, 20, tInt, v) !== 0 || v[0] === pid) return null; // LOUPE's own window
      let type = typeOf(el);
      for (let up = 0; up < 2 && INNER.has(type); up++) { // a tab's title text: the TabItem around it
        const p = [null];
        if (call(walker[0], 3, tObjOf, el, p) !== 0 || !p[0]) break;
        release(el); el = p[0]; type = typeOf(el);
      }
      const r = {};
      if (call(el, 43, tRect, r) !== 0) return null;
      return { type, left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    } finally { release(el); }
  };
  return { at };
}

// walk each row from x0 to x1: a hit control is skipped in one jump, gaps in `step` px
function scan({ rows, x0, x1, step = 24 }) {
  const runs = [];
  for (const y of rows) for (let x = x0; x <= x1;) {
    const e = uia.at(Math.round(x), Math.round(y));
    if (e && CONTROLS.has(e.type) && e.left <= x && e.right > x && e.right - e.left < 1600) {
      runs.push([e.left, e.right]);
      x = e.right + 1;
    } else x += step;
  }
  return runs;
}

if (parentPort) parentPort.on('message', m => {
  try {
    if (!uia) uia = init();
    parentPort.postMessage({ id: m.id, runs: scan(m) });
  } catch (e) { parentPort.postMessage({ id: m.id, error: String(e.message || e) }); }
});

// dev: `node uia.js x y` prints what UIA sees there; `node uia.js scan y x0 x1` prints the control runs on a row
if (require.main === module) {
  uia = init();
  const a = process.argv.slice(2);
  console.log(a[0] === 'scan' ? scan({ rows: [+a[1]], x0: +a[2], x1: +a[3] }) : uia.at(+a[0], +a[1]));
}
