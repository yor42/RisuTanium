STATUS: PLAN READY

# Plan v1: slow-plugin notice becomes opt-in (#2886)

Base: `claude/slownotice` at de795f4d7, clean. Tier 2. Changed contract: the `.bin` export shape (one more fork-only key left out silently). Source was read; no test, build or `pnpm` command was run.

## Summary
- New optional `Database.pluginSlowNotice`. Only a stored `true` means on; absent means off. No default, no migration.
- One checkbox, "Warn when a plugin is slow", on both plugin settings screens. One new string key, no help text.
- While off, a running plugin gets no pings and shows no toast. The heartbeat reads the setting on every tick, so a flip applies to running plugins within about 1.5 s.
- Turning it on first sends the existing `HEARTBEAT_RESUME`, so a stall from the off period is not reported.
- `.bin` leaves the key out silently. Full `.rtb` and sync carry it with no code change.
- About 25 lines of app code plus one line per locale. The payload cap is untouched.
- One existing test needs a narrower selector (`PluginSettings.v21`), or it fails.
- No open question needs the maintainer.

## Requirements and scope
User workflow: someone who suspects a plugin is making the app lag opens Plugins settings and turns the warning on. Toasts then name slow plugins until it is turned off. Everyone else sees no toast.

In scope: the setting, both screens, the heartbeat gate, the `.bin` leave-out, 8 language files, tests.

Out of scope: "Stop for this session" (MC-9892, follow-up issue), the 5 s / 3 s / 60 s numbers (MC-9530, MC-9562), the toast text, `RPC_PAYLOAD_LIMIT` and `estimatePayloadBytes`.

**Product restriction fields (gates.md).** The plan adds no new restriction. The settled default does narrow one visible behavior:

| Field | Value |
|---|---|
| Scope | the slow-plugin toast, new and existing installs |
| Authority | maintainer ruling, 2026-12-24 (to be recorded in block MC-16210..16219) |
| Protected asset | the user's attention during normal use |
| Failure prevented | a toast for every small stutter |
| Workflow affected | noticing a slow plugin without having opted in |
| Least restrictive alternative | on by default with a switch; the maintainer chose opt-in |

**MC-8040 check.** No protection is added and nothing is blocked. An unrequested warning becomes optional, and the plugin keeps running either way, so the ruling does not weigh against this.

## Approach and stages
One stage, one PR.

1. **Field.** Declare the optional boolean next to `rapidCbsEngine`, with the same style of comment (absent means off; fork-only, never in a `.bin`).
2. **Heartbeat gate (`createHeartbeat`).** Add an optional `isOn` callback to the options; when it is missing, the heartbeat behaves as today.
   - Tick, after the existing clock-gap bookkeeping: if off, drop the outstanding ping, clear the slow flag, remember that it was off, and return. No ping, no event.
   - First tick after being off: call the existing `onResume` once, then continue into the normal path, which may ping in that same tick. `postMessage` order puts RESUME before PING.
   - Pong while off: do the same drop as an off tick and emit nothing. Ignoring the pong without dropping the ping is wrong: after a quick off/on flip the ping could never be answered, which gives a false warning and blocks all later pings.
3. **Host.** `SandboxHost` takes an optional fourth constructor argument and passes it to the heartbeat. Without it, behavior is unchanged, so existing callers and tests stand.
4. **Wiring (`v3.svelte.ts`).** Pass a getter that reads `DBState.db.pluginSlowNotice === true` at call time. It must not be a value captured when the plugin starts.
5. **`.bin`.** Delete the key in `exportCopyOf` beside `rapidCbsEngine`, with a one-line comment. This function has one caller, so every `.bin` path is covered.
6. **Screens.** Use the shared `CheckInput` on both, above the plugin list. `check` is `=== true` and `onChange` writes the boolean. Nothing is written on mount.
   - New screen: after the button row, 44 px high, no new `data-part` and no new color-role class. `schemeClasses.test.ts` pins this file's exact role-class list, and `settingsParts.test.ts` pins the part list. `CheckInput` avoids both.
   - Legacy screen: after the "plugin warning" line.
7. **String.** `pluginsPage.slowNotice`: **"Warn when a plugin is slow"**. The translator role adds the 7 other locales. The label is self-explanatory, so there is no help line (ui-copy rule). The existing toast text remains correct.

**Why stop the pings instead of only hiding the toast.** Hiding it in `pluginHealthNotice.ts` would be about 3 lines. But a plugin already hung when the user turns the warning on would never be reported, because its slow episode was already consumed while off. That is the main reason to turn it on. Everyone with it off would also keep paying for the pings and the guest's 1 s timer.

## Expected files
App:
- `src/ts/storage/database.svelte.ts`
- `src/ts/plugins/apiV3/pluginWatchdog.ts`, `factory.ts`, `v3.svelte.ts`
- `src/ts/drive/backuplocal.ts`
- `src/lib/SettingsShell/PluginsShellPage.svelte`, `src/lib/Setting/Pages/PluginSettings.svelte`
- `src/lang/en.ts`, `cn.ts`, `de.ts`, `es.ts`, `ja.ts`, `ko.ts`, `vi.ts`, `zh-Hant.ts`

Tests (all existing files, extended):
- `src/ts/plugins/apiV3/`: `v3.lifecycle.svelte.test.ts`, `pluginWatchdog.test.ts`, `factory.resumeStall.test.ts`
- `src/ts/drive/tests/`: `exportIrisHistory.svelte.test.ts`, `binImportAssistants.svelte.test.ts`, `rtb/rtbRapidCbsRoundTrip.test.ts`, `rtb/settingsExcludesRapidCbs.test.ts`
- `src/ts/storage/tests/databaseRapidCbsDefault.test.ts`
- `PluginsShellPage.svelte.test.ts`, `PluginSettings.sharedFixes.svelte.test.ts`
- `PluginSettings.v21.svelte.test.ts`: its `controlCount` counts every input on the page and expects 0. Scope it to the plugin list box; the assertion about the row stays the same.

Local branch `claude/onbundo` also edits the 8 language files. Merge main before opening the PR.

## Invariants and compatibility
- I1. No stored `true`: no `HEARTBEAT_PING` and no slow toast, whatever the plugin does.
- I2. Stored `true`: timing, cooldown and background handling (MC-12420) as today.
- I3. The watchdog never stops, disables or persists anything about a plugin (MC-9530).
- I4. Loading a database never writes the key (MC-350: nothing to migrate).
- I5. `.bin` never contains the key and asks or names nothing about it. An upstream or fork `.bin` import ends with it off (MC-774, MC-15704 pattern).
- I6. Full `.rtb` and sync keep the value; the settings-only `.rtb` does not carry it. `SETTINGS_FIELDS` is not touched.
- I7. The key stays out of `allowedDbKeys`, so a plugin can neither read it nor switch it off.
- I8. The payload cap applies whether the notice is on or off.
- Upstream: no plugin API change. The guest script is unchanged, and upstream has no such field.

## Acceptance scenarios
- A1. Old database without the field, slow plugin: no toast, switch shows off.
- A2. Switch on, slow plugin: toast names the plugin, at most once per 60 s, as today.
- A3. Off to on while a plugin is running and hung: a toast appears without a restart.
- A4. On to off while running: no further toast, including when a late answer arrives after the flip.
- A5. A plugin stalls while off and recovers, then the switch is turned on: no toast for the old stall. A new stall does warn.
- A6. Both screens show and change the same value.
- A7. `.bin` export with the switch on: the file has no such key, there is no extra prompt, and the page keeps `true`.
- A8. `.bin` import turns it off; full `.rtb` restore keeps it; settings-only `.rtb` ignores it.

## Required tests
Class: R = regression reproducer, base de795f4d7, all **DESIGNED, NOT DEMONSTRATED**. G = compatibility guard, may pass before and after. No diagnostic tests are needed.

| Id | Scenario | Class | Expected failure on base | Fixture |
|---|---|---|---|---|
| T1a | A1: field absent, and `false`, guest never answers: 0 pings, 0 toasts | R | a ping and a toast occur | `v3.lifecycle`: the mocked host records its 3rd and 4th arguments from the real `executePluginV3`; a real `SandboxHost` is built from them, as `makeRealHostRig` does. Add `alertToast` to the alert mock; fake timers |
| T1b | A2: `true`: one toast naming the plugin | G | none | same |
| T1c | A3, A4: one running host, absent, then `true` (1 toast), then `false` for over 60 s (still 1), then `true` (2) | R | a toast before the first flip | same |
| T2a | off: no ping, no event for 30 s | R | pings are sent | `pluginWatchdog.test.ts` rig with `isOn` |
| T2b | A4: ping sent, flip off, pong with a 6 s stall arrives before any tick: no event. Flip on before the next tick: a new ping goes out and no event follows a prompt answer | R | slow event from the late pong | same |
| T2c | ping outstanding, off for several ticks, on: `onResume` runs once and before a new ping; no slow event until 3 s after that ping | R | the old ping is reported slow | same |
| T3a | A5: real guest script. On 12 s, off 2 s, 8 s block, 5 s normal, on 15 s: no event | R | the block is reported | `factory.resumeStall` rig with a settable getter. 8 s stays under the 20 s suspend rule, so that rule cannot hide the result |
| T3b | A5: after turning on again, a 5.5 s block warns | G | none | same |
| T4 | A7 | R | key present in the written file | `exportIrisHistory`, copy of the RapidCBS case, real export and decode |
| T5 | A8: page holds `true`, import a file without the key: key absent afterward | G | none | `binImportAssistants`, both arms |
| T6 | A8: full `.rtb` keeps `true` | G | none | one more seeded field and assertion in `rtbRapidCbsRoundTrip` |
| T7 | A8: settings-only `.rtb` neither writes nor reads the key | G | none | run `settingsExcludesRapidCbs` over both keys |
| T8 | A1: loading without the key adds none; stored `true` and `false` are kept | G | none | run `databaseRapidCbsDefault` over both keys |
| T9 | A6, new screen: found by its label, unchecked and no key written on mount; click stores `true`, click again `false`; a stored `true` shows checked | R | control not found | `PluginsShellPage.svelte.test.ts` |
| T10 | A6, legacy screen: same | R | control not found | `PluginSettings.sharedFixes` |

Run unchanged as guards: `factory.watchdog`, `factory.bridge` (payload cap, I8), `schemeClasses`, `schemeHostCensus`, `settingsParts`, `PluginSettings.names`, `localeParity`.

## Mutants to kill

| Id | Mutant | Must fail |
|---|---|---|
| M1 | setting ignored: getter not passed, or always true | T1a |
| M2 | getter uses `!== false`, so absent reads as on | T1a |
| M3 | setting captured once at plugin start | T1c |
| M4 | off tick keeps the slow flag | T1c (second toast missing) |
| M5 | off tick keeps the outstanding ping | T2c |
| M6 | pong handled normally while off | T2b (first part) |
| M7 | pong while off ignored without dropping the ping | T2b (second part) |
| M8 | no RESUME when turned on again | T2c, T3a |
| M9 | `.bin` delete removed | T4 |
| M10 | load writes a default | T8 |
| M11 | key added to `SETTINGS_FIELDS` | T7 |
| M12 | a screen shows absent as on, or writes another key (one mutant per screen) | T9, T10 |

## Risks and trade-offs
- The main risk is losing real warnings after repeated flips. T1c and T3b cover it.
- While off, each running plugin still has one host timer that reads a boolean every 1.5 s. Removing it would need a reactive effect with its own cleanup, which is not worth it here.
- jsdom tests do not prove Android WebView timing. The device-facing timing code is unchanged when on, so I see no need for a device run.

Known limitations:
- A flip takes up to about 1.5 s to apply; a toast already on screen stays until it expires.
- The 60 s cooldown survives a flip. Turning it off and on within 60 s of a toast can leave the current slow episode unreported.
- Returning from the background can still send one `HEARTBEAT_RESUME` while off. It is harmless and shows nothing.
- Settings search does not list the switch, like the other controls on the Plugins page.
- The limits in MC-9530, MC-9562 and MC-12420 still apply when on.

## Premises
REOPENED (read at de795f4d7):
- `createHeartbeat` keeps one outstanding ping and a slow flag; pings start on `HEARTBEAT_READY`, only if a listener exists.
- The guest's stall timer starts at the first ping and keeps running; RESUME clears it; a pong reports and resets it.
- `v3.svelte.ts` is the only non-test place that passes a health listener.
- `exportCopyOf` copies every root key and deletes named ones; `rapidCbsEngine` and `irisEnabled` are deleted there silently.
- The store's config block keeps unknown root fields (`split.ts`), and the save effect walks every root key (`dbChangeEffects.svelte.ts`), so the new field is saved with no registration.
- `importTree.ts` does not carry `rapidCbsEngine` over from the page.
- The MC entries named in the brief, plus the gates.md restriction and MC-8040 text.

INHERITED FROM SIZING:
- Both settings screens are reachable, and which one is the default.
- Sync carries the field like a full `.rtb` (also stated in the #2812 Gate 1 review).
- No open issue exists for MC-9892.

## Open items
Product or error-behavior ambiguity that blocks the plan: none. Three small choices have a default here; change any of them at Gate 1 if you disagree:
1. Cooldown after a quick off/on flip. Recommended: keep it, as listed under known limitations. Alternative: reset it on each flip.
2. Label wording. Recommended: "Warn when a plugin is slow", with no help line.
3. Existing users lose the toast without being told in the app. Recommended: one line in the v0.1.4 release notes and no in-app message.

For the orchestrator:
- Record the maintainer's 2026-12-24 answer in `Agents/mc/slownotice.md`: opt-in for existing installs too, and storage like MC-15704 (`Kind: product ruling`).
- Record MC-9892's action as deferred with its follow-up issue number (`Kind: scope cut`).
- Gate 2 needs `opus-reviewer`, because the `.bin` export shape changes.

Artifacts: this file only.
