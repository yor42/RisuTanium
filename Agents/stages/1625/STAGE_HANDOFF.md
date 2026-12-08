# #1625 (T1 of #1619): lazy locale tables, stage handoff

Branch `claude/1625-t1`, PR "Closes #1625". MC-9780, MC-9781 in `Agents/mc/1619-t1.md`.

## Done
- `src/lang/index.ts`: seven tables are dynamic imports; `loadLocale`, `switchLanguage`, `loadedKoreanTable`; `changeLanguage` stays synchronous.
- Boot: `bootstrap.ts` awaits the saved language's table before all five `setDatabase` installs of a decoded database. A failed chunk shows English, no alert, saved setting untouched.
- Call sites that now await: language settings, translation download, language shell page, Welcome flow (re-reads strings after the table applies), production boot UI (browser language).
- `settingsSearch.ts` no longer imports Korean statically (MC-9781).
- `vitest.setup.ts` preloads all tables so tests keep calling the sync `changeLanguage`.
- Tests: `src/lang/index.lazy.test.ts` (A1 import boundary, A2, A3 order guard, A3b failure and retry, switch race).

## Results
See the PR body for eager bytes, test counts and the device row.

## Owed
Warm-boot n=5 on a phone (see PR).
