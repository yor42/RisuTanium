[REJECT]

# Gate 2, round 4: #2928, changes since the round 3 pass

## Summary

- One finding blocks, and it is small. The translator preset export (`.risutl`) is one of the app's own formats with the same cause, and the fix leaves it out. MC-16811 covers it. Correction: one word in one list, plus one test row.
- The guard part has no blocking finding. The new press targets, `home`/`homeShown`, `rows` and the recounted test rows hold.
- The timing risk on the new chat screen is real in the source, but ordinary use does not reach it. No fix needed.
- The README misses one thing that matters: `save` and `import` need the app's new Settings screen, which is off by default.
- No device was used. Nothing here shows a real Android save screen with the new type.

Snapshot: HEAD `388322221` plus the uncommitted tree. All 13 hashes of `backup-r7/SHA256.txt` matched at the start and at the end.

## Findings

### F1 SUBSTANTIVE, defect, fix-in-this-PR, plan-level: no

**`.risutl` is missing from the save screen fix.**

- **Contract:** MC-16811: "the save screen for .rtb and the app's other own formats with the same cause opens in the last used folder".
- **Steps:** Android app, Settings, Language, translation on with type "LLM", then the export button of a translator preset. It calls `downloadFile('translator_preset_<name>.risutl', ...)` (`TranslatorPresetSettings.svelte`; extension in `src/ts/translator/presets.ts`).
- **Likelihood:** occasional.
- **Loss:** the save screen opens in Downloads instead of the last used folder. No data is lost and the file is correct.
- **Observed (run):** on Android the dialog is asked for `["risutl"]`. `.risup` in the same run is asked for `["application/octet-stream"]`. Android 10 and 16 have no type for `risutl` (their type lists, read).
- **Also wrong because of it:** the comment "The app's own formats for which Android has no file type" in `saveDialogTypes.ts`, and the coder's table of covered extensions.
- **Smallest correction:** add `'risutl'` to `UNTYPED_ON_ANDROID` and to the first `test.each` in `saveDialogTypes.test.ts`.
- **Closed when:** that row passes, and fails without the new entry. A look at this one-line diff is enough; the rest of this review stays valid.

I searched all callers of `downloadFile` and `LocalWriter.init` for further own formats and found none. `.risutheme`, `.risuskill` and `.risupreset` are never offered as a save name.

### Known limitations (EDITORIAL, not blocking)

| Id | Steps | Likelihood | Loss |
|---|---|---|---|
| K1 | The timing risk of Part 2.4, see below | rare | the step ends 6 `element`; `start` repairs it |
| K2 | Playground, subtitles, download as `.vtt`. Android 10 and 16 have no type for it | occasional | opens in Downloads. Not an own format, so outside MC-16811. Adding `'vtt'` to the same list would cover it |
| K3 | A plugin, workspace or Studio file with an extension Android does not know, or a name without one | occasional | as K2; not decidable from a fixed list |
| K4 | A card or chat text that carries the same `data-` attributes as the app's controls | rare, needs a made-up case; these checks use test data only | a wrong element in the test app is clicked, or the step ends 6 `element` |

## Part 1, app

- **Cause: confirmed.** `Cargo.lock` has tauri-plugin-dialog 2.9.0. Its `parseFiltersOption` drops an extension without a known type. `saveFileDialog` then sends `*/*` with an empty type list. Android's file screen excludes every storage place that matches none of the listed types, also when it reads the last used place (`LastAccessedStorage`, `ProvidersAccess`, Android 10 and 16). An entry with `/` is used as the type itself.
- **Both call sites:** correct. The name (`defaultPath`) and the filter label are unchanged.
- **Desktop and web:** unchanged. The helper returns the same list off Android. The web route uses the original `ext[0]`.
- **Name and extension kept:** yes for Android's own storage. `FileUtils.splitFileName` keeps `x.rtb` for this type in both versions. It is the type `.bin` already gets. Other storage apps (for example cloud ones) were not checked.
- **Nothing reads the filter value afterwards:** only the returned path is used.
- **Other callers:**

| Extension | Android 10 and 16 | Matters |
|---|---|---|
| `md`, `srt`, `po` | known | no. The coder's suspicion about `po` is wrong |
| `vtt` | unknown | a little, K2 |
| `risutl` | unknown | yes, F1 |
| caller-chosen | depends on the name | K3 |

These are Google's lists. A maker can add types.

## Part 2, guard

1. **`home` and `homeShown`: sound.**
   - `[data-chat-surface]` is drawn only in the last branch of `App.svelte`, after boot and first setup. So `start` and `import` cannot say `done` during boot or welcome. Home is a static import there, so it appears together with the surface.
   - `check` needs a Home piece inside that surface that is not hidden. Settings, Studio, the manager, the grid and a chat all give 6 `not-home`, never `absent`. This also closes N1 of round 3.
   - Still open, as before: Home disappearing between the two page calls of `check` gives `absent`. That is a same-second race.
2. **`rows`: no wrong press possible.** It only decides whether the menu entry is pressed. The next targets are bound to their own row, must exist exactly once, be visible and on top. A half-drawn page leads at worst to 6 `element`.
3. **New press targets: only the intended controls.**
   - `rail-menu`: the hamburger is the only direct child button with `aria-expanded` in either rail. Folder buttons in the rail sit deeper.
   - `rail-settings`: drawn once per layout. It is tried before `rail-menu`, so an open menu is not closed. It would close Settings when Settings is open, but it is pressed only when Settings is not.
   - `open-sidebar`: the classic arrow or the new header's back button. Both only open or close the sidebar.
   - Classic and new chat screen, wide and phone layout: checked in source, and by the coder in a real browser page. Theme packs were not run.
   - Reach: unchanged. Each press still follows the front-app check and the test app's page check.
4. **Timing risk: ordinary use does not reach it.**
   - The header's back closes the sidebar only when it is docked and open. The guard presses it only after four misses in a row, each with its own device command.
   - The app would have to switch from Home to a chat, or load the sidebar, during exactly those presses. The app's own reopening of the last chat comes at the end of its start. `save` and `import` first run several device commands of their own.
   - Loss: 6 `element`, nothing pressed in Android's screens. `start` opens the sidebar again on the tablet.
   - If you want it closed anyway, the smallest change is one more try before the opener: wait 1 s, run `fromSidebar()` again, and press `open-sidebar` only if that also fails.
5. **Refusals: none lost by accident.** The only one that is gone is `start`/`import` ending 6 `not-home` on an open chat, which was intended. All dialog, front, lease, folder and picker checks are untouched.

**Code that can go:** nothing worth a change.

## Part 3, tests

- **Rows 1, 7 and 20 test what they say.** I printed the presses. Row 1 stops after the first Yes, row 7 after the format, row 20 after Start. With the old count, row 1 stops at the rail menu, so the recount was needed.
- **Failure points:** `import` makes 9 presses and `save` 10 up to Continue. The ranges 1..9 and 1..10 are complete.
- **Steps rows and contract rows:** prove the routes, the hidden Home and the app's attributes.
- **Stand-in: one difference from the app.** It draws the new header's back button only while the sidebar is closed. In the app it is always there and closes an open docked sidebar. So the stand-in cannot show the harm of a wrong order. My mutant with the wrong order ended `done` on a new chat; only the expected list of presses caught it. That is enough, no change needed.

**My mutants (copies outside the repository):**

| Mutant | Result |
|---|---|
| `open-sidebar` tried before the sidebar entry | killed, 28 failing cases |
| `open-sidebar` without the width check | killed by the arrow-pair row and 8 route cases |

## What the README must say and does not

1. `save` and `import` need the app's **new Settings screen** switched on. It is off by default and stored per device. Without it they end 6 `element`, and `start` does not help.
2. `done` from `start` or `import` means the app is up, not that Home is shown. The app can reopen its last chat, and `check` then says 6 `not-home`. Run `start` once more; if it stays, a person must go to Home. (From source, a reopened chat is not remembered until it is used, so a second `start` should reach Home. Not seen on a device.)
3. `save --format rtb` needs an installed build that contains the MC-16811 fix, and a last used place that is the test folder. With an older build it ends 6 `picker` in Downloads.
4. One line for K1: 6 `element` right after the app opened a chat; run `start`.

## Rebuttals and maintainer questions

None.

## Run against read

**Run:**
- App tests: `saveDialogTypes`, `downloadFile`, `backuplocalFileName`, `AlertComp.tabfolder`: 4 files, 114 passed.
- `tabfolder-steps`: 9 selected rows (new and changed ones, C1, C6) passed.
- `tabfolder.test.mjs`: GT6 and the GT3 rows of `import` and `save` passed. One GT4 row failed in this selection (54 commands seen, more than 100 needed) because it counts the commands of the other tests in the file, which I had filtered out. Not a defect. The full file was not run by me.
- The two mutants, the printed presses, and the `.risutl` probe (fails on the current code as described).

**Only read:** the diff, the app's sidebar, header, Home, Settings and last-chat code, the plugin, Android's public source, the rehearsal and the coder's logs. I did not repeat the coder's browser run or his mutants.

**Not checked:** any device, `pnpm check`, CI, theme packs in a running page, storage apps other than Android's own.

## Artifacts

`%TEMP%/risu-tf-review10/`: `exp.mjs`, `mkmut.mjs`, `mut/`, `risutl.test.ts`, `vitest.risutl.mjs`, `mime/` (Android source files), `*.log`, `now`, `tmp/`. No repository file, git state or device was changed. None of my processes is left.
