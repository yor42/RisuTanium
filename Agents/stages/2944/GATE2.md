[APPROVE]

# Gate 2, wikiold (#2944 in-app part), base ef78691fc, uncommitted `git diff -- src`

## Summary
One SUBSTANTIVE finding: a sentence kept inside a rewritten `{{date}}` description is true only for the legacy formatter. The other changed sentences checked out. Removing the cold-storage warning sentence loses nothing. No open new-risk hold. One Maintainer question (engine prints "AMpril").

## Findings

### F1. SUBSTANTIVE, defect, fix-in-this-PR, plan-level: no (Tier 1)
"Each token is read once, so the text a token produces, such as the A in April, is never read as another token." is false for the default engine.
- Where: the `date` description in `src/ts/cbs.ts`, and its generated copies in `cbs-functions/SKILL.md` and `cbs-common/SKILL.md`. `{{time}}` says it takes the same tokens. All three `date` lines are lines this diff rewrote.
- Observed, installed `@panpka/rapidcbs` 0.3.2, `compat: 'panpka'` (what `forkChatParser` passes):
  - `{{date::MMMM::1649000000000}}` -> `AMpril`
  - `{{date::MMMM::1660000000000}}` -> `AMugust`
  - `{{date::MMM D::1649000000000}}` -> `AMpr D`
  - `{{time::MMM HH::1649000000000}}` -> `AMpr 00`
- Expected from the text: `April`, `August`, `Apr D`, `Apr 00`. The legacy `dateTimeFormat` does give these (`parser/dateTimeFormat.test.ts`, MC-9400).
- Scope: in-app CBS description and both Iris skills. An author or Iris relying on it writes a format that renders wrong in April and August with default settings. The brief and the task count legacy-only statements in these files as findings.
- Closure: the `date` description says nothing about single-pass tokens that the default engine breaks (scope the sentence to the legacy parser and, if wanted, state the April/August result), and the two generated skills are regenerated to match.
- Engine behaviour itself is not a finding against this diff (MC-15955: the engine's result stands).

## Maintainer questions
- MC-15955's list of accepted engine differences does not name this one. MC-9400 fixed "AMpril"/"AMugust" in the fork, and the default engine prints them again for every card using `MMMM` or `MMM` in April or August. Keep as upstream parity, or a follow-up fix? This is behaviour already on main, not caused by this diff.

## Non-blocking improvements
- `parser/tests/cbs/guidanceClaims.test.ts` says it pins what the CBS guidance states, but it runs the legacy parser (W2/W4 assert the untaken branch runs and `{{// n}}` renders nothing, now described as legacy behaviour). Qualifying the header and test titles as legacy would avoid misleading the next editor. Untaken arms and millisecond dates are pinned on the engine in `rapidcbsHost.test.ts` and `rapidcbs.test.ts`; I found no engine test (in `rapidcbs*.ts`) pinning that `{{// }}` stays.

## Evidence

### Changed sentences, engine (direct scratch probes of the installed wasm with a stub host)
| Claim | Result |
|---|---|
| `date`/`time` take milliseconds; `{{unixtime}}` is seconds | confirmed (`1640995200` -> 1970-01-20, `...000` -> 2022-01-01) |
| 0 or non-number means now | confirmed |
| `roll`/`rollp` with no argument return 1 | confirmed, same in legacy source |
| `{{// }}` stays, including multiline and visualize | confirmed |
| `{{:else}}` inline in a multiline `#when` works on the engine | confirmed; `#when::legacy` + `:else` behaves as the text says |
| untaken `#when` arm writes nothing | confirmed (also `#if`, `#if_pure`, keep, legacy, not) |
| runaway template errors | depth and alloc budget throws confirmed; `rapidcbs.ts` `failedRender` maps both to `ERROR:` strings; 30 calls run (no 19 limit) |

Legacy statements: seconds (`secondsArgToMillis`), `roll` no-arg `'1'`, `{{// }}` removal, 19-call limit and untaken-branch evaluation agree with source and `guidanceClaims.test.ts`.

The setting name "Use legacy CBS parser" matches `en.ts` `useLegacyCBS`.

Other statements in cbs-basics and a broad sample of function descriptions were probed; no further legacy-only statement found. Sample, not every function: host-dependent ones (model, lorebook, screen, assets) were not verified against the engine.

### Cold-storage message
- "Clean Unused Archived Data and Assets" has no control: no `cleanColdStorage` use in `src/lib`; `userSettingsStore2.svelte.test.ts` asserts it is never shown.
- The current "Clean Unused Files" runs the asset sweep only (`store2/maintenance.ts`), which does not delete `coldstorage/` units. `deleteColdStorageUnits` has no production caller and refuses on a store2 page.
- The automatic old-data deletion can delete `coldstorage/` keys after a conversion or seed (`oldData/plan.ts`, `oldData/delete.ts`), excluding units the walked upstream files reference. No user action gates it, so the removed sentence never guarded against it. I did not trace every state in which a chat could still point at a listed unit; not a finding on this diff.
- "Delete this chat" remedy and the restart advice are unchanged. No consequence or distinction lost.

### UI copy, locales, line endings, tests
- All 8 locales drop exactly the one trailing sentence; keys, `${coldDataKey}` and the rest of each string unchanged. No new warning added.
- `git diff --numstat` shows only the edited lines. `.ts` files stay CRLF in the worktree, SKILL.md files LF per attribute.
- Tests pinning these texts use `language.errors.*`, not literals.
- `node laneA/lightrun.mjs node node_modules/vitest/vitest.mjs run src/ts/iris/tests/irisCbsReference.test.ts src/ts/parser/tests/cbs/guidanceClaims.test.ts src/ts/parser/tests/cbs/recipeClaims.test.ts src/ts/iris/tests/irisSkills.test.ts --maxWorkers=2`: exit 0, 4 files, 43 tests passed.

## Limitations
- JS fallbacks (hidden messages, nested parses, engine failure) use the legacy behaviour with the setting off, so there "seconds" applies although the text ties it to the setting. MC-15955 keeps that path; not a finding.
- No `pnpm check` or build (per brief). Parity of `localeParity` not rerun (no keys changed). `docs/` not reviewed. Engine probes used a stub host under Node, not the app or a device.
- Scratch artifacts (outside the repo): `C:\Users\yoonc\AppData\Local\Temp\risu-b715\wikiold\g2probe\` (probe.mjs to probe9.mjs).

## Round 2 (current verdict: [APPROVE]; the text above is round 1, whose token was [REJECT])

F1: closed. No new finding. Round count: one substantive rejection (round 1), then this approval.

Checks:
- `git diff -- src` against the round-1 copy: only the three `date` description lines differ (`cbs.ts`, `cbs-common`, `cbs-functions`). Same 12 files, same numstat, same line endings (`.ts` CRLF, SKILL.md LF).
- "Each token is read once, so ..." is gone from `src`.
- New text against the installed engine (`compat: 'panpka'`): April and August give `AMpril`/`AMugust`/`AMpr`/`AMug`, and `PMpril`/`PMugust`/`PMpr`/`PMug` in the afternoon, so "print AM or PM in place of that letter" is accurate. Days 1 to 7 of each month of 2024: every other month name and all weekday names print correctly. The legacy claim holds (`dateTimeFormat.test.ts`).
- Tests: the coordinator reports irisCbsReference and irisSkills 29/29; not rerun here. The generated copies match `cbs.ts` in the diff.

Still open for the maintainer (not blocking): the default engine prints `AMpril`/`AMugust`, which MC-9400 had fixed, and MC-15955's list does not name it. The text now documents the behaviour; whether to fix it is a separate choice.

Added scratch: `g2probe\now.diff`, `g2probe\probe10.mjs`.

## Test updates after CI (2739ca143)

[EDITORIAL]

# Gate 2: two test updates for #2944 (head 2739ca143 plus uncommitted diff)

## Summary
The test changes are correct. No substantive finding, and no blocker. There is one editorial label fix (E1).

## Findings
**E1. EDITORIAL.** `src/ts/process/tests/cbsTime.test.ts`, C4 was relabelled from `R C4` to `G C4`. The header defines G as "passes before and after". Against this PR's base (origin/main 0429e5194) the examples are `1640995200` (seconds), so the new assertion fails before this PR's cbs.ts change and passes after it. That makes it a reproducer of that change. It is a guard only against the older pre-#1528 and pre-#2842 sources, which already had `1640995200000`. Suggested fix: label it `R C4`, or say in the header which base G refers to.

## Answers
- **C4 invariant: correct.** The descriptions are what authors read, and the default engine takes milliseconds (MC-15955; `rapidcbs.test.ts` asserts `{{date::YYYY::1700000000000}}` gives `2023`). The threshold `> 1e11` separates the two units cleanly (1e11 ms is 1973; 1e11 s is around year 5138). The `length > 0` check stops the test passing with no examples.
- **Protection: none lost for the legacy unit.** C1 asserts that `'2000'` reaches the formatter as `2000000`, and C3 that `'946728000'` gives 2000-01-01T12:00:00Z, for both `date` and `time`. This is reasoning from the assertions; I ran no mutant. The old C4 guarded that the examples agreed with the fork's callback unit. The new one guards that they agree with the default engine's unit.
- **Header: accurate.** `secondsArgToMillis` multiplies by 1000 and returns 0 for an empty or non-numeric argument. The callbacks are the legacy path, which MC-15955 also uses for every JS fallback. "Which the legacy parser runs" does not claim exclusivity. The only issue is the label meaning in E1.
- **Golden entries: correct.** Parsed `GOLDEN` at HEAD against the working file: 10 entries against 10. Exactly three differ (cbs-basics, cbs-common, cbs-functions), each only in `sha256` and `chars`; names, descriptions and order are unchanged. The golden test passes, so all ten hashes, lengths and descriptions match the current SKILL.md bodies.
- **Seconds requirement: none still applies to the examples.** MC-9110 ruled that the argument is in seconds. MC-15955 (later, `Kind: product ruling`) supersedes it for the default engine and keeps seconds only on the legacy path and JS fallbacks. It names the 1970-date effect explicitly. MC-9110 says nothing about example text. A search of Maintainer-Context, `Agents/mc/` and the #2944 gate report for CBS seconds or example wording found no entry requiring seconds examples. That search was by keyword, not a full read of the log.

## Non-blocking improvements
- No test in `cbsTime.test.ts` pins that the `date`/`time` descriptions still say the legacy parser takes seconds. A one-line `toContain` would keep that note from being dropped. Cost: ties the test to wording. I did not check whether another suite (for example `guidanceClaims.test.ts`) already pins it.

## Evidence
- `git status --short`: only the two test files are modified. `git diff -- src`: 6 insertions, 5 deletions.
- `node C:/Users/yoonc/AppData/Local/Temp/risu-b715/laneA/lightrun.mjs node node_modules/vitest/vitest.mjs run src/ts/process/tests/cbsTime.test.ts src/ts/skills/tests/registry.golden.test.ts --maxWorkers=2`: 2 files passed, 16 tests passed.
- `git show <rev>:src/ts/cbs.ts` for origin/main, `828b9f562~1` and `476dd485b~1` for the earlier example values.
- Inline `node -e` comparison of the two `GOLDEN` arrays.

## Limitations
- I did not run `pnpm check` or the rest of the earlier 5-file, 57-test run.
- This review covers the two test files only, not the rest of the #2944 diff.
- No repository files or scratch files other than this report were written.
