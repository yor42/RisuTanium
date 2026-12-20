# #2366 stage handoff: create an assistant from a character

Two stages. Engine: PR #2384 (merged). UI: branch `claude/createfromchar`, the last stage; its PR closes #2366 (Refs #2373).

## UI stage result
- The assistant manager's Create screen opens on a two-way start, "Blank" (the existing form, unchanged) or "From a character". The latter goes to a source step: the library list (live and archived characters, private licence included, groups and trashed characters left out) with search, or "Import a card file". Then a preview: name, preset (the blank form's select and New preset round trip, extracted into `ManagerAssistantPresetField.svelte`), five persona parts (toggle and plain-text edit, macros literal), the portrait as icon, and status images (first 16 usable emotion images on, assets off, at most 16, editable unique names, lazy image checks). Create opens the new assistant's detail, with a notice above it listing skipped images.
- The library grid's menu offers "Create an assistant" for exactly one non-group character pick (`updatePick`); it opens the manager through `ManagerRequest.fromCharacterId`.
- An archived character is read as a copy (`readColdCharacterCopy` + `applyCharacterDefaults`), never restored; a card file is read through `importCharacterFile({returnCharacter: true})` inside a one-item import batch and never added to the library.
- New: `src/ts/manager/{assistantFromCharacterDraft,assistantCardSource,assistantFromCharacterText}.ts`, `src/lib/Manager/ManagerAssistant{Start,PresetField,Source,FromCharacter,Candidate,CreatedNotice}.svelte`, with tests. Edited: `assistantNav.svelte.ts` (create steps in `depth` and `back()`), `managerOpen.ts`, `ManagerScreen.svelte`, `ManagerAssistants.svelte`, `ManagerAssistantCreate.svelte` (extraction only), `GridCatalog.svelte`, `areaParts.ts`, `registries/manager.ts`, `en.ts` plus 7 locales. ManagerAssistantDetail and the Voice section are untouched (#2369 owns them). No record-format, store or engine change.
- Rulings: MC-13970, MC-13971 (`Agents/mc/createfromchar.md`).

## Gates and tests
- Plan: designer, R1 after the maintainer's rulings. Gate 1: fresh Sonnet adversarial reviewer, [EDITORIAL]; its three points were folded into the implementation.
- Tests: red-before-green on the entry points (49 of 55 failed on base); plan mutants M1-M36 killed. Targeted suites after rebase on origin/main: 7202 passed; `pnpm check` 0 errors; localeParity green.
- Gate 2: fresh opus-reviewer (asset-lifecycle contract) R1 [REJECT] on one test defect (T10 matched a short id inside random UUIDs, about 18% flaky); fixed with a non-hex source id. R2 (fresh Sonnet reviewer) [APPROVE].
- Session copy pass (ui-copy): start help lines dropped, grid label "Create an assistant". The candidate tile's attribute is `data-picked`, not `data-selected`, because `data-selected` is a closed theme-pack state surface.

## Device rows (Note 9, 2026-12-20)
Debug APK built from e703ca78c (`src` identical to the PR head), SHA-256 F859143938CBCE4CB8C740C1C278AF9D0B61DB6DABE704971E0F0C4D4F9BF6F4; synthetic cards only, Wi-Fi off read back at start and end; card files delivered as an in-page File over CDP (the guard's `file-chooser` verb could not read `/sdcard/Download`).
- DV-2366-1, archived source (phone 1): pass. Both library characters listed with the startup cold storage on; "Loading CFC Archived..." then the preview in about 240 ms; description shown literally with `{{char}}` and `<b>`; 16 of 24 emotion images on, the extra PNG off and the `.txt` asset marked not an image; thumbnails decoded and the grid scrolled without visible jank; Back stepped to the source list with the manager open; Create made the assistant and the library still held 2 characters. Not read: the slot's `coldstorage` flag (no CDP route to the database); the read path only reads a copy.
- DV-2366-2, card file (phone 1): pass. "Reading the card file" draws above the dimmed manager; the preview followed (about 365 ms for a 5.9 MB card); the created assistant appeared and the library count stayed at 2. The progress card's Cancel was enabled and on top in the DOM but was not tapped; the card is the importer's own, unchanged by this PR.
- DV-2366-3, grid entry (phone 2, rerun with a hold gesture): pass. One picked character shows "Create an assistant" in the bulk menu, which opens the manager on "From CFC Live"; two picked characters show no such item.

## Leftovers
- Gate 2 F2 (editorial, accepted): a dev build logs Svelte `ownership_invalid_mutation` warnings because the preview's children mutate the `draft` prop; behaviour is correct and production is unaffected. A later touch can pass the draft with `bind:` or route edits through nav.
- Refresh/linked mode stays unbuilt (MC-13871); a later ticket decides it.

## Next stage
None for #2366. The voice step of the create flow belongs to the Hybrid voice tickets under #2373.
