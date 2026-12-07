# Findings 2026-12-07: what one import-commit put costs on the Note 9, IPC against fsync (#1489)

`Closes #1489`. Follow-up of #1458 (`Agents/Findings-2026-12-07-import-commit-tail.md`), which found 87 % of the streamed commit build inside `putUnit` but could not split it. Measurement only: the change adds timing that exists only in a measurement build (page: `MEASURE` plus the `risu-measure-import` switch; native: Cargo feature `measure`) and changes no write or commit behavior (Gate 2 by `opus-reviewer`: round 1 `[REJECT]`, because the first version timed `write_durable` while every Android put goes through `write_chunk`; round 2 `[APPROVE]`, report `%TEMP%\risu-b715\1489\gate2-r2.md`). Raw numbers: one device-runner session, result `%TEMP%\risu-b715\1489\run\result.md`, ring polls `run\ring-poll-run1.jsonl` and `run\ring-poll-run2.jsonl`. This session derived the figures below from the two `commit: put split` notes.

## What was measured

| Item | Value |
|---|---|
| Source | branch `claude/1489-putunit-split` at `055e91d46`, `build-apk.ps1 -Kind release -Measure -MeasureFeature`, unsigned sha256 `DA993F557B3E627FFDF88CA6B0E238EAC119A8D73E58D8A48C173AB487D702AB`, test-key signed by `sign-install.ps1` |
| Phone | Samsung Note 9 SM-N960N, **phone 1** (`29f3cde9193f7ece`). #1458 ran on phone 2, so absolute times are not matched one-to-one with that run |
| Fixture | `m2-mix18k.bin`, 1,331,537,701 B, 18,101 entries, synthetic (same as #166 and #1458) |
| Runs | two, each after `pm clear`; ring on and read back; CDP poller about every 1 s, every 0.1 to 0.4 s after `tail units start` |
| Network | Wi-Fi off (`net-status` at start and end), own port 6270 only |

What each put does on Android: the page sends `has` (`app_fs_exists`), then the unit as one base64 chunk (`write_chunk`, about 14.9 KB), under the backend mutex, so nothing overlaps. Native stages of `write_chunk`: `decode` (base64), `create` (open and close of the empty temp), `write` (reopen, `fstat`, `write_all`, close), `sync` (open plus `fsync` of the file), `rename`, `dirSync` (`fsync` of the directory, plus parents of any new directory), `other` (key checks, directory stats, `create_dir_all`, allocations). `cmd` is the native command from its first statement to its reply; `wall` is the blocking-thread part of it.

## Result (streamed build, 9,887 puts, 147,062,144 B)

Validity checks (Gate 2 caveats 1, 2, 6): native puts = page puts = 9,887 in both runs; `cmd` > `wall`; the stages sum to `wall` within 2 ms; the runs had no failed writes (the import completed), so `cmd` divides by 9,887.

| Per put, ms | Run 1 | Run 2 | Share of a put (run 1 / run 2) |
|---|---|---|---|
| Whole put inside `putUnit` (page) | 16.63 | 17.13 | 100 % |
| `has` round trip (page; includes the native stat) | 3.99 | 4.19 | 24.0 / 24.4 % |
| `write` round trip minus native `cmd` (IPC, page base64 encode, Tauri argument decode) | 4.16 | 4.28 | 25.0 / 25.0 % |
| `cmd` minus `wall` (hand-off to the blocking thread and back) | 1.00 | 1.17 | 6.0 / 6.9 % |
| `sync` (file fsync, with its open) | 3.94 | 3.95 | 23.7 / 23.1 % |
| `dirSync` (directory fsync) | 2.33 | 2.30 | 14.0 / 13.4 % |
| decode, create, write, rename, other together | 1.06 | 1.07 | 6.4 / 6.3 % |
| Rest inside `putUnit` (mutex, copy) | 0.15 | 0.16 | 0.9 % |

Stage totals behind the table (ms, run 1): has 39,407.8; write 123,491.0; cmd 82,373.6; wall 72,472.1; decode 792.3, create 3,783.4, write 1,965.4, sync 38,941.2, rename 2,300.4, dirSync 23,017.2, other 1,672.0. Build: 196,978 ms total, 164,403 ms inside `putUnit` (run 2: 202,052 and 169,338).

The tail (run 2 only; run 1 reloaded before the cumulative note reached the poller): 347 puts (346 units plus the manifest), per put has 2.83, write 13.65, cmd 8.02 ms. Same shape as the build.

## Answer

1. **IPC and the hand-offs around it are the larger half: about 55 % of a put** (has round trip 24 %, write-call overhead 25 %, thread hand-off 6 to 7 %). **fsync is about 37 %** (file 23 to 24 %, directory 13 to 14 %). The actual file work (open, write, rename, base64 decode, key checks) is about 6 %.
2. The `has` round trip costs as much as the whole IPC overhead of the write (about 4 ms each). It is a separate IPC whose native work is one stat.
3. Base64 decode on the native side is small (0.08 ms per put). The page-side encode is inside the 4.2 ms write overhead and is not split out.

## Would a native batch writer help?

Yes. Estimates from the run 1 split, per put, all inference (no batch writer was run):
- **Batch IPC only, per-file fsync and directory fsync kept** (the commit contract unchanged): the `has` round trip, the write-call overhead and the hand-off become one per batch, leaving about 7.4 ms (fsync 6.3, file work 1.1). About 16.6 to 7.4 ms, so the 164 s inside `putUnit` falls to about 73 s.
- **Plus one directory fsync per batch per directory**: about 5.1 ms per put, about 50 s.
- **Plus a batched file commit** (`syncfs`, as the native import copy does since #1154, MC-8530 to MC-8532): about 1.1 to 1.5 ms per put, about 11 to 15 s.

The first step needs no change to which syncs happen. The second and third change the durability trade-off of the commit (critical contract, MC-350), which is the maintainer's call, as #1458 already noted. A follow-up ticket for the batch writer is recommended; it is not opened by this PR.

## Limits

- Two runs, one phone (phone 1), one fixture. The two runs differ by 0.5 ms per put. #1458 measured about 25 ms per put on phone 2 with a build without these timers; this run measured 16.6 to 17.1 ms on phone 1. Different units and different builds, so that difference is not explained here.
- A measurement build reads `localStorage` on every put and makes two extra IPCs per commit; absolute times are those of a measurement build. The Note 9 is the hardware floor: argue with the shares, not the milliseconds.
- "IPC" (write round trip minus `cmd`) also contains the page's base64 encode and Tauri's decode of the argument; the `has` round trip contains the native stat. Neither is pure transport.
- `sync` and `dirSync` each include an open; `create` and `write` include closes. On Android the file is opened three times per put.
- Run 1 lost the cumulative tail note in the last poll gap; run 2 caught it 22 ms before the reload. No `final write end` or `import committed` record reached the poller in either run.
- Battery temperature 31.5 to 34.5 C across both runs. PSS mid-commit 215,743 K (run 1) and 220,556 K (run 2).
- Perf bars are soft (MC-7895); nothing here is a pass or fail.

## Release absence

- Rust: the release APK's `lib/arm64-v8a/libalib.so` (normal `build-apk.ps1 -Kind release` at `6e17fcc73`, sha256 `71DEDF9CC7597537EF260A4A09ED5C0678A979AAD5011C396A60918297E67F56`) contains none of `put_status`, `dirSync`, `windowsClosed`, `risu-measure-tmp`; the measurement APK's `.so` contains all four; `write_chunk` is in both (control). `6e17fcc73` differs from `055e91d46` only in the order of two measurement-only handler entries.
- Page: a normal `vite build` of `055e91d46` (626 `.js`/`.html` files in `dist`) contains no `put split`, `measure_put_status` or `measure_put_reset`; `write_chunk` is present (control). The measurement build's `dist` contains `put split` and `measure_put_status`.
