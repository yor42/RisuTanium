[EDITORIAL]

## Summary
Fresh Gate 2 on #2573. No SUBSTANTIVE finding. Two EDITORIAL notes.

## Evidence checked
- git diff in worktree (manifest +9 lines, test, untracked Agents/mc/myfiles.md); manifest read in full around the activity; test file lines 1-90.
- Ran: `node node_modules/vitest/vitest.mjs run src/ts/android/fileAssociations.test.ts` in the worktree: 1 file, 13/13 passed (execution).
- `git show origin/main:<manifest>` has no `rtb` and no `host=` match; `git diff --stat origin/main` for the manifest is 9 insertions, 0 deletions (execution).
- runP4, P5, P6, P7 result.md read.

## (1) Reach of the filter
One filter: action VIEW only, category DEFAULT only (no BROWSABLE, so no web-link reach), scheme content, host *, type */*, pathPattern `.*\\.rtb` (XML text; same escaping as the generated block). A match needs content scheme and a path ending .rtb. No SEND or SEND_MULTIPLE added. The test asserts actions == [VIEW], categories == [DEFAULT], schemes == [content], hosts == [*], types == [*/*]. CONFIRMED.

## (2) Existing edits
Diff has no deletions. The octet-stream/zip VIEW, SEND and SEND_MULTIPLE filters and the generated block are untouched. The new filter sits after SEND_MULTIPLE and before the shortcuts meta-data, outside the generated block markers. CONFIRMED.

## (3) Test
- Red on origin/main: the manifest there has no .rtb pathPattern, so `matching` is empty and `toHaveLength(1)` fails (reasoned from the grep of origin/main; I did not run a mutant because the test reads process.cwd()/src-tauri and a scratch checkout would need a full tree).
- Strength: exact equality on actions, categories, scheme, host and type. A SEND added, BROWSABLE added, a second .rtb filter or a narrowed type all fail it. Not asserted: that the data elements combine (data merge in one filter is Android's semantics, and the dumpsys in runP6 shows that).
- The generated-block test now excludes filters that have any host attribute. The new filter is the only one with a host, and it is the only one excluded, so the generated test still demands exactly the 8 base extensions from the filters left. Because .rtb is not in ALL_EXTENSIONS, a leak of .rtb into the generated block would still fail it. Weakness is minor: a future generated filter that carried a host would be skipped.
- The test is a regression guard on file content, not proof of OS resolution; the device runs supply that.

## (4) MC entries
Heading shape `### MC-NNNNN — title` and `Kind: product ruling` present in both. IDs 15130/15131 appear nowhere else under Agents (grep 0). Facts match run results: VIEW, content://com.sec.android.app.myfiles.FileProvider/device_storage/Download/<name>.rtb, empty typ, flg=0x1 (runP7 START line shows flg=0x1; the activity intent shows 0x10000001 after launch flags), typeless filters failing (runP4, P5: My Files "There is no activity for this intent", fileType 0), dumpsys filter as written (runP6: Authority wild, GLOB `.*\.rtb`, no Type). MC-15131 wording on the scoped-host filter ("never tried with a type") is consistent with the runs, though I only saw P4-P7 results. Accurate.
- EDITORIAL: MC-15131 says "Two typeless filters" (scoped host in P4, host * in P5); runP6 is the dumpsys of the P5 build. Fine as written; no change needed.

## (5) Resolution side effects
The filter is additive and requires a .rtb path, so no other file or type gains the app. Existing filters are unchanged, and Android resolves each filter independently, so `*/*` here does not widen the octet-stream/zip filters. For a .rtb content VIEW of type application/octet-stream or zip both filters match; they open the same activity, so there is no extra chooser entry for one app. Other apps' resolution is unaffected. Predicted, not run.

## Findings
1. EDITORIAL, known-limitation: runP7 P4 was partial. The app was launched with the intent, but the fresh install showed onboarding and a "no saved data" dialog; the page-side handling of the .rtb (restore confirm) was not observed on a profile with data. The ticket scope is the filter; page handling is existing behaviour. One line in the PR body.
2. EDITORIAL, known-limitation: host `*` is not proven necessary (host-scoped filter with type never tried); MC-15131 states this itself.

## Maintainer questions / non-blocking improvements
None.

## Rebuttals
None (first round for this reviewer).

## Limitations
No mutant run of the new test (reasoned); no device runs of my own; relied on the supplied run folders.

Scratch written: this report only.
