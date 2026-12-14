# MC entries of the smalltools session (block 11900-11909)

## MC-11900 - #2041 scene fixture: port option and marker scope (2026-12-14)

Decision by the session (routine tooling, Tier 0): `make-chat-scene-fixture.mjs` gains `--mock-port <1-65535>` (writes `http://127.0.0.1:<port>/v1/chat/completions`; refused together with `--mock-url`). The reply-marker finding (P7) is not a defect of the scripts: only the C664 R1 character carries the Lua rewrite `[mock-reply]` to `[mock-r3ply]`; the device runs used N30 and N300, which show the plain marker. The manifest now says so per character (`rewritesReplyMarker`). Acceptance script extended; no app code changed.

## MC-11901 - #2051 who decides the Save sheet's name clash (2026-12-14)

Source trace: the app passes only `defaultPath` (suggested name) to `save()` (`src/ts/downloadFile.ts`; the rtb writer opens the picked `content://` document). `tauri-plugin-dialog` 2.8.1 (Cargo.lock) launches `ACTION_CREATE_DOCUMENT` with `EXTRA_TITLE` (`DialogPlugin.kt` `saveFileDialog`). Whether an existing file is renamed, replaced or asked about is decided by the system document sheet and the storage provider, not by app code. The app has no clash check and no hook for one on a `content://` target. Recorded as a finding; a fix would be a new product behaviour (an own unique-name step), so it is the maintainer's call (see the PR).

Maintainer answer (2026-12-14, AskUserQuestion): replacing a same-named file in the system Save sheet is acceptable; no app change. #2051 is closed by hand by the maintainer (Refs, not Closes).
