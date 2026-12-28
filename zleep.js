// ZLEEP (Julian's screens-off tool) writes %LOCALAPPDATA%\ZLEEP\active, holding its PID, while the screens are
// blacked out. LOUPE plays no cue sounds meanwhile. A file left by a ZLEEP crash counts only while that PID lives.
const fs = require('fs');
const path = require('path');

const markerPath = (env = process.env) => env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'ZLEEP', 'active') : null;

function active(file, { read = f => fs.readFileSync(f, 'utf8'), alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } } } = {}) {
  if (!file) return false;
  let text;
  try { text = read(file); } catch { return false; } // no file: awake
  const pid = parseInt(String(text).trim(), 10);
  return Number.isInteger(pid) && pid > 0 && alive(pid);
}

module.exports = { markerPath, active };
