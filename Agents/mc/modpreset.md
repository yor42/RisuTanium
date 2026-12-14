# MC entries from the #1682 stage 2 (module presets with the mobile/desktop default) ticket session

Block MC-12060..12069. Source: the #1682 stage 2 ticket session, 2026-12-14. Authority: MC-9965, MC-11891, MC-11892, MC-11893. Sizing evidence: scratch `%TEMP%\risu-b715\1682\sizing.md` sections Q1, Q4, Q7 and Q8(b).

### MC-12060 — #1682 stage 2: a preset keeps module ids missing from the module list and apply skips them with a count, 2026-12-14

A preset keeps every module id it was saved with, including ids no longer in `db.modules` (deleted, or not yet imported), so the module turns on again if it comes back. Applying a preset turns on only installed modules, and the result note says how many modules in the preset are not installed.

- Tag: maintainer decision (AskUserQuestion; product). Related: MC-11891.

### MC-12061 — #1682 stage 2: deleting a preset that is a device default clears that default, 2026-12-14

Deleting a preset that is the phone or PC default also clears that default, and the delete confirm says so. The next start applies nothing for that device kind.

- Tag: maintainer decision (AskUserQuestion; product). Related: MC-11892.

### MC-12062 — #1682 stage 2: a manual apply has Undo on its result note; the start-up apply is silent, 2026-12-14

Applying a preset by hand runs at once, and its result note offers Undo, which restores the enabled module set from before. The start-up default apply shows nothing and has no Undo.

- Tag: maintainer decision (AskUserQuestion; product). Related: MC-11892.

### MC-12063 — #1682 stage 2: preset names are unique, 1 to 50 characters, at most 100 presets, 2026-12-14

Preset names are 1 to 50 characters and unique without regard to case; at most 100 presets exist. Saving under an existing name asks to overwrite it. Rename and delete are offered.

- Tag: maintainer decision (AskUserQuestion; product). Related: MC-11891.

### MC-12064 — #1682 stage 2 format: `risutaniumModulePresets`, left out of the settings-only `.rtb`, 2026-12-14

Module presets and the phone and PC defaults persist in a new fork root field `risutaniumModulePresets` in the store2 config root, v1 frozen once merged (a later build reads every earlier `v`; an unreadable value is kept and never overwritten), with no unit type, format bump or requirement token. The `.bin` carries it as an extra root key upstream ignores (nothing is left out, so no export warning); the full `.rtb` carries it; the settings-only `.rtb` leaves it out, as it leaves out `enabledModules` and `loadouts`.

- Tag: maintainer decision (AskUserQuestion; persisted format). Related: MC-11894, MC-350, MC-175.

### MC-12065 — #1682 stage 2: a stale Undo refuses and says why, 2026-12-14

When the enabled module set changed after a manual apply, that apply's Undo restores nothing and its note says the modules changed since, so later toggles are never lost.

- Tag: maintainer decision (AskUserQuestion; product, error behaviour). Related: MC-12062.

### MC-12066 — #1682 stage 2: only a real launch applies the device default, 2026-12-14

The device default applies once per real app launch. The app's own reloads (after a backup restore, a tab-lock handover or a peer sync) do not apply it again, so hand changes last until the app is closed and reopened.

- Tag: maintainer decision (AskUserQuestion; product). Related: MC-11892.

### MC-12067 — #1682 stage 2: on a shared server profile the last device to start wins, 2026-12-14

On the self-hosted server build a phone and a PC share one enabled module list, so each device's start applies its default to that shared list and an open tab on the other device picks it up. Accepted as a known limitation.

- Tag: maintainer decision (AskUserQuestion; product, accepted limitation). Related: MC-11892, MC-12066.

### MC-12068 — #1682 stage 2: an Android restore after a background kill is not a launch, 2026-12-14

When Android kills the app in the background and the user returns through Recents, the start restores a saved instance and does not apply the phone default, so hand changes survive. The page asks the Android side, which reuses the existing launch-versus-restore rule in MainActivity.

- Tag: maintainer decision (AskUserQuestion; product). Related: MC-12066, MC-11892.

### MC-12069 — #1682 stage 2: only a restored saved instance skips the phone default; presets match by id or namespace, 2026-12-14

1. Amends MC-12068: on Android only a start that restores a saved instance (the app was killed in the background) skips the phone default. A start with no saved state is a launch and applies it, also from the Recents card: after a reboot, a force-stop, or quitting with Back on Android 11 and lower.
2. A preset matches modules by id or by non-empty namespace only. A module file import mints a new id, so a deleted and re-imported module without a namespace is not recognised and stays off after the start-up default until the preset is saved again; the apply note's not-installed count shows it. Accepted as a known limitation.

- Tag: maintainer decision (AskUserQuestion; product). Related: MC-12060, MC-12066, MC-12068.

## Orchestrator readings and implementation choices (no MC id: block MC-12060..12069 is full)

Readings inside MC-12066 and MC-12069, recorded by the stage 2 session on 2026-12-14 at Gate 1 round 3; not maintainer decisions.

- A relaunch after the Android WebView renderer is lost is the app's own restart (MC-12066), so it does not apply the phone default. MC-12069 item 1 names only a restored saved instance as the start that skips; this reading extends the skip to the app's own relaunch, which a one-shot flag marks.
- On Linux and macOS the restart that installs an update at boot is the app's own restart and applies no default. On Windows the installer's start is a launch and applies it.
- Desktop restarts write a one-shot marker file in the app cache directory before the restart; the existing environment marker remains a second source. When the marker cannot be written, or a window close races the restart, the restart still happens. Windows and Linux stay covered by the environment marker; on macOS the PC default then applies over the restored set. Accepted as a listed limitation.
- A marker that cannot be read or parsed counts as a restart only when its removal succeeds, so a skip happens at most once (Gate 1 round 3 R3-E1).
- On macOS the runtime reloads the page itself after a WebContent process ends. The page's session marker is expected to cover it, because sessionStorage survives in the same page session. This is not observed (no Mac), so it is listed as a risk.
- Implementation choices: a launch-kind field `realLaunch`, a native command `launch_was_restart`, marker file `risu-restart-marker` containing `v1 <unix ms>` with a 10-minute bound, and an unknown launch kind applies nothing. Module refs are at most 1024 UTF-16 units each and 2000 per preset. No-write and Undo compare sets.