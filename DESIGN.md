# DESIGN.md

## Direction (locked 2026-11-20; change only with Julian's yes)
- **Subject:** A black island at the top of my main display that mirrors live Claude Code sessions, approvals and questions. Glanceable, never takes focus. Little text, straight to the point.
- **Palette (60/30/10):**
  - 60% base: `#101114` island (opacity set by the See-through slider, default 18: working 1 − see, idle its square, open nearly solid; `#000` in the Mac notch, `#050506` docked)
  - 30% support: `#151517` tile, `#26262a` line
  - 10% accent: `#5fc3d3` cold cyan, only for needs-you and the primary button (hover `#79d3e0`, ink on it `#061214`)
  - Text `#ececec`, muted `#a6a6ac`, faint `#939399` (lifted 2026-11-24 to pass 4.5:1 over a white desktop, `node scripts/checks.js UX-2`), danger `#9a4a4a` (deny and error fills, white ink, added 2026-11-20), red `#e8736b` (error words, added 2027-01-01).
- **Type:** Segoe UI Variable 13/1.4 body (system-ui / -apple-system in the notch); row names 12.5/500; questions 13.5/500 at 1.35. Cascadia Mono 10 to 12 for code and meta, as one `--mono` variable.
- **Layout:** Open panel 404 px. Bottom corners 16 collapsed, 18 open; tile 14; rows and options 9; code 8; pills 999. Session grid 2 columns, gap 2. No borders, no shadows. Desktop blur only through the Blur slider (Settings › Appearance, added 2026-12-22): a native acrylic window under the island on Windows 11, fixed blur, the slider sets how much of it shows; off by default. A web page still cannot blur the desktop. Gooey SVG filter on the orb.
- **Motion:** Web Animations plus a canvas orb at 30 fps. Ease `cubic-bezier(.32,.72,0,1)`. Panel open 520 ms, close 440 ms; content fades in 420 ms after 110 ms from translateY(-4px) scale(.98), fades out 120 ms first on close. Goo drop 640/700 ms. Reduced motion: orb still, fold snaps, panel morph skipped.
- **References:**
  - `mock.html`, `mock-dock.html`, `orb-mock.html`.
  - thinking-orbs (MIT): the dotted orb.
- **Never:** Long text. A second accent. Glow. Cyan for anything other than needs-you and the primary action. Taking focus.

## Tokens
CSS custom properties that match the direction. Mocks and the app both use these.

```css
:root{ /* index.html */
  --tile:#151517; --line:#26262a;
  --fg:#ececec; --dim:#a6a6ac; --faint:#939399;
  --accent:#5fc3d3; --accent-hover:#79d3e0; --accent-ink:#061214;
  --danger:#9a4a4a; --red:#e8736b;
  --sans:"Segoe UI Variable","Segoe UI",system-ui,sans-serif;
  --mono:"Cascadia Mono",Consolas,ui-monospace,Menlo,monospace;
  --ease:cubic-bezier(.32,.72,0,1);
}
```

## Standing checks
One line each, checked on every mock and build:
- Keyboard and screen readers reach every prompt through the Claude thread, not the island (accepted risk until 2027-11-23, BASELINE A11Y-1 to 7). A change that makes the island take focus revisits it.
- Tap targets at least 44 px; text contrast at least 4.5:1 on an open tile over a white desktop (`node scripts/checks.js UX-2`).
- No em dashes in any copy.
- Status lines are plain words: the thread's task-list step, else Claude's last note, else a plain noun ("editing code"). Never a command or file name; cut at a word (`node sessions.js`). The pill stays on one thread, rows keep their place, text changes fade (2026-11-25).
- A question card reads in one look: the question, one line on why it asks, one line per option. The picked option, or all of them after More, show in full. No why line when Claude gave no reason. "1 of N" when more wait (2027-01-02).
- Submit on a question holds the answer 5 s: the card turns into "Sent" with Undo. Permissions go at once.
- Check Windows and the Mac notch.
- Kill and other destructive buttons use `--danger`, never cyan; each kill asks once in place (no dialog).
- Processes rows are one line (28 to 32 px, mouse only, Julian asked for a compact panel 2026-11-21); keep lists to one line per item and open details on click.
- A bad Claude link (not linked, needs repair, no node) shows on the island like a needs-you and stays visible: cyan words when it is not linked yet, red words and the red dot when it failed (2027-01-01). A working link shows only in the tray's first line (2026-11-28).
- Alerts, update progress and the tray menu are LOUPE's own cards (`popups.js`, `popup.html`, mock `mock-ui.html`), never `dialog.showMessageBox` or a native `Menu` (2026-12-11).
- Windows, where you put it (Move island in Settings, or dragging the corner card): the card goes anywhere on its display and opens toward the middle (it hangs from the side that faces it). Move mode shows a dashed edge with Reset and Done (cyan, the primary action; 32 px, mouse only like the Processes rows), snaps to 8 px inside the edges and to the middle within 12 px (Alt drags free), and stays closed while moving. Esc puts it back. Mock: `mock-move.html` (2026-12-25).
- A permission card shows the whole request and, above the buttons, the exact rule and scope Always would add; Always stays off until all of them have been on screen. Text that runs past its box scrolls and says More below. The card on screen stays until it is answered or withdrawn, and a card that just changed ignores clicks for half a second (2026-12-30).
- Errors (2027-01-01): one sentence on what happened, one on what it means, LOUPE in the first person. Raw output folds under Details where there is room (not pills, menus or the kill line). At most one next step; OK, Close and Not now don't count. Name a cause only when the code checked it, else keep the original text. The headline is `--red`, the next-step button is filled `--danger` with white ink; on a white tile the words use `--danger`. Setup that was never done (not linked, no Discord keys) is not an error and stays cyan or plain.
- Nothing animates or polls while idle unless it shows: state is sent only when it changes, background checks only while their feature is on.
