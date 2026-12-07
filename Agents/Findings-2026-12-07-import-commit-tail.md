# Findings 2026-12-07: where the import commit tail goes (#1458, Note 9, measurement build)

`Closes #1458`. Measurement only: the change adds ring marks inside the streamed bulk commit (`src/ts/storage/store2/commit.ts`, `streamed` and `finishBulk`) and changes no commit behavior (Gate 2 by `opus-reviewer`, report `%TEMP%\risu-b715\1458\gate2.md`: commit.ts clean, one test defect fixed). The raw numbers come from one device-runner session (result `%TEMP%\risu-b715\1458\run\result.md`, `run1\ring-poll.jsonl`, `run2\ring-poll.jsonl`); it recorded, this session derived the figures below.

## What was measured

| Item | Value |
|---|---|
| Source | branch `claude/1458-commit-tail` at `6b8993a10` (on top of `e52eb133a`, which includes #1445), measurement build `build-apk.ps1 -Kind release -Measure`, unsigned sha256 `38F59EB620E496FB8FDC427102026017DA6457B13106DE321D5C8C67A84A0104`, test-key signed by `sign-install.ps1` |
| Phone | Samsung Note 9 SM-N960N, **phone 2** (`2ac80128013f7ece`). The #166 table ran on phone 1; the two phones are the same model but not the same unit, so absolute times are not matched one-to-one |
| Fixture | `m2-mix18k.bin`, 1,331,537,701 B, 18,101 entries (same fixture as #166) |
| Runs | two, each after `pm clear`; ring on (`risu-measure-import=on` read back); a CDP poller read the ring about every 1.1 s |
| Network | Wi-Fi off (`net-status` at start and end), no reverse rule, own port 6310 only |

New marks (all prefixed `commit:`): streamed open marker start / marker opened, `streamed build done` (total build ms, number of `put` calls, bytes, ms spent inside `putUnit`), `tail units start` (units plus manifest bytes), `tail units done`, `final write start`, `final write end`. The tally around `put` is a plain counter pair (no per-unit mark), so the ring does not grow with the unit count.

## Result

| | Run 1 | Run 2 |
|---|---|---|
| `import commit start` to `streamed build done` | 284.7 s | 274.7 s |
| of which inside `putUnit` (9,887 puts, 147,062,144 B) | 248.9 s (87.4 %) | 240.5 s (87.5 %) |
| build time outside `putUnit` (JS reading, encode, digest) | 35.8 s | 34.2 s |
| mean per `putUnit` (about 14.9 KB each) | 25.2 ms | 24.3 ms |
| `tail units start` (346 units + manifest) to last pre-reload poll tick | 12.4 s | about 12 s |
| `import commit start` to last pre-reload poll tick | about 296 s | about 286 s |
| picker tap to reload | about 413 s | about 386 s |

For comparison, the #166 run on phone 1 before #1445 had the commit at 279 to 297 s of 548.8 s (`Agents/Findings-2026-12-04-166-phase-table.md`). The commit is still the same size here, about 275 to 285 s for the build plus about 12 s for the tail; what shrank in this run is the rest (native asset copy 29 s here against 89.5 s there, whether from #1445 or from the phone being a different unit is not separable from two runs on a different phone).

## Answer

1. **The cost is the per-unit write inside `putUnit`: 87 % of the commit build.** 9,887 calls at about 25 ms each. Per-byte cost is not the driver: 147 MB over 245 s is about 0.6 MB/s (not a figure for the flash's own write speed), so the time is consistent with a per-call cost that with the number of units; two runs on one fixture do not separate unit count from unit size.
2. **JS encode and digest is not dominant**: everything outside `putUnit` in the build (reading units from the file, encoding, digest, the build's own loop) is 34 to 36 s, 12 to 13 % of the build.
3. **IPC count versus fsync cannot be separated from these marks.** Reading the code: each `putUnit` on the Tauri backend (`backend/tauri.ts`) does a `hasKey` read and then `writeKey`, and the native durable write (`src-tauri/src/durable_write.rs`) creates a temp file, `write_all`, `sync_all`, renames it and syncs the directory. So each unit costs at least two IPC round trips, one file fsync and one directory fsync, and the 25 ms is the sum of those. The mutex around the call (`underMutex`) serializes them, so no overlap hides any of it. Which of the four dominates inside the 25 ms is the open question.
4. The tail is small (346 units plus the manifest, about 12 s, about 35 ms per unit, the same per-unit price) and the final write is a single compare-and-write. The last marks (`tail units done`, `final write start/end`, `import committed`) never reached the poller in either run: the poller saw 21 records through the last tick, then the page reloaded. The tail window (about 12 s) matches the per-unit price, so the three missing marks fell inside the last poll gap; this is an inference from timing, not a recorded fact.

## Recommendation

- A native batch writer for the streamed import units is the lever, because the cost scales with the unit count. It must keep the commit contract: every unit durable (fsync) before the manifest and the commit key, the manifest last, and the same `flushed` reporting that `finishBulk` checks; a batch that fsyncs the units together (one directory sync per batch, files synced before the rename) keeps that order. Open a separate ticket; it touches the persisted write and commit order (critical contract, `opus-reviewer`, Gate 1 with `senior-advisor`), and it is the maintainer's call whether to trade the per-unit directory sync for a per-batch one.
- Before that, one more measurement to split the 25 ms: either a native timing (`-MeasureFeature` build, Rust side counters around `create_synced`, `rename` and `sync_dir`) or a JS-side count of `hasKey` against `writeKey` time. This settles IPC against fsync with one more device run and no behavior change. If IPC dominates, a batch IPC alone wins; if fsync dominates, a batch must also reduce the number of syncs.

## Limits

- Two runs, one phone (phone 2), one fixture; no run-to-run spread claim beyond the two numbers above (they differ by about 10 s).
- The mid-commit PSS sample failed in both runs (the first came after the reload, the second captured only a header line); no memory figure is claimed. End PSS: 251,916 K (run 1, 10 s after the reload) and 240,610 K (run 2).
- Battery temperature: 31.8 to 34.6 C in run 1, 34.5 to 35.9 C in run 2 (thermal state is not matched between runs).
- The runner left the fixture on the phone; this session removed it (`fixture-push.ps1 -Remove`, verdict pass) under a fresh lease. Phone 2 still holds the measurement APK and the imported synthetic profile; its lease was released without `--clean`, so the next holder owes a reset.
- Perf bars are soft (MC-7895); nothing here is a pass or fail.
