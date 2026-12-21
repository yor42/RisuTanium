[REJECT]

## Summary
One blocking defect: `pnpm check`-equivalent (svelte-check, 12098 files) reports 1 ERROR in the worktree, in the T7 file. T4, T11, T21 are faithful ports and approve on their own.

Evidence: ran in worktree C:\Projects\RisuAI\.claude\worktrees\portC (uncommitted diff vs HEAD):
- `node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json` (NODE_OPTIONS heap 8 GB), output at %TEMP%\portC-check.txt: `COMPLETED 12098 FILES 1 ERRORS 9 WARNINGS`. The single error: `src\ts\translator\bergamotTranslator.ts 102:38 Property 'registryUrl' does not exist on type 'FirefoxBacking'.`
- `node node_modules/vitest/vitest.mjs run src/lib/SideBars/CharConfig.tabNames.svelte.test.ts src/lib/Others/BookmarkList src/ts/storage/tests/nodeAuthBlankPassword.test.ts src/lang`: 23 files, 391 tests passed.
- Compared the upstream b6be8e413 bergamotTranslator.ts with the worktree file: only the ModelRelease typing differs (faithful otherwise).

## Findings

1. SUBSTANTIVE (defect, blocks-merge since CI runs pnpm check; plan-level: no) - bergamotTranslator.ts line ~102 `fetch(this.registryUrl, ...)` does not type-check.
   - Contract: `pnpm check` must be clean. @browsermt/bergamot-translator ships no .d.ts (JSDoc only; translator.js sets `this.registryUrl` at line 75 before calling `this.loadModelRegistery()` at line 83), so TS cannot see the property on the subclass. Upstream's version has the same latent error; the fork's check surfaces it. Baseline used `super.loadModelRegistery()` so it was not hit before.
   - Closure condition: svelte-check reports 0 errors. Do NOT fix with a plain `registryUrl: string;` field: with define semantics the subclass field initializer runs after super() and would overwrite it with undefined (the fetch happens inside super's constructor call to loadModelRegistery, reading it earlier, but later reloads would break). Use `declare registryUrl: string;` (no emit) or a module-level constant for the URL (the override only ever uses the default unless options.registryUrl is passed). Re-run check after.
   - Other checks on T7 (all OK): no dangling `fflate`/`asBuffer` imports (removed; no other use in file); `fetch(url, checksum, extra?)` matches base signature (translator.js:348 `fetch(url, checksum, extra)`); `delete()` exists on LatencyOptimisedTranslator (translator.js:783); only caller path is translator.ts dynamic import (lines 280, 431) using `Promise<string>` - the non-async function returning a promise is compatible; `clearCache` has no other caller in src besides this file (the clearCache grep hits are lang keys; PlaygroundTranslation/languageSettingsData reference the language key only).

2. EDITORIAL (known-limitation) - the new Firefox attachment fetch no longer verifies sha256 (base class used it via integrity; the override does a plain fetch and caches by checksum key). Same as upstream; mention in PR body.

## T4 CharConfigPanel (approve)
Faithful to 3a4cc4aee + 6f79d6c29. `licensed` is '' for groups so private applies only to characters. Reduced toolbar renders basic+share; $effect.pre resets 1-5 to 0 for private and sits after the license effect; template IIFE removed (no state mutation in template). Tab 6 under private shows only the remove button (share/export gated by `licensed !== 'private'`). Basic tab under private renders no fields (pre-existing behavior, not worsened). Tests added cover toolbar, remove reachability and fallback; they ran green.

## T11 nodeStorage (approve)
server.cjs set_password sends `res.status(400).send("already set")` (plain text), matching `await set.text() !== 'already set'`. The other 400 (`{error:'Password missing or invalid'}`) and 429 still throw as before. No auth rule changed; the new test exercises the race by stubbing test_auth as 'unset' once and passes.

## T21 BookmarkList (approve, minor notes)
Faithful. keyEventBlocked guard preserved; Escape closes the menu first, then the list; window click and frame scroll close the menu; buttons carry aria-labels (`chatShellMoreActions`, `chatShellRename` exist in en.ts), aria-haspopup/expanded, data-part hooks present; group rows unchanged (Chat branches). Locale keys sortByMessageOrder/sortByAddedOrder present in all 7 locales; localeParity (src/lang) passed.
- EDITORIAL (known-limitation): menu is not keyboard-navigable beyond Tab (no arrow-key/focus management), and a click on the menu's own padding (not an item) bubbles to the row and toggles expand. Same as upstream.

## Simpler path
Not applicable (Gate 2).

## Limitations
No browser/device run; Svelte behavior inferred from source plus jsdom tests. Scratch written: %TEMP%\up-berg.ts, %TEMP%\portC-check.txt(.err). googlesearchclient.ts not reviewed per brief (note: its en.ts key googleSearchEnterAddress is in the diff, locales present).
