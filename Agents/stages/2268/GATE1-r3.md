[EDITORIAL]

# Gate 1 round 3: #2268 Hybrid v2 B1c memory UI plan, revision 3 (opus-reviewer, fresh)

## Summary

Revision 3 resolves N1 and N2 and editorials E-a to E-c in the plan text. The tests and mutants named for them (T-1a, T-1b, T-2a, T-3b, T-1d, T-1e, M53-M58) would each fail on the named defect. Consent order, the two writers' never-overwrite and inert-container rules, the F6 host contract and the S1-S5 fixes show no regression.

Two EDITORIAL findings, no SUBSTANTIVE finding:
- **F1.** "On mount it calls `registerHost`" should say in which phase. Under the app's Svelte async mode, a keyed remount builds the new branch before it destroys the old one, so a call at component initialisation would refuse the new host. The plan's "B1c cannot repair that" is also overstated.
- **F2.** The `setRecallCount` table leaves the case `null` over an unreadable stored value matching two rows. U5 and the summary already settle the intent (refuse), but neither the table nor T-3a pins it.

The verdict is EDITORIAL, so this round does not extend the consecutive substantive-reject streak (2). No advisor escalation is triggered.

## Findings

### F1. Name the registration phase; "B1c cannot repair that" is overstated. EDITORIAL, fix-in-this-PR

- **Plan text.** B1c-1 item 2: "On mount it calls `registerHost`; when refused, it renders nothing". Risks: "a page root that remounts with an overlap (a second host refused while the first is still leaving) leaves the page without a host until the next mount. B1c cannot repair that, only make it visible."
- **Source (Svelte 5.57.3, resolved; async mode on, `vite.config.ts:24`, `vitest.config.ts:6-26`).**
  - `BranchManager.ensure` (`node_modules/svelte/src/internal/client/dom/blocks/branches.js:186-236`) creates the new branch (`branch(() => fn(...))`) first. Only then does it reach `#commit`, which destroys the old onscreen branch (`:131-162`). Component initialisation code of the new branch therefore runs while the old host is still registered.
  - `Batch.#process` (`reactivity/batch.js:426-431`) runs the commit callbacks (old branch destroyed, teardowns run) before `flush_queued_effects` (user effects, including `onMount`). Without an outro transition, registration from `onMount` or `$effect` sees the old host already unregistered.
  - The repository already documents the "new mounted before old unmounted" behaviour: `src/lib/ChatScreens/Chats.bodyReload.svelte.test.ts:4-5`.
- **Why this is editorial.**
  - The slot table forbids the failing condition: the host's lifetime is the page's and it is outside any keyed or animated ancestor, as `SettingsShellPage.svelte:195` mounts `ModeVisibilityConfirm` outside `{#key current}` (`:138-174`).
  - The failure is loud and safe: every request stores nothing and shows `refusal.failed`.
  - The intent ("on mount") is understood. The text just does not rule out a call at component initialisation, and no test or mutant would catch one.
- **Fix.**
  - State that `registerHost` runs in `onMount` or `$effect`, never in component initialisation, and give the reason above.
  - Optionally, add a T-1b case: inside a `{#key}` harness, bump the key and check that the next request renders one dialog. Add a mutant "registerHost at component initialisation" for that case to kill.
  - Reword "B1c cannot repair that". B1c could repair it: the module could keep refused hosts in mount order and promote the oldest one still mounted when the registered host unregisters (see Simpler path). If the session keeps refusal-only, say "B1c does not repair that by design".

### F2. `setRecallCount(null)` over an unreadable stored value matches two table rows. EDITORIAL, fix-in-this-PR

- **Plan text.** B1c-3 item 1 table. One row says "the stored value is present but not an integer in 1..32 → refused, `unreadable`". Another says "`value` is `null` and the key is present → deletes the key". A stored `recallCount: 40` with `value === null` matches both.
- **Intent already settled.**
  - Summary item 4 says "Neither writer overwrites an unreadable value (MC-350; B1a I2)".
  - U5 says the writers "never overwrite an unreadable value".
  - The paragraph "Why an unreadable recall count is refused, even on an explicit set" says the same.
  - So the plan's intent is to refuse, and deleting the key would destroy newer-build data (MC-350).
  - The UI disables "Use default" over an unreadable value (B1c-3 item 2; T-3b), so no planned caller reaches this case.
- **Gap.** The writer's guard is the only defence for other callers. The table reads as unordered cases (GATE1-r2 E-b), and T-3a's "every row" would not settle which row wins. M31 covers a numeric overwrite only.
- **Fix.**
  - State that the inert and unreadable rows apply before the `null` rows.
  - Add a T-3a case: `null` over `recallCount: 40` is refused with `unreadable` and the key stays.
  - Optionally, add a mutant "`null` deletes an unreadable key" to M31.

## Round-2 findings: resolution check

Round 2 had no rebuttals. The session directed N1 and N2 and accepted E-a to E-c as stated, so none are ACCEPTED or NOT ACCEPTED here.

| Item | Resolved in plan text | Would the named test or mutant fail on the defect? |
|---|---|---|
| N1 | Yes. B1c-1 item 1 has a request table of closed string unions with explicit consent values and no boolean. Callers write only on strict equality. The `ask` seam maps `'no-host'` to `'dismiss'`, B1a's seam type (`2257/PLAN.md:90`). Item 2's mapping; B1c-2 item 5 (`=== 'confirm'`); B1c-3 item 2 (`=== 'include'`); U3. Item 1, item 2, U3 and T-1b now state one set of values. | **M53** (`if (r)` or `r !== 'cancel'` in the profile section): `'no-host'` is truthy and differs from `'cancel'`, so `include` is written, and T-3b's no-host assertion "stored answer is still exclude" fails. `if (r)` also writes on `'cancel'`, which the S2 Cancel assertion catches. **M54**: T-2a's no-host case asserts that the notes are unchanged, and its Cancel case also catches `if (r)`. **T-1a**'s no-host case asserts that `memory` is false and that no answer is stored. **T-1b** asserts `typeof` string for every outcome. |
| N2 | Yes. The per-view option is gone. One host per page at F6's root. `registerHost(token)` refuses a second host and logs. `unregisterHost` acts only for the registered token. A refused host renders nothing and registers no Back handler (items 1 and 2; slot table; U11; AS-2; O1). | **M55**: T-1b asserts one `alertdialog`, one Back handler and `console.error`. **M56**: T-1b asserts that unmounting the second host leaves the request pending and the dialog shown. Unmounting the first host then gives `'dismiss'`, which also keeps M5 covered. |
| E-a | Yes. U6 and T-1d are split as B1a T-B11 is (`2257/PLAN.md:348`): (i) a transitive runtime closure for UC and `assistantLifecycle.ts`; (ii) a direct named-binding check for `defaultAssistant` and for every `stores.svelte` binding except `DBState`. O2 adds B1a's modules. | GUARD; feasible as specified (the GATE1-r2 scan). |
| E-b | Yes: "a non-null `value`"; the imperative `currentTarget.value = String(effective)`; pressing the already-pressed button does nothing (AS-13, AS-14). | **M58**: I reopened the resolved `set_value` (`svelte/src/internal/client/dom/elements/attributes.js:91-108`). It caches the last value in `attributes.value` and returns early when the value is equal. So without the imperative reset, the DOM value stays `""` or the bad text, and T-3b's assertion that the DOM value is `"20"` fails. This upgrades the GATE1-r2 premise from reasoning to a source check. **M57**: T-3b asserts that no dialog opens and nothing is written. |
| E-c | Yes. T-1e serves one request from each view: the switch (detail), Delete note (notes) and Included (list). | NEW; it is F6's wiring check. |

## Contract checks (regression scan of revision 3)

- **Consent order (MC-13262, MC-13369, U2, U3).**
  - The switch is still derived from `DBState` (`findAssistant(id)?.memory === true`), with no local copy.
  - `enableAssistantMemory` alone asks, only while the answer is absent (B1a `2257/PLAN.md:91-96`).
  - Every non-consent exit (Cancel, Escape, Back, the registered host's unmount, a second request, no host) is a non-consent string, and every caller writes only on strict equality.
  - B1a's `dismiss` stores nothing and leaves the flag unchanged (`:94`).
  - No regression.
- **Writers (MC-13361, MC-13369, MC-350, MC-13265, U5).**
  - Both writers are unchanged apart from the E-b wording: no `await`, inert and unreadable refused, unknown keys kept, a refusal changes nothing.
  - F2 is a precision gap in the table only.
- **F6 host contract (MC-13360).**
  - The slot table now requires exactly one host at a root shared by the three views, outside any keyed, animated or inert ancestor. This matches the precedent: `ModeVisibilityConfirm.svelte:9-13`, mounted at `SettingsShellPage.svelte:195`, outside `{#key current}`.
  - The Escape and Back order is unchanged from round 2.
- **S1-S5.**
  - S1 is strengthened (no-host, now with strict equality).
  - S2, S3, S4 and S5 are textually unchanged (word-level diff below).
- **Revision log accuracy.**
  - The word diff against `PLAN-r2.md` confirms the changes listed.
  - "Nothing else changed" holds, apart from three edits that change no behaviour:
    - the "STATUS: PLAN READY" first line was dropped;
    - the earlier revision-log tables were condensed;
    - the Expected-files table became one paragraph with the same numbers, except `memoryDialogs.svelte.ts`, which grew from 50-80 to 60-90 lines.

## Simpler path (advisory, MC-777)

- The remaining complexity is the module-level registry, and it comes from the fixed dialog layer needing one mount outside F6's keyed or scrolling content, a structural constraint (`ModeVisibilityConfirm.svelte:9-13`). The session considered the per-component alternative and correctly rejected it.
- One small change would remove F1's residual class: keep the hosts in mount order, let the oldest one still mounted present, and promote the next host when the presenter unregisters, carrying any pending request over. This still renders one dialog and still settles only on the presenter's unmount, but an overlapping remount would no longer leave the page hostless.
- It is optional; the plan as written is safe.

## Evidence

- **Snapshot.**
  - Worktree `C:/Projects/RisuAI/.claude/worktrees/b1cdesign`, HEAD 62f014a5b.
  - `git status --short` shows only the untracked `Agents/mc/b1cdesign.md` and `Agents/stages/2268/`.
- **Read.**
  - `PLAN.md` in full (581 lines).
  - `GATE1-r2.md` in full.
  - `Agents/mc/b1cdesign.md` (MC-13360 to MC-13369).
  - B1a `Agents/stages/2257/PLAN.md:84-99`.
- **Executed.**
  - `git diff --no-index --word-diff=plain -U0 <Temp>/b1cdesign/PLAN-r2.md <worktree>/Agents/stages/2268/PLAN.md`, output in `C:/Users/yor42/AppData/Local/Temp/b1cdesign/r3review/r2-r3.diff` (210 lines; exit 1 means only that the files differ). Every change it shows is one the revision log lists.
  - No test or mutant was run. The B1c symbols and B1a do not exist yet; the tests are DESIGNED, NOT DEMONSTRATED.
- **Resolved framework source reopened.** `node_modules/svelte`, version 5.57.3:
  - `dom/blocks/branches.js:76-237`: `ensure` creates the new branch before `#commit` destroys the old one.
  - `reactivity/batch.js:323-439`: commit callbacks run before the render and user effects are flushed.
  - `dom/operations.js:247-253`: `should_defer_append` applies under the async flag.
  - `dom/elements/attributes.js:91-108`: `set_value` skips an unchanged value.
- **Configuration.** Async mode is on in `vite.config.ts:24` and `vitest.config.ts:6-26`.
- **Repository source reopened.**
  - `SettingsShellPage.svelte:120-195`: `{#key current}` and the dialog mounted outside it.
  - `ModeVisibilityConfirm.svelte:1-45`.
  - `PatternWarning.svelte` and `patternWarning.ts` (answer type `'confirm' | 'secondary' | 'cancel'`, `:7`; confirm and danger require Cancel and primary, `:36`).
  - `src/lib` was searched for Svelte transitions and `{#key}`: there are no `transition:`, `in:` or `out:` directives in `SettingsShell`.
- **Reasoning only, not executed.**
  - F1's ordering consequence for registration at component initialisation versus in `onMount`, derived from the source above.
  - The mutant-kill analysis for M53-M58.

## Open items

- F1 and F2 are wording or test additions. The session can fold them in without another Gate 1 round. If it does, a targeted check of the changed text is enough.
- No maintainer question is needed.

## Artifacts

- `C:/Users/yor42/AppData/Local/Temp/b1cdesign/GATE1-r3.md` (this file).
- `C:/Users/yor42/AppData/Local/Temp/b1cdesign/r3review/r2-r3.diff` (word diff, read-only output).

No repository writes, index operations or installs.
