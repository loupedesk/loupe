// Release step after electron-builder: the Windows build must carry koffi's native module, unpacked. 0.3.12 and 0.3.13
// were built from a junctioned node_modules, which dropped @koromix/koffi-win32-x64: LOUPE stopped partway through
// startup (no dictation, no updater). Build from a real `npm ci` install. The release stays a draft when this fails.
// It also needs the Hush LOUPE ships (resources/hush/Hush.exe, built by scripts/build-hush.js).
const fs = require('fs');
const path = require('path');

const node = path.join(__dirname, '..', 'dist', 'win-unpacked', 'resources', 'app.asar.unpacked', 'node_modules', '@koromix', 'koffi-win32-x64', 'win32_x64', 'koffi.node');
if (!fs.existsSync(node)) { console.error(`missing ${node}: run npm ci (no junctioned node_modules) and build again`); process.exit(1); }
const hush = path.join(__dirname, '..', 'dist', 'win-unpacked', 'resources', 'hush', 'Hush.exe');
if (!fs.existsSync(hush)) { console.error(`missing ${hush}: run npm run build:hush and build again`); process.exit(1); }
console.log('pack ok: koffi native module is unpacked, Hush.exe is bundled');
