[REJECT]

# Gate 1 round 2: #2268 Hybrid v2 B1c memory UI plan, revision 2 (opus-reviewer, fresh)

## Summary

Revision 2 resolves all five round-1 substantive findings (S1-S5) and all seven editorials (E1-E7) in the plan text. The tests and mutants named for them would fail on the named defects; none is vacuous. The consent order (ask before the flag), the two writers' never-overwrite and inert-container rules, and the F6 Back/Escape contract still hold.

The S1 fix itself introduces two new SUBSTANTIVE gaps:

- **N1.** For the two boolean requests (`requestInclude`, `requestConfirm`), the no-host sentinel `'no-host'` is truthy. If a caller writes the natural `if (await requestInclude(...))`, a missing host writes `include` without asking. That breaks MC-13369/MC-13262. The plan contradicts itself on this point (U3 says "false"), and T-3b's no-host case asserts only the text, so it would not catch the defect.
- **N2.** The new "one outlet per view" option leaves two mounted hosts undefined. Both would render the single pending request, and unmounting either one dismisses a dialog the other is showing.

Both are one-paragraph amendments. This is the second consecutive substantive [REJECT]; a third would require advisor escalation (AGENTS.md). Both new findings are narrow and do not call for a different mechanism.

## Findings

### N1. `'no-host'` is truthy on the boolean requests, so a missing host can write consent without asking. SUBSTANTIVE, fix-in-this-PR

- **Plan text.**
  - B1c-1 item 1 says `requestInclude(trigger)` "resolves to a boolean" and `requestConfirm` "resolves to a boolean". The next paragraph says a request made with no host "resolves to the sentinel `'no-host'`".
  - U3 says a missing host means "`dismiss`/`false`".
  - T-1b says "a missing host gives `'no-host'`".
  - So the plan states two different return values for the same path.
- **Failure scenario.**
  - The stored answer is `exclude`, and F6 forgets the outlet on its list screen. The user taps Included.
  - The implementation follows "Only `true` writes `include`" with the natural `const ok = await requestInclude(btn); if (ok) changeLegacyChoice('include')`, and it shows `refusal.failed` when `ok === 'no-host'`.
  - `'no-host'` is truthy, so `include` is written with no explanation shown. This is the consent MC-13369 requires to be explained first, and MC-13262/U3 require that an unanswered question stores nothing.
  - TypeScript does not catch it: `if (x)` on `boolean | 'no-host'` compiles.
  - The same pattern on `requestConfirm` would delete notes without a confirm (MC-13364).
- **Regression.** Round 1's safe direction was resolve `false`. Revision 2 turned the boolean path into one where the natural truthiness check fails open.
- **Test gap.**
  - T-3b's no-host case asserts only "Included shows `refusal.failed`". It does not assert that the stored answer stays `exclude`, so an implementation that both writes and shows the text passes.
  - T-2a does assert "remove nothing" for the deletes. That is good, but no mutant targets the truthiness check.
  - The `requestLegacyAnswer` path is safe: B1a types the `ask` seam as `'include' | 'exclude' | 'dismiss'` (`Agents/stages/2257/PLAN.md:90`), and T-1a asserts that nothing is stored.
- **Required change (pick one).**
  - (a) Keep the resolved values as round 1 had them: `dismiss` and `false`, both falsy. Report the missing host through a separate synchronous check, such as `memoryDialogHostMounted()`, made before the request (round 1's "equivalently" option) or through an out-of-band flag.
  - (b) Return a discriminated result for every request, for example `{ kind: 'answer', value } | { kind: 'no-host' }`, so a bare truthiness test does not type-check. Every write must require `value === true` (or `=== 'include'`).
  - **Either way:**
    - align U3, item 1 and T-1b on one stated return value;
    - T-3b's no-host case asserts that the stored answer is still `exclude`;
    - add a mutant ("a caller writes on a truthy result of `requestInclude`") that T-3b must kill, and the same mutant for `requestConfirm` in T-2a.

### N2. "One outlet per view" leaves two mounted hosts undefined. SUBSTANTIVE, fix-in-this-PR

- **Plan text.**
  - The section 1 slot table, Lifetime: "either once on a root shared by the list, detail and notes views, or one outlet per view".
  - B1c-1 item 1: the module "holds one pending request at a time".
  - Item 2: "**Unmount** with a request pending resolves it to `dismiss`/`false`."
- **Failure scenario.** F6 takes the per-view option, and its wide layout shows the list (with `ProfileMemorySettings`) beside the detail view. Two `MemoryDialogHost`s are mounted.
  - A switch press creates one pending request. Both hosts render it: two alertdialogs, two focus traps and two registered Back handlers. Each host's `background` list may make the other dialog's root inert.
  - Or the layout narrows, the list view unmounts, and its host's unmount rule dismisses the question that the detail view's host is showing.
- **Why it matters.** Consent stays safe, because every outcome is dismiss, but the result is a duplicated or vanishing dialog with no diagnostic. That is the class of failure S1 was meant to close. The plan defines what happens with zero hosts, but not with two.
- **Required change.**
  - State that at most one host presents a request: the module records the presenting host, and a second mount does nothing and logs `console.error`.
  - Only the presenting host's unmount dismisses the request.
  - Or drop the "one outlet per view" option and require a single outlet on a root shared by the B1c views.
  - Add a T-1b case: with two hosts mounted, one dialog renders, and unmounting the non-presenting host leaves the request pending.

### E-a. T-1d's "RP store" check cannot be a transitive file-level check. EDITORIAL

- `DBState` and the RP stores (`selectedCharID`, `CharEmotion`, ...) live in the same module, `src/ts/stores.svelte.ts` (`:41`, `:43`, `:126`).
- Every B1c component reaches that module directly (through `assistantModel.ts:21` and `conversationStore.ts:5`), and its runtime closure is about 470 files.
- So "fails on … an RP store" in a transitive scan either fails on day one or gets weakened ad hoc.
- The UC and `assistantLifecycle.ts` targets are feasible: I ran the scan, and neither appears in the closure of `stores.svelte.ts`, `assistantModel.ts`, `conversationStore.ts`, `backHandlers.ts`, `PatternWarning.svelte` or `TextAreaInput.svelte` (Evidence).
- **Fix.** Make the scan transitive (runtime imports only) for the module targets, UC and `assistantLifecycle.ts`. Make it a direct named-binding check for `defaultAssistant` and the RP store exports, as B1a's T-B11 split them (`Agents/stages/2257/PLAN.md:348`). Name the RP exports, or the rule as "no runtime import of any `stores.svelte` binding other than `DBState`".
- Follow-up class: fix-in-this-PR.

### E-b. Two small precision gaps in B1c-3. EDITORIAL

1. **Writer table.** The row "`value` is not an integer in 1..32 → `limit`" literally includes `null`, which would refuse "Use default". The rows are unordered cases, and T-3a's "every row" pins the null rows, but say "a non-null `value` …".
2. **`ProfileMemorySettings`.**
   - **Field reset.** The field's `value` is bound one way. Svelte's `set_value` skips the DOM write when the bound value has not changed, the same drift the plan cites for radios. So "resets the field to the effective value" after invalid input has to be an imperative `currentTarget.value = String(effective)`; say so. T-3b's "reset the field to 20" assertion would catch a missing reset.
   - **Pressing an already-pressed button** should do nothing. As written, pressing Included while the stored answer is already `include` opens the explanation dialog for no change.

- Follow-up class: fix-in-this-PR.

### E-c. T-1e covers only the detail view. EDITORIAL

- The S1 lifetime rule covers the list, detail and notes views. The notes sub-view replaces the detail view and is where Delete note and Delete all ask, and the list screen is where the change to Included asks.
- T-1e serves one request from the detail view only. Serve one request from each of the three views (switch, Delete note, Included), so F6's wiring is checked where an outlet is most likely to be lost.
- Follow-up class: fix-in-this-PR.

## Round-1 findings: resolution check

Round 1 had no rebuttals: the session accepted S1-S5 and E1-E7. So none are ACCEPTED or NOT ACCEPTED here. For each item:

| Item | Resolved in plan text | Would the named test or mutant fail on the defect? |
|---|---|---|
| S1 | Yes (slot table, Lifetime; item 1 no-host; item 4 `try/finally`; U11; AS-2) | Yes for the switch (T-1a no-host case, M47) and the deletes (T-2a "remove nothing", M48). For Included, no; see N1. |
| S2 | Yes (B1c-3 item 2: buttons with `aria-pressed` from the reader, no local copy; U10) | Yes: T-3b checks the pressed state while the dialog is open and after Cancel, and the stored answer. M43. |
| S3 | Yes (a plain input; the string is validated; only "Use default" passes `null`) | Yes: T-3b starts from a stored 20, so the empty and text cases are not vacuous. M44 would delete the key and fail. jsdom sanitizes an invalid number value to `''`, so "text" is the empty case under jsdom; still non-vacuous. |
| S4 | Yes (option (a); section 4 row maps `limit` to `fullSize`) | Yes: T-3b's byte-cap case with 16. M49. |
| S5 | Yes (always `stopPropagation`; `preventDefault` and close unless the IME is composing; section 1 note; U12) | Yes: T-2e uses a `document` spy, which is bubble phase, like the real listener (`hotkey.ts:111`). M45 and M52. |
| E1 | Yes (AS-5 / AS-5b split; T-2a case) | n/a |
| E2 | Yes (item 5 and section 4 rules; `isAssistantDeleting` exists, `assistantModel.ts:102`) | T-1c and M50 |
| E3 | Yes (null rows, the growth row, inert and unreadable profile states) | T-3a, T-3b, M42 |
| E4 | Yes (`'include'` and `'exclude'` both have 7 characters; growth is bounded by the digits of `at`) | n/a |
| E5 | Yes (transitive), but see E-a | GUARD |
| E6 | Yes (`try/finally`) | T-1a, M46 |
| E7 | Yes (reset to 50 on a search or filter change) | T-2b, M51 |
| M20 tests note | Yes (O2 item) | n/a |

## Contract checks (regression scan of revision 2)

- **Consent order (MC-13262, MC-13369, U2/U3).**
  - The switch is still `$derived(findAssistant(id)?.memory === true)` (`assistantModel.ts:90-92`), with no local copy.
  - The `ask` seam converts `'no-host'` to `dismiss`, as B1a's seam type requires (`Agents/stages/2257/PLAN.md:90`, `:94`).
  - Every dialog exit (Cancel, Escape, Back, unmount, second request) is still `dismiss`/`false`.
  - The only regression is N1, on the boolean requests. N2 does not break consent, but it is an undefined path.
- **Writers (MC-13361, MC-13369, MC-350, MC-13265).**
  - `setRecallCount` refuses `container` and `unreadable` before any write, and keeps the range guard as a defensive check.
  - The size-growth cap row is added, and `null` over an absent container or key assigns nothing.
  - `changeLegacyChoice` refuses inert, unreadable and absent. It assigns nothing when the answer is equal and keeps unknown keys.
  - Neither writer has an `await`, and neither rewrites an inert container or an unreadable value. No regression.
- **F6 host contract (MC-13360).**
  - Escape: the `document` listener is bubble phase (`hotkey.ts:111`), so an element-level `stopPropagation` keeps the key from reaching `settingsShellEscape()` (`hotkey.ts:372-376`).
  - `SettingsShell.svelte` has no Escape handler of its own: its root `onkeydown` handles only Ctrl/Cmd+K and `/` (`SettingsShell.svelte:182-189`).
  - The capture handler ignores Escape (`hotkey.ts:53-64`).
  - The Back order is unchanged.
  - The new gap is N2.

## Simpler path (advisory, MC-777)

N1 comes from mixing an error channel into a value channel. Keeping the answers falsy and checking `hostMounted()` before asking (option a) is the smaller mechanism, and it removes the failure class: no caller can misread a missing host as a yes. N2 disappears if the contract requires exactly one outlet on a shared root, which is also less code than the per-view option. Neither changes the stage structure.

## Evidence

- **Snapshot.** Worktree `C:/Projects/RisuAI/.claude/worktrees/b1cdesign`, HEAD 62f014a5b. `git status --short` shows only the untracked `Agents/mc/b1cdesign.md` and `Agents/stages/2268/`. I read `PLAN.md` (668 lines) in full, plus `GATE1-r1.md`, `Agents/mc/b1cdesign.md` and SIZING lines 1-109.
- **Source reopened at 62f014a5b.**
  - `hotkey.ts:45-139` and `:340-384`: the capture handler ignores Escape; the `document` listener is bubble phase; the Settings Escape step.
  - `SettingsShell.svelte:60-209`: the root `onkeydown` handles only K and `/`; the shell Back handler.
  - `assistantModel.ts:68-117`: `findAssistant`, `isAssistantDeleting`, `assistantAcceptsWork`.
  - `stores.svelte.ts:41`, `:43`, `:126`: RP stores and `DBState` in one module.
  - The imports of `assistantModel.ts`, `conversationStore.ts` and `backHandlers.ts`.
  - `defaultAssistant` importers: only `startupResume.ts` and `StartupResumeSwitch.svelte`.
  - B1a `Agents/stages/2257/PLAN.md:90-97`: the `ask` seam type and dismiss; `:348`: T-B11's transitive and direct split.
- **Execution.** `node C:/Users/yor42/AppData/Local/Temp/b1cdesign/r2scan/closure.mjs <worktree> <seed>`. This is a static runtime-import closure: type-only imports and dynamic imports are excluded, and relative and `src/` specifiers are followed. Run for 7 seeds:

  | Seed | Closure size (files) |
  |---|---|
  | `src/ts/stores.svelte.ts` | 470 |
  | `assistantModel.ts` | 471 |
  | `conversationStore.ts` | 470 |
  | `PatternWarning.svelte` | 14 |
  | `backHandlers.ts` | 470 |
  | `TextAreaInput.svelte` | 490 |
  | `src/lang/index.ts` | 5 |

  - No closure contains `utilityConversation.svelte.ts` or `assistantLifecycle.ts`; the HIT count is 0 for all 7.
  - **Limitation.** This is a regex scanner, so the result is a lead, not proof. B1a's memory modules do not exist yet, so their own imports were not scanned.
- **Reasoning only, not executed.**
  - N1: TypeScript accepts a truthiness test on a `boolean | 'no-host'` union.
  - E-b: Svelte 5 `set_value` skips an unchanged bound value. I did not reopen this in the resolved package for this round; T-3b's assertion makes it self-checking either way.
  - N2: behaviour with two hosts.
  - jsdom sanitizing a number input's value to `''`.

## Open items

- Amend N1 and N2. E-a to E-c can be folded into the same revision.
- No maintainer question is needed: both fixes are design corrections within MC-13262, MC-13360 and MC-13369.
- This is round 2 with a second consecutive substantive [REJECT]. Per AGENTS.md, a third would require advisor escalation before a fourth revision.

## Artifacts

- `C:/Users/yor42/AppData/Local/Temp/b1cdesign/GATE1-r2.md` (this file).
- `C:/Users/yor42/AppData/Local/Temp/b1cdesign/r2scan/closure.mjs` (a read-only scan script).

No repository writes, index operations or installs.
