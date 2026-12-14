# #2046 stage handoff: idle-net netScan cost on large libraries

## Stage 1 (diagnostic, no code), 2026-12-14

- Build: MEASURE release APK (`VITE_RISU_MEASURE=1`) of origin/main `67ffdacd5`, unsigned SHA-256 `661CB2CF...E9E7`, re-signed with the persistent TEST key (certificate `69c387cd...9aaf`), signed SHA-256 `AB63D1A5...1C78`. The build worktree had only gitignored generated Android files copied in; `git diff --ignore-cr-at-eol --stat` was empty.
- Phone: Note 9 phone 1 (`29f3cde9193f7ece`, SM-N960N) through lease `netscan-n9`. The reset helper ran at start (pm clear, install, read-back) and at end (end census equal to the baseline, released clean). Wi-Fi off throughout.
- Data: synthetic `home-1000-shelf.bin` (965 characters, SHA-256 `95DB6033...1923`), imported through the first-run restore.
- Method: the net-slot meter (`__risuSavePassMeter.verdicts().slotTimings`, `savePassMeter.ts`) with `risu-measure-savepass` on, plus longtask and LoAF observers. Three windows, n=1 each: boot untouched to 75 s (s2), 120 s of typing one character every 3 s into a character's Description (s3), then 90 s untouched (s4). The raw files stay in `%TEMP%\risu-b715\netscan\p\` and are not committed.

| Window | Slots | Slots that scanned | scanMs median (max) | Slot decisionMs median | Non-scan part median |
|---|---|---|---|---|---|
| s2 boot, untouched | 34 | 28 | 63.1 (77.9) | 80.8 | 20.9 |
| s3 editing, 120 s | 43 | 39 | 72.7 (78.3) | 101.2 | 28.1 |
| s4 after editing, 90 s | 43 | 25 | 72.2 (80.4) | 99.1 | 28.4 |

MEASURED; the medians were recomputed from the raw JSON by the orchestrator. During editing, 41 of the 44 LoAF entries over 50 ms are `Scheduler.yield` continuations in the save-loop chunk (58-87 ms). In s4 the scan continued every slot for about 50 s, then the slots switched to `scanBackedOff`. Conclusion: the scan is most of the 2 s cadence task during data-changing use and repeats while the page stays active. Removing it would leave about 28 ms per slot (INFERENCE: it assumes the other parts do not grow).

Maintenance marks (MC-11822, optional row, s2, page time): `maintenance-start` 34081.8 ms, `-deletion-end` 34108.8, `-gc-end` 34602.3, `-sweep-end` 54670.9, `-end` 73484.2; start to end 39.4 s. The pass is spread over 39 s rather than run as one block. No long task of the size of the 120-155 ms pass seen earlier appears beyond the LoAF entries at 33.9 s (139 ms, save-loop chunk) and 34.75 s (63 ms).

Run deviations: the run took about 31 min against a 30 min bound, because an import confirm went unanswered for about 7 min. One editing attempt typed into First Message and was set aside as superseded; s3 is the re-run on Description.

## Stage 2 (fix), 2026-12-14

- Maintainer ruling MC-11840 (`Agents/mc/netscan.md`): an unchanged cold stub's overlay re-check may wait up to the 30 s backstop, only while the page is visible, the write hook is live and the scan has not backed off.
- Mechanism: `netScan(db, trust?)`.
  - A handle index (`handleIndexOf`, `codec/split.ts`) is built once per acknowledged encoding.
  - A per-slot-object stub memo, keyed also on the acknowledged entry's identity, skips overlay reads until a phase-spread due time inside the trust window.
  - Add, replace, un-stub, `chaId`, `coldstorage` and shared-id checks run on every scan.
  - With no `trust` the scan behaves as before.
  - The loop passes `trust` only when the backstop is on, the page is visible, the scan has not backed off, the hook is live and no sweep is owed. The first scan after a sweep (hide or Back) is untrusted, and so is the park judge's scan.
  - `deferredPrevious.ts` forwards `trust`.
  - MEASURE adds `scanStubs`, `scanStubsRead` and `scanTrusted` to `NetSlotTiming`.
- Gates:
  - Gate 1: designer plan, then `opus-reviewer`. Round 1 REJECT: the deferred encoder dropped `trust`, and the stagger collapsed after a gap. Round 2 EDITORIAL accept (N1-N4). No senior-advisor challenge: nothing is persisted, so the change is cheap to reverse.
  - Gate 2: fresh `opus-reviewer`, EDITORIAL (G2-E1 to E4). E1 (a test for the delete-on-throw branch, G18b), E2 (the `netScan` doc names the index's state) and E4 (a blank line) are fixed. E3 stays a known limitation: G13's tolerance is weaker than the plan row, and G17 (the per-shard diagnostic) is not written.
- Tests: the reproducers R1, R2, R2b, R3, R4 and R5 fail on `d66ac4ab5` on read counts. Mutants 22/22 killed (M1-M22, scratch copy). `svelte-check` 0 errors. Targeted vitest green. Under heavy parallel load, some `globalApi.saveStore2` and T11 rows timed out; they passed alone.
- Device A/B (D1, MC-11820: ships only if it measures as a win): base MEASURE APK of `d66ac4ab5` (signed SHA-256 `F75C9EE6...0C76`) against the fix APK of `2a1ab6508` (signed SHA-256 `FF8865E3...3DB5`), phone 1, the same 965-character fixture, arm B installed over arm A's data. Medians, in ms, recomputed from the raw JSON:

| window | A scanMs | B scanMs | A decisionMs | B decisionMs | A long tasks n / total ms | B long tasks n / total ms |
|---|---|---|---|---|---|---|
| boot, 0-75 s | 64.9 | 26.3 | 80.4 | 42.7 | 40 / 3929 | 13 / 2102 |
| 117 s of editing, 40 inserts | 73.1 | 37.5 | 101.8 | 69.3 | 122 / 10389 | 97 / 8407 |
| 90 s after editing | 74.1 | 29.2 | 94.5 | 59.3 | 27 / 2154 | 4 / 340 |

  - Verdict: a win. The scan median drops by 49-61 % and is under the 50 ms soft bar (MC-7895) in every window. The decision median stays over it while editing (69 ms), because the rest of the slot (about 30 ms) is unchanged.
  - Unmarked edits were still noticed: arm B's editing window ended with two `verdictDirty` slots and the saves were clean afterwards.
  - `scanStubsRead` is about 67 of 1004 stubs per trusted scan (one phase of 15), up to 223 just after saves (G17's effect). It is the full 1004 on the first untrusted scan.
  - Deviations: in arm B's boot window the cold start restored a chat screen once and the observer attached late once, so the third run is the one used. No thermal throttling; Wi-Fi off throughout.

## Next

- Nothing further for #2046. A follow-up could shorten the rest of the slot (the unheld and resident checks and the verdict) if the editing decision should go under 50 ms.
