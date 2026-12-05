[REJECT]

# #1131 stage B: Gate 2 remediation re-check, round 1 (fix for E1 and E2)

## Summary

- The E1 fix is correct and minimal. I checked it against the source, ran the reproducer against the code without the fix, and ran scratch probes. The desktop path arm cannot claim the file touched (`documentExists` is false for any path that does not start with `content://`). A JS success after the claim still truncates on its first `export_append_b64`, because `firstWrite` stays true. An old host that lacks the commands (MC-7741) still takes the JS route and is unaffected.
- T11-B (j) is a real regression reproducer: it fails without the fix on the `removeLog` assertion and passes with it.
- The E2 checker row is meaningful: removing the marker from `util/checkReleaseDist.mjs` makes it fail.
- One SUBSTANTIVE finding, a test gap. The two properties this fix must keep both depend on the new branch: desktop stays unclaimed, and the claim leaves the truncation in place. No committed test pins either one. A mutant for each survives the whole of both suites, and only my scratch probes kill them. The fix is two short tests, already drafted below.

## Findings

### F1 SUBSTANTIVE (fix-in-this-PR; plan-level: no): no committed test guards the two properties of the new branch

- Where: `src/ts/drive/backuplocal.ts:1388-1395` (the boot-`none` branch of `settleRejectedNativeOpen`).
- Mutant M1 drops the guard and calls `tauriWriter.claimTouched()` on every boot-`none` path. All 80 tests of `backuplocalExportNativeAndroid.test.ts` and `backuplocalExportNative.test.ts` pass, except my scratch probe P2.
  - Consequence if this regression ever lands: a desktop export whose `native_export_open_path` invoke is rejected, with boot `none`, and whose JS route then fails before its first put would `remove` the file at the chosen path and report `deleted` instead of `untouched`.
  - That file can be an existing file the person chose to overwrite, which nothing has truncated. Data-loss class.
  - The existing desktop T2 row "a rejected open whose boot says none runs the JS route" (`backuplocalExportNative.test.ts:730-737`) covers only the success path, so it cannot see this.
- Mutant M2 sets `tauriWriter.firstWrite = false` next to the claim in the new branch. It survives every committed test except my probe P1.
  - Consequence: after a rejected open with boot `none`, the Android JS route appends to the document instead of truncating it (`create: false` on the first `export_append_b64`, `exportWriters.ts:310, 350`). If the `wt` open never ran, the export reports success over the old bytes followed by the new ones.
  - T11-B (a) and (f) pin truncation only after a `released` close, which is a different branch.
- Required remediation (test-only, in the two named test files): add the equivalents of P1 (Android) and P2 (desktop) below. Both pass on the fixed code. P1 kills M2 and P2 kills M1 (executed, see Evidence).

```ts
// backuplocalExportNativeAndroid.test.ts, in 'the document arm and its fences (T11-B)'
test('...: a rejected open invoke with boot none runs the JS route, whose first append truncates', async () => {
    const exported = plantSmall()
    setKnob('android')
    hooks.override = (command) => command === 'native_export_open_uri' ? { throws: 'the export task failed: panicked' } : undefined
    const outcome = await exportNow()
    expect(outcome.status).toBe('saved')
    expect(nativeCommandsCalled()).toEqual(['native_export_open_uri', 'native_export_boot'])
    expect(appendBox.calls[0].create).toBe(true)
    expect(appendBox.calls.filter((call) => call.create)).toHaveLength(1)
    expectValidJsFile(exported)
})

// backuplocalExportNative.test.ts (desktop)
test('...: a rejected open whose boot says none leaves the file untouched when the JS route fails before its first put', async () => {
    plantSmall()
    hooks.override = (command) => (command === 'native_export_open_path' ? { throws: 'the blocking task failed' } : undefined)
    failJsRouteBeforeFirstPut()
    const outcome = await exportNow()
    expect(outcome.status).toBe('failed')
    expect(nativeCommandsCalled()).toEqual(['native_export_open_path', 'native_export_boot'])
    expect(fileOutcomeOf(outcome)).toBe('untouched')
    expect(fakeFs.removeLog).not.toContain(BACKUP_PATH)
})
```

- The P2-style desktop row is a compatibility guard: it passes before and after the fix, and its job is to kill M1. The P1-style row is also a guard on unchanged behaviour (`firstWrite` handling) that this branch now depends on. Their test titles and comments should say "guard", not "reproducer".

### F2 EDITORIAL (fold into the same revision): the `settleRejectedNativeOpen` JSDoc no longer names every touched claim

- Where: `backuplocal.ts:1366-1371`. It says the JS writer counts as touched only after "a released job". The code now also claims touched for an empty slot when the target is a content document.
- Suggested addition: "an empty slot on a `content://` document counts as touched too, since the `wt` open may have run before the invoke failed".
- The inline comment at `backuplocal.ts:1389` is accurate.

### F3 EDITORIAL (optional): T11-B (j) does not assert that no append ran

- T11-B (f) asserts `appendBox.calls` is `[]` (`backuplocalExportNativeAndroid.test.ts:631`). T11-B (j) (`:655-667`) does not, though its title says "before its first write".
- The red run without the fix already shows that no put happened in this setup: if one had, `touchedFile` would be true and the remove would have run before the fix too. My probe P4 asserted `appendBox.calls` equals `[]` under the fix and passed.
- Adding the one line makes the title self-evident.

## Checks requested in the brief

| Check | Result | How |
|---|---|---|
| Fix correct and minimal | Holds | 4 added lines in one branch (`backuplocal.ts:1389-1392`). `claimTouched` only sets `attempted` (`exportWriters.ts:280-282`). The JS route proceeds over the same `local.writer`, because the branch does not reassign it. `discardFailedExportFile` then attempts the remove, which the Android guard refuses, giving `kept` (`exportShell.ts:295-305`; the fake models the refusal at `backuplocalExportNativeAndroid.test.ts:92-96`, accepted as F6 at Gate 1). Consistent with MC-7910 (the URI arm reports kept once its open may have run) and with the existing `kept` default when nothing can be asked. Executed: T11-B (j) red without the fix, green with it. |
| Cannot make the desktop path arm claim touched | Holds in code; not guarded (F1) | `documentExists` returns `viaAppendCommand`, which is `path.startsWith('content://') && isAndroidTransport()` (`exportWriters.ts:267, 285-287`). Executed: probe P2 passes on the fix; mutant M1 (no guard) fails only P2. |
| JS success afterwards still truncates on its first `export_append_b64` | Holds; not guarded (F1) | `claimTouched` leaves `firstWrite` alone (`exportWriters.ts:278-282`). `put` sends `create: !append`, where `append` is `!firstWrite` (`:310, 350`). Executed: probe P1 passes (saved, the first call has `create: true`, exactly one create, valid file). Mutant M2 fails only P1. |
| Boot-none path on an old host without the commands (MC-7741) stays a JS route | Holds; unchanged | That host makes `nativeExportBoot` reject with an unknown-command text. It returns null in the catch branch (`backuplocal.ts:1377-1381`) and never reaches the new branch. Executed: probe P3 (Android, `unknownCommands`) saved by the JS route with the first call `create: true`; P3b (same, plus a JS failure before the first put) gives `untouched` and no remove, which is the pre-fix behaviour. |
| Tests meaningful | Partly | T11-B (j) is a real reproducer. The E2 checker row kills its mutant (M3). The new branch's guard properties lack committed tests (F1). |

## Rebuttals from the previous round

None. The previous round was [EDITORIAL] with E1-E4 and no rebuttals. Disposition of the items this fix targets:
- E1: the fix resolves the behaviour (above), and F1 adds the missing guards.
- E2: resolved; the row is meaningful (M3 killed).
- E3 and E4: not touched by this fix; they stay as recorded known limitations.

## Evidence

Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\1131-b-rust`, HEAD `7080ad79344aba25e21f9a6298922d3cec3c7f2b`, plus the uncommitted fix. `fix.diff` sha256 is 599D3147C7C53AA90357083DD5ED0A724AE09ABE9BCC354558A71A13413543E6 (matches the brief). The `git diff --stat` of the worktree shows the same 3 files, +29 lines. Untracked `Agents/stages/1131/STAGE_B_HANDOFF.md` was not read beyond grep hits. Runtime: Windows 11, node via `node node_modules/vitest/vitest.mjs`, vitest v4.1.12.

All of these were executed:
1. Worktree, with the fix: `backuplocalExportNativeAndroid.test.ts` and `exportMeasureRelease.test.ts`, exit 0, 2 files, 40 tests passed. Log: `g2\fixr1-vitest.log`.
2. Worktree, with the fix, neighbouring files: `backuplocalExportNative.test.ts`, `backuplocalExportAndroid.test.ts`, `nativeExport.test.ts`, `exportWriters.test.ts` and `backuplocalExportTask.test.ts`, exit 0, 5 files, 243 tests passed. Log: `g2\fixr1-vitest-wide.log`.
3. Scratch copy with the 4-line hunk removed from `backuplocal.ts`: Android file, exit 1, 1 failed of 21: `T11-B (j)` fails with `AssertionError: expected [] to deeply equal [ Array(1) ]` (the `removeLog` assertion). That confirms the orchestrator's red claim. Log: `g2\fixr1-nofix.log`.
4. Scratch copy with the fix and probes P1, P2, P3, P3b and P4 appended: `-t PROBE`, exit 0, 5 passed. Log: `g2\fixr1-probes.log`.
5. Mutant M1 (unconditional `claimTouched` in the boot-`none` branch): both native test files, exit 1, 1 failed of 80, only P2. Log: `g2\fixr1-m1.log`.
6. Mutant M2 (`firstWrite = false` next to the claim): exit 1, 1 failed of 80, only P1. Log: `g2\fixr1-m2.log`.
7. Mutant M3 (`'risu-measure-native-export'` removed from `MEASURE_MARKERS` in the scratch `util/checkReleaseDist.mjs`): exit 1. The new row fails with `expected +0 to be 1`. Log: `g2\fixr1-m3.log`.
   - My first M3 attempt used a regex that needed a trailing comma, so it changed nothing (the marker is the last entry) and gave a meaningless pass. I discarded it and re-ran with an exact replacement, which is the result above.
8. After each mutant the scratch file was restored, and its hash was checked equal to the worktree file.

Not run:
- `pnpm check`: the change adds 4 lines using existing typed members (`documentExists` getter, `claimTouched(): void`).
- cargo: no Rust change in the fix. The Rust read of the panic-after-opener scenario is reused from `gate2-opus-r1.md` E1.
- The full suite.

Other notes:
- The brief says "4 touched files pass (140 tests)", but the fix touches 3 files. I did not reproduce that count; my runs are listed above.
- I reasoned, without running it, that the real Android `remove` refusal of a `content://` document matches the fake. That rests on Gate 1 F6, accepted earlier, not on a device run.

## Open items

- F1 remediation: two test rows, test-only, `plan-level: no`. A narrow re-check of the added rows (do they kill M1 and M2) is enough. The fix's behaviour needs no re-review.

## Artifacts (outside the repository, my own)

- Scratch copy: `C:\Users\yor42\AppData\Local\Temp\risu-b715\1131b\g2\fixr1\` (src, util, docs, patches and root config copied from the worktree; `node_modules` is a junction to the worktree's). Its two test files carry the PROBE blocks; `backuplocal.ts` and `checkReleaseDist.mjs` are restored to the worktree bytes. Delete the junction first if removing this directory.
- Logs: `g2\fixr1-vitest.log`, `fixr1-vitest-wide.log`, `fixr1-nofix.log`, `fixr1-probes.log`, `fixr1-m1.log`, `fixr1-m2.log`, `fixr1-m3.log`.
- This report: `g2\gate2-fix-r1.md`.
- No repository writes, no git or index operations. The earlier reviewer's `g2\mut` scratch was not touched.
