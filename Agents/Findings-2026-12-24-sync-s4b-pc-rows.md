# #410 S4b owed PC rows D2, D3, D11 on the desktop sandbox (#2855), 2026-12-24

Observations plus verdicts for the PC rows recorded as owed by MC-15738. Docs only: no application code changed. Raw evidence (JSON captures, request logs, memory samples, screenshots, the isolation proofs) stays in scratch under `%TEMP%\risu-b715\syncrows\evidence\` and is not committed. Verdicts are the ticket session's own. It ran the rows itself; there was no device lease or device-runner subagent (no phone was involved), which differs from the issue's wording.

## What was run, on what

| Item | Detail |
|---|---|
| Code | `origin/main` `fe7c041d2`, worktree `claude/syncrows`, no tracked file modified. |
| Build | Tauri **debug** build (`cargo build`, dev profile `opt-level=2`), page served by the Vite dev server on port 5391. Not a release or production `dist` build, so timings are not release timings. |
| Identity and isolation | Build-time override gave the exe the identifier `io.github.yor42.risutanium.syncrows`; each of two profiles was launched with its own `USERPROFILE` under the scratch folder. SHA-256 of the exe `B5291CD1F71B7CEB4BDD0E64C185E8DECA1DD9C5B9168065F74A1309A1F9C631`. |
| Containment | CDP on loopback (A 9461, B 9462), WebView2 host-resolver rules and a dead proxy for everything but localhost. Covers web-view traffic; native-side requests were not observed. |
| Proof | Before the first start and after the last run: installed profiles' file counts and newest write times unchanged, no `syncrows` folder in the real `%APPDATA%` or `%LOCALAPPDATA%`, the Dropbox root and the scratch folder do not contain each other, no `Run` key mentions risu, the `risutaniumlocal` protocol still points at the installed exe, no risu process left. |
| Sandbox | One local folder, synthetic password, synthetic data only. The dev-only driver `src/ts/drive/sync/devSyncSandbox.ts` for roots, push, pull and recover; `initFolder` for the folder init; the app's own folder dialog, answered by window messages, for binding. |
| Synthetic data | A: 3 characters with 3 chats each, 4,997 referenced 4 KiB assets and 50 inlays, later 30,000 assets. B: its own "beta" characters, assets and inlays; a second, fresh B profile for the join case. |

### Harness controls, and what they change

- A hook on the page's `fetch` (Tauri's IPC transport) logs every `sync_folder_*` request and can hold one command. Held commands lengthen the window in which a user can act.
- For every recovery, the harness made the native `sync_folder_view` call just before `sync_folder_pull_drop` (see F1). Every recovery result below was obtained with that shim.

## Where the row text and the merged code differ

- **D2 "join/replace":** the S4b driver asks nothing. `pull` replaces local data without confirmation; the choices belong to S5.
- **A2 "B keeps saving during the additive phase":** a save is accepted and kept, and it stops that pull with `saved`. The user has to run the pull again.
- **No init or pick in the driver:** both were done as above.
- **No page caller or UI yet (S7):** the driver shows no progress card. What D11 observed is the S4b commit path as this driver runs it; the product entry point does not exist.

## Verdicts

| Row | Verdict | One line |
|---|---|---|
| D2 replace while saving | PASS (finding F1) | A save during the fetch stops the pull with `saved`; B's edit is kept, nothing is committed. |
| D2 join while saving | PASS | Same stop on a profile that had never synced; after recovery the join completes. |
| D2 W1 timing with `flushOwed` | MEASURED | 4.25 s and 4.56 s at 4,997 referenced assets, 25.2 s at 30,000. |
| D3 append, push, pull | PASS | Two new packs and one snapshot; B's content digest equals A's. |
| D11 pull while typing | **FAIL** (finding F2) | Typing during the fetch is safe. Typing into the description after the tab hold is accepted and then lost. |

## What each row showed

### D2, join and replace

- First join of B, with no save: content digest afterwards equalled A's (`4ef378c13099952e`), 4,997 asset references with none dangling, B's own 200 assets still on disk (5,197 files).
- Replace with a save during the fetch (held at `stage_objects`): `stopped`, code `saved`, "The commit key moved since the pull decided." The request sequence has no `pull_committing`. B's appended message survived, the base record did not move, the pending pull was kept.
- Join with a save during the fetch, on a fresh profile with one local character: same `saved` stop, no commit, the local character still there with a content digest that reflects the edit, the fetched assets and inlays already on disk. After recovery a second pull joined: B's digest `a7acc79a2434a97f` equalled A's, 4,997 references, none dangling.
- Neither successful pull asked anything. In the join, B's local characters were gone; in the replace run, the message B had appended and saved was gone. That is the S4b behaviour; the ask is S5.

### D2, W1 timing

Each measurement is one W1 (`sync_folder_pull_flush`) request, taken after an interrupted pull and its recovery, so `flushOwed` was set.

| Referenced assets (plus 50 inlays) | W1 | Committing to advance | PC load |
|---|---|---|---|
| 4,997 | 4,558 ms | 340 ms | about 35% CPU, 7 node/cargo/java processes (session note, no capture) |
| 4,997 (repeat) | 4,248 ms | 307 ms | no build running; 31% CPU, 3 node processes just after (session note, no capture) |
| 30,000 | 25,229 ms | 364 ms | no build running; CPU samples 5 to 35%, 1 node process before the run |

For comparison, the first additive pull of the 30,000-asset state (25,003 new assets) spent 21,000 ms in its W1.

- **Extrapolation, not measured:** a straight line through the 4,997 repeat and the 30,000 point gives about 0.84 ms per asset, so about 6 minutes at the maintainer library's 451,832 assets. That is beyond R2's "seconds to tens of seconds" soft bar. The assets here were 4 KiB files on one PC. W1 runs before the tab hold, so saves continue during it (and a save then stops the pull).
- **R1 (memory) diagnostic:** summed working set of B's app and WebView2 processes, sampled about every 0.7 s. Additive pull of the 30,000-asset state: 1,025 MB at the first sample, 1,867 MB peak, 1,040 MB at the last. `flushOwed` pull at the same size: 1,138, 1,463, 1,033 MB. Working sets count shared pages more than once, and the figures cover one synthetic shape with small characters.

### D3, append, push, pull

- A appended one message and pushed (2.0 s). The folder gained exactly two packs (each `.rtp` with its `.rti`; 4,618 and 181,294 bytes) and one snapshot (19,125 bytes), as A3 says.
- B pulled: its digest equalled A's new state (`eec54309b7ff6bad`), the base moved to the new snapshot, no pending pull, no W1 or W2 request, `pull_committing` to `pull_advance` end 309 ms.
- A4's "previous state in `retained`" was not inspected.

### D11, pull while typing

Text was typed into the open character's description and into the message composer with a real mouse click and `Input.insertText` over CDP.

| Held at | Phase | Result |
|---|---|---|
| `stage_objects` | fetch, no tab hold | Pull stopped `saved`; both texts kept; nothing committed. |
| `pull_committing` | after the tab hold and re-checks, before the commit | No overlay or busy card; both fields accepted text; the pull committed and relaunched; the description text was gone. |
| `pull_advance` | after the commit | Same: accepted with no block, gone after the relaunch. |

The discriminating run is `pull_advance`: B already equalled the target there, so only the text typed during the hold could disappear. The earlier `D11A-DESC` text, saved during the fetch-phase case, also vanished in the `pull_committing` run, but a replacing pull discards saved local edits anyway, so that run alone does not show the hold window caused its loss.

The composer text was also gone after each relaunch, but a plain `location.reload()` with no sync involved clears an unsent composer draft too, so only the description loss counts against the pull.

## Findings (ticket proposals for lane A)

### F1: recovery cannot succeed because no caller reads a folder view

- **Observed:** `recover()` returned `stopped` / `order`; `pull_drop` failed; the record kept the pending pull and set no `flushOwed`; the next pull returned `stopped` / `pull-pending`. With the view shim: `dropped`, pending cleared, `flushOwed: true`.
- **Source:** the native pull commands require a run view in the session (`stop_stale` in `src-tauri/src/sync_folder/pull.rs`). Neither `pullRecover` nor `devSyncSandbox.recover()` reads one. The TypeScript fake's `stopStale` does not require a view, so the tests cannot catch it.
- **Effect:** a stopped pull cannot be cleared through today's only caller. No data loss. Any S5/S7 caller meets the same unless it, or `pullRecover`, reads a view first.
- **Proposed:** `pullRecover` reads the view itself; the fake enforces the native rule; a test fails without it.

### F2: input typed while a pull holds the tab is silently lost

- **Observed:** as in the D11 table. The window was stretched with a held request; in an unheld pull it runs from the unsaved-edits check after the tab hold to the relaunch. In unheld runs `pull_committing` to `pull_advance` end took 307 to 629 ms; a large replacing phase could lengthen it (inferred, not measured).
- **Effect:** data loss of whatever the user types in that window, with no notice. O-S7-1 covers only kept holds, not this normal path.
- **Proposed:** the S7 caller blocks page input from the moment the hold is acquired until the reload (or the hold itself does; the `.rtb` restore install raises a wait overlay with `alertWait`, though whether that also blocks keyboard focus was not checked), with a test that typing during a held commit is refused.

Both were sent to the #2585 (sync5) session when observed.

## Limits

- Debug build and Vite dev server, Windows only, one PC, small synthetic assets and short characters.
- Not exercised: ChroMemory vectors and other side stores, the S5 ask and divergence paths, kept-hold outcomes (`unconfirmed`, `replace-failed`), a kill during a pull, a real cloud-synced folder.
- D11 typed into the character description and the composer only.
