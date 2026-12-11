# LOUPE release notes

One entry per release, in plain words. The version comes from package.json only.

## 0.3.16 (2026-12-11, pre-release)

- LOUPE can show Codex sessions as well as Claude Code ones. The welcome window's first step is now Link your agents, with a card for each, and Settings has the same cards under Agents. Link Codex adds LOUPE's hooks to `~/.codex/hooks.json` (backup first, other hooks stay); Codex asks you to trust them once.
- With both linked, pick a Main agent: its sessions sort first. Island rows get a small mark for each agent while Codex sessions are on it.
- Codex approvals show as cards. Allow and Deny work from LOUPE; Always is a plain Allow for Codex.
- Uninstalling LOUPE takes its hooks out of Codex's file too.

## 0.3.12 (2026-12-11)

- Mac: LOUPE updates itself, like on Windows. It downloads the new version in the background, checks its signature, and asks "LOUPE x is ready" with Restart to update or Later. No more downloading the zip by hand. Updating to 0.3.12 itself is the last manual download.

## 0.3.11 (2026-12-11)

- Dictation (Windows, off by default: Settings > Dictation). Tap Right Ctrl, talk, tap again, and the text pastes where you are typing. Whisper runs on this PC, nothing goes online. Cleanup by rules: fillers out, "no wait" corrections, capitals, a style per app; "send it" at the end presses Enter. Pick the key (LOUPE marks keys something else on the PC uses) and the mode (press to start and stop, or hold to talk). Esc cancels, Shift+Alt+Z pastes the last one, your clipboard comes back after the paste. Soft start and stop sounds. The three dots turn into a level meter while you talk and go red when the mic hears nothing. Pauses while Apex runs.

## 0.3.10 (2026-12-08)

- Windows: LOUPE can sit in the bottom right, as a small card above the taskbar, instead of at the top of the screen. Pick it under Where in the tray panel, in Settings, or in the new Where step of the welcome window. The card grows upward when a session needs you and steps aside while the tray panel is open.
- Every question and permission card has an In Claude button that opens the session in the Claude app. The card's buttons are bigger.

## 0.3.9 (2026-12-08)

- The island shows the three dots of the LOUPE mark instead of the dotted orb. They breathe when all is calm, circle while Claude thinks, hop while it works, and the middle dot turns cyan and pulses when a session needs you. Switching states never jumps.
- Left click on the tray icon opens a small panel: the Claude link, live sessions (click one to jump to it), switches for Questions, Permissions, Sounds and Hush, the version and Quit. Right click keeps a short menu.
- A Settings window holds everything else: where the island sits, glass, size, close delay, gooey motion, Processes, Start with Windows and the Claude link.

## 0.3.8 (2026-11-28)

- With the Hush app installed too, LOUPE takes Hush in: its Hush row turns on by itself, and the Hush app (1.7.0 or later) closes its own tray icon within a few seconds. One tray icon covers both. Turn off Hush in the tray keeps it off.

## 0.3.7 (2026-11-28)

- Windows: LOUPE can run Hush for you, so Discord mutes while you dictate with no second tray icon. Tick "Add Hush" in the tray. LOUPE downloads the signed Hush release, checks its signature, and shows Hush's status, Pause and Quiet mute in its own menu. Hush starts and stops with LOUPE and updates the same way LOUPE does.
- If the Hush app is already running, LOUPE leaves it in charge, so Discord is never muted twice.
- The tray menu is shorter: LOUPE's own settings (Where, Glass, Size, Sounds, Start with Windows and the rest) sit under one Settings row, and Hush is one row with its controls inside.
- First run: "Set up Discord keys" opens one small window for the two values Hush needs from your own Discord app.

## 0.3.6 (2026-11-28)

- You can see whether Claude Code is linked: the tray's first line says "Linked" with the time and session of the last event, "waiting for a session", or what is wrong. Not linked, the island stays visible and offers Link Claude or Repair link.
- Link Claude backs up Claude Code's settings, adds LOUPE's hooks without touching your other hooks, and sends a test event so "linked" means it really works. First run asks once.
- Mac: the hooks use node's full path, so they work when the Claude app is opened from the Dock.
- Releases stay hidden until they are signed, so an install never sees an update it would have to refuse.

## 0.3.4 (2026-11-25)

- Uninstalling LOUPE now cleans up after itself: the start-with-Windows entry, its settings folder, `~/.loupe` and its own hooks in Claude Code's settings (backed up first, other hooks left alone).
- Gives memory back sooner: a few seconds after every thread goes quiet, the island frees its cached memory instead of holding it for minutes.
- Updated parts: thinking-orbs 0.3.2 and koffi 3.3.8.

## 0.3.3 (2026-11-25)

- Status lines read in plain words: a row shows the step its thread is on (from the thread's own task list), or the last note Claude wrote, instead of "running cd" or a file name. Long lines are cut at a word.
- Calmer island: new text fades in, the pill stays on one thread instead of flipping between them, the orb keeps one look while a thread works, and rows in the open panel keep their place.
- Safer and steadier under the hood: a stray answer can never approve a permission, settings can't be half-written by a crash, logs and backups stay small, and errors go to a local log.
- The first run asks before starting LOUPE with Windows (or at login on a Mac), instead of turning it on by itself.

## 0.3.2 (2026-11-24)

- Electron 45, locked-down windows, ask before updating, private hook pipe.

## 0.3.0 (2026-11-21)

- Processes, and lighter on RAM and CPU.

## 0.2.20 (2026-11-21)

- Smoother orb, Other answers, ready and recent rows, drag and glass.

## 0.2.19 (2026-11-19)

- Quieter panel, active threads in two columns, held questions answer on LOUPE.

## 0.2.18 (2026-11-19)

- The panel closes when the cursor leaves fast; questions answer in Claude or on LOUPE.

## 0.2.17 (2026-11-19)

- Answer questions in Claude or on LOUPE, quiet while Claude is in front.

## 0.2.16 (2026-11-12)

- Mac asks for Accessibility once, then points to the fix in the tray.

## 0.2.15 (2026-11-06)

- Hook check on launch, click to close, plain status text.

## 0.2.14 (2026-11-04)

- Answer questions on LOUPE, released to the thread after 2 min away.

## 0.2.13 (2026-11-03)

- Dock to the bottom of the screen above (tray > Where).
