# #1268 (T5) STAGE_S3S_HANDOFF: workspace stdio (consent per workspace, own owner and transport, restore clear)

## Completed
- PR from `claude/1268-s3s` (`Refs #1268`), stage S3s of Agents/stages/1268/PLAN.md rev 4, under the stage plan accepted at the stage Gate 1 (round 3 [EDITORIAL], after two rejects, the maintainer's MC-8564 and a senior-advisor challenge) and its two Gate 2 plan amendments (MC-8566, MC-8567).
- The parent plan gained "Amendments after acceptance (S3s)" (PLAN.md, end): S4, S2b and S5 plan against it where it disagrees with the text above it.
- Store (process/mcp/stdioApproval.ts): `admitWorkspaceStdio` with owner rows `ws:<workspaceId>` keyed by `spawnHash` in the v1 approvals file (no format change); module and workspace rows never admit each other; the seal check comes before any `ws:` lookup; per-page decline memory; `admitStdio(spec, owners, url)` so every module caller writes its spawn audit entry.
- Spec and consent (stdioSpec.ts): `spawnHash` over defHash and the secret env sorted by uppercase name; the consent names workspace and server, shows command, args, plain env and secret env as `Environment "NAME": (secret)`; the formatter receives names only (`consentViewOf`).
- Audit (toolAudit.ts): `auditSpawnDecision` gains `ws`, written after every answered stdio prompt, module (`ws` null) and workspace.
- Owner (new process/mcp/workspaceStdio.ts): one entry per (workspaceId, `wsmcp:stdio/` URL), pending or live, one `life` and one end rule (invalidation scoped per entry and workspace, `close`, 20 s start bound, 30 min idle, refused `beforeCreate`, spawnHash mismatch, restore seal); admission before any entry access; joins only within one workspace with an equal spawnHash; waiters race the life, so every waiter returns at an end. Workspace stdio clients never enter `MCPs`, `registry` or `creations`; `createMCPClient` still refuses every `wsmcp:` URL.
- Spawn and transport (new process/mcp/stdioSpawn.ts): the module branch is the old spawn body byte for byte; the workspace branch spawns exactly the admitted spec, rechecks the stamp right before `Command.create`, kills the child exactly once, and talks through its own MCP stdio transport (newline-framed writes, `\r\n` tolerated, non-JSON stdout lines ignored, notifications settled once written, requests matched by id).
- Call path (mcp.ts): `wsmcp:stdio/` calls go through `callWorkspaceServer` behind the gate to `callWorkspaceStdio`; declined and sealed calls give the MC-8561 texts and are recorded as denied/refused, never `ran`.
- Listing (process/utility/runServerTools.ts): a stdio phase after the HTTP phase, one server at a time, consent unbudgeted, then the 20 s start bound; assembly recheck drops a server whose stamp changed (`serverChanged`); off desktop marked with no prompt; declined servers get `declinedOnPage` on later runs only; a sealed listing shows nothing.
- Restore (drive/rtbBootRestore.ts, rtbRestoreInstall.ts, rtbRestoreFinish.ts): `clearWorkspaceStdioApprovalsForRestore()` beside the grants clear on both paths; an unreadable file is kept and named; a failed write of a readable file stops the restore (MC-8560); the seal ends running and starting workspace programs.
- Invalidation (runServerClients.ts): an import-light listener that the owner registers, so edit, remove and disable end the entry.
- en.ts: 6 keys plus 7 locales (translator; Korean reviewed by the session; the maintainer reviews afterwards).
- Gate-bypass inventory (gateBypassInventory.test.ts): `workspaceStdio.ts` is the third file allowed to call a client method; new rows pin that `callWorkspaceStdio` is reached only from the gated `wsmcp:` branch and `listWorkspaceStdio` only from the listing.

## Decisions (MC-8560..MC-8567, Agents/mc/1268-s3s.md)
MC-8560 restore stops if the clear cannot write; MC-8561 declined/sealed tool texts; MC-8562 decline notice on later runs; MC-8563 shared-process limits (superseded); MC-8564 one process per workspace; MC-8565 30 min idle end; MC-8566 notification settle on the workspace path only; MC-8567 the workspace stdio transport. Orchestrator rulings without a question: AR5 masked line shape; a sealed listing shows nothing; the restore seal ends running programs (consequence of A7).

## Stage amendments (answers)
- SA3 met: the spawn uses the admitted spec, never URL text; the stamp (defHash, ref) is rechecked at admission and again right before `Command.create`; an end removes the entry so a re-enable respawns under admission; a call in flight on an ended program returns (no liveness limit left for workspace stdio).
- AR1 (runServerClients listener), AR2 (rtbRestoreFinish notice), AR3 (`admitStdio` url), AR4 (`admitWorkspaceStdio` input), AR5 (line shape), AR6 (install cause), AR7 (owner outside the registry): accepted at the stage Gate 1.

## Test results
- Final targeted run (Gate 2 round 3): 93 files, 1772 tests passed; `pnpm check` 0 errors. Repo-wide source-scan set before the transport remediation: 183 files, 6164 passed, 3 skipped; rerun after the rebase before push (see PR body).
- Reproducers: step rows fail on the pre-change source (scratch load-plugin substitution, no repository edits): step 1 39 failures, step 2a 54 of 57 rows (3 guards pass), step 2b RR rows, the notification and framing rows fail with "MCP did not respond"/start bound on the pre-remediation transport. Gate 2 round 3 ran a real MCP SDK 1.32.2 stdio server through the workspace path: it starts, lists and answers a tool call.
- Mutants: every mapped mutant killed across coders and gates, except equivalents named in the reports (MS41 not constructible without a new owner API; step e's `runSignal.aborted` recheck and the spawn `step()` race are defence in depth; one transport mutant equivalent at Gate 2 round 3).

## Gate record
- Stage Gate 1: r1 [REJECT] (declined texts counted `ran`; no stdio assembly recheck; kill left pending creations); r2 [REJECT] (hung handshake never settles; missing cross-workspace join and budget rows); maintainer MC-8564 and MC-8565, senior-advisor PROCEED WITH AMENDMENTS (A1-A8); r3 [EDITORIAL] (E1-E6 carried into the coder checklists).
- Gate 2 (opus-reviewer): r1 [REJECT] (notification wait hangs every start; E1-E3); r2 [REJECT] (writes carry no newline framing; E4-E5); r3 [EDITORIAL] (N1 below). Each Gate 2 reject was remediated by a fresh coder after a designer plan amendment, with the plan amendment reviewed in the next Opus round.

## Known limits and leftovers
- N1: on Windows desktop, stdio commands `npx`/`npm` cannot be spawned on either path (Rust std PATH search finds no `.cmd` without the extension); pre-existing on module stdio. S5 must solve it before shipping the `npx` filesystem starter for Windows (a capability entry for `npx.cmd` or a wrapper is a security-scope choice).
- Module stdio keeps upstream's transport: it waits for a reply to `notifications/initialized` and writes unframed messages, so standard servers do not start on the module path either (follow-up issue, MC-8566/8567).
- A page reload leaves workspace programs running until the app exits (plugin-shell kills children only on exit; no unload kill).
- Carried from S3h, not S3s scope: E3 (`approvedSnapshot` for `wsmcp:`, S4), E6 (restored header-slot names vs refused names), workspace deletion mid-run (S4's recheck refuses calls).
- T51 holds: no non-test writer of records, refs or OAuth fields was added.

## Device rows owed (synthetic data; PC sandbox profile; none run in this session)
- P1 (PC): a synthetic stdio MCP server run with `node` (not `npx`, see N1), one plain env and one secret env, enabled in workspaces A and B through a scratch harness outside the repository that builds a full `.rtb` with the record and refs through the real writers (S2a/S3h precedent; if the app refuses the file, P1 moves to S5). Rows: the consent names the workspace and server; the secret is masked and code names plain; A approved, B asks and gets its own program; module consent separate; Stop during consent means no spawn; after a restore it asks again; edit or disable ends the program at once; optionally, the program ends after 30 idle minutes.
- P1 observations owed by the senior-advisor's NEXT INVESTIGATION: after an end, no process of the server is left (direct and through a wrapper); after a landed restore and reload, the pre-restore program is gone. A wrapper descendant left behind becomes a known limitation and a maintainer question (advisor M3).

## Next stage
S4 (gate flags, predicate, refusals with the definition recheck, dialog, allowance, audit-first, list rows), its own session, worktree and PR, started only after the maintainer is asked. Read PLAN.md (including "Amendments after acceptance (S3s)"), this file and the repository.
