# Stage handoff, #1850

- Change: `src-tauri/tauri.linux.conf.json` adds `bundle.linux.appimage.files` (MIME XML); `bundle-smoke.yml` builds deb+AppImage and checks the XML in both; `src/ts/android/fileAssociations.test.ts` guard now covers `appimage`. Decision: MC-10840 (`Agents/mc/1850.md`).
- Tests: `src/ts/android` (26 files, 669 tests) pass locally. The AppImage content proof is the bundle-smoke run on the PR.
- Owed hardware: on a Linux desktop, integrate the AppImage (AppImageLauncher/appimaged) and run `xdg-mime query filetype x.risum`; run the bare AppImage to confirm it still does not register (expected limit). Linux arm64 never run.
- Open: whether to add first-run self-registration (maintainer decision); until then a bare AppImage does not register, so the PR says Refs, not Closes.
