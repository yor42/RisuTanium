# #1995 copyinv, E6S (short labels) stage handoff, 2026-12-13

Branch `claude/copyinv-e6s` on origin/main 990781443 (the E6L PR #2025 is merged), one PR, `Refs #1995` (issue stays open). MC block 11620..11699 (`Agents/mc/copyinv-e6s.md`: MC-11690).

## What this PR does
- Judges the 4,130 paths (28,827 pairs, class E6S: the short labels, tooltips and messages of class E6) that no earlier pass had judged, for ko, ja, cn, zh-Hant, de, es and vi.
- Applies 59 maintainer-approved English changes in `en.ts` and 858 locale edits (396 of them follow the new English), plus six test files that named the old English or a retired text (`AlertComp.toolLabels.svelte.test.ts`, `DataShellPage.svelte.test.ts`, `McpServerSheet.svelte.test.ts`, `settingsSearch.test.ts`, `ChatShell.announce.svelte.test.ts`, `registry.golden.test.ts`, whose golden hash of the skill follows the edited line) and one line of the bundled `app-howto` skill, a comment in `src/ts/process/modules.ts`, and the wiki rows that quote replaced labels (`docs/wiki/Settings-Advanced.md`, `Settings-Chat-Bot.md`, `Prompt-Template.md`).
- Per-key record: `docs/workflow/ui-copy-coverage-e6s.md` (with the exact final English) and `ui-copy-coverage-e6s-keys.md` (a code grid per path, and the detail of every pair that is not Kept).
- Edits are in `src/lang/{en,ko,ja,cn,zh-Hant,de,es,vi}.ts`, the tests, the bundled skill file and the docs.

## Decisions taken in this stage
- `settingsPage.positiveNodeField` English stays; it is reported (new key plus call-site change).
- 244 pairs on 127 paths are Needs review, none applied: 16 German du pairs outside the approved list (a proposed Sie text is kept for 13 of them), `allowPrivateNetworkNative` in five locales, vi `studioScriptsImportAskTitle` and `studioScriptsLowLevelOff`, about 60 German pairs that wait on a whole-block register decision, 12 pairs that are not rendered, and pairs that wait on an English or caller decision. 34 keys have no call site.
- Gate 2: three rounds; see the coverage page

## Evidence
- Diff check against the base: 0 problems; signature scan 0 differences; `git diff --check` clean; the 858 edited pairs equal the real diff of the locale values; 59 English strings changed.
- Tests and type check: svelte-check 0 errors 9 warnings (12 GiB heap); vitest over src/lang (localeParity, pluralCounts) and 856 test files of the touched areas: 13,187 tests, all pass after the skill golden was updated; the full suite is left to CI (the earlier full local run's only failure was packBase, a worktree junction resolving @tailwindcss/oxide)
- Nothing is native-speaker or device verified. Subagent token use is stated in the coverage page and the PR description.

## Open items for the maintainer
- Korean: the strings listed under "Korean for maintainer review" in the coverage page.
- Six locales are recorded not native-reviewed; no merge waits for that.
- The Needs review pairs, in particular: the German du pairs (a decision on whether to widen the du-to-Sie list), `allowPrivateNetworkNative` (the label and `nativePrivateNetworkBlocked` together; zh-Hant `allowPrivateNetworkNativeNotSaved` also says 私有網路), the four Low Level Access keys, and `settingsPage.positiveNodeField`.

## Next stage
This is the last class of the #1995 copy audit round. #1995 stays open until the maintainer closes it (MC-3621, MC-3622): the held pairs above, the maintainer's Korean review and the dead keys (#1048) are what remains.
