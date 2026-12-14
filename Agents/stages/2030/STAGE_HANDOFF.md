# Stage handoff: #2030 put-back taint (single stage)

Date: 2026-12-14. Branch `claude/putbacktaint` from origin/main 36b1b8334. Closes #2030. Parent: #1958 PR 3 (`Agents/stages/1958/STAGE_HANDOFF.md`, MC-11714).

## Completed

- `runFireStore2` (`src/ts/process/memory/characterPutBack.ts`) places the entity's own clean stub inside `withQuietCharacterInstall`, then calls `markCharacterForSave(chaId)`, then a guarded `markIdentitySeen` on the read-back proxy, all in one synchronous task. The swap no longer emits a `placed` mark, so the follow-up pass is trusted and resets no basis.
- Comment-only updates in `dbWriteHook.ts` (the quiet scope's three callers and its provenance rule) and `dbChangeEffects.svelte.ts` (`markIdentitySeen`).
- Rulings MC-11860 and MC-11861 in `Agents/mc/putbacktaint.md`; follow-up issues #2071 and #2072.

## Architectural decisions

- The quiet scope covers only the single assignment of `residency.stubFor` output after a `clean` verdict: the acknowledged entry overlaid with the live slot's list fields. Every other list placement still marks and taints.
- The save mark comes before the identity call, so the swap always implies a mark even if the identity call throws.
- The one-bit taint, the `placed` rule for other writers and every encoder basis rule are unchanged. No `saveEncoder.ts` or `saveLoop.ts` edit (sibling #2046).
- No persisted format, digest or commit-order change.

## Tests and evidence

- Reproducers red on the pre-change put-back, green after: R0a, R0b, R0d, G3 (`characterPutBackQuiet.svelte.test.ts`), T-B10 and T-B12 (`restoreBasisPutBack.test.ts`), T18b (`globalApi.saveStore2.writeHook.svelte.test.ts`). Guards R0c, G1, G2, G4 pass before and after.
- Targeted suites 57 files / 1210 tests green; `pnpm check` 0 errors; mutants 9/9 killed, M8 and M12 equivalent (`%TEMP%\risu-b715\putbacktaint\mut\result.md`).
- Gates: trace `trace-report.md` (verdict A), plan `plan.md` / `plan-r2.md`, Gate 1 `g1-opus.md` (editorial) and `g1-adv.md` (accept, A1-A5), Stage 0 `s0\result.md` with ruling `s0-arbitration.md`, Gate 2 `g2-opus.md` (editorial; findings 1-3 fixed in comments, 4-5 known limits).
- PC (`s2\result.md`, synthetic N1 store, production MEASURE build, Node server store, i9-class PC at 1x; n=2 for PC-1/PC-2, n=1 otherwise): every follow-up after a put-back 12-36 ms with no character encoded, against 1136-1659 ms whole on base. First content edit after (PC-5) shows no displaced cost.

## Unresolved / leftovers

- #2071: re-entering a put-back wide character is still whole (tick pass, 1.1-1.4 s), a separate mechanism (MC-11860).
- #2072: a tainted pass that writes nothing resets every basis and never rebuilds it (MC-11861).
- Known limits: T-B11 (another resident keeps its basis across a put-back) is not a unit test, because the store2 kit cannot mint a resident basis after a restore; that claim rests on the PC rows plus T-B10/T-B12/R0b. G4 asserts the owner mark and slot value, not the carried overlay.
- Not measured: 4x, Note 9.

## Next

Nothing further in #2030 once the PR merges. #2071 and #2072 each need their own session, trace, plan and gates.
