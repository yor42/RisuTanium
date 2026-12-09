[REJECT]

# Gate 1 round 2: #1447 Stage B plan v2 (opus-reviewer, [workflow-dispatch:1447b-g1r2])

## Summary
- Reviewed `C:\Users\yor42\AppData\Local\Temp\risu-b715\1447b\stageB-plan-v2.md`. Its sha256 is 1A7EB474B7EC303354FD18910A34B20E4B0115D51FB573940B5706C0915EB1CF; I re-hashed it and it matches.
- Source: the worktree `C:/Projects/RisuAI/.claude/worktrees/1447-stage-b` at 597f4c670. `git status --short` was empty before and after this review.
- All of round 1's findings are fixed for real:
  - S1, S2 and S3 are fixed. For S2, I re-ran the probe under vitest against the v2 B7 leg exactly as written.
  - E1 to E7 are fixed or recorded as rulings.
- One new SUBSTANTIVE finding, N1, is in the test design of the new revoke-on-update path (E2):
  - B2 "flushes the chain" with an awaited `lookupScriptApproval`. The same plan says the lookup does not go through the chain.
  - I ran this: on correct code the lookup returns `true` and the approvals bytes are still unchanged when the leg asserts. So the leg that should kill M81 fails on correct code.
  - The identical-fields leg (the M82 killer), the `v:2` leg (the update variant of M53) and the refused-update leg pass vacuously.
  - The fix is one line in B2, with no change to the mechanism.
- The revoke-on-update mechanism itself holds:
  - A failed or racing revoke cannot leave the updated entry approved, because the new content has a different hash.
  - It cannot corrupt the file either: the revoke uses the guarded read-delta-write step and an atomic write.
- Four EDITORIAL items, E-a to E-d.
- No critical contract regressed.
- Streak: this is the second consecutive substantive rejection.
  - At this point the rules ask to reconsider the mechanism. The mechanism is not the cause: N1 is a wrong flush primitive in one test row.

## Findings

### N1 SUBSTANTIVE (fix-in-this-PR): B2's update-revoke legs use a lookup as the chain flush, and a lookup is not on the chain
- Plan section 5 (`lookupScriptApproval`) says: "It does not go through the chain."
- Plan section 10, the B2 row, says: "`updateScript` changing only `source` -> after flushing the chain (a following awaited `lookupScriptApproval`), the `aaaaaaaa` approval is gone and the other is byte-equal". The identical-fields, refused-update and `v:2` legs rely on the same flush.
- `updateScript` fires `void revokeScriptApproval(...)` (section 3.4). The revoke's step starts behind `chain.then` and then does the app-store import, a read and a write. A lookup started right after it does only the import and the read, so it finishes first.
- Executed: `g1r2scratch/flush.test.ts`, run under the repository's vitest 4.1.12 in happy-dom. The model is mine, written from the section 5 text, with the store loaded by `await import()` of a `vi.mock`ed module. The memory store copies the read/write semantics of `memoryByteStore.ts`, where writes land synchronously inside an async function. Output in `run.out`:

  | Flush used | lookup of the revoked approval | bytes changed when the leg asserts |
  |---|---|---|
  | awaited lookup (B2 as written) | `true` | `false` |
  | awaited chain call (`revoke('zz', ...)`) | `false` | `true` |

- Consequences:
  - The `source` leg, which kills M81, fails on correct code, whether it asserts the bytes or the lookup value.
  - The identical-fields leg (M82), the refused-update leg and the `v:2` leg (the update variant of M53) all assert "bytes unchanged". They pass whether or not a revoke was fired, so M82 and the update variant of M53 survive. Both are on the must-run list.
- Correction:
  - In every B2 update-revoke leg, flush with a call that goes through the chain: `await removeWorkspaceScriptApprovals('zz')`. This is what B11 already uses. It is a valid id, a no-op delta and writes nothing.
  - Do not flush with a lookup, a status read, or a call refused before it is enqueued (sealed, or `invalid`).
  - For the "no write" legs, also assert that `store.writes` holds no `consent/script-approvals.json` entry after that flush.
  - Update the M81, M82 and M53 killer cells to name the flushed legs.
- plan-level: no; the change is to the section 10 B2 row only.

### E-a EDITORIAL: state that `writeApprovals` enqueues synchronously
- B11's flush ("runs after it on the chain") and the corrected B2 flush hold only if `writeApprovals` puts its step on the chain synchronously, inside the call. The app-store import must happen inside the step, not before `chain.then`.
- Section 5 says the store is loaded "inside calls" and that the seal is refused "before enqueue and again inside the step", but it never says where the enqueue happens relative to the import.
- Correction: add one sentence to section 5 saying so. The clear already has the equivalent sentence.

### E-b EDITORIAL: say which entries take part in the duplicate-id rule
- Section 3.3 says that for a shared name "all entries with a matching string name take part". For `id ... duplicated` it does not say.
- If newer entries do not take part, an ok entry can share an id with a newer entry. Approving, revoking, `removeScript` or `updateScript` on the ok entry then rewrites or removes the newer entry's approval key `(ws, id)`. This only ever fails closed.
- Today's writer never creates such a pair, because `takenIds` counts every plain-object entry (workspaceConfig.ts:943-951).
- Correction: use the same wording as for names: every entry with a matching string `id` takes part, and every holder that is not already newer is corrupt. Add a B1 leg for it.

### E-c EDITORIAL: B15a's `.rtb` rationale is wrong for this harness; add the non-vacuity guards
- B15a says "the `.rtb` does carry the workspace config, so the source marker is not asserted there". The harness builds its `.rtb` from the store2 units before the canary workspace exists. The existing folder leg asserts that the workspace id is absent from the `.rtb` (grantsNotExported.test.ts:268-281, `FOLDER_WORKSPACE_ID` in `absent`). So the `.rtb` leg is a side-section guard only.
- Correction:
  - Reword the rationale.
  - Keep `result.bin.length > 0` and `result.rtb.length > 0`, as both existing legs do (:242, :253, :270).
  - Check the canary config in `DBState` before the export, as the folder leg does (:201). Otherwise a harness change that drops the workspace would make the `.bin` assertions pass vacuously.

### E-d EDITORIAL (C2 note): one more way an old-hash approval can survive the revoke
- `scriptHash` is async.
- Sequence: a C2 approve computes hash H from the stored entry. The user saves an edit before the approve is enqueued, which fires the revoke. The approve then lands after the revoke and writes H.
- That approval matches no stored content, so it is inert. It revives only if the content returns, which is the R-6 class.
- Correction: add this cause to R-6. In section 15, add: "the approval dialog re-reads the stored entry after hashing and approves only if its hash is unchanged".

## Round 1 findings: verification of the v2 dispositions
The previous round had no rebuttals: every finding is ADDRESSED or a ruling. Checked against source and the plan text:
- **S1, FIXED.**
  - B8 and B9 are now alone in `restoreClearsScriptApprovals.test.ts`. Section 9 bans every import form: static, dynamic, `vi.mock`/`vi.doMock` and `load()`.
  - B10 moved to `restoreScriptClearOrder.test.ts`, and B15b to its own file.
  - The harness mocks `src/ts/storage/store/appStore` to the memory store (restoreClearsFolderConsent.test.ts:34). Its `load()` uses `vi.resetModules()` and dynamic imports (:96-102). After the change, the default script clear therefore writes into the seeded store, and on the base it is simply absent. The base failure is the byte assertion.
  - The round 1 probe (g1scratch/dynimp/run.out) is still the basis. I did not re-run it, because v2 removes the triggering import.
- **S2, FIXED.** Executed (g1r2scratch/run.out) on the B7 leg as v2 writes it:
  - seeded through the writer before the wrapper;
  - the first approvals write is held;
  - `setTimeout 0`, then the clear without await, then the lookup.

  | Variant | lookup | approve | clear | file |
  |---|---|---|---|---|
  | correct | `false` | `{"ok":true}` | ok | `{"v":1,"approvals":{}}` |
  | M70 | `true` (killed) | `{"ok":true}` | ok | `{"v":1,"approvals":{}}` |

  - One macrotask was enough for the approve's step to get past the dynamic import of the mocked store and reach the held write. The existing precedent does the same (folderConsent.test.ts:231-255).
- **S3, FIXED.**
  - Section 3.3 now lists all of these as corrupt: `input` not a plain object; `properties` missing or not a plain object; a present parameter `description` that is not a string, including `undefined` as an own key.
  - Types are checked before the character rule (3.1). Every newer-size check guards its own type.
  - B1 has eight S3 legs; M79 and M80 are named.
  - I found no further mistype that reads ok and is hashable. Checked: entry `name`/`description`/`source`; `input.type`; property `type`; key pattern; `required` element, duplicates and membership. Malformed `at`/`meta` are not hashed.
- **E1, FIXED.**
  - rtbBootRestore.ts:398-401: the exit returns.
  - :411: `handedOff` is set only on the first-life path.
  - :448-463: the `finally` releases the seals when `!handedOff`.
  - The v2 table splits exit (released) from first-life (kept), and B10 has both legs plus M84.
- **E2, FIXED** (orchestrator ruling b). The mechanism is sound; only its test flush is wrong (N1). Mechanism checks:
  - `sameValue` (workspaceConfig.ts:383-398) compares strings exactly, arrays in order and objects by key set. The canonical hash also sorts keys and keeps array order. So "unchanged" by `sameValue` implies an equal hash, and an edit that changes the hash always counts as changed. The reverse case (changed but the same hash) only over-revokes.
  - `commitConfig` is synchronous (:361-372), so the revoke is enqueued after the config is assigned.
  - `liveTarget` refuses during a restore (:323-325).
  - A revoke that is sealed, newer, corrupt or fails to write writes nothing. When it writes, it re-reads and writes the whole file (`writeApprovals`, an atomic `'unconditional'` write), so no partial file can result.
  - The updated entry's new hash has no approval unless it is approved again, so a failed revoke leaves only the R-6 revival.
- **E3, FIXED** (section 2 rule, B12, R-9).
- **E4, FIXED.**
  - B15a is a raw-bytes CG in grantsNotExported.test.ts, whose header calls the file a CG (:8-10). The `exportsWithAGrant` options pattern already exists (:169, `{ folder?: boolean }`).
  - B15b is an NM leg in its own file.
  - See E-c for two small guards.
- **E5, FIXED** (fail closed). The precedent is verified:
  - `decodeGrants` returns `null` on a non-record workspace level (toolGrants.ts:74-77);
  - `decodeBindings` returns `null` on a malformed workspace entry (folderConsent.ts:74-77).
  - The B6 E5 leg and M83 are present.
- **E6, E7: FIXED** as section 15 notes and a section 3.5 sentence.

## Re-attack of the critical contracts (regression check)
1. **Restore order and stop, seal and release.**
   - Unchanged from v1 apart from E1.
   - On the boot path the fourth clear goes between `folderSeal = folder.release` (:351) and `deps.clearGrants(plan)` (:352). A failure stops through `grantsText` and `return false`, which gives `not-started` and then cancelled (:359-362).
   - The install path is the same as round 1. No regression.
2. **Worker boundary.**
   - `workspaceConfig.ts` now gains a static value import of `scriptApprovals.ts`. That file has only type imports plus a dynamic appStore import.
   - `workspaceConfig.ts` is not in the Worker closure (pinned by scriptFolderScan.test.ts). No regression.
3. **Format.**
   - The S3 additions are value-type rules. S-d now names value types as needing a raised `scripts.v`.
   - The order newer, then corrupt, then held, then ok is unchanged. No regression.
4. **The new static import into workspaceConfig.ts.**
   - The `mcpWriterInventory.test.ts` textual pins name no symbol that Stage B adds.
   - `workspaceDeleteFolder.svelte.test.ts` mocks toolGrants with one export, and `scriptApprovals.ts` imports only a type from it.
   - No restore or workspace test asserts an exact `store.reads` list that the new delete-time read would change. I grepped exact `writes`/`reads` `toEqual` assertions in drive, workspace and utility tests. The only `store.writes` hits under a consent key are restoreClearsStdioApprovals.test.ts:152-171, which calls only the stdio clear.
5. **Observation, not a finding: lost updates across pages.**
   - Pre-existing and shared with the grants and folder stores: each page has its own chain and seal, and the writes are unconditional read-modify-write.
   - So another page's write could overwrite a revoke, or the restore clear's empty file, in a short window.
   - Stage B copies the existing stores and adds nothing to this class, so I raise no finding. I did not check how the restore write lock covers other pages.

## Simpler path (advisory, MC-777)
None found. N1 comes from using the wrong primitive in one test row, not from how the subsystem is structured. The revoke-on-update path reuses `sameValue` and the existing `writeApprovals` step, which is the smallest mechanism that does the job.

## Evidence
- **Plan and briefs read:**
  - stageB-plan-v2.md, whole, in two ranges: 1-200 and 200-383;
  - g1r2-brief.md, g1-brief.md and gate1r1.md;
  - g1scratch/m70.mjs and m70.out.
- **Source read at 597f4c670:**
  - workspaceConfig.ts :285-400 and :941-952, plus `isPlainObject` in workspacePolicy.ts:31-33;
  - workspaceModel.svelte.ts :196-230;
  - rtbBootRestore.ts :320-365 and :392-472;
  - toolGrants.ts :63-103; folderConsent.ts :63-82;
  - memoryByteStore.ts :42-80;
  - folderConsent.test.ts :1-50 and :225-260 (path `src/ts/process/mcp/folder/tests/`);
  - grantsNotExported.test.ts :1-60 and :160-289;
  - mcpWriterInventory.test.ts (whole);
  - restoreClearsStdioApprovals.test.ts :135-173;
  - the import and mock lines of restoreClearsFolderConsent.test.ts.
- **Executed.** Command: `node C:\Projects\RisuAI\node_modules\vitest\vitest.mjs run --config <scratch>\vitest.config.mjs --root <scratch> --silent=false --reporter=verbose`. Runtime: Node v24, vitest 4.1.12, happy-dom. Result: 4 tests passed (they are probes that log, not assertions). The output lines are quoted in N1 and S2.
- **What the probe is:** a model of the section 5 text that I wrote myself. It is not repository code; the repository has no Stage B code yet. It shows how the designed test steps interleave under vitest's real dynamic import of a mocked module. It does not show how the eventual implementation will behave.
- **Enumerations:**
  - Exact `writes`/`reads` `toEqual` assertions in drive, workspace and utility tests: 63 hits listed, COMPLETE for that pattern and those globs. One file touches a consent key.
  - Test files naming `workspaceConfig.ts` or `workspaceModel.svelte.ts`: 1 hit, COMPLETE.

## Open items
- For the designer: N1 (required); E-a to E-d (wording).
- None for the maintainer.

## Artifacts
All under `C:\Users\yor42\AppData\Local\Temp\risu-b715\1447b\g1r2scratch\`:
- `vitest.config.mjs`, `appStore.ts`, `approvals.ts` (the model), `flush.test.ts` and `run.out`;
- the `.cache` directory vitest wrote;
- a `node_modules` junction to `C:\Projects\RisuAI\node_modules`. Remove only the link, never recursively.

No repository or index writes.
