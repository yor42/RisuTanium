# #1682 stage 4: device rows (module-manager data import), 2026-12-15

Observations and verdicts for the device rows owed by PR #2101 (module-manager data import). Docs only; no application code changed. Authority: MC-12130..12139 (`Agents/mc/modmgrimport.md`), `Agents/stages/1682/STAGE_HANDOFF_S4.md`. The PR says `Refs #1682`; the issue stays open (a frontend-design pass and the stage 1 rows are not part of this PR).

## What was run, on what

| Item | Detail |
|---|---|
| Code | origin/main `19c00285a31bdd7e2821a72b90dfc5bd4c2b7595` (merge of #2101), detached scratch checkout with a `node_modules` junction and only the gitignored generated Android files copied in. `git status` after the build: only `AndroidManifest.xml` and `gradlew` modified; `git diff --ignore-cr-at-eol --stat` printed no files (line endings only). |
| APK | `build-apk.ps1 -Kind release` (no measure flag), verdict pass, unsigned sha256 `47C35788E763F69ECDC2C3F8A95E8B761FB56F898A9D95697DAFFE450C04D39D`; zipaligned and signed with the persistent test key, `apksigner verify` exit 0 (the orchestrator's own shell run, saved as `post-build-evidence.txt` in scratch with the post-build `git status`), signed sha256 `E866A5DF5B34157565B956808C5BC4C97B67827CC5C5049DF98E8E507716D011`. Installed by the reset helper `start`. |
| Phone | Phone 1 (a playground Note 9, serial `29f3cde9193f7ece`), `note9` lease `dm2-phone-1`, ports 6280 and 6281, Wi-Fi off. Four device-tester dispatches (D1, D1b, D1c, D2). The helper `end` printed `released`, `needsReset: false`, `baseline: "absent"` (not "equal"; reported as printed); `lease-status` afterwards showed no holder. Fresh profile, synthetic data only. |
| Fixture | A synthetic upstream-format `.bin` built from the app's own writers in scratch (2688 bytes, sha256 `D8DFBFBE289325FB72B7757FA63CDBD86711886E49F22B948C8F2BCA1C566CBB`): module-manager plugin entry, presets Alpha (array form) and Night (`{moduleStates, globalEnabledIds}` form), phone default Alpha, PC default Night, persona sets for two personas, two visible modules, three hidden modules, folders `Parent`, `Parent / Child`, `Solo` on FX Module A and `Parent / Child` on FX Hidden Two. All values invented. It decoded back with the app's own decoder before use. `__mmAssetFolders__` sits on the module bodies, where the readers read it. |
| Load route | The guard `file-chooser` verb failed in D1 twice with exit 7 ("chooser did not open", because the app asks two Confirm dialogs before its file input) and reached its error cap. In D1b, after the two Confirms were clicked, it failed once with exit 7 `NotReadableError` on `/sdcard/Download` (the app has no storage read grant; known from earlier findings). D1c used the app's real system picker (DocumentsUI) with guard `pick --name` and `tap`; the first pick matched, no PICK-LOCK. |

Raw run records (scratch, not in the repository): `%TEMP%\risu-b715\devmod2\d1\`, `d1b\`, `d1c\`, `d2\` (`result.md` in each), `fx\` (fixture, note, digest).

## Verdicts

| Row | Verdict | One line |
|---|---|---|
| R1 layout, offer at phone width | PASS | 411 px viewport: offer 379.4 px wide, buttons 73.1 x 44 and 85.3 x 44 CSS px, no overflow, no clipping, no scroll needed. |
| R1 TalkBack, offer | PASS | Offer text, Import and Not now are separate stops, buttons announced as buttons, offer before the Search field; the group's aria-label is not spoken. |
| R2 import | PASS | Result report text, five module rows, both presets and both device defaults, both persona sets, source plugin kept. |
| R2 Undo | PASS, with limits | Chained Undo restored module list, enabled states, preset panel and persona sets to the pre-import digest; hidden modules, presets and persona sets removed; the plugin stayed on. Digests are from rendered text, not byte compares. |
| R2 offer does not reappear after done | PASS | Absent after import, absent after force-stop and `am start -n` relaunch. |
| R2 preset contents (Alpha, Night membership) | NOT RUN | No read-only route on a release build; the panel shows names and defaults only. |
| R2 folder names "Parent / Child" | NOT RUN | Only the report's "4 folders" (3 for FX Module A, 1 for FX Hidden Two) is evidence. |

## What each row showed

### R1 layout (OBSERVED, phone 1, D1c)
- The offer exists only in the "New Settings screen (preview)" shell, at Settings > Extensions > Modules. The classic Modules page shows no offer. The preview was turned on through the app's own toggle (Accessibility page).
- Text: "Module Manager has 2 presets, 2 persona module sets, 3 hidden modules, folders for 1 module to import." The fixture has two folder owners (FX Module A, FX Hidden Two); the offer counts resident modules only (`offer.ts` counts owners whose folders the plan would change among loaded rows), so 1 is by design, and the import report counted 4 folders.
- Box x=16, w=379.4, h=117.5, y=272, fully in view, `scrollTop` 0, document and offer `scrollWidth` equal `clientWidth`. The paragraph is 179.6 px wide, five lines at 14 px, the buttons sit to its right on the same row. Import 73.1 x 44 px, Not now 85.3 x 44 px, both inside the box. The offer sits tight against the Search field below it (no visible margin; observation only).

### R1 TalkBack (OBSERVED, phone 1, D2)
- TalkBack on through tbdriver gestures only. Forward order: Extensions heading, Plugins tab, Modules tab, Modules heading, Module presets (collapsed button), offer text, Import (button), Not now (button), a tiny "Search" text node, the Search field. The reverse order matched over nine steps. Speech is Korean (device language), labels English.
- Nothing in the offer was skipped or doubled. The word "Search" is spoken twice in a row (a separate text node, then the field); that node is not part of this PR. Import and Not now were not activated. TalkBack off was read back clean (null, 0, null).

### R2 import and Undo (OBSERVED, phone 1; import in D1c and D2, Undo only in D1c)
- Load: Load Backup Locally, two Confirms, the real picker; the app restarted into the onboarding wizard (Korean welcome), "Skip setup" reached Home with "Characters (1)". Before the import: "No presets saved.", personas "0 on", the offer present, plugin `module-manager API 3.0 On`.
- Import report text (verbatim, first run and D2's run): "Imported 0 memos, 0 thumbnails and 4 folders. / Imported 2 presets, 2 persona module sets, 3 hidden modules. / "Alpha" set as the phone default. "Night" set as the PC default. This applies at the next start. / 2 imported modules are named by a character, chat or persona module set and will now switch on there. / Archived characters weren't checked for these modules. / If the plugin is still on, it may overwrite these changes. Turn it off."
- After: module rows FX Module A, FX Module B, FX Hidden One, FX Hidden Two, FX Hidden Three; Module presets panel "Alpha [Phone default]", "Night [PC default]" with the selectors on those; persona rows with "3 on" (FX Module A, FX Module B, FX Hidden One) and "2 on" (FX Module B, FX Hidden Three), matching the fixture note in content. After force-stop and relaunch the Alpha phone default applied (FX Module A and FX Hidden One on, the rest off).
- Undo: the toast with Undo lasted about 1.5 s and expired before a screenshot-paced run could tap it; no other Undo control exists (zero `/undo/i` buttons on the Modules and Plugins tabs). The second cycle (fixture reloaded, import and Undo chained in one CDP script, Undo clicked 12 ms after OK) showed "Undoing the import..." then "Import undone." Post-Undo digest equals the pre-import digest for modules, global enables, presets and persona sets; the module-manager plugin stayed On. The offer was hidden in the same session after Undo and showed again after force-stop and relaunch (Undo clears the `done` marker, `undo.ts`).
- The persona list showed "User" and "FX Persona Two"; the fixture note names persona 1 "FX Persona One". The sets matched by id (3 on), so only the name differs; not explained (a fixture or restore quirk, not claimed as a defect).

## Not run, limits and follow-ups for lane A

- Not run: preset contents, folder names "Parent / Child" (unit tests carry these), a byte-level state comparison for Undo, an Undo after a hand edit (MC-12136 keeps edited items), any of the Gate 2 named limits (RM6, RM7), Wi-Fi re-read (the `net-status` verb is refused on the Note 9 profile).
- Proposed ticket (not a defect, the maintainer's call): the import's Undo is reachable only from a toast of about 1.5 s, which a TalkBack user or a slow screenshot-paced run can miss; an Undo that stays on the Modules page after the import, or a longer toast, would fix it. The same shape was seen for stage 2 (S2-1).
- Observation: the offer exists only in the preview Settings shell, not in the classic Modules page; the classic page has no offer.
- Observation: the offer has no visible margin to the Search field below it at 411 px.
- Proposed ticket (read-only readout): preset contents and written folder names have no UI or CDP route on a release build; a debug readout would make these rows checkable.

