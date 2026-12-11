// Dictation text, all on the PC (rules, no AI; Julian picked "rules only" 2026-12-11). Pure, so node --test checks it.
// clean(raw, { exe, dict, snips }) -> { text, enter, style }

// the app in front picks the style; the exe name is all LOUPE reads about it
const STYLES = [
  ['prompt', /^(claude|code|cursor|windsurf|windowsterminal|wt)\.exe$/i],
  ['chat', /^(discord|slack|telegram|whatsapp|signal|teams|ms-teams)\.exe$/i],
  ['email', /^(outlook|olk|thunderbird|hxoutlook)\.exe$/i],
];
const styleOf = exe => (STYLES.find(([, re]) => re.test(exe || '')) || ['clean'])[0];
const NAME = { prompt: 'Prompt', chat: 'Chat', email: 'Email', clean: 'Clean' };

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const FILL = /\b(?:u+m+|u+h+|e+r+m+|a+h+|h+m+|m{2,})\b[,.]?\s*/gi;
// "no wait", "no actually", "scratch that": the words after it replace the ones they correct
const BACK = /[,.]?\s*\b(?:no,? wait|no,? actually|wait,? no|scratch that|sorry,? i mean|or rather)\b[,.]?\s*/i;

function backtrack(s) {
  for (let guard = 0, m; guard < 5 && (m = s.match(BACK)); guard++) {
    const before = s.slice(0, m.index), after = s.slice(m.index + m[0].length);
    if (!after.trim()) { // "scratch that" at the end drops the last sentence
      const end = Math.max(before.lastIndexOf('.'), before.lastIndexOf('!'), before.lastIndexOf('?'));
      s = end >= 0 ? before.slice(0, end + 1) : '';
      continue;
    }
    const first = (after.match(/^[\w']+/) || [''])[0];
    let cut = -1;
    if (first) { const re = new RegExp(`\\b${esc(first)}\\b`, 'gi'); for (const x of before.matchAll(re)) cut = x.index; }
    let keep;
    if (cut >= 0) keep = before.slice(0, cut); // "...while I hold the key, no wait, while I'm talking": from the last "while"
    else if (/^\S+$/.test(after.trim().replace(/[.!?,]+$/, ''))) keep = before.replace(/\S+\s*$/, ''); // "at 3, no actually 4"
    else { const b = Math.max(before.lastIndexOf(','), before.lastIndexOf('.')); keep = b >= 0 ? before.slice(0, b + 1) + ' ' : ''; }
    s = keep + after;
  }
  return s;
}

const swap = (s, list, from, to) => {
  for (const d of list || []) {
    const f = String(d[from] || '').trim();
    if (f) s = s.replace(new RegExp(`\\b${esc(f)}\\b[.!]?`, 'gi'), () => String(d[to] ?? ''));
  }
  return s;
};

function clean(raw, { exe = '', dict = [], snips = [] } = {}) {
  const style = styleOf(exe);
  let s = String(raw || '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim(); // [BLANK_AUDIO], (music)
  let enter = false;
  // a trailing "send it" / "press enter" presses Enter after the paste
  s = s.replace(/[,.]?\s*\b(?:send it|press enter)\b[.!]?\s*$/i, () => { enter = true; return ''; });
  s = s.replace(FILL, '');
  s = backtrack(s);
  s = swap(s, dict, 'from', 'to');
  s = swap(s, snips, 'say', 'text');
  s = s.replace(/[,.]?\s*\bnew paragraph\b[,.]?\s*/gi, '\n\n').replace(/[,.]?\s*\bnew line\b[,.]?\s*/gi, '\n');
  s = s.replace(/\bi\b/g, 'I').replace(/\bi'(m|ve|ll|d)\b/gi, "I'$1");
  s = s.replace(/ +([,.!?;:])/g, '$1').replace(/([,!?])(?=[A-Za-z])/g, '$1 ').replace(/,{2,}/g, ',').replace(/[ \t]{2,}/g, ' ');
  s = s.replace(/^[\s,.;:]+/, '').replace(/[\s,;:]+$/, '');
  // capitals at sentence starts and line starts
  s = s.replace(/(^|[.!?]\s+|\n)([a-z])/g, (_, p, c) => p + c.toUpperCase());
  if (s && style !== 'chat' && !/[.!?\n]$/.test(s)) s += '.';
  if (style === 'chat') s = s.replace(/\.$/, '');
  return { text: s, enter, style: NAME[style] };
}

module.exports = { clean, styleOf, backtrack, NAME };
