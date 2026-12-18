# M1 notes (#2286): manager surface, presets, New Chat picks only

Base: origin/main 3628f88cf. Plan: `Agents/stages/2274/PLAN.md` (M1). Re-grepped `studioOpen` and `settingsOpen` over `src` (non-test) on the current tree.

## Cover readers: classification

"Changed" means the manager now joins the cover set there. "Not changed" gives the reason.

| Site | Class | Why |
|---|---|---|
| `src/App.svelte` `covered`, `screenState`, mount | changed | `managerShown` joins `covered` (sidebar, grid, chat hide) and the theme gate state; `ManagerCover` is its own block, never an else branch of Settings/Studio |
| `src/ts/themePack/surfaceGate.svelte.ts` `screenMasked` | changed | chat and home are masked while the manager is open; studio/settings masks do not read it |
| `src/lib/ChatScreens/chatSurface.svelte.ts` follow + release check | changed | the surface hides on the combined cover state and is released once, after the flush, when no cover is left |
| `src/ts/hotkey.ts` `chatAct` gate | changed | chat hotkeys are consumed and inert under the manager |
| `src/ts/hotkey.ts` Escape block | changed | manager branch (not under Settings/Studio/compact layer, not `defaultPrevented`, no alert closed on this key, not held or composing) presses Back |
| `src/ts/hotkey.ts` settings toggle hotkey | not changed | it opens Settings, which covers the manager; no cover read |
| `src/lib/UI/Home/HomeDrawer.svelte` (close on cover, focus hold) | changed | drawer goes without taking focus back |
| `src/lib/UI/Home/HomeTasks.svelte` | changed | the tasks dialog closes on the manager |
| `src/lib/Utility/hybridEntry.ts` `openFullChat` | changed | Quick Chat "open full" closes the manager too |
| `src/lib/UI/Home/homeDrawerItems.ts` settings row | not changed | an opener, not a reader |
| `src/ts/lastCharacterRestore.ts` (settings/studio watch) | not changed | boot-time restore guard for screens that replace the chat during the restore; the manager is reachable only from Home after boot, and a restore that selects a character under it only changes what sits hidden below |
| `src/ts/characterCards.ts` (opens Settings; `!studioOpen` guard) | not changed | an opener of Settings; Settings opens over the manager like over anything else |
| `src/ts/uiSound/uiSound.ts` | not changed | picks the sound set by Studio; the manager keeps the default set |
| `src/ts/studio/*`, `src/lib/Studio/*`, `homeStudio.svelte.ts` | not changed | Studio-internal flows and Studio's own visit rules; the manager has no entry into Studio |
| `src/lib/Setting*`, `SettingsShell`, `settingsShell/*`, `memorySettingsLink`, `ModuleChatMenu`, `modal-header`, `homeEmptyActions`, `Sidebar`, `ShellSidebar`, `ThisChatSheet` | not changed | Settings internals or openers; the sidebars are hidden by App's `covered` |
| `src/ts/gui/colorschemeCore.ts`, `themePack/ownColours.svelte.ts` | not changed | the own-colour Settings state, not a cover reader |

## New files

`src/ts/manager/`: `managerOpen.ts`, `managerLayout.ts`, `managerStart.ts`, `presetUsage.ts`, `presetActions.ts`.
`src/lib/Manager/`: `ManagerCover.svelte` (what App mounts: lazy screen, Back bridge, visibility watch, hidden-not-unmounted under Settings/Studio), `ManagerScreen.svelte`, `ManagerPresetList.svelte`, `ManagerPresetEditor.svelte`.

## Locale keys added (en.ts only; translator owes the other 7)

All under `language.utility.manager`: `title`, `manage`, `drawerItem`, `listLabel`, `empty`, `noModel`, `needsFixing`, `duplicate`, `startUtility`, `startHybrid`, `startNeedsPersona`, `startDamaged`, `startPresetGone`, `assistantUnnamed(position: number)`, `deleteUsedBy(names: string)`, `deleteUsedByMore(count: number)`.

Existing keys reused: `utility.editor.*`, `utility.back`, `utility.damagedPreset`, `utility.createPersonaPreset`. Keys left in place, now without a call site: `utility.editPresets`, `utility.doneEditing` (a copy pass reports, never deletes).

The translator adds these keys to the 7 non-English locales in the same PR so `localeParity` passes.
