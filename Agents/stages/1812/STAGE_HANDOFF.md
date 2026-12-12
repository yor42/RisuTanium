# #1812 stage handoff: Studio leaf modules out of the eager graph (audit rank 9, C18)

- PR: branch `claude/1812`, "Closes #1812". Decision: MC-11120 (`Agents/mc/1812.md`). Tier 1.
- Changed: new leaves `src/ts/studio/ownerKey.ts`, `history/pageSession.ts`, `edit/moduleSlots.ts`; `presetOwnerKey` moved to `history/ownerPhase.ts`, `focusLost` to `layerFocus.ts`; `ownerModel`, `historyModel`, `presetTarget`, `assetSetters`, `historyFocus` re-export the moved names. `studioScreen.svelte.ts` and `riskyText.ts` import the leaves. New test `src/ts/studio/studioEagerGraph.test.ts` (red on base: historyModel reachable from main.ts).
- Results: vitest src/ts/studio, src/lib/Studio, src/lib/UI/Home, src/ts/themePack, App*: pass except `App.studioMount` "Settings wins when both flags are set", which fails identically on the base main checkout (known flake, MC-7895 note; not skipped), and four timeouts that pass on rerun. `pnpm check` (8 GB heap): 0 errors.
- Not done: `studioScreen.svelte.ts` (28 KB), `studioBack`, `resolveTarget`, `loreEntryLookup` stay eager (Home's synchronous open).
- Owed device rows (not run; Note 9 via lease only, synthetic data, never the Fold 7): open Studio from Home and from the chat sidebar; Back out of Studio; open a preset and a module from Studio.
