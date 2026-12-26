# #2523: sizing result, no change

Date 2026-12-26. Base `4df19609d` (origin/main). No application code changed; no PR. Maintainer's answer: "No change, close it" (MC-16940).

Method: source reading only. No Rust or page test was run, no synthetic backup was copied, and no device was used. The findings had no independent check.

## The four differences

| Restore has | What a `.bin` import user loses today | Source |
|---|---|---|
| Abort | Nothing. No page code calls `native_rtb_restore_abort`; only the test fake names it. Both routes lock Cancel before the copy. | `nativeRtbRestore.ts` commands open_uri, unseal, plan, start, status, close; `backuplocal.ts:3473`; `rtbRestorePlan.ts:677`, `:685` |
| Halt when one worker panics | Time only. The scope joins the other workers, which finish their queues; the panic then ends the job as `failed`, and the page throws before the database commit. Queued batch temps stay until the temp sweep. No report of such a panic was found. | `native_import.rs` `run_copy`, `start_copy`; `backuplocal.ts:3839-3859` |
| Release of the source at the end | Nothing in the normal flow. The page closes the job right after the terminal state. After a reload the follower closes it. | `nativeImport.ts` `runNativeCopy`, `followNativeImport` |
| Time stamp | The Rust copy itself misses a rewrite that keeps the file size and the entry's header. Rare. The page has its own check before the commit: an opened file is asked, a picked file is expected to fail its reads. | `native_import.rs` `process_entry`; `backuplocal.ts:3102-3103`, `:3889`, `:3976` |

Not tested: that a picked `content://` file on Android really fails its reads after such a rewrite.

## MC-15045 (two followers at one launch)

Fixed by PR #2721. `restoreMarker.ts` counts the followers, and only the last one to end may delete the marker, when at least one showed the text, none ended without it and no run owns the marker.

## What sharing would cost

- Non-test code: about 1,630 lines in `native_import.rs` and 1,970 in `native_rtb_restore.rs`.
- Really the same: small helpers (token parsing, `close`, the invalid-record list, the directory flush).
- Different: the entry steps. The import checks headers, compares with the existing file and commits in batches through `sync_fs`. The restore checks CRCs, inflates, unseals and flushes each file.
- Contracts touched: write and commit order, asset lifecycle, and the claim between the two jobs. New Note 9 runs for both formats.
- Gain: tidier code, no user-visible effect found.

## Next stage

None. Lane A closes #2523 with this file and MC-16940. No follow-up issue.
