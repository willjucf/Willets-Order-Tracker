; Included by electron-builder (package.json -> build.nsis.include).
; The Electron window can be closed while its bundled backend keeps running for a
; moment (or is orphaned after a crash). A running backend locks
; resources\backend\order-tracker-backend.exe, which makes an upgrade or uninstall
; fail with "cannot write file". Stop it first. The name is unique to this app, so
; this never touches anything else.
!macro customInit
  nsExec::Exec 'taskkill /F /T /IM order-tracker-backend.exe'
!macroend

!macro customUnInit
  nsExec::Exec 'taskkill /F /T /IM order-tracker-backend.exe'
!macroend