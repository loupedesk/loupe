// First step of `npm run release`: stops before anything is drafted or built when tracked files are uncommitted or
// `npm test` fails. Handoff notes are never committed and do not ship. Alone: `node scripts/gate.js`.
const { execFileSync, execSync } = require('child_process');
const path = require('path');

// returns the commit that passed; git and test are passed in so the test can fake them
function gate(git, test) {
  const clean = () => {
    const dirty = git(['status', '--porcelain', '--untracked-files=no']).split('\n').filter(l => l && !/HANDOFF/i.test(l));
    if (dirty.length) throw new Error('commit these first, the release is built from these files:\n' + dirty.join('\n'));
  };
  clean();
  test();
  clean(); // a test that rewrites a tracked file would ship it
  return git(['rev-parse', 'HEAD']).trim();
}

module.exports = { gate };

if (require.main === module) {
  const cwd = path.join(__dirname, '..');
  try {
    const sha = gate(args => execFileSync('git', args, { cwd, encoding: 'utf8' }), () => execSync('npm test', { cwd, stdio: 'inherit' }));
    console.log(`releasing ${require('../package.json').version} from ${sha}`);
  } catch (e) { console.error(`release stopped: ${e.message}`); process.exit(1); }
}
