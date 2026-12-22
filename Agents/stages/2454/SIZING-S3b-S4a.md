# Sizing packet: Node always-on S3b (#2454), S4a (#2453) and the workspace (#2457)

Design-only session `claude/nodes3b4a-design`, base origin/main `8262c0059`, 2026-12-22. One unified design pass over one area (MC-14550). Input to the designer; not a plan.

## 1. Inputs (read by reference, do not copy)

- D0 design r6: `Agents/stages/2395/D0-DESIGN.md` (section 3 Delivery D-1..D-13, section 5b r4 asker rows as superseded input, section 6, section 7 F1-F37, section 9 S4a inputs, obligations, tests T3/T4, mutants), `ADVISOR.md` (C6-C11), `g1-r4.md` (F29-F37 stage obligations).
- S3a sizing and plan: `Agents/stages/2452/SIZING-S3a.md`, `STAGE_HANDOFF.md`. The S3a-1 plan (`PLAN-S3a1.md` r2) is being built in the parallel worktree `nodes3a1` (uncommitted); its interface is summarised in `Agents/stages/2453/SURVEY-S4a.md` item 4. Do not duplicate S3a; build on it and list every interface assumption.
- Rulings: `Agents/mc/d0design.md` (MC-14210..14219, d0design-P1..P8), `autonomy.md` (MC-14240..14244), `maintaineranswers.md` (MC-14281..14284), `nodes0.md`, `nodes1.md` (MC-14480, 14481), `nodes2.md` (MC-14540..14543), `nodes3design.md` (MC-14630..14635), this pass `nodes3b4a-design.md` (MC-14690..14696). Maintainer direction `Agents/Direction-Autonomous-Execution-2026-12-21.md` (section 9: any mandatory human intervention needs the six-point justification).
- Code surveys (base `8262c0059`, file:line): `Agents/stages/2454/SURVEY-S3b.md` (authorization pipeline, grant stores, schedule record and arm hash, tool loop, file tools, notices, Node consent writes) and `Agents/stages/2453/SURVEY-S4a.md` (server.cjs, S0 spike launcher, Docker, S3a-1 contracts, secure context, dev-only switches).

## 2. Rulings made in this pass

| ID | Ruling |
|---|---|
| MC-14690 | Docker runner: non-root user, Chromium sandbox on; refuse with an operator-doc reason where the sandbox cannot start |
| MC-14691 | #2457 workspace designed here, built as its own ticket before S3b's Node file tools (scope cut) |
| MC-14692 | Remote asker (MC-14218 channel) not in S3b; own later ticket (scope cut). `onException` only until then |
| MC-14693 | Per-schedule authority row = two switches, "May use tools" and "File operations" (read/create/modify/move), off by default, narrowing only; delete/transfer/execution not offered to schedules |
| MC-14694 | Workspace root operator-set, default `<cwd>/workspaces`, outside `save/`, one subfolder per assistant, not in `.bin`/`.rtb` |
| MC-14695 | No workspace browser; review is through the assistant in an attended chat |
| MC-14696 | Node `notify`: notice shown once on the next open page, toast plus browser notification if permitted |

## 3. Units and order

Proposed order (designer may change with reasons): S3a-1, S3a-2 (in flight, not ours), **S4a**, **W (#2457)**, **S3b**, FF-conv (#2571), S4b (#2455), S5.

| Unit | Mechanisms (survey refs) | Critical contracts |
|---|---|---|
| S4a supervisor | CommonJS supervisor (no `src/ts` import), CDP over `ws` (S0 launcher in scratch `nodes0\h\lib.mjs`, survey B item 2), enrol via request/code files (S3a-1), tick/bootId hang detection, restart, TZ, profile 0700 outside `save/`, SIGHUP (MC-14481), SPKI pin for the local-CA HTTPS cert (A6), throttling flags (A7), secure-context rule (C8; premise partly stale: software-key fallback exists, survey B "Summary"), dev-only override absent from production bundles, Docker non-root + Chromium + sandbox (MC-14690), docker-check, per-key storage-write counting for the soak (no request log exists today), PC end-to-end + 1 h soak | security (enrol code handling, override absence), process lifecycle |
| W workspace (#2457) | Server-owned folder per assistant under an operator root (MC-14694); server routes for the file tools on Node (today `folder-unsupported` / `no-folder`, survey A item 5); traversal and symlink safety; size/count bounds; which keys may call (runner key included: it needs them; viewer pages too for attended chats); assistant delete; restore behaviour (device-local; MC-14283); how `toolLoop.folder`/`grants` addresses it on Node | security boundary, persisted lifecycle |
| S3b authority and tool loop | Assistant-scoped grants on Node (only D1 folder grants are assistant-scoped today and are Tauri-native, survey A item 2); the authority row (MC-14693) storage and its effect on the arm hash (survey A item 3: record guard forbids `grant`/`approv` member names; `onException` passes); `onException` member (deny default, skip, notify; pause waits for #2323) and hash compatibility; tool-bearing run loop replacing `newToolFreeLoop` on the Node runner; decision-order insertion point in `decideToolCall` (no asker seam; never prompt on the runner page, never auto-approve, MC-12894); revocation at next call (grants already re-read per lookup; allowances by epoch); C6 consent-file concurrent writes on Node (writers use `'unconditional'`; two pages can lose an update); A10 restoreGen recheck; Tauri skip and Android `needs-tools` refusal for tools-marked schedules on hosts that do not run them; set-time card copy (C10) naming schedule and workspace, en + 7 locales; exception reports and tool outcomes in the outbox via D-13's additive path; notify on Node (MC-14696) | security enforcement, format (schedule member, arm hash, outbox record), durability |

## 4. Decision-critical items for the designer (not product questions unless they turn out to be)

1. What "assistant-scoped grants" means on Node concretely: a new server-side or byte-store grant row keyed by assistant id, its rights vocabulary (reuse `FolderRight`), who writes it (attended page), cleared on restore (MC-3415).
2. Where the authority row lives (device-local: Node schedule state doc; Tauri `consent/schedule-state.json`) and whether it enters the arm hash (`model` input of `scheduleArmHash`) so a changed row re-confirms.
3. How non-file tools (MCP servers, workspace-keyed grants) apply to an unattended Node run under "May use tools": which grants count, given workspace-keyed rows and no assistant-to-workspace grant key.
4. `onException` outcome for an operation without authority, with no asker: every path ends deny/skip/notify; absence of an answer never expands authority (MC-14242).
5. Plugin-added providers: no guard designed here may refuse them (maintainer ruling 2026-12-22); refuse only for real technical impossibility.
6. Gate for opening tool use: MC-14540 keeps Node command writes closed until S4b; S3b evidence through seams and `nodeServerFixture` plus S4a's dev-only override.
7. Build split: a recommended ticket list with size (prod/test lines), tier, reviewer and dependencies; S3b likely splits (for example S3b-1 authority model and schedule members, S3b-2 Node tool loop and exception outcomes).

## 5. Size (judgement, to be replaced by the designer's estimate)

S4a 250-350 / 300-450 (D0 r6) plus Docker sandbox, SPKI, request counting: likely 400-600 / 450-650. W: 300-500 / 500-800. S3b without the asker: 600-1,000 / 900-1,400. All Tier 2, `opus-reviewer`.
