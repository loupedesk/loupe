// The LOUPE mark's three dots, one motion per state: idle (Stable), think, work, need. Approved mock: mock/dots.
// Shared by the island (renderer.js) and the tray flyout (flyout.js).
const TAU = Math.PI * 2;
const ease = x => 0.5 - Math.cos(Math.PI * x) / 2;

// dictation: the mic level 0..1, set by the island while it records
let level = 0;
export const setLevel = v => { level = v; };
let NEED = [95, 195, 211]; // the needs-you colour, from Settings (needColor)
export const setNeed = hex => { NEED = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)); };

// state + time -> three dots {x, y, r, a, cy, z, h, rd} in unit space (row spacing 1, dot radius .38). cy 1 = cyan,
// rd 1 = red, h stretches a dot into a vertical bar (dictation's level meter).
export function dots(s, t) {
  // dictation, from the approved mock-dictation.html: the mark becomes a level meter, red when nothing is heard,
  // and draws together while Whisper works
  if (s === 'listen') return [0, 1, 2].map(i => ({ x: i - 1, y: 0, r: 0.38, a: 1,
    h: (i === 1 ? 1.7 : 1.1) * level * (0.75 + 0.25 * Math.sin(TAU * (t * 3 + i * 0.37))) }));
  if (s === 'noaudio') return [0, 1, 2].map(i => ({ x: i - 1, y: 0, r: 0.38 * (i === 1 ? 0.8 : 1), rd: 1,
    a: i === 1 ? 0.45 + 0.55 * ease((Math.sin(TAU * t / 1.2) + 1) / 2) : 0.8 }));
  if (s === 'polish') return [0, 1, 2].map(i => {
    const p = ease((Math.cos(TAU * t / 1.1) + 1) / 2);
    return { x: (i - 1) * (0.5 + 0.5 * p), y: 0, r: 0.38, a: 0.6 + 0.4 * p };
  });
  if (s === 'err') return [0, 1, 2].map(i => ({ x: i - 1, y: 0, r: 0.38, a: i === 1 ? 1 : 0.45, rd: i === 1 ? 1 : 0 }));
  if (s === 'idle') return [0, 1, 2].map(i => {
    const b = ease(Math.max(0, Math.sin(TAU * (t / 4 - i * 0.08))));
    return { x: i - 1, y: 0, r: 0.38 * (1 + 0.08 * b), a: 0.62 + 0.38 * b };
  });
  if (s === 'think') return [0, 1, 2].map(i => {
    const th = TAU * (t / 2.4 + i / 3), z = Math.sin(th);
    const f = (z + 1) / 2; // 0 at the back, 1 in front
    return { x: Math.cos(th) * 1.05, y: z * 0.34, r: 0.38 * (0.78 + 0.22 * f), a: 0.14 + 0.86 * f * f, z };
  });
  if (s === 'need') return [0, 1, 2].map(i => {
    const p = ease((Math.sin(TAU * t / 1.4) + 1) / 2);
    return i === 1 ? { x: 0, y: 0, r: 0.38 * (1.12 + 0.16 * p), a: 1, cy: 1 }
      : { x: (i - 1) * 0.86, y: 0, r: 0.38 * 0.8, a: 0.4 + 0.12 * p };
  });
  return [0, 1, 2].map(i => { // work
    const p = ((t / 0.9 - i * 0.16) % 1 + 1) % 1, h = p < 0.4 ? Math.sin(Math.PI * p / 0.4) : 0;
    return { x: i - 1, y: -0.55 * h, r: 0.38 * (1 - 0.06 * h), a: 0.7 + 0.3 * h };
  });
}

// the still row every state grows out of and settles back into
export const REST = [0, 1, 2].map(i => ({ x: i - 1, y: 0, r: 0.38, a: 0.8, cy: 0, z: 0, h: 0, rd: 0 }));
const KEYS = ['x', 'y', 'r', 'a', 'cy', 'z', 'h', 'rd'], ORDER = ['idle', 'think', 'work', 'need', 'listen', 'noaudio', 'polish', 'err'];

// Seamless switch: each state's motion is an offset from REST with its own amplitude. The old state's amplitude
// eases to 0 first; the new one starts its own clock and grows only once the row is calm. A critically damped
// spring follows the result, so even a mid-motion switch never jumps. Set .cur, call step(dt) once a frame.
export function motion(cur = 'idle') {
  const amp = Object.fromEntries(ORDER.map(s => [s, 0])), born = Object.fromEntries(ORDER.map(s => [s, 0]));
  amp[cur] = 1;
  const shown = REST.map(d => ({ ...d })), vel = REST.map(() => Object.fromEntries(KEYS.map(k => [k, 0])));
  let clock = 0;
  const m = {
    cur,
    step(dt) {
      clock += dt;
      const others = ORDER.filter(s => s !== m.cur).reduce((n, s) => n + amp[s], 0);
      for (const s of ORDER) {
        const target = s === m.cur && others < 0.12 ? 1 : 0;
        if (s === m.cur && target && amp[s] === 0) born[s] = clock; // start the motion at its own beginning
        amp[s] += (target - amp[s]) * (1 - Math.exp(-dt / (target ? 0.22 : 0.16)));
        if (amp[s] < 0.002) amp[s] = 0;
        if (amp[s] > 0.998) amp[s] = 1;
      }
      const goal = REST.map(r => ({ ...r }));
      for (const s of ORDER) if (amp[s]) {
        const D = dots(s, clock - born[s]), e = ease(Math.min(1, amp[s]));
        D.forEach((d, i) => KEYS.forEach(k => { goal[i][k] += ((d[k] ?? REST[i][k]) - REST[i][k]) * e; }));
      }
      const w = 2 * Math.PI / 0.5;
      shown.forEach((d, i) => KEYS.forEach(k => {
        const v = vel[i][k], a = w * w * (goal[i][k] - d[k]) - 2 * w * v;
        vel[i][k] = v + a * dt; d[k] += vel[i][k] * dt;
      }));
      return shown;
    },
    // only the current state's own motion is left: no hand-off running
    settled: () => ORDER.every(s => amp[s] === (s === m.cur ? 1 : 0)),
  };
  return m;
}

// k: dot spacing as a share of the canvas height. The backing store follows the on-screen size and
// devicePixelRatio (the Size zoom changes it), so dots stay round and sharp.
export function draw(cv, D, k) {
  const dpr = devicePixelRatio || 1, bw = Math.round(cv.clientWidth * dpr), bh = Math.round(cv.clientHeight * dpr);
  if (bw && (cv.width !== bw || cv.height !== bh)) { cv.width = bw; cv.height = bh; }
  const c = cv.getContext('2d'), w = cv.width, h = cv.height, unit = h * k;
  c.clearRect(0, 0, w, h);
  [...D].sort((p, q) => (p.z ?? 0) - (q.z ?? 0)).forEach(d => {
    const k2 = Math.max(0, Math.min(1, d.cy || 0)), kr = Math.max(0, Math.min(1, d.rd || 0)); // white #ececec to the needs-you colour (NEED), red #9a4a4a
    const mix = (wv, cv, rv) => Math.round(wv + (cv - wv) * k2 + (rv - wv) * kr);
    c.globalAlpha = Math.max(0, Math.min(1, d.a));
    c.fillStyle = `rgb(${mix(236, NEED[0], 154)},${mix(236, NEED[1], 74)},${mix(236, NEED[2], 74)})`;
    const x = w / 2 + d.x * unit, y = h / 2 + d.y * unit, r = Math.max(0, d.r * unit), bar = Math.max(0, (d.h || 0) * unit);
    c.beginPath();
    if (bar > 0.5) c.roundRect(x - r, y - r - bar / 2, 2 * r, 2 * r + bar, r); else c.arc(x, y, r, 0, TAU);
    c.fill();
  });
  c.globalAlpha = 1;
}

// The frame loop: 30 fps, paced by a timer (skipped rAF ticks at 60 to 144 Hz were most of LOUPE's idle CPU, EXIT-4).
// get() returns { state, shown: [[canvas, k], ...] } for the canvases on screen now. The loop stops once none shows
// and the hand-off is done; reduced motion draws the still row once per kick. Call the returned kick() on any change.
export function run(get, reduce) {
  const m = motion(get().state);
  let raf = 0, timer = 0, last = 0;
  const kick = () => { clearTimeout(timer); timer = 0; if (!raf) raf = requestAnimationFrame(frame); };
  function frame(now) {
    raf = 0;
    if (last && now - last < 30) { raf = requestAnimationFrame(frame); return; } // 30 fps cap on fast displays
    const { state, shown } = get(), dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 30;
    last = now;
    m.cur = state;
    const D = reduce.matches ? dots(state, 0) : m.step(dt);
    for (const [cv, k] of shown) draw(cv, D, k);
    if (reduce.matches || (!shown.length && m.settled())) { last = 0; return; }
    timer = setTimeout(kick, 24); // wakes a little early, so the next vsync lands near 33 ms
  }
  reduce.addEventListener('change', kick);
  kick();
  return kick;
}
