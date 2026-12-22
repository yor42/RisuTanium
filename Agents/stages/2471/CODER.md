STATUS: IMPLEMENTED, ONE FILE BLOCKED (.github/dependabot.yml needs a grant)

# #2471 coder report

## Changed (worktree C:\Projects\RisuAI\.claude\worktrees\svelte)
- git mv patches/svelte-5.57.3 -> patches/svelte-5.61.1. proxy.js and index.js are the supplied merged files (0 CR bytes; C1-C3 and the index tails verified against the plan by grep; headers svelte@5.61.1 / 2016-2026; PATCH_ID 'risu-proxy-patch svelte@5.61.1 r1'). plugin.mjs: PINNED_VERSION 5.61.1 and the two new SHA-256 values.
- References updated: vite.config.ts, vitest.config.ts, .gitattributes, svelteStatePatch.ts/.d.ts, dbWriteHook.ts (model comment plus the fork known-limit sentence, E3 wording), dbChangeEffects.svelte.ts (clone.js note), the three tests, four Agents/Tools files (paths/markers/version comments only).
- package.json "svelte": "5.61.1"; pnpm install --lockfile-only run (lock specifier follows: `specifier: 5.61.1`).
- Tests: svelteProxyPatchPlugin.test.ts (5.61.1; mismatch tree 5.61.2); svelteStatePatch.svelte.test.ts (header, id, new PT-UNTOUCHED a-d plus same-value probe, PT-UNSAFE, PT-REPLACE-ARRAY-UNTOUCHED; added `flushSync` import); dbWriteHook.svelte.test.ts (header/comment, LITERALS `derived` literal, DELDERIVED title).
- Line endings: working-copy files kept their own (CRLF files stay CRLF, LF stay LF; patches dir LF).

## NOT done (blocker)
- .github/dependabot.yml: the Edit was denied by the write guard (.github needs an exact grant for session 6a0f34bb..., agent ada9753fcd2d9dc92, role sonnet-coder). Intended edit, after the `'@types/three'` ignore line:
  `      # update by hand: each bump re-ports patches/svelte-*` then `      - dependency-name: svelte`.
  Please grant it and resume me, or apply it.

## T6 derivation (executed)
Scratch config with the repo plugin removed (STOCK=1, stock 5.61.1) running copies of the helpers with hooked=false: {delAbsent:0, delAbsentRead:1, derived:'state_unsafe_mutation\nUpdating state ins', foreign:{reruns:0,innerKept:true}, ro:'ok', twice:0}. Only `derived` changed, as predicted. Pinned. Before the literal edit the patched run failed only LITERALS on `derived`.

## Verification (node node_modules/vitest/vitest.mjs run, exit codes)
- Storage/save/dirty set (dbWriteHook*, svelteStatePatch, svelteProxyPatchPlugin, saveStore2.writeHook, presetSlotSync.writeHook, presetOverwriteHook, *Dirty, staticsMemo.hook, presetKeep overwriteHook, the *.dirtyTracking files, pluginOrderDirty, modulePresetDirty, personaModuleSetDirty, usageClearDirty) plus util/viteConfigDockerContext.test.ts: 20 files, 333 tests passed, exit 0.
- pnpm check (NODE_OPTIONS=--max-old-space-size=8192): exit 0, 0 errors, 9 warnings (all existing kinds).
- pnpm build: exit 0; dist contains 'risu-proxy-patch svelte@5.61.1' (1 asset file). Production-runtime D1/D2 device rows not run.
- T3-T5 were NOT run on main (5.57.3) for parity: not done.

## Mutants (scratch only: %TEMP%\d2471\coder, vitest.coder.config.mjs + mutate.mjs; no repo file touched). Runs svelteStatePatch + dbWriteHook.svelte.test.ts (M7: svelteProxyPatchPlugin)
- M1 (no `changed` in untouched branch): killed by PT0 'a compiled $state write reaches...', PT5, T3 object key, T3 array index, plus many dbWriteHook tests.
- M3 (existed after the delete): killed by PT0 (1:n=undefined), T3 delete, dbWriteHook C4, C4b, moves test.
- M4 (adopt_record removed): killed by 'records are shared only between arrays' (only that test).
- M5 (link before hook): killed by dbWriteHook 'T6: a character that is already a $state proxy...' and three U1 placement tests (E2).
- M6 (hook call above check_mutation in `set`; broader than the plan's wording since it also reports unchanged writes): killed by PT-UNSAFE and unchanged-write tests, plus dbWriteHook P5/C3a/C3b/T12/D.
- M7a (version check removed): killed by LH1 'throws for another installed Svelte version'.
- M7b (wrong proxy hash): killed by LH1 'serves the patched...' and 'accepts ids with a query string...'.
- M8 (link initial_source old proxy): killed by T3 array-index test only (link callback fired ['list','list']), per E1.
- M2: equivalent, not run.

## Omissions / notes
- O5 README, device rows D1/D2, dependabot edit: not done (see above).
- Mutant M6 was applied by prepending a hook call at the top of the `set` trap, not by relocating the existing one.
