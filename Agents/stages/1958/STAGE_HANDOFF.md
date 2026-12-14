# Stage handoff: #1958 storesave PR 3 (final stage)

Date: 2026-12-14. PR #2042 (`claude/storesave3`), commits ec8da8210 (implementation) and 487aeddf7 (release-bundle label guard). Closes #1958. The earlier stages are in `Agents/stages/1967/STAGE_HANDOFF.md` (PR 1 and PR 2, #2023).

## Completed

- CP1 extraction (no behaviour change; golden byte-identity), CP2 whole verdict seeds the carry memo, CP3 restore provenance, CP4 sliced verdict and loop rule, CP5 lazy per-chat digest hydration.
- Rulings MC-11710..MC-11715 in `Agents/mc/storesave3.md` (sliced verdict; provenance and lazy hydration in this PR; slices keep the MC-11570 exposure; put-back measured, out of scope; one long chat is a recorded limit).

## Architectural decisions

- A sliced character's sweep is bound to a verdict basis: `acknowledge` rebases sweeps with `sameVerdictBasis`, as shadows; a basis change restarts the sweep in place (cursor kept). Spare slots serve an open sweep at the 2 s turn cadence, never open one, never touch another resident's clock. A hidden page runs the whole verdict. A false-dirty breaker compares with the slice's known-field comparators.
- No whole-verdict-after-M-restarts fallback: unit coverage per ring does not need completion, and the fallback would bring back the long task MC-11710 removes.
- Digests are flushed before every compare, reuse, carry, skip or fast-forward of a chat, including before `advancePrevious` copies units.
- No persisted format, digest, cap or commit-order change.

## Tests and evidence

- Reproducers red before green per checkpoint; mutants per plan (reports `%TEMP%\risu-b715\storesave3\cp12-report.md`, `cp3-result.md`, `cp4-report.md`, `cp5-report.md`, `g2fix-report.md`).
- Local: store2 379 files / 9,921 tests, `pnpm check` 0 errors, `pnpm build` and `checkReleaseDist` OK after the label fix. CI on #2042 is the full run.
- Gates: plan r1-r3 (`plan-pr3*.md`), Gate 1 opus `g1-opus.md` (reject), `g1r2-opus.md` (reject), `g1r3-opus.md` (accept, editorials), advisor `g1-adv.md`; Gate 2 `g2-opus.md` (reject on one test row), `g2r2-opus.md` (approve); CI fix review `cifix-review.md` (accept).
- PC window (`w\w-report.md`): slice slots 4.8-7x shorter than the whole verdict, the longest window task 91-235 ms against 318-774 ms, the first pass after a first visit encodes no character (17-56 ms against 0.71-1.79 s whole).

## Unresolved / leftovers

- #2030: the put-back taint still whole-encodes the selected character (1.3-1.7 s on PR 3, maybe +15 % against base, within noise).
- Known limits in the PR body: one long chat (MC-11715); E1 (a spare slot that cannot find its character closes every open sweep: costs coverage time only); MB5 has no reachable path; the weak MS18 variant is equivalent.
- Not measured: 4x, Note 9, a multi-MB lorebook, one 25 MB chat, two sliced residents over 5 minutes. A Note 9 row would need a lease (Note 9 only, synthetic data).

## Next

No further stage of #1958. Next work in this area is #2030 (plan from the advisor's N-b trace first).
