[REJECT]

# Gate 1, round 1: #2886 slow-plugin notice becomes opt-in (plan-v1)

Snapshot: worktree `slownotice` at de795f4d7, only `Agents/mc/slownotice.md` untracked. Inputs: plan-v1.md, sizing.md, grill.md, MC-16210/16211, orchestrator items O1 and O2, issue #2886 text (no comments).

## Summary
- One blocking finding, F1: leaving the key out of `.bin` silently goes against MC-774 item 2, and nobody with authority has made an exception for this key. One recorded maintainer answer closes it. The mechanism does not have to change.
- The heartbeat design held up. I found no defect in the off/on handling, the stale guest stall, the outstanding ping, resume, or the hidden page.
- Persistence, both screens and the mutants also hold. One test note is EDITORIAL (F2).

## Findings

### F1. SUBSTANTIVE, `defect`, fix-in-this-PR: the silent `.bin` leave-out has no authority
- **Contract:** MC-774 item 2 (maintainer): fork-only data is left out of the `.bin`; "the export warning names what is left out". AGENTS.md says the same: data is left out "only where a decision allows it, always naming what it leaves out in a warning before export starts". The approval matrix in gates.md lists a persisted-format choice as "maintainer, ask: Yes".
- **Reachable state:** the switch is on and the user exports a `.bin`.
- **Expected:** the warning names the setting, or a maintainer ruling exempts it.
- **Predicted:** plan step 5, I5 and A7 drop the key and "ask or name nothing". No ruling covers that.
- **Evidence:**
  - MC-16211 calls itself a "ticket-session design choice under MC-774 (not a maintainer decision)", yet carries `Kind: product ruling`. records.md defines that kind as something the maintainer decided. MC-774 also requires the opposite of what the entry derives from it.
  - The plan (restriction table, "For the orchestrator") and grill.md ("Silent `.bin` leave-out ... same answer") credit the storage rules to the maintainer's 2026-12-24 answer. Neither the quote in MC-16210 nor the issue text mentions storage, and sizing.md lists only off by default, existing installs and the switch location as settled.
  - Earlier silent leave-outs of a fork-only setting had their own maintainer answer: MC-6899 item 3 (`irisEnabled`), MC-15704 (`rapidCbsEngine`, now superseded). MC-2552 Q4 (usage retention) rules the leave-out; MC-6899 describes it as without a warning line.
  - The answer is not automatic. For the tool-rounds setting the maintainer was asked the same question and chose "Name it in the warning" (MC-13251), and also chose to include it in the settings-only `.rtb` (MC-13252).
- **Scope:** plan step 5, I5, I6, A7, A8, T4, T7, MC-16211. The impact on users is small (one boolean). The problem is an unapproved exception to the compatibility contract.
- **Closure condition:** either (a) a maintainer answer is recorded that this key is left out silently, and MC-16211's tag and source match it; or (b) the plan names the key in the leave-out warning, with T4 and the strings changed to match. The plan's and grill's attribution is corrected either way.
- I recommend (a). It matches the other device preferences, and naming it would add a line to the leave-out warning on every export while the switch is on. The same question can confirm that the settings-only `.rtb` does not carry it.

### F2. EDITORIAL, known-limitation if left: a second assertion in `PluginSettings.v21` stops testing anything
- The plan narrows only `controlCount`. In the same file, "an opened 3.0 row ... still renders them" checks `target.querySelectorAll('input').length >= 1` on the whole page. The new checkbox satisfies that by itself, so the guard would pass even if the row's text field disappeared.
- Correction: scope that query to the plugin list box too, and say in the plan that two assertions need it.
- Not blocking: `PluginSettings.names` still looks up the text argument field by name.

## Maintainer questions
1. The question that closes F1: is `pluginSlowNotice` left out of a `.bin` silently (like the Iris switch), or named in the leave-out warning?
2. Issue #2886 lists under "To settle": "whether anything quieter should remain while it is off". Sizing, plan, grill and MC-16210 do not answer it. The plan decides "nothing" by stopping the pings, which also rules out any quieter trace. Options: nothing at all (current plan, recommended, fits "opt in"), or a quiet mark on the plugin's row, which would need the pings to keep running. Ask it together with question 1.

## Non-blocking improvements (advisory)
- I7 has no test or mutant. One line, `expect(allowedDbKeys).not.toContain('pluginSlowNotice')`, would pin it. Other fork-only keys have this guard. No user cost.
- Add `PluginSettings.valueNames` to the guards run unchanged. It mounts the same page and checks that every control has a name.
- The Korean and Japanese toast texts do not say what can be switched off. With a warning switch on the same page they read ambiguously. The translator could check this when adding the label. The English text is fine.

## Orchestrator items
- **O1:** correct that MC-15704 is superseded (MC-15956, MC-15972) and that `irisEnabled` is the live comparison. Writing the rules out does not supply authority: `irisEnabled` has it from MC-6899 item 3, and this key has none (F1).
- **O2:** the amendment of MC-9530 and MC-9893 is recorded in MC-16210 and labelled as notes, which is right. The label, the cooldown limitation and the single release-note line are acceptable.

## What I tried to break, and the result

**Heartbeat (source read, plus a model run).** I applied the plan's gate in memory to the real `createHeartbeat` source and ran it with a manual clock and a small model of the guest's stall timer. This is a model, not the vitest suites, the real guest script or a WebView. Nothing was written to disk.

| Case | Plan | Base or mutant |
|---|---|---|
| T3a old stall after turning on | 0 events | base 2, M8 2 (slow, then ok) |
| T3b new 5.5 s block | reported | reported |
| T1c slow events (heartbeat level, no toast cooldown), cumulative per phase | 0, 1, 1, 2 | base 1, 1, 1, 1; M4 0, 1, 1, 1 |
| T2b late pong while off | 0 events, then RESUME and a new ping | M6 1 event; M7 no new ping, then a false slow |
| T2c outstanding ping across off | RESUME, then a new ping, no early event | M5 early false event; M8 no RESUME |

So M4 to M8 are killed by the tests the plan names, and T1c, T2b, T2c and T3a fail without the gate or the matching step.

By reading:
- A late pong for a dropped ping is ignored because its sequence number no longer matches.
- `resume()` while off only marks state and sends a harmless RESUME.
- If the page is hidden on the first tick after turning on, RESUME is sent and nothing is measured. The guest also resets its own timer while hidden.
- A plugin never pinged before ignores RESUME (`stallWatch` is false).
- The 20 s suspend gap is still tracked while off, because the off check comes after it.
- `v3.svelte.ts` is the only non-test caller that passes a health listener, so no other feature loses pings.

**Feature loss.** The payload cap is separate code and untouched. The plan's reason for stopping pings instead of hiding the toast is correct: an episode consumed while off would never be reported.

**Settings screens.**
- `CheckInput` carries the scheme-host attribute and an accessible name, so the host census and naming tests should hold.
- `schemeClasses.test.ts` does pin `PluginsShellPage.svelte` through its census fixture. The plan's constraint is right.

**Persistence.**
- `configFields` keeps unlisted root keys, and the save effect reads every root key.
- `exportCopyOf` has one caller. `applyImportOverlay` does not carry the key over, so a `.bin` import ends with it off.
- Plugin database writes put a non-allowed key into plugin storage, so a plugin cannot flip the switch.
- That sync carries the field was inherited from sizing. I did not re-trace it.

**Tests that could pass without the behavior.** T1a's "zero pings" is backed by T1b and T1c on the same rig. T5 to T8 are honestly labelled guards. T5 must assert the stored `true` before the import, as the RapidCBS case it copies does.

## Simpler path
None found. Hiding the toast in `pluginHealthNotice.ts` is shorter but loses the main use case (A3). The rejection does not come from the subsystem's structure.

## Artifacts
This file only. No `pnpm`, vitest or build was run, as instructed.
