# #1626 (T2 of #1619) stage handoff: lazy Home-unneeded App surfaces

Date 2026-12-09. Base origin/main 8a842082e. Branch `claude/1626-t2`. Tier 1.

## Done
- `src/App.svelte`: 14 surfaces (Settings, custom GUI menu, Realm popup and frame, Botpreset, ListedPersona, BookmarkList, MemoryModalHost, HypaV3Progress, EasyPanel, PopupEditor, LoadoutModal, IrisModal, CustomSidebarConfig) and Legal load by dynamic import through `lazySurface`. A failed chunk closes the surface's own flag, reports with `alertError` and leaves the screen underneath usable (I-4).
- WelcomeRisu stays static (MC-9790: no flag to close, a failure would leave a blank first-run screen).
- Tests: async settle in the App.* tests that open Settings or render the legal and custom GUI screens; new failure-path tests (Settings = A4, one overlay) at the end of `App.studioMount.svelte.test.ts`; census pins updated (`escapeRoute.test.ts` adds the SettingsSurface stop with the AlertInertScope guard, `overlayColourRoles.test.ts`, `appOverlayOrder.test.ts` match the lazy loader calls).

## Evidence
- Build (`vite build`, no MEASURE), eager JS referenced from index.html: base 10,578,718 bytes in 234 files, after 10,040,630 bytes in 264 files (smaller by 538,088 bytes, 5.1%). The lazy chunks are not in index.html. Scratch builds, host only.
- Mutant M3 (Settings close handler dropped): A4 and one studioMount guard fail. Mutant restored.
- Passing: `src/App*`, `src/ts/themePack`, localeParity, fieldRegistry, areaParts, StudioPresetAdvancedForm.provider, appOverlayOrder, productNameSource, chatRowInertKeys; `svelte-check` 0 errors.

## Owed
- Device rows (phone, warm boot n=5 and Settings first-open) are owed: no APK built for this branch in this session.
