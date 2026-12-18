[EDITORIAL]

# SR-1 (#2193) Gate 2 round 2 re-check, opus-reviewer (fresh)

## Summary
- F1 is closed. A-T3, A-T4, A-T5 and the zero-child-round case now run over [anthropic, openai] x L in {25, 4, 40}, through the real `requestChatDataMain` and each provider's own loop. The no-reserve and no-wind-down mutants fail the OpenAI rows at all three limits (executed, below).
- The F4 change (`partialClosing`) is correct at every root position the parent model can see. It adds no number for the model to read and does not change any round arithmetic. My provider-level probe of a delegation in round L, on both providers, confirms it and fails when the line is made unconditional.
- F3 and F5 change only labels and wording. Apart from those, nothing changed since r1: the diff of the two saved diffs touches only the five paths below.
- Two EDITORIAL nits (E1, E2) on test wording. No SUBSTANTIVE finding.
- INCIDENT (process, no lasting effect): while probing, two of my commands used relative paths with .NET `[IO.File]` calls. Those resolve against the process directory, which was the repository worktree, not my scratch copy. As a result I briefly mutated the worktree's `src/ts/process/utility/subRun.ts` twice, restoring it byte-exactly each time, and created an empty `src/ts/process/utility/tests/g3probe.svelte.test.ts`, which I then removed. The worktree has been verified back at the reviewed snapshot (details under Incident). I re-ran the type check afterwards so that it is not contaminated.

## Scope and snapshot
- Worktree `C:\Projects\RisuAI\.claude\worktrees\sr1`, base bc637622b (HEAD), uncommitted. The current `git diff` SHA-256 is AE865216...8310DB, the same as the saved `sr1-r2.diff`. I checked this at the start and again after the incident cleanup. `git status --short` shows 59 entries: r1's 58 plus the untracked doc `Agents/stages/2193/sr1-g2-r1.md`.
- r1 -> r2 delta (`git diff --no-index sr1.diff sr1-r2.diff`, saved as `g2scratch3\dd.txt`, 142+/54-): `src/lang/ko.ts` (1 line), `src/ts/drive/tests/binExportToolRounds.svelte.test.ts` (5 test titles), `src/ts/drive/tests/binImportToolRounds.svelte.test.ts` (7 titles plus the header "Titles:" sentence), `src/ts/process/utility/subRun.ts` (`partialClosing`, `framed` takes `root`, `roundLimitOf` import), `src/ts/process/utility/tests/subRun.svelte.test.ts` (provider matrix plus the F4 describe). COMPLETE: no other hunk differs. `toolLoop.ts`, `toolAuthorize.ts` and the persisted-format code are unchanged since r1.

## Findings

### E1 EDITORIAL: the subRun test header still names only the Anthropic loop (known-limitation or fix-in-this-PR, optional)
- `subRun.svelte.test.ts:2-3` says the tests are "driven through the real `requestChatDataMain`, the Anthropic loop, ...". The A-T3..A-T5 rows now also drive the OpenAI loop. The `install` doc comment ("a Utility preset on an Anthropic model") is still true as a default, because `useProvider` overrides it per row. A one-word wording fix: "the Anthropic and OpenAI loops".

### E2 EDITORIAL: the F4 describe title carries a review-finding ID (optional)
- `subRun.svelte.test.ts:695` `describe('F4 the partial result promises a round only while ...')`. "F4" is review history. AGENTS.md says test text should state invariants, not investigation history. Dropping "F4 " leaves an accurate title.

### Observation, not a finding: `toContain` replaced `startsWith`/`endsWith` in A-T3/A-T4
- The Anthropic rows lost their ordering assertions (marker first, closing last). Ordering is still pinned in three places: the F4 unit rows (`startsWith(marker)`, `endsWith(CLOSING)`), mutants M3-M6 (all killed), and my probe. The probe ran `startsWith(marker)` and `endsWith(CLOSING)` on both providers for a delegation in round L-1, and all 6 rows passed. No consequence.

## Round 1 findings: closure (the fixer submitted no rebuttals; none to rule ACCEPTED/NOT ACCEPTED)
- **F1 CLOSED.** `MATRIX = PROVIDERS x LIMITS` (`subRun.svelte.test.ts:387-391`). Each row calls `useProvider` (aiModel/subModel `gpt4o`, `openAIKey`), `ownerRootFor` (sink model `gpt4o`), `callFor`/`sayFor` (OpenAI `choices[0].message.tool_calls` / `content`) and `resultTextsFor`, which reads the trailing `role:'tool'` messages of the OpenAI body. The rows are real loop runs, not unit stubs: the mutants in `toolLoop.ts` fail them through the provider loop (Evidence X2). The assertions match the plan row (sr1-plan "Required tests" A-T3..A-T5, "provider harness, Anthropic and OpenAI"): the root ends at L-1 and not capped, there is a wind-down text, a marked partial result, then the parent's round L and `capped`. Gemini rows are still absent. That was optional in r1 because of the harness `fetchNative` limit, and it stays a reasoning-only parity point.
- **F2** (in-place mutants, process record): the fixer reports scratch-only mutants (`fixscratch\wt`). I did not re-verify that claim; it needs no code change. The PR record still owes the r1 note.
- **F3 CLOSED.** Titles only: "reproducer:" became "guard:" (export 5, import 7), and the import header now says every guard is a new-rule guard whose assertion fails without the carry or drop. `Grep reproducer` over the `*ToolRounds*` drive tests: 0 matches. Test bodies are byte-identical to r1 (dd.txt shows only title lines).
- **F4 CLOSED.** See the next section.
- **F5 CLOSED.** ko `utility.toolRounds.outOfRange` is now `${min}부터 ${max}까지의 정수를 입력하세요.`, the same pattern as the sibling limit key (`ko.ts:6126` `${min}부터 ${max}까지의 정수를 입력하거나 한도를 끄세요.`). The signature and interpolations are unchanged, and no other locale changed. The 라운드/회 term nit from r1 is left to the translator or maintainer (MC-058), as before.

## F4 check: `partialClosing(root)` = `root.rounds < roundLimitOf(root) ? [CLOSING] : []` (`subRun.ts:35-37`)
- Root gate (`toolLoop.ts:357-361`): the root's next tool response goes ahead iff `!capped && rounds < limit`, so `rounds < roundLimitOf(root)` states exactly that one more root round is left. Both read the same `roundLimitOf`.
- Positions the parent can see:
  - **Below L.** A partial result arises only from the wind-down (root goes L-2 -> L-1, `toolLoop.ts:349-352`) or from `childCapped` while the root is at L-1 or L, unless the root is capped or nested. A child never charges past L-1 (`:345-355`), so "below L" means L-1 in practice. At L-1 exactly one round remains, so the line is true. A-T3/A-T4 cover this through the provider loop at 25/4/40, and so do the F4 unit rows at 39/40 and 3/4.
  - **At L** (delegation in round L). There is no closing line. The parent's follow-up is still sent, and its next tool response is capped. The F4 unit rows at 40/40 and 4/4 cover this, and so does my provider probe (Evidence X3) on both providers at 25/4/40.
  - **Capped root** (the consecutive-error cap sets `root.capped` with rounds < L). The `childCapped` branch can still attach the closing line. However, the parent's follow-up is never sent: `toolBlockGate` returns 'cap' on `capped` before the follow-up request (`toolLoop.ts:370`; OpenAI `requests.ts:890, 902-905`). The model therefore never reads that text, and the doc comment's "never promises a round that is gone" holds for every text the model reads. Above L is unreachable.
- No model-facing number: the closing constant (`subRun.ts:27`) is unchanged, and the new code returns only that constant or nothing. A-T12 (`turnScopeSource.test.ts`, which scans subRun.ts for a literal 25, `TOOL_LOOP_MAX_ROUNDS` and `newToolLoop`) passes. `roundLimitOf` is a pure read.
- Cap not weakened: `partialClosing` reads state and writes nothing. `toolLoop.ts` is unchanged since r1 (dd.txt). M1/M2 kill counts are at or above r1's, and S-T7 passes in the 54-test baseline.

## Evidence (execution unless marked reasoning)
Scratch copy: `C:\Users\yor42\AppData\Local\Temp\risu-sr1\g2scratch3\wt`, a robocopy of the worktree's `src`, `docs/design`, `patches` and root config files at 21:0x on 2026-12-18 (7015 src files, the same count as the worktree). `node_modules` is a junction to `C:\Projects\RisuAI\node_modules`. The scratch `subRun.ts` SHA-256 (420D2806...) equals the worktree's after restore. Runner: `node node_modules/vitest/vitest.mjs run`, never pnpm.
- **X1 baseline**: `subRun.svelte.test.ts`, 54/54 passed (`g2scratch3\mut-out.txt`).
- **X2 mutants** (`g2scratch3\mut.ps1`, one exact replacement each, with a byte-compare restore and no mismatch; test file `subRun.svelte.test.ts`):
  - M1 no reserve (`root.rounds < limit - 2` -> `limit - 1`): 12 failed. These include A-T3 openai at L=25/4/40 and the zero-child-round case openai at L=25/4/40.
  - M2 no wind-down (wind-down branch disabled): 19 failed. These include A-T3, A-T5 and the zero-child-round case, each openai at L=25/4/40.
  - M3 closing unconditional: 4 failed (F4 rows at L).
  - M4 `<=`: 4 failed.
  - M5 closing never: 16 failed.
  - M6 `< L-1`: 16 failed.
- **X3 provider probe** (`wt\src\ts\process\utility\tests\g3probe.svelte.test.ts`, a scratch-only copy of the subRun suite plus a G3PROBE describe; output in `probe-run.txt` and `probe-m3.txt`). Over [anthropic, openai] x {25, 4, 40}:
  - (a) Root at L-1 before the parent's call, so the delegation lands in round L: 3 fetches, the handed text starts with the marker, has no closing line and no 25/40, root.rounds = L, capped, result fail.
  - (b) Delegation in round L-1: the handed text starts with the marker and ends with the closing line.
  - Unmutated: 12/12 passed. Under M3 (in scratch, absolute paths): the 6 (a) rows failed and the 6 (b) rows passed.
- **X4** `turnScopeSource.test.ts` + `toolLoopRounds.test.ts` in scratch: 2 files, 44 passed.
- **X5** `pnpm check` equivalent: `node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --output machine` in the worktree (NODE_OPTIONS 8 GB), re-run after the incident cleanup. Result: 11601 files, 0 errors, 9 warnings, 6 files with problems, the same as r1 (`g2scratch3\check2.txt`). The first run (`check.txt`, also 0 errors) overlapped the incident window and is not used as evidence.
- Reasoning only: the capped-root case of F4 (the follow-up is never sent), and Gemini loop parity (as in r1).
- Not run: the full suite (PR CI), and localeParity (only a ko value changed; the signature is identical by diff).

## Incident (my own process error, disclosed)
- **Cause.** In two probe commands I set `cd` to the scratch copy and passed relative paths to `[IO.File]::ReadAllBytes/WriteAllText`. .NET resolves those against `[Environment]::CurrentDirectory`, which was `C:\Projects\RisuAI\.claude\worktrees\sr1`.
- **Effects.**
  - (1) Twice I wrote the M3 mutant into the worktree's `src/ts/process/utility/subRun.ts` and restored the original bytes in a `finally` block. Each window was about 9 s, the last ending 21:04:53, and both byte-compares reported `restored=True`.
  - (2) A `WriteAllText` with null content created an empty (0-byte) `src/ts/process/utility/tests/g3probe.svelte.test.ts` in the worktree at 21:04:44. It was not in the reviewed snapshot, and I created it. I confirmed its length was 0 and removed that file only.
- **Verification after cleanup.**
  - The `git diff` SHA-256 equals `sr1-r2.diff`.
  - The worktree `subRun.ts` SHA-256 equals the unmutated scratch copy.
  - `git status --short` shows 59 entries, and the only untracked path is `Agents/stages/2193/sr1-g2-r1.md`, which was there before I started.
  - No git or index operation was involved.
- **Exposure.** An unrelated reader of the worktree during those windows (for example another session's test run) could have seen the mutated `subRun.ts` or the empty test file. I know of no such reader, and my own type-check run was repeated.

## Open items
- E1, E2: optional wording fixes. Neither needs a re-review: they are test text only.
- Carry into the PR body: L-A1..L-A5 as accepted, and F2 as a process note. Do not add r1's suggested L-A5 note ("the closing line still says one round remains"), because F4 removed that behaviour.

## Artifacts (outside the repository, reviewer-created)
`C:\Users\yor42\AppData\Local\Temp\risu-sr1\g2scratch3\`: `wt\` (scratch copy, including `wt\src\ts\process\utility\tests\g3probe.svelte.test.ts`), `dd.txt`, `now.diff`, `now2.diff`, `mut.ps1`, `mut-out.txt`, `probe-run.txt`, `probe-debug.txt` (from the misdirected run), `probe-m3.txt`, `check.txt` (not used), `check2.txt`. This report: `C:\Users\yor42\AppData\Local\Temp\risu-sr1\G2-r2.md`.
