// Last step of `npm run release`: makes the draft release v<version> public. electron-builder uploads to a draft
// (releaseType: draft in package.json) and this runs only after sign-release.js, so no install ever sees an
// update without its .sig, or one with half its files. Alone: `node scripts/publish-release.js`.
const { execFileSync } = require('child_process');
const { version } = require('../package.json');

// --prerelease: public but marked pre-release, so installed copies (which ask GitHub for the latest release) skip it.
// --promote: a pre-release that passed its test becomes the latest release, and every install updates to it.
const pre = process.argv.includes('--prerelease'), promote = process.argv.includes('--promote');
execFileSync('gh', ['release', 'edit', `v${version}`, '--draft=false', ...(pre ? ['--prerelease'] : promote ? ['--prerelease=false', '--latest'] : []), '-R', 'loupedesk/loupe'], { stdio: 'inherit' });
console.log(`${promote ? 'promoted' : 'published'} v${version}${pre ? ' as a pre-release' : ''}`);
