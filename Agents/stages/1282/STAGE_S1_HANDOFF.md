# #1282 stage S1 handoff: pure judge modules (2026-12-08)

**Completed:** branch `claude/1282-s1`, PR with `Refs #1282` (no closing keyword; the ticket stays open). Plan stage S1: four dormant modules, no UI, no setting, no persisted format, no locale key, nothing imports them yet.

**New files:** `src/ts/process/mcp/approvalJudgeSpec.ts` (J1 render, verdict parser and mapping, E3 `existingWriteTarget`, E6 `wholeFileEdit`), `approvalBodyScan.ts`, `approvalJudge.ts` (`runApprovalJudge`), `approvalJudgeRoute.ts` (`openAICompatibleRoute`, pin, `routeMatchesPin`, URL validation and joining, `readRouteKey`); tests in `src/ts/process/mcp/tests/approvalJudge*.test.ts` and `approvalBodyScan.test.ts`; harness producers `Agents/Tools/approve-eval/judge1/{scanFixtures,eligibilityFixtures,probeFixtures}.mjs` with generated JSONL in `judge1/fixtures/`. One tracked edit: `src/lib/ChatScreens/chatRowInertKeys.test.ts` (one narrow `SAFE_READERS` entry for the route resolver, which never runs in row creation). MC entries: `Agents/mc/1282-s1.md` (MC-9320 to MC-9322).

**Scan rules stay swappable (read this before A3).** `approvalBodyScan.ts` takes its rules as a table (`EVAL3_SCAN_RULES`, `DEFAULT_SCAN_RULES`) and `runApprovalJudge` takes `scanRules`. The tables are development shapes copied from eval3 and eval4 S2'; they are NOT frozen. A3 re-authors P, V and scan v2 blind to the dev failures and freezes them; S2 then swaps the table. P and V are not in S1 (P needs the per-turn result buffer, V needs request and path context).

**Decisions that bind S2/S3:**
- The route resolver is a fail-closed mirror of `requestOpenAI`: null unless every input it reads for the model is neutral. Applied additional parameters keep the route only when every entry is a non-header key from a generation allowlist (temperature, top_p, ..., response_format); `openrouterProvider` order/only/ignore non-empty, nanogpt `X-Provider`, `risu/free`, a non-string or relative or non-http(s) URL, userinfo, unknown ids all give null (never the api.openai.com fallback). OpenRouter attribution headers are dropped and declared. Users with routing parameters on a reverse proxy therefore get no judge (disclose in Settings help).
- The key is read from the connection object that supplied the compared URL (R3-1); a connection that needs re-entry rejects before and after the await.
- Outcomes: only a parsed `approve` approves; abort and key failure abstain `error`, timeout `timeout`; nothing ever returns `deny`.
- E3/E6 are pure over an injected reader `{statFile, readText}`; S2 binds the workspace store and adds the check points (classification, both `unchanged()` sites) and S3 the handler (`createOnly`/`keepsRest`).

**Tests:** 266+ targeted tests (approvalJudgeSpec, approvalBodyScan, approvalJudgeEligibility, approvalJudge, approvalJudgeRoute) pass; harness producers `--check` up to date; J1 parity 819 + 17 probe lines byte for byte. Mutants killed per the coder reports (c1, c2, c3, c4, scratch runners, files restored). `svelte-check`: 0 errors. Source-scan tests (themePack areaParts, StudioPresetAdvancedForm provider, localeParity, fieldRegistry, every `readFileSync` test): all green: 191 files, 6466 tests (3 skipped) in one run with the new modules.

**Gate 2:** round 1 [REJECT] (F0 type error, F1 additional parameters), round 2 [REJECT] (F10 OpenRouter provider block, F11 denylist; mechanism changed to the allowlist), round 3 [EDITORIAL].

**Leftovers (none block merge):**
- F3: `JSON.stringify` leaves U+2028, U+2029 and U+0085 raw inside the boundary; escaping them changes the render hash, so A3 decides (render j1.2) before it freezes.
- F8 timing: render and scan run synchronously before the first await, so `timeoutMs` is not wall-clock for them (30 KB worst case about 177 ms on the PC); S2's `judgeCall` must still catch any resolver throw and map it to `unavailable`.
- F15: a malformed database array `customProxyRequestModel` can alias to a string wire model (still pinned and disclosed).
- F16: the body-key guard `populate()` does not set `openAIFlexProcessing`/tools; `service_tier: flex` is accepted as neutral.
- F17: three equivalent survivors (re-entry pre-check, last-`=` split over-block only, `header::` clause under the allowlist).
- Open items of PLAN still owed to S2: Open item 1 (typed turn text capture point), Open item 3 (Node server proxy body logging), Open item 4 (S4 audit `n`).

**Device rows:** none.

**Next stage instructions:** S2 reads PLAN.md plus this file; paste the Gate 1 round 3 amendments (R3-2, R3-5 still open) into its brief. S2 needs A3's frozen scan rules before arming; S3 waits for the arming gate. Stage B (one Note 9 row) is still owed to lane A.
