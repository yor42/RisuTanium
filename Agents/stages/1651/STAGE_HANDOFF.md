# #1651 stage handoff: design and sizing (docs only), 2026-12-11

## What this stage was

Design and sizing of an out-of-renderer (native out-of-process) Lua host that could replace the #1447 Worker script host on Tauri, judged on performance and memory benefit as the maintainer asked (MC-10211). No application, Rust, Kotlin, manifest or CI change. The PR uses `Refs #1651`: the issue stays open for its next stage, G0.

## Completed in this stage

- Branch `claude/1651` from origin/main `b97b1948a`. Files, all new:
  - `Agents/stages/1651/PLAN.md`: the only committed design record (plan v6). Every requirement, invariant, test and decision is stated there.
  - `Agents/stages/1651/gates/`: `sizing.md` (investigator sizing packet), `advisor1.md` (senior-advisor challenge), `gate1r1.md`, `gate1r2.md`, `gate1r3.md` (Gate 1 verdicts), `gate2r1.md` (Gate 2 verdict), committed verbatim as provenance.
  - `Agents/mc/1651.md`: MC-10210 to MC-10218.
  - This file.

## Gates

| Step | Role | Result | Notes |
|---|---|---|---|
| Sizing | investigator (Sonnet) | complete | named the MC-9732/MC-9720 conflict and the missing go/no-go numbers |
| Plan v1 | designer (Opus) | DEFER | thresholds T1/T2 on a Note 9 row |
| Challenge | senior-advisor (Fable) | revise | 5 blocking flags: the crashes predate the Worker, the one recorded loss fits the page V8 heap limit, M1 could not change the decision, M5 not runnable on the Tab S9, AndroidX JavaScriptSandbox (A5) missing |
| Plan v2 | designer | PARK | after the Fold 7 observation |
| Gate 1 r1 | opus-reviewer | `[REJECT]` | reopen trigger R-a ambiguous with an always-true clause; X1 lacked its fields |
| Plan v3, v4 | designer | benefit-based | v4 after MC-10211: no performance or memory case for C1; trigger Lua is the real lever |
| Gate 1 r2 | fresh opus-reviewer | `[REJECT]` | the committed plan carried the C1 design only by reference to scratch files; trigger-Lua memory used app-process PSS, not the renderer |
| Plan v5 | designer | self-contained | mechanism changed at the second reject: one self-contained record |
| Gate 1 r3 | fresh opus-reviewer | `[EDITORIAL]` | E1-E9 applied in plan v6 |
| Gate 2 | fresh doc-verifier (Sonnet) | `[EDITORIAL]` | PLAN.md equals plan v6 by hash; v6 is editorial over v5 plus settled answers; gate files equal their originals; MC entries match the answers; three wording softenings applied to `Agents/mc/1651.md` |

Reject streak: two consecutive substantive rejects (r1, r2), then `[EDITORIAL]`; no advisor escalation was due.

## Decisions (maintainer, AskUserQuestion, 2026-12-11; entries in `Agents/mc/1651.md`)

- MC-10210 Fold 7 observation; MC-10211 judge on performance and memory benefit; MC-10212 separate TL-1, TL-2, TL-3 tickets; MC-10213 G0 spike first, as #1651's next stage; MC-10214 TL-1 leases its own Note 9; MC-10215 X1 under #1619; MC-10216 Fold 7 updated when X1 ships; MC-10217 trigger-Lua cap after TL-1; MC-10218 no low-memory refusal for tool scripts.
- Not amended: MC-9720, MC-9730, MC-9731, MC-9732 and MC-9737. PLAN.md Q9 holds the wording a later GO would need.

## Test results

Docs only: no application tests apply, and CI skips `Agents/**`. No CI-covered file imports anything changed here.

## Unresolved and leftovers

- Proposed tickets to open (lane A): X1 under #1619 (MC-10215); TL-1, TL-2, TL-3 (MC-10212); the trigger-Lua cap ticket after TL-1 (MC-10217); M4, WebView2 Worker rows (PLAN.md Q11). Their scope is in PLAN.md Q10 and Q11.
- Open for later sessions: OQ-D (TL-2), OQ-E (after TL-1), C-OQ-a to C-OQ-d only if G0 leads to G1.
- No device rows are owed by this PR.

## Instructions for the next stage (G0)

- G0 is a scratch-only spike: the wasmoon glue under AndroidX JavaScriptSandbox. First check that the sandbox runs WebAssembly at all, then start-up, process baseline memory, heap-limit semantics, kill latency and API 24-28 behaviour (PLAN.md Q10, G0 rows). No repository change. It starts only after the maintainer is asked (MC-3621, MC-3622). Results return to the maintainer before any G1.
- Read this file and `PLAN.md`; not this session's transcript.
