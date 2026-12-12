# Stage handoff, #1850 stage 2 (self-registration)

- Change: `src-tauri/src/appimage_register.rs` (new, called from `lib.rs` setup on Linux), decision MC-11300 in `Agents/mc/1850.md`. Stage 1 (MIME XML in the AppImage, PR #1856) is merged.
- Tests: `cargo test --lib appimage_register` 4 pass on Windows (pure parts). The Linux-only `run`/`write_registration` are not compiled on this host; CI bundle-smoke compiles them.
- Owed hardware: on a Linux desktop run the bare AppImage, accept the dialog, then `xdg-mime query filetype x.risum` and open a file from the file manager; decline path and moved-AppImage refresh. Linux arm64 never run.
- Open: dialog text is English only.
