# #2111 stage handoff: E3 50k findings and 450k scratch fixture (branch `claude/e3r`)

Refs #2111 (no closing keyword: the maintainer owns closure). Base `origin/main` `9e03d6621` (the E3 kit PR #2230). Docs only; no application code, no device touched.

## Completed

- `Agents/Findings-2026-12-18-2111-e3-50k-fold7.md`: the maintainer's E3 run of the 50k synthetic `.rtb` on their Fold 7 (SM-F966N, Android 17, WebView 159), read from the two raw files copied to `Agents/stages/2111/evidence/e3-50k-fold7/` (with `derive.mjs`, which re-derives every number).
- A 450k synthetic fixture generated in scratch (not committed): `C:\Users\yor42\AppData\Local\Temp\risu-b715\e3kit\fixture450\assets-450000-45568-136704-s1337.rtb`, 41,110,218,419 B, sha256 `7665c75e427cfd3617ce3aa3083a0606b6051fe661a385147fdf816c1102191c`.

## The 50k reading (MEASURED)

- Copy phase 37.7 s, 1,326 files/s; source read 0.134 ms per slice (0.40 ms per entry); `flightWait` 0, `addWait` 0.12 ms per entry; native create/write/rename 56 to 66 microseconds per file; rate flat over ten 5,000-entry windows.
- PLAN H1's per-slice constant (37 to 41 ms) is not supported at 50k on this phone and route (picker, `content://`, per the maintainer); under PLAN 2.4 H1 does not explain the Fold 7 at 50k. H3 (write back-pressure) and H7 (JS pipeline) also show nothing at 50k.
- Untested: count dependence at 451k, offset dependence in a 41 GB file, thermal state, real-library content, profile state, and whether the unlogged first slow import was a flake or the page not in front.

## Decisions

MC-13070 to MC-13072 in `Agents/mc/e3r.md` (maintainer facts, the reading, the scratch fixture).

## Unresolved and next stage

1. The maintainer decides whether to run the 450k fixture on the Fold 7 the same way as the 50k one (`E3-RUNBOOK.md` sections 1 to 5, the 450k file instead of the 50k one; the MEASURE variant installed from the E3 kit). That run answers count dependence, the only untested factor bearing directly on the 451k report. Nothing starts without the maintainer.
2. #2111 stays open. No application ticket (read-ahead T3, up-front notice T4, estimate T5) is justified by the 50k run alone.
3. The 450k fixture is scratch under `%TEMP%`; delete `fixture450\` when no longer needed (about 38.3 GiB).
