STATUS: REMEDIATED (R2-F1, R2-E1, R2-E2, R2-E3 done; no rebuttals)

# B-1b (#2302) remediation of Gate 2 round 2

Nothing committed. All changed files keep CRLF; scan for lone LF, lone CR and control characters over every changed and new src file found none. Commands use `node node_modules/...`.

## Findings

| Finding | Fix | Test (scheduledRunRemediation.test.ts) | Red / green | Mutant |
|---|---|---|---|---|
| R2-F1 stale pass state | Mechanism change, no patching of single re-reads: `handleDue` returns whether it claimed a run; `pass()` ends right after any claimed run (whatever its outcome) with `again = true`, so the next pass re-reads items, conversation records, snapshot and caps. At most one claimed run per pass. Also (reviewer's optional point) new sync `fullReason(saved)` (cap, size) shared by `staticReason` and the post-claim stretch, so attended usage landing between claim and stretch skips the slot | PA row (two items on one conversation, cap 1000, each request spends 1500: one request, r2 `skipped: conversation-cap`, `day.runs` 1 so r2 never claimed); stretch row (usage lands between claim and stretch: `skipped: conversation-cap`, no request); two rows for an item paused or edited during the prompt estimate (the one await before a claim; the file mocks a known context window so the estimate runs) | red before the fix: PA gave 2 requests (reviewer's shape, executed); green after. `day.runs` assertion added so the row is not satisfied by the stretch check alone | R2F1 (no fresh pass) KILLED, R2F1b (no stretch cap check) KILLED |
| R2-E1 loop on a duplicate-id list | The F3 pre-claim refusal sets `again` only if the previous pass was not also refused (`stale`/`staleBefore`); a second consecutive refusal ends the trigger and waits for the timer. The claimed-run rule is the only other re-pass and is progress by definition | list `[{...r1, action:'later-action'}, r1]`: at most 3 snapshots, no request | red: trigger did not end (20 s timeout); green after | R2E1 (always `again`) KILLED |
| R2-E2 timer row | none (code correct) | idle item with next slot 30 s ahead: the last pass timer is 30 s | guard (passes before/after) | PT (drop `passTimed = true`) KILLED |
| R2-E3 typo | comment now reads "not a `run` item" (the typo was a carriage return from an earlier PowerShell backtick; scanned all changed files for lone CR/control characters: none left) | - | - | - |

## Per-pass values checked for reuse after an await
Read at pass start: `list`, `prepared` (items with `saved`, `copy`, `input`, `trigger`), `armHash`, `snapshot` (arms, entries, caps, switch). Awaits inside a pass: `storeKind`, `resolveAbandonedClaims`, `sha256Hex` per item, `snapshot`, `staticReason`'s estimate, `record` (a ledger write) and `claim`/`runClaimed`.
- After `runClaimed`: everything is stale, so the pass ends (new rule).
- After `record` (skipped/missed, no run): only the ledger and day counters change, never items, conversations or caps; later items use their own snapshot views. Checked, left as is.
- After the estimate: item re-read right before claim (round 1 F3); the stretch re-reads the item, conversation state (read-only, workspace, cap, size), save state, restore, visibility and busy synchronously. The prompt-too-long check is not repeated in the stretch (it is async); the attended path also checks it only at send.
- `snapshot.caps` goes to `runClaimed` unchanged: caps are read in the same pass before any run; the pass ends after the run.
- Page-life maps (`waits`, `clockSeen`) are deliberate state, not pass reads.

## Mutants (whole scripts rerun; N39e and N26 rows updated for the changed text, F3d row updated)
mutants.ps1 (older set): all KILLED except N35 (accepted in round 1: the port refuses on Node before any read) and N45-sealed-settle (accepted: the port refuses a sealed settle; the reviewer's N45 noteAttempt mutant is killed in the second script).
mutants2.ps1: F1, F2a, F2b, F3a-d, F4, S1, S2, S3, N31, N33, N33b, N45 (noteAttempt), N48, S10, E4, R2F1, R2F1b, R2E1, PT all KILLED. F3d first showed NO-MATCH after the edit and was rerun with the new text: KILLED.
Results: %TEMP%\risu-b715\b1b\mutant-results*.txt.

## Verification
- `node node_modules/vitest/vitest.mjs run src/ts/process/utility src/ts/bootstrap`: 153 files, 3006 tests passed.
- `svelte-check --tsconfig ./tsconfig.json` (NODE_OPTIONS=--max-old-space-size=8192): 0 errors, 9 warnings.

## Files changed in this round
scheduledRun.ts (handleDue return value, one claimed run per pass, `fullReason`, stale-once rule, typo), tests: scheduledRunRemediation.test.ts (new rows, mocked context window).
