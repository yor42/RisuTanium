### MC-11800 — copyleft: four English strings edited after the maintainer approved the exact text, 2026-12-14

- Tag: maintainer decision (AskUserQuestion, option "All four"). Date: 2026-12-14. Related: #1995, MC-5631, MC-058.

**Decision.** `errors.toomuchtoken` becomes "Error: The minimum required tokens exceed the Max Context Size.", `errors.requiredTokensRecheck` "Required Tokens (recheck): {tokens}", `errors.hordeNoGenerations` "No generations were returned", and `restoreAssetsSkippedTooLarge` gets singular and plural branches instead of "asset file(s)". All seven locales follow in the same PR. The other English observations (`networkFetchWeb` ambiguity, the "(s)" hack in the restore string for names the app cannot store) stay open and need a separate ask.

### MC-11801 — copyleft: German standardises on Sie; the remaining du strings are converted in a dedicated PR, 2026-12-14

- Tag: maintainer decision (AskUserQuestion, option "Convert all to Sie") after the count was reported: 646 lines with Sie markers only, 85 du only, 7 both (line heuristic on `de.ts` at origin/main da633acd3). Date: 2026-12-14. Related: MC-11622, MC-11773, #1995.

**Decision.** Sie is the register of `de.ts`. Du strings are converted in PR 2 of the copyleft family, each listed per key; a string is left only where converting it would need an English change. Chinese 您/你 is still not ruled.
