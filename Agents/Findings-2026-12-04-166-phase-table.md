# Findings 2026-12-04: #166 per-phase table of the 1.27 GB .bin import (Note 9, measurement build)

`Refs #166` (the issue is closed; no closing keyword). Docs only: no application code, no pass/fail decided. The maintainer asked for a non-blocking per-phase table of where the import time goes on current main. The raw numbers come from one device-runner run (it records, it does not judge). Times in the tables are derived by this session from the runner's ring records; the derivation is shown so each can be rechecked.

## What was measured

| Item | Value |
|---|---|
| Source | `origin/main` at `87f9dc38a` (merge of PR #1292), built in an isolated detached worktree, build tree `dirty=false` (`git status` showed only CRLF churn on `AndroidManifest.xml` and `gradlew`, `git diff --ignore-cr-at-eol --stat` empty) |
| Build | MEASUREMENT build: `build-apk.ps1 -Kind release -Measure` (`VITE_RISU_MEASURE=1`), not for the release key. Unsigned sha256 `6AE1E39B1B3F0038B1176B3E5A95E96881B413E45E7F731FF27DA0F790B4312F`; test-key signed by `sign-install.ps1` (signed sha256 as reported by that script `87D7B481CD837FC0E30BDAEA39FA2A34FCB451AB698405C6EF9F7899A22C18FA`, test key `69c387cd...`). The device `base.apk` hash was not read back: the runner had no allowed adbg form for it (the install step itself reported `Success`, `debuggable=False`) |
| Measure key | `localStorage` `risu-measure-import` set to `on` over CDP before the import, read back `on`. Without it the ring records nothing (batch A, `Agents/Findings-2026-12-04-phone-batch-a.md`) |
| Hardware | Samsung Note 9 (SM-N960N), Exynos 9810, Android 10, WebView 156.0.8078.47; phone 1 `29f3cde9193f7ece`; Wi-Fi off (`net-status` `wifi_enabled=off associated=no` at start and end); synthetic data only |
| Fixture | `m2-mix18k.bin`, 1,331,537,701 B (1269.9 MiB), 18,101 entries, 485 characters; pushed in 46.2 s, device SHA-256 verified at push |
| Starting state | fresh `pm clear`, language/onboarding page, "no saved data" notice, empty profile; battery 29.5 C |
| Runs | one (a second was not run: the ring never recorded an import end, so the first run did not finish clean in the brief's sense, and the phone time was already used) |
| Lease | `phone-166-phase` runs: build slot, then `p166-phone` (phone 1), helper `end` exit 0, released, `needsReset=false` |

Raw run (not in the repo): `%TEMP%\risu-p166dev\p166-result.md`, with `ring-poll.jsonl`, screenshots and `adb-commands.log`.

## Method limits that shape the table

- The ring `__risuImportPhases` lives in page memory, and its `t` is `performance.now()` since page start. The import ends with a page reload, so the ring is lost; a CDP poller read it about every 1.2 s and kept every new record. The poller saw `t=165567 ms` as its first record at 02:55:13.23 UTC, so the page clock maps to UTC as origin about 02:52:27.7. Later records were first seen up to about 3.7 s after their mapped time (poller tick lag).
- No ring record exists after `import commit start` (the ring has no commit-end mark). The last old-page tick was 03:03:59.9 UTC and the first answered tick on the reloaded page 03:04:17.8 UTC, so the reload, and with it the end of the commit, lies in that 17.9 s window. The commit duration below is a range, not a ring value.
- The confirm box ("about 15 min on a mid-class phone", 18,101 files, needs about 2 GB free of 103.3 GB, about 52 MB of data excluding images) was first seen in a screenshot at 02:57:08.5 UTC and accepted at 02:57:16.2 UTC. When it appeared between `scanned` (02:55:27.9) and 02:57:08.5 is not known (no screenshot between 02:55:13.8 and 02:57:08.5), so its wait is between 8 s and about 108 s; the rest of that stretch is unmarked work. The wait is the agent's tap latency, not import work.

## Per-phase table (one run)

Start is the picker tap, 02:55:09.0 UTC. UTC columns are mapped from the page clock (origin 02:52:27.7). Total is the picker tap to the reload: 548.8 s (9 min 09 s; the reload bound is the 17.9 s window above, so the total is 530.9 to 548.8 s). Shares use 548.8 s and, for the commit, its upper bound 297.1 s.

| Phase (ring marks, in order) | Start (UTC) | End (UTC) | Duration | Share of total |
|---|---|---|---|---|
| Before the first ring note (picker tap to `native check`) | 02:55:09.0 | 02:55:13.2 | about 4.2 s | 0.8 % |
| Native check (118 headers, 29 reads) to `measure cross-check` / `scanned` (18,101 entries agreed) | 02:55:13.2 | 02:55:27.9 | 14.6 s | 2.7 % |
| `scanned` to `database decoded`, containing the confirm box wait (visible by 02:57:08.5, tapped 02:57:16.2; wait 8 to about 108 s) and unmarked work | 02:55:27.9 | 02:57:24.6 | 116.8 s | 21.3 % |
| `held listing, 0 keys` and `native route: copy started` (18,101 entries, 1 worker) | 02:57:24.6 | 02:57:25.1 | 0.5 s | 0.1 % |
| **Native asset copy**: 18,101 entries, `written 18000 present 0 invalid 0` | 02:57:25.1 | 02:58:54.6 | 89.5 s | 16.3 % |
| `assets copied`, `loading backup`, `import base index start` | 02:58:54.6 | 02:58:54.7 | 0.05 s | 0.0 % |
| Base index (24 units, 22,226 bytes) | 02:58:54.7 | 02:58:54.8 | 0.09 s | 0.0 % |
| **`base indexed` to `import repaired`** (no mark in between) | 02:58:54.8 | 02:59:18.6 | 23.8 s | 4.3 % |
| `repaired` to `resolved` to `stream prepared` (10,234 units) to `decoded` | 02:59:18.6 | 02:59:20.5 | 1.8 s | 0.3 % |
| `decoded` to `import commit start` | 02:59:20.5 | 02:59:20.7 | 0.2 s | 0.0 % |
| **`import commit start` to the reload** (no ring record in between) | 02:59:20.7 | 03:03:59.9 to 03:04:17.8 | 279.2 to 297.1 s | 50.9 to 54.1 % |

Sum check (page-clock differences): the intervals before the commit add to 251.65 s, and 02:55:09.0 + 251.65 s = 02:59:20.65 UTC, equal to the mapped commit start (02:59:20.68).

Taking out the confirm box wait (8 to about 108 s) leaves import work from picker tap to reload of about 441 to 541 s (7 min 21 s to 9 min 01 s), within the same 18 s reload bound.

## What dominates

1. **The commit after `import commit start`: about 4 min 39 s to 4 min 57 s, 51 to 54 % of the total (52 to 67 % of the import work once the confirm wait is taken out, depending on how long the box waited).** The ring has no mark inside it. In batch A the "file copy" sheet (the label of the final step) lasted about 7 min 19 s; this run's sheet text was not captured, so which UI step the commit maps to is not shown here.
2. The native asset copy of 18,101 entries: 89.5 s (16.3 %), with 1 worker.
3. The 23.8 s between `base indexed` and `import repaired`, which also has no mark inside.
4. The confirm box wait (8 to about 108 s) is not import work; the rest of the `scanned` to `database decoded` stretch (up to about 109 s) is unmarked and may be real work.

Everything else together, apart from that stretch, is about 21 s.

## Comparison with batch A (same fixture, same phone; batch A built `215978d8f`, this run `87f9dc38a`; `git diff --name-only` between them touches only `src/lib/Studio/**`, `src/ts/studio/**`, ChroMemory and test files, none under `src/ts/drive`, `src/ts/storage` or `src-tauri`, where the import code lives; that the import path is unaffected is an inference from the file list, not a test)

| | Batch A (no ring) | This run (ring on) |
|---|---|---|
| Picker tap to reload | about 8 min 38 s (resolution about 15 s) | about 9 min 09 s (reload bound +/- 18 s) |
| Final "file copy" step | about 7 min 19 s (start bound +/- 15 s) | commit to reload 4 min 39 s to 4 min 57 s; a sheet start was not captured |
| After import | Characters (485); app 218,679 KB at the sampled time | Characters (485); PSS 226,037 KB after (195,459 KB at launch, 210,762 KB at 03:00:04 UTC); same app pid before and after the reload |
| Battery | 29.6 C to 32.0 C | 29.5 C to 31.5 C (30.5 C mid-import) |

The two runs differ by 31 s; the batch A resolution (about 15 s) and this run's reload bound (about 18 s) together do not explain all of it, and one run each does not show the run-to-run spread. Both are under the 30 min bar (MC-6592, as cited in the batch A findings) on this phone and size, and the 15 min confirm-box estimate was not exceeded in either. The ring's `heapMiB` was 26 on every record, so it does not show the JS heap growing.

## Deviations and gaps (from the runner, each checked in its result file)

- No ring record for the commit end; the commit is a range bounded by the reload (see above). A second run could not tighten it without a code change that adds a mark, which this ticket does not carry.
- The poller had no answered tick between 03:03:59.9 and 03:04:17.8 UTC; any record pushed in that window is not recorded.
- `ring-last.json` was overwritten each tick; the 16 pre-reload records survive as individual events in `ring-poll.jsonl` (all 16 are in the table above).
- The device `base.apk` hash readback was not done (no allowed adbg form). The signed-APK hash is the one `sign-install.ps1` recorded, not re-hashed.
- Only one forward port (6270) was used; no reverse; the forward was removed and `reverse --list` was empty at the end.
- The native picker showed other file names in the Downloads folder (picker UI, no listing command); none were recorded.
- The archive-at-startup notice sheet was left open on the home page after the import.
- Entry count: the runner reports the entry-count confirm box came after the scan, not at the picker tap.
- The runner's note that a PSS sample was taken at about 5 min and not at 10 min (the import ended first).

## Follow-up options (lane A decides, none opened here)

- To resolve the dominant 4 min 39 s to 4 min 57 s commit, a ring mark at the end of `commitStore2Import` (and one inside it, before and after the unit writes) would be needed: a small application change on a measurement-only path (no ruling was needed for this table, so the MC block assigned to this session is unused).
- A second run with the same fixture would give the run-to-run spread.
