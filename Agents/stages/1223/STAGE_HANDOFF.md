# #1223 handoff: remove the dead .rtb side pre-check

- Change: deleted `SIDE_PRECHECK_CAP_BYTES`, `VerifyOptions.sideCheckCapBytes` (and its plumbing in `rtbRestorePlan.ts`), the side-entry read in `planSide` (now synchronous), and `SidePlanItem.precheck`/`reason`. `side` keeps the decided actions. Restore code is untouched.
- Ruling: MC-6970. An unreadable side entry no longer gives `could-not-read` in verify; the product wording for it now comes from the restore path (`malformed`, store untouched), not verify.
- Tests: `rtbVerify.test.ts` reproducer (no `s/iris/data.jsonl` read in verify; a bad CRC verifies ok with unchanged actions), new test pinning that an unreadable side entry verifies ok, guard 'could not read' keeps the end-records, block and inlay-meta cases. Restore guards already exist in `sideStores.test.ts` (failed pass-1 read and throwing read are `malformed`, untouched).
- Closing keyword: Closes #1223. No en.ts keys. Auto-fix cannot be enabled from a ticket session.
