# #1447 stage handoff: Stage C1 (capability row, gate refusal, dispatch, script listing, bypass inventory, worker-dist CI check), 2026-12-09

## What this stage was

Stage C1 of the accepted re-plan (`PLAN.md`, `STAGE_REPLAN_HANDOFF.md`): an approved workspace script becomes a callable model tool. It stays dormant on devices, because nothing writes a script approval until C2 adds the Scripts section and the approval dialog. Stage A's Worker protocol and Stage B's formats do not change. The PR uses `Refs #1447`.

## Completed in this stage

- Branch `claude/1447-c1`, cut from `origin/main` 42edd42a6 and rebased before the push. Files:
  - `toolCapability.ts`: `SCRIPT_URL = 'internal:script'`, a URL capability row (`code-run` for any name), `code-run` `auditRequired: true`.
  - `toolAuthorize.ts`: `unadvertised` and `no-workspace` refusals for a script call, before the deny list. `toolApproval.ts`: dialog server label `workspace script`.
  - `mcp.ts`: the first statement of `dispatchToClient` routes `internal:script` to `callScriptServer`, which needs the run's workspace and tags every result.
  - New `src/ts/process/mcp/scriptTool.ts` (outside the Worker folder): `runScriptCall`, one module-level host, a never-rejecting serial queue; at each call's turn it hashes the stored entry, reads the approvals file, re-checks the live entry synchronously and runs.
  - New `src/ts/process/utility/runScriptTools.ts`: `listWorkspaceScriptTools`. `advertisedFor.ts` takes `scripts`; `runServerTools.ts` takes `reservedNames`; `utilityConversation.svelte.ts` lists scripts before servers for Utility and Hybrid runs with a workspace.
  - New `util/checkScriptWorkerDist.mjs` and its step after `pnpm check:dist` in `.github/workflows/ci.yml`.
  - Tests: 6 new files (scriptGate, scriptTool, mcp.scriptCall, runScriptTools, utilityScriptListing, util/checkScriptWorkerDist) and legs in toolCapability, toolAudit, gateBypassInventory (C9 (a)-(f)), scriptConsentBoundary, advertisedFor, runServerTools.
  - `Agents/mc/1447-c1.md`: MC-9970 to MC-9974 (derived rules, not asked).
  - Working papers (plan, checklist, Gate 1 and Gate 2 verdicts) stay in the session scratch folder `%TEMP%\risu-b715\1447c1\`; their findings and dispositions are in this file.
- Not touched: `src/ts/process/mcp/script/**`, `scriptRecords.ts`, `scriptApprovals.ts`, `workspaceConfig.ts`, `toolGrants.ts`, every `.svelte` component, en.ts and the locales, `.bin`/`.rtb` code.

## Gates

| Gate | Reviewer | Verdict | Notes |
|---|---|---|---|
| Plan | Opus designer | v1 | conflicts C-1..C-5 with the accepted chain, each resolved (scriptTool.ts outside the Worker folder; one approvals lookup per candidate; RR base 42edd42a6) |
| Gate 1 r1 | fresh opus-reviewer | `[EDITORIAL]` | E1 (queue so approvals are read at the call's turn, closes W4) and E2 (C9 leg (f) for the Worker port) taken into code; E3, E4 test specs taken; E5-E8 below |
| Gate 2 r1 | fresh opus-reviewer | `[EDITORIAL]` | no SUBSTANTIVE; E1 comment, E2 re-check R pinned per field, E3 bad-args leg end to end, E4 backtick import pattern applied; E5 below |

No reject; no advisor escalation was due. The senior-advisor challenge was skipped: C1 changes no persisted format and is cheap to reverse.

## Test results

- RR: 11 failed / 79 passed on 42edd42a6, each by its assertion (coder run and Gate 2's independent re-run on a pristine base).
- Mutants: the coder ran every "run" mutant of the plan plus M94 in scratch copies, all killed; Gate 2 re-ran eight of them with identical counts, killed M93 and its own G-mutants; the survivors it found were closed by the Gate 2 editorial pass. G-holders (duplicate-name check removed) is equivalent, because the reader marks a duplicate name corrupt.
- Real build (Gate 2 scratch): `vite build` exit 0 and `checkScriptWorkerDist.mjs` all ok. In-CI evidence is the PR run.
- Pre-push set and svelte-check: see the PR for the post-rebase counts.

## Known limitations and leftovers

- Gate 1 E5: a run including a module whose URL is `internal:script` has its tool listing reject, as on 42edd42a6 for any unknown `internal:` URL (not a C1 regression).
- Gate 1 E6: arguments are snapshotted after the dialog answer, so a mutation between the dialog summary and the snapshot is not closed (low risk: only page code holds the parsed object).
- Gate 1 E7: a `__proto__` parameter disappears from the schema that `simplifySchema` sends in all four adapters; C2 may refuse the key at write.
- Gate 1 E8: a failed script listing (store read error, newer or corrupt approvals file) gives the run no notice; C2 owns any notice.
- Gate 2 E5: the queue is page-wide. A queued call sees Stop only at its turn (at most one earlier call's 10 s bound), and an approvals read that never settles would hold every later script call on the page.
- Device rows: none for C1 (C11 runs in CI).

## Instructions for the next stage (C2)

- C2 needs C1 merged. Read this file, `STAGE_B_HANDOFF.md` (section "Instructions for the next stage", C2 notes) and `Agents/mc/1447-c1.md`; not this session's transcript.
- Nothing writes an approval yet: C2's approve path is the first writer. Approve with the hash of the stored entry as `readScripts` returns it, and only if a re-read after hashing still has that hash (Stage B Gate 1 r2 E-d).
- C2 owns the Scripts section, the approval dialog, the `ScriptRefusal` texts, the confirms for remove, reset and removing unreadable entries, any notice for a failed listing or unreadable approvals file, and the decision on refusing a `__proto__` parameter key. P2 (PC end to end) and D6-D8 are C2's rows. C2 uses `Closes #1447`.
