# Hush inside LOUPE

This folder is the source of Hush, the Discord mute add-on LOUPE runs headless. It was copied in from the standalone Hush
project (v1.8.1, python). LOUPE now ships it, so the Hush add-on no longer downloads anything.

- `VERSION` in `hush.py` is Hush's own number, separate from LOUPE's. `PUBKEY` and `HELLO_N` stay as they are: standalone Hush
  copies still self-update from the `loupedesk/hush` releases and check them against the same signing key.
- Windows: `npm run build:hush` (also the first step of `npm run release`) runs `scripts/build.py` with PyInstaller into
  `dist/Hush.exe` and writes `VERSION.txt`. Set `HUSH_PYTHON` to a Python with `requirements.txt` and pyinstaller installed,
  or it uses the MIC MUTE venv. electron-builder copies both into `resources/hush`, and `scripts/check-pack.js` fails the
  release if `Hush.exe` is missing there.
- Mac: no build. The installer carries `hush.py` as is, and LOUPE runs it with the Mac's own python3.
- `hush.js` in the repo root runs the bundled copy when it exists. Without it (a dev run, an old install) it downloads the
  signed release as before.
- `python hush/test_hush.py` runs Hush's own checks. On Windows it needs comtypes, so it is not part of `npm test`; CI runs it
  on the Mac runner.
- `loupedesk/hush` stays up as the update feed for standalone copies. Change Hush here, then publish a release there when a
  standalone version should get it.
