# Stage handoff: Iris v2 reads epoch (#2796), branch claude/irisepoch

## Completed
- One PR, Tier 2 critical. Changed contracts: the security boundary (conversation-long app-data read grants and a live run's app-data access) and the save format (a new optional `readsEpoch` key on `utilityAssistants` v1 records).
- Plan `Agents/stages/2150/PLAN-irisepoch.md` (designer), with the binding Gate 1 corrections appended. Gate 1 opus-reviewer r1 [EDITORIAL] (`gate/g1-irisepoch-r1.md`).
- Implementation by sonnet-coder (`gate/impl-irisepoch-1.md`). Mutants in a scratch copy (`gate/mutants-irisepoch.md`). Gate 2 opus-reviewer r1 [EDITORIAL] (`gate/g2-irisepoch-r1.md`). Its E1, E2, N1 and N2 were applied by the orchestrator, then re-checked independently (`gate/g2-irisepoch-recheck.md`).
- Rulings: `Agents/mc/irisepoch.md`, MC-15870 to MC-15873. Follow-up filed: #2832 (the parked window, scope cut MC-15872).

## Decisions
- Each assistant record may carry `readsEpoch`, a uuid stored fresh on every write of the reading switch (off and on), on the Iris flip after a `.bin` import, and on the toggle seed. A boot seed stores none.
  - Absent reads as `''`, with no rewrite.
  - A non-string value reads as `null`: the assistant starts no app-data run and no grant counts for it (MC-15871).
- The producer is the leaf `src/ts/process/utility/assistants/readsEpoch.ts`, which imports only `uuid`.
- A conversation grant is recorded and read under its epoch. A run captures `readsEpochAtStart` when it registers. `allowed` and `stillWanted` fail once the live epoch differs, and `grantKey` carries the captured epoch.
- The #2755 fast-forward hook keeps a grant only when the landed record is readable, reading and carries the grant's epoch.
- The key is not a separate store2 field. It needs no new dirty dependency and no new fast-forward step. `.bin` still leaves the assistants out. A full `.rtb` carries the key.

## Known limitations and effects (also in the PR body)
- While a peer's off is parked on this page, this page's grants still count until a pass lands (MC-15872, #2832).
- A stale pre-epoch page that turns reading off and then on stores no new epoch (MC-15873).
- When two pages write the same switch at once, they now get a `config:utilityAssistants` conflict question, because their tokens differ.
- A peer's off-then-on combined with this page's unsaved list edit also raises that question.

## Corrections to earlier records (#2755, PR #2818)
- MC-15714 and the #2755 handoff described the deferred miss only as an "off then on with no net change". The miss was wider, and this PR closes all three cases:
  - Off then on, plus another list edit in the same pass.
  - An off that reached the page but did not land before the on.
  - A live run's `allowed()` that read only the local list.
- `gate/mutants.md` M9 note: the first M9 was equivalent to M5. The correct M9 (the clear runs inside apply, after the write) is killed by C3 only (`gate/g2-r1.md` F1).

## Gates and tests
- Red before green: R1 to R14 and R7b each failed on db212c173 on an assertion. The failure evidence is in `gate/impl-irisepoch-1.md`.
- Compatibility guards: G1 to G8, extended after Gate 2 with the persona and memory editors. MC-15871's run-start guard was added after Gate 2 (N1).
- Mutants: 14 of 15 killed. M14 is equivalent: `stillAllowed` latches before every `scopeOf` read.
- `pnpm check`: only the 2 known `rcbs/engine.ts` errors (`@panpka/rapidcbs` missing from the shared `node_modules`).

## Next
- Lane A merges on green CI at the reviewed head. Any later head needs a fresh re-check.
- Owed device rows: none. The change is logic-only and has no UI.
