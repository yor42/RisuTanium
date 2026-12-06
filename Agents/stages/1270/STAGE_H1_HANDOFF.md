# #1270 stage H1 handoff: hooks reader, policy view and mutators (dormant)

## Completed

- Branch `claude/1270-h1`, PR "Refs #1270". Base origin/main 2177171f5.
- New `src/ts/process/utility/workspace/hookRules.ts`: `readHooks` (R1-R12 in the PLAN.md section 1 order, R8 before R9b; E3-1 per-rule precedence, newer elements before known-key type checks; F2 split; never throws), the compiler (lists and strings copied, no reference into the stored record), `matchRule`, `prepareHookText` (NFC, lower case, final sigma, once per event), detectors `private-key` and `api-key` with a left boundary, `cleanHookText` and clip at use, named caps and read bounds, and the F-a..F-d format rules as the module comment.
- `workspacePolicy.ts`: `view.hooks` in every branch; `viewOf` defaults to locked/config; `no-workspace` is the only absent branch; `record.config` read once; E-R5 mapping (`hooksForView`); shallow freeze of `HooksRead` and its three arrays only (E3-2); `enabled.hooks` is a boolean; module comment updated (E3-5). `classifyConfig` is unchanged.
- `workspaceConfig.ts`: `addHookRule`, `updateHookRule`, `setHookRuleOff`, `removeHookRule`, `removeUnreadableHookRules`, `applyHookPreset` through one private `hookTarget` helper (block refusals `hooks-newer`, `config-unreadable`, `list-unreadable` except the repair path), a 24 KiB `hooks` sub-budget on growth only, one-commit presets with deny entries through the `addDenyEntry` rules; module comment updated (D-1).
- Dormant: nothing evaluates hooks at any event. No locale, UI, gate, audit or conversation file changed.
- Records: `Agents/mc/1270-h1.md` MC-8550 (format rules F-a..F-d, derived; the session's MC block is 8550..8559).

## Decisions and deltas against PLAN.md

- D-6 (accepted by Gate 1 and the orchestrator): over the 1 MiB scan cap there is no 512 KiB window search. A deny `textContains` or `detectors` rule holds and a context rule does not (G-11). H2b reads it this way.
- D-1..D-5 and gaps G-1..G-11 as in the stage plan, all accepted by Gate 1 and Gate 2. Notably G-1: a known `when` key on an event that does not take it reads as newer; G-3: update and off refuse `hooks-newer` on a newer rule; G-4: edits on a corrupt block refuse `list-unreadable`; only `removeUnreadableHookRules` repairs it.
- W11 (note and context cap at use) moves to H2a (D-4).
- Coder call: `updateHookRule`/`setHookRuleOff` on a non-object element return `bad-entry`; the element stays removable.

## Gate record

- Stage plan by the designer (Opus). Gate 1 (opus-reviewer) [REJECT] S1: no test killed a dropped block-level `hooks-newer` refusal in five mutators. Designer revision r2 added the K7-newer legs and X9. Fresh opus-reviewer re-check [EDITORIAL] (ED1 test harness note, ED2 `hookTarget` repair return), applied inline.
- Gate 2 (fresh opus-reviewer) [EDITORIAL]: F1 final newline (fixed), F2 this D-6 note (done), F3 MC block confirmed (8550..8559 assigned by lane A), F4-F8 known limitations (listed in the PR).

## Tests

- 15 files in the workspace module plus the travel and `.bin` tests: 348 passed. K1 is the regression reproducer (red on base by assertion `expected false to be true`). K3, K9, K10, K11 and K12's `enabled.hooks` leg pass on the base source (executed in a scratch copy).
- Mutants: 41 of the plan and stage-plan mutants killed by assertion in a scratch copy; M54a is equivalent (newer detection returns first for any unknown `when` key; Gate 2 confirmed). Gate 2's own 22 mutants: all killed except A5, A8, A22 (F4-F6, no C2 failure path).
- Repo-wide source-scan tests (182 files, 6135 passed, 3 skipped) and `pnpm check` (0 errors, 5 existing warnings).

## Next stage

H2a (Tier 2, opus-reviewer): `hookEngine.ts`, the in-gate tool deny in `decideToolCall` right after the deny list, after-tool context in `callMCPTool`, `ToolRefusalReason 'hook'`, audit `why: 'hook'` and the optional `hook` key, W1-W12 including W11 (moved here). Settle the `toolAuthorize.ts` rebase side with the T5 S4 owner before Gate 1 and apply the T6-2 order rule. It imports `readHooks` results through `getWorkspacePolicyView().hooks`, and `matchRule`/`prepareHookText` from `hookRules.ts`; a present `when` key with no matching fact throws (G-7), which H2a's try/catch turns into a lock.

## Device rows owed

None for H1 (dormant, no UI). H3 owes D1-D4.

## Unresolved

- Known limitations F4-F8 (gate2.md): the 24 KiB growth check has no leg with a large unrelated config key; the G-1 reading of a non-list value on a wrong event is not pinned; in-preset id uniqueness is untested (collision odds negligible); `textContains: ['']` or `[]` cannot be written by any mutator; `bad-entry` on update/off is untested. None is a data-loss path.
