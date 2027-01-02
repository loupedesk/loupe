# LOUPE release notes

One entry per release, in plain words. The version comes from package.json only.

## 0.3.38 (2027-01-02)

- Question cards are shorter: the question, one line on why Claude asks, and one line per option. More shows the rest.
- Undo for 5 seconds after you submit an answer to a question.
- "1 of 3" when more than one prompt waits.
- Optional: questions can also show on your own task board, so you can answer from another device. Off unless you set its address (README, "Task board").

## 0.3.37 (2027-01-01)

- Errors now say what happened in red, with one next step.

## 0.3.36 (2026-12-31)

- Windows: LOUPE opens again by itself after an update, even when Windows Explorer is stuck. The 0.3.35 update could leave it closed.

## 0.3.35 (2026-12-30)

Safer approvals. Update if you answer prompts on LOUPE.

- A permission card stays until you answer it. A newer prompt waits behind it, and a card that just appeared ignores clicks for half a second, so a double-click can't approve the next one.
- The card shows the whole request: file edits, plans and every detail a tool was given. It scrolls, with "More below" until you reach the end.
- Always shows the exact rules it adds and where they apply before you can click it.
- Another program can no longer show a card that answers a different prompt.
- If LOUPE can't open its connection to Claude, the island says so, with Try again.

## 0.3.34 (2026-12-28)

- Windows: no cue sounds while ZLEEP has the screens blacked out. The island still shows as usual, and sounds come back when the screens wake.

## 0.3.33 (2026-12-27)

- Windows: dictation no longer sits on Transcribing while the computer is busy. Whisper now runs ahead of other work, so a short clip takes a few seconds even with the CPU at full load.

## 0.3.32 (2026-12-25)

- Windows: Move island in Settings > Position. Drag the island anywhere on its screen; it snaps to the edges and the middle (hold Alt to drag freely). Done or Enter keeps it, Esc puts it back. The panel opens toward the middle of the screen, so a card at the top opens downward. Works with Lock position on.

## 0.3.31 (2026-12-25)

- Settings: two Glass sliders replace the Clear, Dark and Solid buttons. See-through sets how much of the desktop shows through the island. Blur frosts the desktop behind it (Windows 11, off by default). Presets: Clear, Dark, Solid and Frosted. Your old Glass choice carries over.

## 0.3.30 (2026-12-24)

- Windows: LOUPE no longer shows as a running app in docks such as JG Shell. It stays out of the taskbar and Alt+Tab too.
- Windows: drag the bottom-right orb anywhere on its screen and it stays there, even when a dock appears or changes size. Lock position (tray menu, or Settings > Placement) keeps it from moving. Reset in Settings puts it back in the corner.

## 0.3.29 (2026-12-22)

- Mac: no more empty grey panel stuck at the top of the screen after the main display changes. The frosted backing now hides whenever the island reloads.

## 0.3.28 (2026-12-22)

- On a small Mac screen the island no longer covers menus or menu bar icons: it folds to its orb beside the notch, and hovering the orb opens the panel.

## 0.3.27 (2026-12-20)

- Muse shows on the island: it writes its turns and questions to D:\Dropbox\MUSE\status.jsonl and LOUPE shows them as sessions.
- After a monitor or setup change the island finds its way back: it re-places itself once the screens settle, on wake and unlock, and snaps back if it ends up off screen.

## 0.3.26 (2026-12-18)

- Hush now ships inside LOUPE, so LOUPE no longer downloads it.
- Hush 1.8.1: with Quiet mute on, a Discord mic volume left at 0 is put back to your normal volume within 3 seconds.

## 0.3.25 (2026-12-18)

- Hush setup: "Set up with Claude" on the Hush card opens Claude in a terminal to do the Discord steps in your Chrome. LOUPE catches the Client ID and secret from the clipboard, saves them and starts Hush. "Do it myself" opens a guide with Discord's developer page beside the steps.
- Add-ons that fail (Hush, Dictation) show the error with "Fix with Claude", "Retry" and "Copy details".
- Settings, Island: the Top preview is a notch tab hanging from the top edge again. It rendered as a tall black block because the bottom-right placement rules overrode it.

## 0.3.24 (2026-12-16)

- Hush installs on Windows when the system refuses to rename the download in place (EXDEV): LOUPE copies it instead (#81).

## 0.3.23 (2026-12-14)

- Dictation: the speech model (about 840 MB) unloads after 10 minutes without dictation and reloads when you press the key. It loads in about 0.35 s while you talk, so the first clip after a break is not slower.

## 0.3.22 (2026-12-14)

- Settings, Island: grouped into Placement, Appearance, Show on the island and Behavior, with a live preview you can hover, click and send a test notification to.
- Look: at the top, Pill or Dot; in the bottom right, Dot or Card.
- New: Screen (main, another display, or the one with the mouse), Size on the Mac too and a Large size, a needs-you color, Project / Step / Count switches, open the list on hover or click, and Hide when idle.
- Windows, bottom right: the island steps left of a notification while it shows, then slides back. Costs well under 1 ms every 0.7 s.

## 0.3.21 (2026-12-13)

- Mac without a notch: back to the orb in the bottom right, the same distance from the right and bottom edges. Hover it to see what is running now; click it for every session, with the panel growing out of the corner.

## 0.3.20 (2026-12-13)

- Mac without a notch: the island in the bottom right is the full session card again, not just the round orb.

## 0.3.19 (2026-12-13)

- Windows: the island no longer jumps or folds for a second after it closes, for example when you click to answer in Claude or with a long Processes list.
- Mac: LOUPE runs Hush too, so Discord mutes while you dictate with one menu bar icon. Turn on the Hush tile in the panel. LOUPE downloads the signed Hush release (1.8.0 or later), checks its signature and runs it on the Mac's own Python 3. Right click has the same Hush row as Windows: Pause, Quiet mute, Discord keys and updates.
- With the Hush menu bar app installed too, LOUPE takes Hush in once, and the app (1.8.0 or later) steps aside within a few seconds.

## 0.3.18 (2026-12-12)

- Windows, island in the bottom right: alerts (like "LOUPE is ready") now sit just above the session card, not halfway up the screen.

## 0.3.17 (2026-12-12)

- Mac on a screen with no notch (an external display): no more fake notch with the project and status spread apart. Where in the tray picks Bottom right (the default) or Top.
- Bottom right: the orb alone in the corner while you work. A session that needs you opens its card there.
- Top: one pill with the orb, project and status, the height of the menu bar. While an app is full screen it moves to the corner, so it never covers the app's toolbar.
- The MacBook on its own keeps the notch. LOUPE switches shape when you plug in or unplug a display.
- Fixed a crash when a display changed while LOUPE was quitting.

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
