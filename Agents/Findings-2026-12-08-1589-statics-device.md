# Findings 2026-12-08, #1595 hold measurement: statics reuse (#1589 / #1612) on Note 9 phone 2

Ticket session `dev-1595`, branch `claude/1595-device`, MC block 9670..9679. Refs #1595, refs #1589; this PR closes nothing and changes no application code. Numbers and observations only: no acceptance judgement (lane A and the maintainer judge). Soft target of MC-7895: the 29,960-key row within about 2x of the 0-key row; a miss is reported, not a block. Raw run files are in `%TEMP%\risu-b715\1595-device` (not committed).

## Build and setup

- Device: Note 9 phone 2 only (SM-N960N, `2ac80128013f7ece`), Wi-Fi off (`wifi_enabled=off associated=no validated=no`) at every run's start and end, Android 10. Leases `p1595-build` (android-build) and `p1595-n9b` (note9). No Fold 7, no Tab S9. Synthetic data only; the app was `pm clear`ed before every fresh-profile row.
- Source tree (scratch worktree `.claude/worktrees/apk-1581`, detached): a scratch merge commit `b2fc6c566` (never pushed, never committed to a branch) of `origin/main` `5976bd0c2` (contains #1612) and `claude/1581-s1` `6922716be` (PR #1595 head), plus S1's never-committed seeding patch (sha256 `132E87BB...4858`, found unchanged in the worktree), plus a scratch probe. The probe adds only: effect 6a timing in `dbChangeEffects.svelte.ts` (whole-effect time and the time of the `statics` snapshot, pushed to `globalThis.__risu6aLog` under `MEASURE`), a `__risuStaticsWrite` hook (one counter write inside `db.statics`), and a `__risuStaticsStats` reader (member count, sum of day values, usage-key count). `git status` showed only the two probe files, the seeding file and the existing manifest/gradlew eol churn; `git diff --ignore-cr-at-eol` sha256 `BE51CF16...6834`, recorded before the build and read back identical after it.
- Build: `build-apk.ps1 -Kind release -Measure` (VITE_RISU_MEASURE=1), unsigned APK sha256 `3AD37ECBA8DC364BEF74189DBDF4952477129098C56F8E0BE10D156EFF0D518B`; installed through `sign-install.ps1` (persistent test key; signed APK sha256 `080AD52D...54E4`). Not a release build; it cannot pass `sign-release.ps1`.
- After the run the worktree was put back as found: detached at `703b27057` with only the seeding patch applied (diff sha256 `132E87BB...4858` again) and the manifest/gradlew edits; the probe edits were removed. Its gitignored build outputs now belong to this build.
- Meter: `__risuSavePassMeter` (`localStorage risu-measure-savepass` = on). Thermal: battery 31.2 to 31.7 C at every row's start and during measurement; the 34.0 C battery gate never triggered (no cooling step ran). The CPU zone was not gated (the raw `dumpsys thermalservice` heads are saved per row, not parsed).
- Two profiles. **Fresh** (as D1): `pm clear`, first-run screen, N keys seeded by the S1 hook, relaunch. **Chat** (for the sent-message rows): one `pm clear`, the synthetic `make-chat-scene-fixture` bin (5 characters, 321,706 bytes, sha256 `C16C59E0...5776`, model pointed at the PC mock `mock-openai` on `127.0.0.1:6312` through `adb reverse`, plain fetch off) imported through the app's own load-backup UI over CDP, then the first character's chat left open; the N rows ran in the order 0, 2,000, 8,500, 15,000, 29,960 on that one profile, keys re-seeded cumulatively (the seed writes the same deterministic keys), a force-stop and relaunch before each row.

## (a) Median save-pass cost over 12 unchanged passes (after a relaunch)

`measure.js`: 14 touch-triggered passes, the first two dropped, 12 usable (no statics unit written), median and min..max in ms. Fresh profile, run A3 (run A2 replicates it, below):

| Daily keys | splitFinishFixedMs median (min..max) | splitFinishConfigMs median (min..max) | D1 before #1612 (fixed, median of 12) | JS heap after GC |
|---|---|---|---|---|
| 0 | 1.5 (0.9..1.9) | 24.7 (21.8..34.4) | 1.8 | 18.9 MB |
| 2,000 | 1.5 (1.0..2.5) | 24.5 (23.2..26.1) | 46.3 | 19.4 MB |
| 8,500 | 1.3 (0.3..2.1) | 23.9 (9.1..30.9) | 112.8 | 21.2 MB |
| 15,000 | 1.5 (0.2..2.1) | 22.6 (7.0..27.2) | 153.2 | 22.9 MB |
| 29,960 | 1.4 (0.2..2.7) | 23.3 (4.4..27.3) | 224.9 | 26.8 MB |

- n = 12 per cell. Replicate (run A2, same profile and build, `pm clear` per row): fixed medians 1.45 / 1.30 / 1.05 / 1.10 / 1.35 ms and config medians 26.2 / 22.4 / 21.8 / 23.8 / 24.2 ms at 0 / 2,000 / 8,500 / 15,000 / 29,960 keys; the first run (A1) gave fixed 1.5 / 1.3 / 1.1 for 0 / 2,000 / 8,500 (config 23 at 2,000). Member counts after relaunch equal the seeded counts in every row.
- Ratio 29,960 keys to 0 keys: 1.4 / 1.5 = 0.93 (A3), 1.35 / 1.45 = 0.93 (A2): inside the soft 2x target.
- Chat profile (the same measurement, 12 passes): fixed 1.5 / 1.2 / 0.8 / 0.4 / 1.2 ms and config 22.3 / 22.2 / 12.9 / 7.4 / 20.2 ms at 0 / 2,000 / 8,500 / 15,000 / 29,960 keys. Ratio 29,960 to 0: 0.8.
- What changed against D1 (same device, same kind of row): the unchanged-pass `splitFinishFixedMs` no longer grows with the key count. D1 measured 1.8 to 224.9 ms (125x); here 1.3 to 1.5 ms across the same five counts. `splitFinishConfigMs` was not reported by D1 so it has no before-value; it is flat at about 22 to 25 ms on the fresh profile here, including at 0 keys. The profile differs from D1 only through the build line (D1: `703b27057` plus the seeding patch; here: current main plus S1 plus the seeding patch and probe).

## (c) The verify pass (first plan 60 s or more after the last full read)

`idle` window: meter reset, 62 s idle, one touch, 8 s more. The first pass of the window came from the idle loop, not from the touch (a `tick` at about 64 to 65 s page time); the touch pass came about 34 s later at about 99 s and was an ordinary reuse pass. One window per row, so n = 1.

| Daily keys | verify pass fixed / config, fresh profile (ms) | verify pass fixed / config, chat profile (ms) | touch pass after it, fresh (fixed / config) |
|---|---|---|---|
| 0 | 2.7 / 25.4 | 1.9 / 18.8 | 1.3 / 32.3 |
| 2,000 | 65.8 / 17.4 | 65.7 / 11.6 | 1.9 / 21.6 |
| 8,500 | 103.8 / 9.7 | 97.4 / 9.3 | 1.1 / 22.6 |
| 15,000 | 149.4 / 18.2 | 181.0 / 34.3 | 1.2 / 23.0 |
| 29,960 | 248.7 / 12.3 | 253.2 / 29.8 | 1.6 / 24.8 |

The verify pass costs about what an unchanged pass cost before #1612 (D1: 46 / 113 / 153 / 225 ms), once per roughly 60 s of page activity, and no statics unit was written by it in any row (the digests agreed). A 60 s idle alone does not put the verify on a touch pass; it falls on whichever plan comes first after the 60 s.

## (b), (d) One chat turn (chat profile, mock reply)

One message sent through the composer (CDP input into `textarea[aria-label=Message]`, click on `button[aria-label=Send]`); the mock answered in 1.2 to 1.6 s each time (a reply marker appeared in the DOM). The meter was reset right before the send and read 60 s later (20 s of send wait plus 40 s). n = 1 turn per count.

| Daily keys | Passes in the window | Passes that wrote a statics unit | Summed fixed ms, passes that wrote statics | Summed fixed ms, all passes in window | Summed config ms, all passes | Statics bytes written |
|---|---|---|---|---|---|---|
| 0 | 2 | 1 | 1.4 | 2.5 | 38.2 | 290 |
| 2,000 | 3 | 1 | 34.7 | 36.7 | 59.5 | 62,122 |
| 8,500 | 3 | 1 | 73.3 | 75.7 | 53.1 | 263,366 |
| 15,000 | 3 | 2 | 189.3 | 190.1 | 45.0 | 464,600 + 464,602 |
| 29,960 | 3 | 2 | 437.8 | 438.8 | 63.7 | 927,793 + 927,795 |

- The statics-writing passes were `edit` passes; the other passes in the window were unchanged `tick` or `edit` passes at 0.8 to 1.5 ms fixed. Each statics-writing pass cost about what the fresh-profile pass with a statics write cost (single measured pass with a probe write: 2.6 / 69.7 / 143.6 / 174.8 / 266.1 ms fixed at 0 / 2,000 / 8,500 / 15,000 / 29,960 keys), that is about the pre-#1612 unchanged-pass figure.
- At 15,000 and 29,960 keys the turn showed two statics-writing passes (about one second apart), at 2,000 and 8,500 keys one; whether that difference is the key count or the turn timing was not separated (n = 1).
- Statics gained 3 usage keys over the five turns (day keys of the sent turns); `usageKeys` rose by 1 per turn at the monthly level. D1 did not count passes per turn, so there is no before-count for these.
- Not measured: the page's frame time or input latency during a turn, and the time spent outside the save pass (see effect 6a below).

## (e) Effect 6a (`dbChangeEffects.svelte.ts`, the generic top-level deep snapshot)

Scratch probe: milliseconds of the whole effect run and of its `$state.snapshot(DBState.db.statics)` part, per run of the effect, fresh profile, one write per condition (n = 1 each; touch twice). Format: total / statics part.

| Daily keys | after an unrelated settings write (touch) | after a statics write | after a second unrelated settings write |
|---|---|---|---|
| 0 | 29.8 / 0.2 | 28.0 / 0.9 | 35.6 / 0.2 |
| 2,000 | 59.3 / 37.9 | 56.4 / 34.0 | 54.4 / 31.8 |
| 8,500 | 132.3 / 106.3 | 104.5 / 82.7 | 57.1 / 48.0 |
| 15,000 | 166.9 / 136.1 | 128.0 / 108.6 | 120.5 / 94.3 |
| 29,960 | 207.5 / 187.2 | 106.7 / 102.2 | 202.1 / 179.4 |

- The effect re-runs its full deep snapshot of `statics` after an unrelated settings write as much as after a statics write; its cost follows the key count (0.2 to about 187 ms for the statics part at 0 to 29,960 keys) and is not touched by #1612. It runs in the reactive effect flush, outside the save-pass meter, so it is not in (a) to (d).
- In the chat-turn window the probe logged the effect twice per turn at 15,000 and 29,960 keys (statics part 47 and 51 ms at 15,000; 100 and 97 ms at 29,960), once per turn pass; values are single readings, and the numbers are lower than in the touch rows for the same count (the single-condition timings are noisy; no spread is available at n = 1).

## (f) Install over an existing install with data

State read through the probe hooks: the chat profile after the last turn, then the older D1 measurement APK (`4EDE6DF5...52AF`, S1 line with the seeding patch) installed over it with `sign-install.ps1` without clear, then this measurement APK installed over that, again without clear. Same test key in both installs, verdict pass both times.

| State | members (daily keys) | day-value sum | usage keys |
|---|---|---|---|
| before (this build, 29,960 seeded plus 5 turns) | 29,960 | 149,805,460 | 29,963 |
| after the D1 APK installed over it | 29,960 (D1 build exposes the member count only) | n/a | n/a |
| after this build installed over D1 | 29,960 | 149,805,460 | 29,963 |

The data and the usage counters survived both installs unchanged. This checks an install over a build of the same line and package with synthetic data; it is not an upgrade from a release-signed MVP install, and it did not cover a statics-format change (there is none).

## What was NOT run

- A true real-finger or UI-driven turn (the send went through CDP DOM events), a long chat or reroll turn, a turn with several settled requests, streaming replies of realistic length (the mock reply is short), and a turn on a library with many characters.
- More than one turn, one verify window and one 6a reading per condition (n = 1); medians exist only for (a) (n = 12).
- Phone 1, the Tab S9, the PC browser leg and any release-signed build. Embedding calls and the 60 s verify under a real working session.
- CPU-zone thermal gating (battery gate only; it never triggered).
- The page-hide save, kill-during-window data loss (MC-9590 residual) and anything about the unseen-write classes.

## Process notes

- The first two device runs (A1, A2) produced valid unchanged-pass medians but no window data: my window template had a placeholder inside its own comment (A1), and the row scripts then used stale generated copies of the template (A2); both were fixed and the rows re-run (A3). Their `measure-N.json` files are kept as the replicates above.
- The guard refused `reverse tcp:6312` once (exit 97) because 6312 was not in `--own-ports`; not retried as a variant, own ports changed to `6311,6312` in the next dispatch.
- The note9 pool granted phone 1 first; to land on phone 2 I took phone 1 with a second request and released it unused, which left phone 1 marked `needsReset`. Phone 2 is left cleared (`pm clear`), with the reverse removed, and flagged `needsReset` too (the end helper found its start baseline in another run folder and released without `--clean`).
- One runner printed a dispatch file that holds the phone lease token to its own transcript; the lease is released, so the token is dead.
- Dispatch registrations: `1595-dA1`, `dA2`, `dA3`, `dB1`, `dB1b`, `dB2`, `dF`.
