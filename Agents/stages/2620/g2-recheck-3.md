[APPROVE]

# Gate 2 incremental re-check 3: #2620 M2, final wording and record edits

Reviewer: opus-reviewer, fresh (dispatch `nodem2-g2-rc3`). I did not write or plan this code. I made no repository writes and no git or index operations other than reads.

Token note: the brief offered [ACCEPT]; the role's doctrine allows only [APPROVE], [EDITORIAL] or [REJECT]. [APPROVE] is the doctrine token for "accept, no findings".

Snapshot reviewed: worktree `C:\Projects\RisuAI\.claude\worktrees\nodem2`, HEAD 94d125fbf, plus the uncommitted working tree:
- 19 modified files (`git diff --stat`: 173 insertions, 53 deletions; at re-check 2 it was 167/47);
- 6 untracked files: `Agents/mc/nodem2.md`, and the copies `Agents/stages/2620/g2-recheck.md`, `g2-recheck-2.md`, `impl-report-3.md`, `tr-report-2.md` and `tr-report-3.md`.

`git status --short` showed 25 entries before and after my test run.

## Summary

No finding, SUBSTANTIVE or EDITORIAL. The four questions:

1. **The edits do exactly what the brief says.** HOLDS (diff against the re-check 2 snapshot). The only code changes since re-check 2 are a doc comment and a test name. The locale and en changes are the three keys only. No behaviour change.
2. **Locales.** HOLDS. Both `${server}` placeholders are kept in all 8 `keyRejected` strings. All 7 badge pairs say "host", not "MCP server". The working copies are pure CRLF, and the index blobs are pure LF (autocrlf=true) with +3 lines each, so there is no EOL drift.
3. **F1 and F2 are resolved.** HOLDS. The handoff now matches the gate reports and the code. The MC entries match the stated maintainer answers, and both use the `### MC-NNNNN — title` heading with `Kind: product ruling`.
4. **No test asserts the old English strings.** HOLDS. The tests reference `language.*` keys, and grep finds the old literals only in dated reports.

The four named suites pass (4 files, 59 tests, exit 0).

## Findings

None.

## Rulings

### (1) Edits match the brief; no behaviour change: HOLDS

- **Code files (execution).** I diffed the current `git diff` of the 10 code files covered by re-check 2 against `rc2-diff.txt` (the re-check 2 snapshot). The only differences:
  - A `mcpServerRows.ts` hunk: the `rowRunState` doc comment now reads "... without consent is `needsLan`, or `needsServerLan` on a Node page whose server does not allow private addresses."
    - This matches the code: `return context.onNodePage === true ? 'needsServerLan' : 'needsLan'` inside the `!context.lanAllowed` / `needs-lan` branch (`mcpServerRows.ts:139-143`).
  - A `McpServerNodePage.svelte.test.ts` hunk: the test name "needs-LAN when privateProxy is off" became "needs the server to allow it when privateProxy is off". The body is unchanged.
  - Blob hashes differ only on those two files.
  - `McpServerLibrary.svelte`, `WorkspaceServers.svelte`, `runServerTools.ts`, `mcpServerRecord.ts`, `mcpOAuthStore.ts` and the other test files are byte-identical in the diff.
- **en.ts.** +3 lines, exactly the three keys:
  - `servers.keyRejected` (en.ts:7282): "${server} didn't accept the key saved for it. Check the key in ${server}'s settings. Its tools are unavailable in this reply."
  - `servers.page.needsServerLan` (en.ts:7325, under `page:` at 7313): "Host must allow local addresses"
  - `servers.workspace.run.needsServerLan` (en.ts:7429, under `workspace:` 7406 / `run:` 7427): the same text.
  - These match the brief, MC-15560 and MC-15561 verbatim.
  - The `keyRejected` signature is unchanged `(server: string) => string`, so no type change and no `pnpm check` exposure. I did not run `pnpm check`, which is outside the brief.

### (2) Locales: HOLDS

Execution: grep of `keyRejected|needsServerLan` in `src/lang`, 32 lines, COMPLETE for 8 files × 4 keys.

- **`${server}` twice in every `keyRejected`:** cn:7111, de:7144, en:7282, es:7126, ja:7265, ko:7111, vi:7110, zh-Hant:7155.
- **Badges name the host**, and each locale uses the same string in both places:
  - ko 호스트
  - ja ホスト
  - cn 主机
  - zh-Hant 主機
  - de Host
  - es El host
  - vi Máy host. The translator flagged this as low confidence; it avoids "máy chủ", which is the MCP-server term.
- **Meaning.**
  - cn, zh-Hant, de, es and vi mirror "the server didn't accept the key saved for it".
  - ja is passive ("the key saved for ${server} was not accepted"), which is acceptable.
  - For ko, see advisory B1.
- **CRLF (execution, byte counts).**
  - Working copy: lf == cr in all 8 lang files, `mcpServerRows.ts` and `McpServerNodePage.svelte.test.ts`.
  - HEAD and index blobs: cr=0 (LF), with `core.autocrlf=true`.
  - The diffstat is +3 per locale, so there is no whole-file churn.
  - `STAGE_HANDOFF.md` and `Agents/mc/nodem2.md` are uniform LF, as before.

### (3) F1, F2 and the records: HOLDS

F1, item by item against `STAGE_HANDOFF.md` (working copy):
- **Old line 21 (stale `signInAppOnly`).** Line 21 now reads `keyRejected` for a record with its own header or bearer key (MC-15560), and `signInAppOnly` otherwise. Correct per `failureNotice` (re-check 2 ruling 1).
- **Old line 23 (`oauthBoundShape` location).** Now "lives in `mcpServerRecord.ts` (N3) and is shared by the listing, `rowRunState` and `mcpOAuthStore`". Correct: `mcpServerRows.ts` imports it, and `liveCheck` uses it.
- **Old line 28 (Copy incomplete).** It now lists all five keys. The paths are verified against the en.ts nesting above.
- **Old line 74 (wrong K2b leftover).** The leftover is removed. Line 43 now says K2b was closed in `impl-report-2.md`, which matches re-check 2 (killed 1/50) and `g2-r1.md`.
  - The G21 leftover is also gone. Line 59 records N2 killing it, which matches re-check 2 mutant R1.
- **Old line 66 (48 + localeParity overcount).** Now "the 48 suites ..., localeParity among them, passed (762 tests)". Correct.
- **Old line 60 ("dependency-free").** Now "no OAuth-store or reactive-state import (`mcpServerRows.test.ts` no longer mocks `stores.svelte`)". Correct per re-check 2.
- **Line 62 cites this report.** With this [APPROVE], the citation stands.

F2: both items were changed as the finding suggested (see ruling 1).

MC entries (`Agents/mc/nodem2.md`):
- **Headings.** `### MC-15560 — On a Node page, a 401 ..., 2026-12-23` and `### MC-15561 — ..., 2026-12-23` use an em dash and a trailing date, the same form as `folderE2.md` MC-15510. Each has `Kind: product ruling` on the next line.
- **MC-15560 wording** matches en.ts verbatim with `{server}`. The "not chosen" options are the A2 alternatives from re-check 2.
- **MC-15561 wording** "Host must allow local addresses" matches en.ts. The "not chosen" options are the A1 alternatives.
- **Source of the answers.** I cannot see the AskUserQuestion transcript, so the answers are accepted as stated in the brief. The records match the brief's statement.

### (4) Old English strings in tests: HOLDS

- **Literal grep.** I searched the worktree, excluding `node_modules`, for `Server must allow|rejected its key|must allow local|didn't accept the key|Check the key in`. The old strings appear only in dated reports (`impl-report-3.md` lines 16-22 and `g2-recheck-2.md`), not in any test.
- **Key grep.** I searched `src/**/*.test.ts` for `needsServerLan|keyRejected`: 16 lines, COMPLETE. Every assertion goes through `language.utility.servers.*`, `page.*` or `workspaceText.run.*`, or through notice keys.
- **Distinctness row.** `McpServerNodePage.svelte.test.ts:256` asserts that `run.needsServerLan` differs from `run.needsLan`. That still holds: "Host must allow local addresses" versus "Needs local network access".

## Rebuttals from the previous round

None. Re-check 2 was [EDITORIAL], and F1 and F2 were applied rather than rebutted.

## Maintainer questions

None.

## Non-blocking improvements (advisory; no effect on the token)

- **B1, ko `keyRejected`.** "${server}에 저장된 키를 허용하지 않았습니다" drops the subject and puts the server in a locative role. It can read as "the key stored at ${server} was not allowed", which leaves open who refused.
  - A closer rendering: "${server}이(가) 이 서버에 저장된 키를 받아들이지 않았습니다."
  - Cost: one ko string. The maintainer edits ko directly (MC-058).
- **B2, handoff line 61.** The `keyRejected` wording sits in the N4 (MC-15561) bullet, but it belongs to N1 (MC-15560), line 58. The text itself is accurate.
- **B3, handoff line 67.** It points to `impl-report-3.md` and `g2-recheck-2.md` for the post-N1-N4 evidence. It could add `g2-recheck-3.md`, which line 62 already names.

## Evidence

1. **Targeted suites (execution, snapshot above).**
   - Command: `node node_modules/vitest/vitest.mjs run src/lang/localeParity.test.ts src/lib/Utility/tests/McpServerNodePage.svelte.test.ts src/lib/Utility/tests/mcpServerRows.test.ts src/ts/process/utility/tests/runServerToolsNode.svelte.test.ts`, from the worktree. Vitest v4.1.12, Windows 11.
   - Result: Test Files 4 passed (4), Tests 59 passed (59), exit 0.
   - Log: `rc3-scratch\run1.txt`.
2. **Diff comparison (execution).** `rc3-diff.txt` is the current code diff of the 10 files that `rc2-diff.txt` covers. `diff rc2-diff.txt rc3-diff.txt` shows only the two hunks in ruling 1.
3. **EOL counts (execution).** `tr -cd` LF and CR counts on the working copy, `git show HEAD:<f>` and `git show :<f>` for the 8 lang files, the 2 code files and the 2 records.
4. **Source read.**
   - `mcpServerRows.ts:95-154`.
   - The `STAGE_HANDOFF.md` diff and full file (74 lines).
   - `Agents/mc/nodem2.md`.
   - `tr-report-3.md`.
   - The en.ts key nesting (awk over 7200-7430).
   - Greps as listed.
5. **Reasoning, not execution.**
   - The locale meaning judgements.
   - That a string-literal change with an unchanged signature needs no `pnpm check`.
   - That the MC entries match the maintainer's answers, which is taken from the brief.

## Artifacts (all outside the repository)

- This report: `C:\Users\yor42\AppData\Local\Temp\nodem2\g2-recheck-3.md`
- `C:\Users\yor42\AppData\Local\Temp\nodem2\rc3-diff.txt` (current code diff of the re-check 2 file set)
- `C:\Users\yor42\AppData\Local\Temp\nodem2\rc3-scratch\run1.txt` (vitest log)
