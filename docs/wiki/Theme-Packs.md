# Theme packs

A theme pack is a `.risutheme` file that restyles the new screens of RisuTanium: shapes, spacing, fonts and colours. A pack changes how the app looks, never how it behaves. You choose and install packs on the **Display** settings page (see [[Settings Display]]).

Note: Theme packs are a RisuTanium feature. Upstream RisuAI has no equivalent.

<!-- src/lang/en.ts themePackRowHelp, themePackInstall; docs/design/THEMING.md "What a pack covers today" -->

---

## Install a pack from a file

1. Open **Settings → Display & Audio**, go to the **Theme** tab and find the **Theme pack** row.
2. Choose **Install from file** and pick a `.risutheme` file in the Android file picker. A pack saved in your Downloads folder works.
3. Read the warning. A theme pack can make the app hard or impossible to use, and while a pack is on, data-loss warnings and save-failure notices may be hidden or hard to read. The warning appears at every install from a file. Confirm to continue.
4. The app checks the pack and shows the result: "Installed", "Installed with warnings" or notes about what it found. If the check refuses the file, the app tells you why and installs nothing.
5. Select the pack under **Theme pack** to turn it on. Choosing **None** turns packs off.

The built-in packs are listed first as **Built in** and need no file or warning. They ship with the app, update with it and cannot be removed.

<!-- src/lang/en.ts themePackInstall, themePackRiskConfirm, themePackInstalled, themePackRefusedHeader, themePackBuiltIn, themePackShipsWithApp, themePackNone; MC-3641, MC-4147, MC-4706 -->

## Which screens a pack styles, and when

| Screen | Shows the pack | Colours |
|---|---|---|
| New chat screen | Only while **New chat screen (preview)** is on, with the standard chat theme | Applied |
| Studio | Only while **Studio (preview)** is on | Applied |
| New Settings screen | Only while **New Settings screen (preview)** is on | Applied |
| Home | Whenever Home is on screen (no switch) | Applied |
| Popups, toasts and dialogs | Over a screen the pack styles | Over any screen the pack colours |

The classic screens, group chats and the playground keep the built-in look. Custom CSS still applies on top.

A pack's colours show while you follow the pack's own colour scheme, which a pack provides when its chat sheet sets its main colours, shown as the pack's tile. Pick another colour scheme and every screen keeps the pack's shapes only; choose the pack's scheme again and the colours return. The app keeps a pack's colours with the pack whatever scheme you use.

Popups never change the escape route (the Theme pack settings and the way back to them) or the protected parts of important prompts, such as data-loss warnings.

<!-- src/lang/en.ts themePackRowHelp, themePackColoursHeld, chatShellPreviewLabel, studioSwitchLabel, settingsShellPreviewLabel; src/ts/themePack/colourReady.ts; src/ts/themePack/surfaceGate.svelte.ts; MC-3009, MC-3121, MC-3420, MC-4162 -->

## Start without a theme pack

If a pack makes the app hard to use:

- **Android launcher:** long-press the app icon and choose **Start without theme pack**. The app starts without the pack for that session and shows the banner "Theme pack is off for this session". Its buttons are **Turn off theme pack** (when offered) and **Dismiss**.
- **Settings:** under **Theme pack**, choose **None**. The Theme pack settings never take a pack's styling, so you can always reach them.
- **If the app is frozen:** close it from recent apps first, or use Force stop in App info, then start it without the pack.

<!-- src/lang/en.ts themePackRiskConfirm, packSafeModeNotice, packEscapeTurnOff, packEscapeDismiss; src-tauri/gen/android/app/src/main/res/xml/shortcuts.xml; src/lib/Others/BootPackEscape.svelte; MC-3420, MC-3641 -->

## What is not supported yet

- Effects (transitions, transforms, animations, filters and blur) are switched off by your device's reduce-motion and reduce-transparency settings; an app setting for reduced effects does not exist yet. Layering (stacking order, fixed or sticky position) is not available to packs.
- A few pieces inside popups have no part of their own (for example the comparison view of the prompt comparison dialog and the text-area autocomplete popover). The popup list of the old (non-preview) chat screen has no parts.
- A few small pieces of the chat sidebar (some label texts and the avatar ring of the recent strip) have no part of their own and cannot be styled individually.
- The built-in packs only restyle the chat screen. They are planned to be rebuilt.
- A built-in pack is read from the app's own files each time it is applied. If that read fails (for example a self-hosted page that lost its connection), the pack-broken notice shows and the app's own colours stay until the page is reloaded.
- A file named `sidebar.css` (or any other extra `.css` file) in a pack is kept with the pack but never applied. A pack with only `popups.css` is refused.

<!-- MC-4149, MC-4160, MC-4161, MC-3871, MC-3123; src/ts/themePack/intake.ts -->
