// Last step of `npm run release`: makes the draft release v<version> public. electron-builder uploads to a draft
// (releaseType: draft in package.json) and this runs only after sign-release.js, so no install ever sees an
// update without its .sig, or one with half its files. Alone: `node scripts/publish-release.js`.
// It also sets the release notes from CHANGELOG.md: with an empty body GitHub's feed hands the updater the commit
// message, so the update card showed "LOUPE 0.3.22 / Co-Authored-By" instead of what changed.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// the lines under "## <v>" in the changelog, up to the next "## "
function notesFor(changelog, v) {
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex(l => new RegExp(`^## ${v.replace(/\./g, '\\.')}\\b`).test(l));
  if (start < 0) return '';
  const end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  return lines.slice(start + 1, end < 0 ? undefined : end).join('\n').trim();
}

module.exports = { notesFor };

if (require.main === module) {
  const { version } = require('../package.json');
  const notes = notesFor(fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8'), version);
  if (!notes) { console.error(`CHANGELOG.md has no notes for ${version}`); process.exit(1); }
  execFileSync('gh', ['release', 'edit', `v${version}`, '--draft=false', '--notes-file', '-', '-R', 'loupedesk/loupe'],
    { input: notes, stdio: ['pipe', 'inherit', 'inherit'] });
  console.log(`published v${version}`);
}
