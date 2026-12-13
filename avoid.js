// Windows: where the island goes so it doesn't cover the front app's controls. Pure, so node --test runs it anywhere.
// Runs are [left, right] x extents of controls (uia.js); all numbers in one unit (main.js uses DIP).

// overlaps(a0, a1, runs, gap): does [a0, a1] come within gap of any run?
const overlaps = (a0, a1, runs, gap = 0) => runs.some(([l, r]) => l < a1 + gap && r > a0 - gap);

// The left edge nearest to `home` for an island `w` wide inside [lo, hi] that clears every run by `gap`, or null.
// Candidates: home itself, and every spot flush with a run's edge (a clear stretch always has one of those).
function clearSpot({ home, w, lo, hi, runs, gap = 8 }) {
  const fits = x => x >= lo && x + w <= hi && !overlaps(x, x + w, runs, gap);
  const xs = [home, ...runs.flatMap(([l, r]) => [r + gap, l - gap - w]), lo, hi - w];
  return xs.filter(fits).sort((a, b) => Math.abs(a - home) - Math.abs(b - home))[0] ?? null;
}

// Corner card: offsets to try, nearest first. Up the right edge, then left along the bottom.
function cornerSteps(step = 40, up = 6, left = 10) {
  return [[0, 0], ...Array.from({ length: up }, (_, i) => [0, -(i + 1) * step]), ...Array.from({ length: left }, (_, i) => [-(i + 1) * step, 0])];
}

// The island's rect as the renderer reports it, usable only once it has held still for `ms`. A rect still changing is a
// morph (the panel closing, the orb folding, a chip's width): sampled mid-way it is the open panel's size, and the
// island then folds or slides off controls that only that transient rect covered.
function steady(ms = 600) {
  let rect = null, at = 0, key = '';
  return {
    set(r, now) { const k = JSON.stringify(r); if (k !== key) { key = k; at = now; rect = r; } }, // same rect: same object, same age
    get: now => (rect && now - at >= ms ? rect : null),
  };
}

module.exports = { overlaps, clearSpot, cornerSteps, steady };
