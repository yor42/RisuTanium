[APPROVE]

# Gate 2 r2 (incremental): RapidCBS S4 (#2814)

## Summary
All three r1 findings are closed. No new findings. No scratch files created, no repository writes.

## Findings / closures
1. F1 (new-risk) CLOSED by closure condition (a). MC-15821 in Agents/mc/rcbs4.md, Kind: product ruling, maintainer answer via AskUserQuestion 2026-12-24 ("Accept as Tier C"). It names the assembled no-argument getglobalvar, accepts it under MC-15780's terms (display only, opt-in, no effect on save format, commit order or fallback), and names the literal route (`denied-name` row, `DENIED_NAMES`, written-out forms `{{getglobalvar}}`, `{#getglobalvar}}`, `{{get_global_var}}`). Reopen clause: as MC-15780 plus a real card relying on the kept tag. DESIGN.md diff: one Tier C bullet citing MC-15821 and one sentence added to the upstream request draft block (2 insertions / 1 deletion, nothing else). Still owed (as in r1): the PR body names the O1 notice that getglobalvar was added to DENIED_NAMES.
2. F2 CLOSED. probeVectors.test.ts: CR=0, LF=370, last byte 10 (LF).
3. F3 CLOSED and the new wording is true. The comment now reads "last eligible hooked parse made none ... An ineligible parse leaves the previous record in place". engine.ts line 103 returns on not-ready/non-display before `last = undefined` at line 106, so ineligible parses keep the record.

## Checks
- (2) MC-15821 format matches rcbs3.md entries: heading `### MC-id — ticket (#), date: title`, `Kind:` line, `Tag: decisions (maintainer answer via AskUserQuestion ...). Date. Sweep ref: none.`, Decided, Related. Carries Kind. (Same file's MC-15820 is a scope cut; it binds only S4 and is not used as a criterion.)
- (3) engine.ts: CR=122, LF=122 (CRLF kept). `git diff --numstat` and `git diff --ignore-cr-at-eol --numstat` agree for all 11 modified files (engine.ts 107/22 both). Only engine.ts and probeVectors.test.ts have mtime after 08:40 (08:52:07).
- (4) git status: 36 entries = 11 modified (10 source + DESIGN.md) + 25 untracked (24 source/test + Agents/mc/rcbs4.md), matching r1's description. Per-file numstat unchanged in shape; no g2probe leftover.
- (5) Executed: `node node_modules/vitest/vitest.mjs run src/ts/parser/rcbs src/ts/studio/longText/rcbsTable.engineDiff.test.ts src/ts/studio/longText/rcbsGen.engineDiff.test.ts --maxWorkers=4` gives Test Files 17 passed (17), Tests 520 passed (520), exit 0, 21.8 s. (r1's 22 files / 621 also included the Grayhall, Display, setting and tts files, which are outside this requested command.)

## Limitations
Did not rerun pnpm check or the r1 mutants: no code beyond a comment and a trailing newline changed, which the diff comparison supports.
