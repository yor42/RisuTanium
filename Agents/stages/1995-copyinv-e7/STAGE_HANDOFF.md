# #1995 copyinv, E7 (help text) stage handoff, 2026-12-13

Branch `claude/copyinv-e7` on origin/main cb99ead59, one PR, `Refs #1995` (issue stays open). MC block 11620..11699 (`Agents/mc/copyinv-e7.md`: MC-11670).

## What this PR does
- Judges the 134 help paths (936 pairs, class E7; 126 live paths and 8 with no call site) that no earlier pass had judged, for ko, ja, cn, zh-Hant, de, es and vi.
- Applies 17 maintainer-approved English changes in `en.ts` (seven Studio preset toggles reworded to "saved with the preset but has no effect in this app", ten overclaiming or false help texts corrected, two of them corrected again after Gate 2) and 205 locale edits.
- Per-pair record: `docs/workflow/ui-copy-coverage-e7.md` (with the exact final English) and `ui-copy-coverage-e7-keys.md`.
- Edits are in `src/lang/{en,ko,ja,cn,zh-Hant,de,es,vi}.ts` and the docs; no test changes (no test pins any replaced help text).

## Decisions taken in this stage
- Eight help keys have no call site and are reported, not edited. `help.lorePlus` (de) du-to-Sie is held under Needs review (not on the approved list). `help.combineTranslation` English stays.
- The applier gained support for values written as `"..." +` concatenations (eight values); the line structure is kept, `embedding` gains one line.
- Gate 2 round 1: slice A `[REJECT]` (four substantive findings, corrected with maintainer rulings), slice B `[EDITORIAL]` (eight doc findings, corrected).

## Evidence
- Diff check against the base: 0 problems; signature scan 0 differences; `git diff --check` clean; the 205 edited pairs equal the real diff of the help values; 17 English strings changed.
- Tests and type check: svelte-check 0 errors and 9 warnings; vitest over src/lang, src/lib/Others, src/lib/Studio, src/lib/Setting, src/ts/setting and src/ts/studio: 1051 test files and 18507 tests passed, 3 skipped (src/lang alone: 17 files, 320 tests). The full suite runs in PR CI.
- Nothing is native-speaker or device verified. Subagent token use is stated in the coverage page and the PR description.

## Open items for the maintainer
- Korean: the strings listed under "Korean for maintainer review" in the coverage page.
- Six locales are recorded not native-reviewed; no merge waits for that.
- `help.lorePlus` (de) register; the Emotion method option label "MiniLM-L6-v2"; the Apple name of the default Ctrl chord in `help.customCSS`.

## Next stage
Class E6 (settings labels and the rest) follows in separate PRs. This stage starts only after the maintainer is asked (MC-3621, MC-3622).
