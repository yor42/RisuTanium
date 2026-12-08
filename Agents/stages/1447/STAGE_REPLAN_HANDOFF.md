# #1447 stage handoff: re-plan (design and sizing, 2026-12-08 to 2026-12-09)

## What this stage was

The re-plan that the #1270 plan ("Follow-up ticket: scripts") and the entry-gate spike (`STAGE_HANDOFF.md`, PR #1491) asked for. It is design and sizing only and contains no application code. The maintainer staged it on 2026-12-08 ("stage the re-plan"). The PR uses `Refs #1447`, because implementation comes in later stages that the maintainer approves.

## Completed in this stage

- PR from branch `claude/1447-replan`, cut from `origin/main` `8ababbf11`. The change is documents only:
  - `Agents/stages/1447/PLAN.md`: the accepted plan, which is designer v4 under a reading header.
  - `Agents/stages/1447/replan/`: the plan's by-reference chain (plan v1 to v3, Gate 1 rounds 1 to 4, both advisor reports, the sizing packet) and the executed scratch probes those reports cite.
  - `Agents/mc/1447-replan.md`: MC-9730 to MC-9739.
  - This handoff.
  - CI skips all of these paths, and no CI-covered file imports them.
- Sizing packet (`replan/sizing.md`) by a native `investigator`. It found the #1270 plan's line references stale and refuted two of its claims (that hooks were only planned, and that each restore path clears one consent). It found that both `.rtb` restore paths now clear three consents (tool grants, stdio approvals, folder consent), so the script clear becomes the fourth.
- Plan by the Opus `designer` in four versions:
  - v1, reviewed as `plan1b.md` (only its STATUS line, Summary item 8 and its open items were marked settled).
  - v2 after Gate 1 round 1 and the advisor challenge.
  - v3 after round 2.
  - v4 after the three-reject escalation.
- Gate 1 by a fresh `opus-reviewer` for each round:

| Round | Verdict | Substantive findings |
|---|---|---|
| 1 | `[REJECT]` | F1 settled answers not yet in the body; F2 memory legs that fail under the cap; F3 the heartbeat cannot reach the harness; F4 a reserved name read as corrupt |
| 2 | `[REJECT]` | N1 the heap cap does not bound wasm linear memory (fragmentation reached 429 MiB in 5 s, and 2 GiB if left to run); N2 the "no unpkg" CI check fails on wasmoon's own literal; N3 the rule that keeps a newer approvals file is not tested for revoke or workspace delete |
| 3 | `[REJECT]` | R1 ordinary text-building Lua that pins one string per step ends memory-cap with under 1 MiB of data |
| 4 | `[EDITORIAL]` (accepted) | none; six editorial items, carried below |

- `senior-advisor`:
  - Challenge before acceptance (`advisor1.md`): proceed with amendments, 12 flags.
  - Three-reject escalation after round 3 (`advisor2.md`): keep the own allocator and both bounds, add power-of-two rounding for blocks of 4 KiB or more, and make no universal memory claim. This direction is binding on v4.

## Decisions (maintainer, `Agents/mc/1447-replan.md`)

| MC | Decision |
|---|---|
| MC-9730 | A call runs at most 10 s of wall clock, start-up included; `Worker.terminate()` is the only bound |
| MC-9731 | Two hard memory bounds: 32 MiB of counted Lua heap and 128 MiB of Worker wasm linear memory. A recovered refusal does not end the call; only an uncaught memory error does. Amended twice on 2026-12-09 |
| MC-9732 | Scripts run in every page with storage (Android, desktop, a browser on the self-hosted server), always in the page's own Worker, never in a server process |
| MC-9733 | Every call re-reads the device-local approvals; no cross-tab broadcast (settles #1270 Gate 1 E8) |
| MC-9734 | Scripts live under their own top-level workspace config key `scripts`, with a 24 KiB sub-budget; not in `hooks`, not a library kind (settles advisor NI-2) |
| MC-9735 | An approved script is still a `code-run` tool that asks on every call; `code-run` gets `auditRequired: true`; the audit entry shape is unchanged; the elevate/`offerServer` prerequisite is not needed |
| MC-9736 | Scripts are approved in a Scripts section of workspace settings; one canonical hash covers source, description, schema and name; an unapproved script is never advertised |
| MC-9737 | v1 runs on the module Worker behind a host interface that can be replaced. Moving Lua out of the WebView (a native out-of-process host) is explored separately, under #1619 or a new ticket |
| MC-9738 | An approvals file this build cannot read approves nothing: a newer one is kept, a corrupt one can be reset behind a confirm |
| MC-9739 | A script beats a server tool of the same name, and a built-in tool beats a script (the script is marked "rename to use", never corrupt); Revoke all leaves script approvals alone; removing a script asks first; Hybrid runs with a workspace get scripts |

Derived rules confirmed by this session, which are not product choices:
1. 128 MiB is a ceiling, so refusals start below it.
2. The `.rtb` restore clear writes the empty approvals file even over a newer file, so that a restored script is inert (MC-8522; F10 with rule A-f).
3. Blocks of 4 KiB or more are requested from the allocator in power-of-two sizes. The 32 MiB count stays in Lua's own sizes.

## Stages (from `replan/plan2.md` section 7)

The stages, coders, reviewers, rows and dependencies are unchanged since v2. The content was updated by `replan/plan3.md` section 7 (`growthRefusal` and `installBoundedAllocator` in Stage A, C11t in C1) and by `PLAN.md` section 7 (`blockClass` in Stage A).

| Stage | Content | Tier, coder | Review | Device/PC rows | Depends on |
|---|---|---|---|---|---|
| A | Sandbox, own allocator, Worker entry, host, MEASURE-only entry, `Agents/Tools/lua-worker/` harness | 2, Opus | opus-reviewer, Gates 1 and 2 | P1 (PC), then D1-D5 and D9 on a MEASURE release APK of the A branch; C1 starts only after they pass | none |
| B | `scripts` reader and mutators (format rules S-a to S-e), canonical hash, `consent/script-approvals.json` with status and reset, the fourth clear on both restore paths, workspace delete, `restoreScriptsClearFailed` in 8 locale files, `Agents/mc/1447-b.md` | 2, Opus | opus-reviewer | none | none (can run in parallel with A) |
| C1 | Capability row and flag, gate refusal, dispatch branch, script tool listing and advertising, reserved names, gateBypassInventory, `util/checkScriptWorkerDist.mjs` and its CI step | 2, Opus | opus-reviewer | none on device (C11 runs in CI) | A rows passed, B |
| C2 | Scripts section, approval dialog, locales | 2, Opus for the dialog and approve/reset paths, Sonnet acceptable for the list | opus-reviewer for the dialog, approve and reset; native Sonnet for the rest | P2 (PC end to end), D6-D8 | C1 |

Each stage gets its own session, worktree, `claude/1447-<stage>` branch, PR, stage handoff and `Agents/mc/1447-<stage>.md`. A, B and C1 use `Refs #1447`; C2 uses `Closes #1447`.

Format: scripts do not touch `hooks`, so F-a to F-d stay as #1270 set them and no `hooks` addition is planned. The `scripts` key has its own forward-compatibility rules S-a to S-e (`replan/plan1b.md` and `replan/plan2.md` section 1). Stage B records them in the module comment and in `Agents/mc/1447-b.md`.

## MC-329 implementation checklist (Gate 1 round 4 editorial items, `replan/gate1r4.md`)

1. F1 (Stage A or B author, plan text): the side-effect bullet "up to about 21 MiB more" applies to the executed corpus only. A block of 4 KiB or more can occupy up to twice its Lua size; for example, six strings of 4 MiB plus 1 byte took 40.0 MiB without rounding and 71.1 MiB with it.
2. F2 (Stage A): read AC7(1) as "an allocation that the 32 MiB bound still refuses after Lua's own recovery raises a memory error; if the script does not catch it, the call ends with the memory message".
3. F3 (Stage A stop rules):
   - The staircase rule gains a branch: any other ending, or an end size above 128 MiB, means stop and report.
   - Lowering `caps.linearBytes` for A4(b) must re-check that M54 and M57 still end `ok`.
   - The Stage A mutant list includes M66, in both places where the plan lists it.
4. F4 (optional): list A4(b) as a second killer of M66.
5. F5 (Stage A, D5): the MEASURE-only path records which bound ended the run (`refusedHeap`/`refusedLinear`), or the stage says it cannot.
6. F6 (Stage A): `installBoundedAllocator` returns a live stats object `{used, refusedHeap, refusedLinear}` on success, which `runSandbox` passes to `onMemory`. No module-scope state.

## Owed by later stages (from `PLAN.md` "Open items")

- Stage A, before its own gate, under stop rules rather than tuning:
  - Re-execute the A4(a) corpus, the staircase, and the A4(b)/(c) legs inside the real sandbox.
  - Run M54, M55, M57 and M64 to M66 against the actual tests.
  - Establish whether the MEASURE path can report the linear end size.
  - Run T1 inside Vitest's fork pool, build the worker chunk in a normal build, and include the MEASURE block in the Android APK.
- Device rows on a Note 9 (lease through the guard; see the trap below):
  - D1-D5 and D9 against a MEASURE release APK of the Stage A branch: the four hang shapes against the real built Worker (asset URL, not a Blob URL), a tap answered during the hang, CPU back to idle, and a 20-cycle kill row on the real Worker.
  - Kill run-on, row D3 (`replan/plan2.md`): a loop on the device reads `/proc/<renderer pid>/task/*/stat` every 100 ms and dates the time from `terminate()` until the Worker thread's utime stops or the task leaves. If no task can be identified, D3 uses the spike's window method, and UI copy never promises a faster stop than the one measured. The staging brief asked for a monotonic in-Worker heartbeat instead. Plan v2 removed it (Gate 1 round 1 F3; advisor flag 6), for two reasons: the heartbeat could not reach the harness through the host interface, and a heartbeat from inside the Worker cannot date when the thread actually stops, because nothing arrives after `terminate()` either way.
  - D5 memory rows, with the binding RSS rule.
  - The advisor's optional maintainer question, "end a running script when the app goes to the background", is asked only if row D9 fails.
- Stage C1 coder: glob for where the util script tests live before placing C11t.
- Spike trap that still applies: the WebView renderer is `com.google.android.webview:sandboxed_process0:…`. Match `sandboxed`/`webview` and read it by pid, never by package name.

## Notes, not scope

- Trigger Lua off the main thread (#1619 direction): `replan/plan1b.md` has a note. Today's trigger Lua runs on the main thread (`scriptings.ts`) and calls app APIs, so it is not part of #1447. The script host interface (MC-9737) could later serve it. #1619 owns that question.
- A native out-of-process Lua host, which would take Lua memory off the WebView's budget: MC-9737 sends it to #1619 or a new ticket. Native Lua on a thread inside the app process was set aside, because such a thread cannot be killed.

## Leftovers

- The scratch probes in `replan/*scratch/` are evidence and are not maintained. Stage A re-creates what it needs as tests or as the `Agents/Tools/lua-worker/` harness.
- The lease helper observation from the spike handoff (`workflow-device-reset.mjs end` releases the lease itself) is still uninvestigated. It belongs to whoever owns the lease helper.
- Unused dispatch receipts: `1447r-design-1` and `1447r-adv-1` were registered under the wrong mode, voided as failed and never dispatched.

## Next stage

Ask the maintainer before starting Stage A or Stage B; the two can run in parallel. Lane A writes the staging prompts. Each stage session reads this file, `PLAN.md` and the `replan/` files that `PLAN.md` cites, not this session's transcript.
