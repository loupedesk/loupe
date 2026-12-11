# LOUPE: dictation (from Wispr Flow)

Source: Wispr Flow 1.6.1785, installed 2026-12-10 (signed by Wispr AI, Inc.). Its app.asar was unpacked and read for behaviour only; no code is copied.
Mock: mock-dictation.html, Artifact https://claude.ai/artifact/EavxDBRwQf2eKNV6sa4e5L

## How Wispr works
- Audio is recorded at 16 kHz, Opus-encoded and streamed over WebSocket to api.wisprflow.ai (its own ASR model, "canto2"). Nothing runs locally except fastText language ID.
- Screen context goes with every dictation: app, window title, URL, selected text, text around the cursor, IDE file names.
- It pastes through the clipboard, restores the old clipboard, then checks the text landed, with "paste last" as the fallback.
- The Flow Bar is an always-on-top pill with a live waveform.
- Free: a weekly word cap (1,500 to 2,000 soft, A/B tested). Pro: unlimited words, Command Mode, better models, the notetaker.

## Picked for LOUPE (all local)
1. Hold L Ctrl + L Alt to talk; double tap for hands-free; Esc cancels. The waveform shows in the island (Nathan's #6).
2. whisper.cpp large-v3-turbo on the GPU, offline, no word cap.
3. Cleanup levels None / Light / Medium / High, plus a style per app: Prompt (Claude, Code, Cursor), Email, Chat, Notes, Clean.
4. Backtrack: "Friday at 3, no actually 4" keeps 4.
5. Local context: app, window title and selection, used for spelling and style, never sent anywhere except the cleanup model.
6. Voice edit: "hey Loupe, ..." rewrites the selection. Presets: shorter, clearer, LLM prompt, translate.
7. Dictionary with auto-learn, and snippets.
8. Spoken file names become @path tags in Claude Code. "send it" presses Enter.
9. Paste with clipboard restore; Shift+Alt+Z pastes the last one.
10. History that keeps the original, undo AI, and stats (words, wpm, time saved).
11. Voice answers on LOUPE's question cards. Hush keeps muting Discord.

Skipped: meeting notetaker, scratchpad, focus mode, team features.
