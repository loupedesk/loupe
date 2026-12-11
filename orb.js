// LOUPE's own orb: the mark's three white dots, moved per state. Dots only, no lines; picked in mock-dictation.html
// (2026-12-10, "Mark"). Pure: no DOM, so node --test can check it.
export const INK = { white: [236, 236, 236], cyan: [95, 195, 211], dim: [78, 78, 84], red: [154, 74, 74] };
const TAU = Math.PI * 2, pos = v => Math.max(0, v);
const MX = k => 10 + (k - 1) * 6.8; // dot k's x in a 20-unit box
// a voice level that wobbles per dot, so three bars never move as one
const wobble = (k, t) => 0.6 + 0.4 * Math.sin(t * 9 + k * 1.7) * Math.sin(t * 5.3 + k * 0.6);
const inkOf = s => (s === 'need' ? 'cyan' : s === 'noaudio' ? 'red' : 'white');

// s: idle think work need done err listen polish noaudio edit. t: the orb's clock in s (0 = at rest).
// lv: mic level 0..1 (listen, edit). drift: idle sway in units; ts: wall clock in s for the sway.
// Returns three dots { x, y, r, h (extra height: a level bar), w (extra width: the muted dash), ink, a }.
export function markDots(s, t = 0, { lv = 0, drift = 0, ts = 0 } = {}) {
  return [0, 1, 2].map(k => {
    const d = { x: MX(k), y: 10, r: 2.6, h: 0, w: 0, ink: inkOf(s), a: 1 };
    switch (s) {
      case 'idle': // the LOUPE mark: each dot sways a fraction of a unit on its own slow cycle, the centre one breathes
        d.y += drift * 0.7 * Math.sin(ts * TAU / 6 + k * 2.1);
        if (k === 1) d.a = 1 - drift * 0.25 * (0.5 + 0.5 * Math.sin(ts * TAU / 5));
        break;
      case 'think': { const p = pos(Math.sin(t * TAU * 0.6 - k * 0.9)); d.r = 2.2 + 0.7 * p; d.a = 0.6 + 0.4 * p; break; }
      case 'work': d.y = 10 - 3.2 * pos(Math.sin(t * TAU * 1.1 - k * 0.8)); d.r = 2.3; break;
      case 'need': d.r = 2.3 + (k === 1 ? 0.7 : 0.3) * (0.5 + 0.5 * Math.sin(t * TAU * 0.45)); break;
      case 'done': d.r = 2.4; break;
      case 'err': d.ink = k === 1 ? 'red' : 'dim'; break;
      case 'listen': case 'edit': d.r = 2.1; d.h = (k === 1 ? 12 : 8) * lv * wobble(k, t); break;
      case 'polish': { const c = 0.5 + 0.5 * Math.cos(t * TAU * 0.8); d.x = 10 + (k - 1) * 6.8 * c; d.a = 0.55 + 0.45 * c; d.r = 2.2; break; }
      case 'noaudio': // the muted mark: dot, dash, dot in red, the dash pulsing slowly
        if (k === 1) { d.r = 1.2; d.w = 2.6; d.a = 0.6 + 0.4 * (0.5 + 0.5 * Math.sin(t * TAU * 0.5)); } else d.r = 2.2;
        break;
    }
    return d;
  });
}

// paint one dot with ctx already scaled to the 20-unit box; rgb is its current (eased) colour
export function paintDot(ctx, d, rgb) {
  ctx.fillStyle = `rgba(${rgb.map(Math.round)},${d.a})`;
  ctx.beginPath();
  if (d.h > 0.2) ctx.roundRect(d.x - d.r, d.y - d.r - d.h / 2, d.r * 2, d.r * 2 + d.h, d.r);
  else if (d.w > 0.2) ctx.roundRect(d.x - d.r - d.w, d.y - d.r, (d.r + d.w) * 2, d.r * 2, d.r);
  else ctx.arc(d.x, d.y, Math.max(0, d.r), 0, TAU);
  ctx.fill();
}

// dots a and b blended by w (0 = a, 1 = b), pairing by index
export const blendDots = (A, B, w) => B.map((b, i) => {
  const a = A[i], m = (p, q) => p + (q - p) * w;
  return { x: m(a.x, b.x), y: m(a.y, b.y), r: m(a.r, b.r), h: m(a.h, b.h), w: m(a.w, b.w), a: m(a.a, b.a), ink: b.ink };
});
