# #2238 Hybrid v2 A3: opt-in startup resume — stage handoff

Status date 2026-12-18. Session a3resume, branch `claude/a3resume` from origin/main `8b8335347`. Campaign #2150, acceptance V01 (A3 part). Single stage, one PR (`Closes #2238`).

## What shipped
- A device-local preference (`src/lib/Utility/startupResumePref.ts`, key `risutanium.hybrid.startupResume`; only the exact value `on` reads true; unknown values are never rewritten). Not in the database, `.rtb` or `.bin` (MC-13120); no migration.
- A launch module (`src/lib/Utility/startupResume.ts`) with an injectable deps seam: `planStartupResume` (synchronous, never throws) and `applyStartupResume`. It opens the default assistant's newest saved, workspace-free, readable Hybrid chat bound to that assistant, or else starts a fresh Hybrid chat bound to it. Never sends, continues, compacts, replays a tool, binds a workspace or shows a dialog (never-ask confirm `NEVER_ASK`, plus a synchronous `stillIdle` check right before the screen opens).
- Launch wiring in `src/ts/android/launchTarget.ts`: the module is imported only when the preference is on; order is notification target, then startup resume, then last-character restore (MC-13122). A resume that plans to open claims the launch so the restore does not run.
- `src/ts/lastCharacterRestore.ts`: the Home-idle part of `guardHolds` extracted as `homeIdleAtLaunch` (behavior unchanged) and shared with the resume.
- `src/ts/process/utility/utilityConversation.svelte.ts`: exported `utilityEngineIdle()` (single copy of the discard rule).
- `src/lib/Utility/hybridEntry.ts`, `workspacePick.ts`: optional `{ask, stillIdle}` options and an `assistantId` Hybrid start target; existing callers unchanged.
- Settings switch `src/lib/SettingsShell/StartupResumeSwitch.svelte` in Settings > Display after the Home-mode switches (MC-13123), visible only while Hybrid is visible and a default assistant exists (MC-13121), with the "On this device" chip.
- Strings: `settingsShellStartupResume`, `settingsShellStartupResumeHelp` in en and all 7 non-English locales.

## Decisions
MC-13120..MC-13123 in `Agents/mc/a3resume.md` (device-local; build now with the switch hidden until a default exists; resume wins over the last-character restore; switch placement).

## Gates
- Gate 1: plan by designer (Opus), fresh Sonnet adversarial reviewer [ACCEPT WITH CHANGES]; all seven findings adopted as binding amendments.
- Gate 2 round 1: fresh Sonnet adversarial reviewer [REJECT] (switch rendered twice; help text had no subject). Remediated with a page-level test (red with two switches, green after) and new copy.
- Gate 2 round 2: fresh Sonnet adversarial reviewer [ACCEPT], no findings; 11 targeted files, 198 tests passed.
- Tests: launch reproducer red on base `8b8335347` (restore picked the remembered character), green after; all scratch mutants named in the plan killed except K15 (covered only by a no-request assertion). Type check: svelte-check 0 errors.

## Unresolved and next stage
- No UI sets a default assistant yet (MC-12820), so the feature is invisible and unreachable until the default/chips slice lands. That slice owns A3's device rows: PC Windows restart with the preference on and off, missing preset, deleted assistant, remembered character present; Note 9 the same plus the profile loading in place.
- Known limitation (MC-13121): a stored `on` stays armed while the switch is hidden (default deleted or Hybrid hidden); it re-arms when a default is set again.
- Korean uses 어시스턴트 (as `settingsShellModesDescHybrid`); the maintainer may prefer 도우미.
- No single test drives the launch through the real engine; the launch wiring and the engine path are tested separately.
