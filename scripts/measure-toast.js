// Times findToast: node scripts/measure-toast.js (Windows). Prints mean ms per call over 200 calls.
const { findToast } = require('../toast');
const wa = { x: 0, y: 0, width: 2560, height: 1392 };
findToast(wa); // load koffi and bind first
const t0 = process.hrtime.bigint();
let hit = null;
for (let i = 0; i < 200; i++) hit = findToast(wa);
const ms = Number(process.hrtime.bigint() - t0) / 1e6 / 200;
console.log(`findToast: ${ms.toFixed(4)} ms per call (200 calls), toast now: ${JSON.stringify(hit)}`);
