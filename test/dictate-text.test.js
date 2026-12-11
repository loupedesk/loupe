// dictate-text.js: rules-only cleanup of what Whisper heard
const { test } = require('node:test');
const assert = require('node:assert');
const { clean, styleOf } = require('../dictate-text');

test('fillers, backtrack, caps', () => {
  assert.equal(clean("Um so can you make the island show a waveform while I hold the key, no wait, while I'm talking, and then paste it into Claude.", { exe: 'claude.exe' }).text,
    "So can you make the island show a waveform while I'm talking, and then paste it into Claude.");
  assert.equal(clean('lets meet friday at 3, no actually 4').text, 'Lets meet friday at 4.');
  assert.equal(clean('uh i think i\'m done').text, "I think I'm done.");
  assert.equal(clean('first thing. second thing scratch that').text, 'First thing.');
});

test('styles by app', () => {
  assert.equal(styleOf('Discord.exe'), 'chat');
  assert.equal(styleOf('claude.exe'), 'prompt');
  assert.equal(styleOf('chrome.exe'), 'clean');
  assert.equal(clean('can you send the selects tonight.', { exe: 'discord.exe' }).text, 'Can you send the selects tonight');
});

test('send it, new line, dictionary, snippets, urls', () => {
  const r = clean('fix the build, send it.', { exe: 'claude.exe' });
  assert.equal(r.text, 'Fix the build.'); assert.ok(r.enter);
  assert.equal(clean('one new line two').text, 'One\nTwo.');
  assert.equal(clean('open claude code now', { dict: [{ from: 'claude code', to: 'Claude Code' }] }).text, 'Open Claude Code now.');
  assert.equal(clean('book here my booking link', { snips: [{ say: 'my booking link', text: 'juliangigola.com/book' }] }).text, 'Book here juliangigola.com/book.');
  assert.equal(clean('[BLANK_AUDIO]').text, '');
});
