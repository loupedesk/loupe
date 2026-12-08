// Signs the Windows installer so installed copies accept it as an update. Runs after electron-builder in `npm run release`;
// alone: `node scripts/sign-release.js` writes the .sig, `--upload` also adds it to release v<version>.
// `--mac` signs the Mac build instead: the latest-mac.yml GitHub attached to release v<version> (it lists each zip's
// sha512), so one signature covers both zips. It waits for mac-release.yml to attach it, and always uploads.
// Key: scripts/release-key.js (RELEASE_SIGNING_KEY, else ~/.release-keys/updates-ed25519.enc.pem; passphrase-protected
// only). Never in a repo, never printed.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { version } = require('../package.json');
const { signed } = require('../update-signature');
const { loadKey, helloSign } = require('./release-key'); // Hello by default, --recovery for the ed25519 key

const APP = 'LOUPE', REPO = 'loupedesk/loupe';
// electron-builder writes "LOUPE Setup x.exe" locally and uploads it as "LOUPE-Setup-x.exe"; the .sig takes the uploaded name.
const MAC = process.argv.includes('--mac'), dist = path.join(__dirname, '..', 'dist');
const file = path.join(dist, MAC ? 'latest-mac.yml' : `LOUPE Setup ${version}.exe`);
const out = MAC ? `${file}.sig` : path.join(dist, `LOUPE-Setup-${version}.exe.sig`);
const tag = (MAC || process.argv.includes('--upload')) && `v${version}`;

(async () => {
  if (MAC) { // the yml GitHub built, never a local one
    fs.mkdirSync(dist, { recursive: true });
    for (let i = 0; ; i++) { // the Mac build takes a few minutes after the release goes public: wait up to 30
      try { execFileSync('gh', ['release', 'download', tag, '-p', 'latest-mac.yml', '-D', dist, '--clobber', '-R', REPO], { stdio: 'ignore' }); break; }
      catch { if (i === 60) throw new Error(`release ${tag} has no latest-mac.yml: check the mac-release workflow, then run this again`); }
      if (i === 0) console.log('waiting for the Mac build (mac-release workflow)...');
      await new Promise(r => setTimeout(r, 30e3));
    }
  }
  const sha = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const text = `${APP} ${version} ${sha}\n`;
  const sig = (process.argv.includes('--recovery') || process.env.RELEASE_RECOVERY === '1') ? crypto.sign(null, Buffer.from(text), await loadKey()).toString('base64') : helloSign(text);
  if (!signed(APP, version, sha, sig)) throw new Error('this key does not match a public key in update-signature.js');
  fs.writeFileSync(out, sig + '\n');
  console.log(`signed ${path.basename(file)}`);
  if (tag) execFileSync('gh', ['release', 'upload', tag, out, '--clobber', '-R', REPO], { stdio: 'inherit' });
})().catch(e => { console.error(e.message); process.exit(1); });
