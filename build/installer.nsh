; Uninstall cleanup (EXIT-2). Skipped when an update runs the old uninstaller.
; LOUPE.exe --uninstall takes LOUPE's own hooks out of ~/.claude/settings.json (backup first) and removes ~/.loupe
; (uninstall.js); the Run value is the login item; nsis.deleteAppDataOnUninstall removes %APPDATA%\LOUPE.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    ExecWait '"$INSTDIR\LOUPE.exe" --uninstall'
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "com.juliangigola.loupe"
  ${endIf}
!macroend

; An update opens LOUPE again itself. The stock step after this asks Explorer to, once, and when Explorer is stuck
; LOUPE stays closed (2026-12-30). If both work, the second copy leaves at once (main.js requestSingleInstanceLock).
!macro customInstall
  ${if} ${isUpdated}
  ${andIf} ${isForceRun}
    Exec '"$INSTDIR\LOUPE.exe" --updated'
  ${endIf}
!macroend
