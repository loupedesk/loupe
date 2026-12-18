// Builds hush/dist/Hush.exe (PyInstaller, Windows only) and writes hush/VERSION.txt for the installer to carry.
// Python: HUSH_PYTHON, else the venv in the MIC MUTE folder (has pystray, pillow, pycaw, psutil, pyinstaller).
// First step of the Windows release, right before electron-builder; alone: `npm run build:hush`.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', 'hush');
const FALLBACK = 'C:\\Users\\Julian\\Documents\\Claude\\Projects\\MIC MUTE\\.venv\\Scripts\\python.exe';

if (process.platform !== 'win32') { console.log('build-hush: Windows only, skipped'); process.exit(0); }

const python = process.env.HUSH_PYTHON || (fs.existsSync(FALLBACK) ? FALLBACK : '');
if (!python) { console.error('build-hush: set HUSH_PYTHON to a Python with hush/requirements.txt and pyinstaller installed'); process.exit(1); }

const version = (/^VERSION = "([^"]+)"/m.exec(fs.readFileSync(path.join(root, 'hush.py'), 'utf8')) || [])[1];
if (!version) { console.error('build-hush: no VERSION in hush/hush.py'); process.exit(1); }

execFileSync(python, [path.join(root, 'scripts', 'build.py')], { stdio: 'inherit', cwd: root });
const exe = path.join(root, 'dist', 'Hush.exe');
if (!fs.existsSync(exe)) { console.error(`build-hush: ${exe} was not built`); process.exit(1); }
fs.writeFileSync(path.join(root, 'VERSION.txt'), version);
console.log(`build-hush: Hush ${version}, ${(fs.statSync(exe).size / 1048576).toFixed(1)} MB`);
