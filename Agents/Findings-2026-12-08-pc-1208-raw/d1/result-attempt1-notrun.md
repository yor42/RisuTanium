NOT RUN

## Summary
Pre-launch profile check failed the brief's stop condition. No exe copied, nothing launched, nothing touched.

## Observations (read-only, exact-path listings)
- build.log: `Finished release ... 4m 55s`, `== tauri exit 0`. Exe present in dev-pc-1208 worktree target, 103397888 bytes, mtime 2026-12-08 11:57:32 (sha256 not computed, not copied).
- No RisuTanium process; port 9961 free.
- LOCALAPPDATA\io.github.yor42.risutanium (created 2026-11-16 18:06:54) top-level entries:
  - `.folder-roots` (directory, created 2026-12-05 20:09:56; holds `roots.json`, 18 bytes) - UNEXPECTED
  - `EBWebView` (directory, 2026-11-16) - expected
  - `.cookies` (file, 2026-11-16 18:06:54) - UNEXPECTED
- No `.folder-roots.json` file exists at that level.
- APPDATA\io.github.yor42.risutanium (created 2026-11-16): assets, consent, database, inlays, modeldata, store2, store2-commit, store2-owner, store2-sweep (listed only to check creation date; consent dir created 2026-11-17, store2-commit 2026-12-07).

## Blockers
Brief allows only EBWebView and `.folder-roots*` names. `.cookies` is outside that; `.folder-roots` is a directory (matches the glob, but is a folder with a roots.json, not the file the row expects, and dated 2026-12-05, i.e. someone used the profile after 2026-11-16). Orchestrator should confirm these are acceptable sandbox content, then re-dispatch.
