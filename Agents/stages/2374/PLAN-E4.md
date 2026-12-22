STATUS: PLAN READY

# Stage plan E4 (#2639): one review tick for background code and scripts

Gate 1 (opus-reviewer, round 1, 2026-12-22): [EDITORIAL]; report `%TEMP%\risu-b715\e4\GATE1-r1.md`. Its three fixes are applied in the coder brief and here: F1 E4-T13 selects the toggle with `[data-part="iris-proposal-toggle"]` (the fixture's before side is `'old'`, so only one toggle exists) and passes on base and after; F2 E4-T6 means the same assertions pass on base under the old names and after under the new names; F3 the hint element id is `iris-background-hint-${proposal.id}`, referenced by the tick's `aria-describedby`.

## Summary
- Plan by reference for `Agents/stages/2374/DESIGN.md` section 5 (revision 6, Gate 1 passed), invariants I1, I2, I5, I7, I8, I10 and section 1 "Review record". Base re-read: origin/main ad399c309 (design read 8262c0059). Tier 2, critical contract: security boundary (user review of model-proposed text before apply).
- Rulings: MC-13893 and MC-14193 (`Kind: product ruling`: every `backgroundHTML` change needs the explicit tick, no markup class refused or exempt); MC-15060 / irisv2-P11 (`Kind: scope cut`, bounds E4 only: no disclosure list, classifier or markup parsing; deferred to #2651).
- Drift since 8262c0059: none in the E4 files. `git diff 8262c0059 HEAD --stat` over the Iris area touches only `irisSession.svelte.ts` (+6, #2567 plugin providers) and a new plugin test; neither is on the E4 path.
- Shape: rename the review module, generalize it to field proposals with one `needsReview(p)`, move the clip to a zero-import leaf, gate Apply in the card and in `applyIrisProposal`, add a tick to the field card, 2 new `en.ts` keys. No new persisted member, no new tool, no capability change.
- No open product question. No follow-up folds into this PR.

## Requirements and scope
In scope (DESIGN section 5 bullets "Rule", "One mechanism", "Sheet", "What the card shows"): the tick for every field proposal with a `backgroundHTML` change; the full escaped text with the existing "Show more"; refusal in apply without confirmation; the tick in page memory only.
Out of scope: the disclosure list (#2651, irisv2-P11); module background embeddings (E6, DESIGN section 11 adds them to `needsReview`); the MCP `risu-set-character-info` approval path (a separate approval mechanism); `IrisListChangeRows.svelte`, which keeps its own local `COLLAPSE_OVER` (not a background path; switching it is optional cleanup, not required); anything in H-P3's area (`utilityConversation.svelte.ts:utilityRefusal`, `request.ts`).

## Approach and stages
One PR, one coder, then the translator for 7 locales. Order: write T1 and T14 first and record their failure on unchanged source (red before green), then implement.

### Premise re-verification on ad399c309 (all REOPENED unless marked)
| Premise (DESIGN section 5 / 1) | Evidence on ad399c309 | Result |
|---|---|---|
| Review module exports and `unlocked` rule | `src/ts/iris/irisScriptReview.svelte.ts`: `WeakMap<IrisScriptProposal, ReviewRecord>`; `unlocked` = every change with `view.long` has `opened[id]`; exports `createScriptReview`, `markFullOpened`, `setTicked` (false with no record or when locked), `scriptReviewUnlocked`, `scriptReviewReady`, `scriptReviewTicked`, `scriptChangeOpened`, `takeScriptConfirmation` (deletes the record, then returns ticked and unlocked) | unchanged, matches |
| Card creates the record once in `untrack` | `IrisProposalCard.svelte` script block: `untrack(() => { if (isScriptProposal(card.proposal)) createScriptReview(card.proposal) })` | matches |
| `COLLAPSE_OVER`, `expanded`, Show more | `IrisProposalCard.svelte`: local `const COLLAPSE_OVER = 400`; `body(text,id)` cuts at it; `expanded` is component-local `$state`; side ids `${index}-before` / `${index}-after`; the toggle shows when `shown(side.text, single).length > COLLAPSE_OVER`, `single = change.path === "name"` (so `singleLine:false` for `backgroundHTML`) | matches |
| Apply disabled rule checks scripts only | `IrisProposalCard.svelte` Apply: `disabled={running \|\| applyingAny \|\| (isScriptProposal(proposal) && !scriptReviewReady(proposal))}` | matches (the defect) |
| Tick pattern | `IrisScriptChanges.svelte`: `$derived(scriptReviewUnlocked/Ticked)`, `onchange` calls `setTicked` then writes `input.checked = scriptReviewTicked(...)`; shown only when `pending`; hint with `aria-describedby` while locked | matches |
| Apply confirmation path | `irisApply.ts:applyIrisProposal`: after `isLive`, `cardTargetIsOpenAndSole`, `resolveLiveTarget`, dispatches list then script (`applyScriptProposal`, whose first statement is `if (!takeScriptConfirmation(p)) return {kind:'failed'}` in `irisScriptApply.ts`); the field branch goes straight to `prepareFieldChanges` with no check | matches (the defect) |
| Field mapping and link warning | `irisProposal.ts`: `IRIS_PROPOSAL_FIELDS.backgroundEmbedding = 'backgroundHTML'`; `LINK_WARNING_PATHS` includes `backgroundHTML`; `snapshotProposal` returns `deepFreeze(proposal)` | matches |
| Escape never shortens | `writeApproval.ts:escapeForApproval` replaces a code point with `hex()` (`\uXXXX` or `\u{X}`), never removes; imports only `type` from `src/ts/alert` and values from `writeRules.ts` (whose imports `hashRand`, `regexCheck`, `regexEntry`, `effectiveRegexFlag` are DOM-free) | matches; node-safe |
| Proposal identity reaches apply | `irisSession.svelte.ts`: `cardOf(card.proposal, ...)` keeps the object; apply passes `card.proposal` to `applyIrisProposal` | REOPENED, holds |
| `settledCard` needs no new kind | `irisSession.svelte.ts:settledCard`: `failed` gives `proposalFailed` | REOPENED, holds |
| Component tests use jsdom | `IrisProposalCard.svelte.test.ts` line 1 `// @vitest-environment jsdom` | matches |

### Rename completeness (raw count: `git grep -c irisScriptReview -- src` = 10 files, 11 hits, plus the module itself; `docs`, `.claude`, `scripts`, json: 0; COMPLETE)
Importers and callers that must change: `src/lib/Others/IrisProposalCard.svelte`, `src/lib/Others/IrisScriptChanges.svelte`, `src/lib/Others/IrisCodeChange.svelte` (not named in the brief: imports `markFullOpened`, `scriptChangeOpened`), `src/ts/iris/irisScriptApply.ts`; tests `src/ts/iris/tests/irisScriptReview.test.ts`, `irisScriptApply.svelte.test.ts`, `irisScriptSession.svelte.test.ts` (dynamic import), `irisScriptProposeLoads.test.ts` (`vi.mock` path and test title), `src/ts/process/mcp/tests/irisGate.test.ts` (`vi.mock` path), `src/lib/Others/IrisScriptChanges.svelte.test.ts`.
Trap: the two `vi.mock('.../irisScriptReview.svelte', ...)` load guards count module loads; left on the old path they would pass vacuously after the rename. Acceptance check: `git grep -n "irisScriptReview\|createScriptReview\|takeScriptConfirmation\|scriptReview\|scriptChangeOpened" -- src` returns nothing.

### Change list per file
1. `src/ts/iris/irisScriptReview.svelte.ts` -> `src/ts/iris/irisReview.svelte.ts` (rename; `git mv` if the writer's role permits index writes, else write the new file and delete the old one; the commit shows a rename either way). Keyed type becomes `IrisProposal | IrisScriptProposal` (`import type` only). Exports: `needsReview`, `createReview`, `markFullOpened`, `setTicked`, `reviewUnlocked`, `reviewReady`, `reviewTicked`, `changeOpened`, `takeReviewConfirmation`. Header comment restated for "a card that needs review".
   - `needsReview(p: IrisAnyProposal)`: `isScriptProposal(p)`, or not `isListProposal(p)` and some change has `path === 'backgroundHTML'`. Both guards are the existing leaves `irisScriptKind.ts`, `irisListKind.ts`.
   - `createReview(p)`: no-op unless `needsReview(p)`; otherwise today's body.
   - `unlocked`: scripts unchanged. Field proposal: every change with `path === 'backgroundHTML'` has `escapeForApproval(change.after, { singleLine: false }).length <= IRIS_CARD_COLLAPSE_OVER` or `opened['backgroundHTML'] === true`. Other paths add nothing. Removal (`after === ''`) unlocks at once.
   - `markFullOpened(p, id)`: marks when a change of `p` has `id` (script) or `path` equal to `id` (field).
   - `takeReviewConfirmation`: today's body (delete, then ticked and unlocked).
2. New leaf `src/ts/iris/irisCardClip.ts`: `export const IRIS_CARD_COLLAPSE_OVER = 400` with a comment stating the invariant (the card clips and the review measures the same escaped text against this one value). Zero imports, so it is node-safe under I7. The escape call stays in the review module, which imports `escapeForApproval` from `writeApproval.ts` (node-safe, see premises).
3. `src/ts/iris/irisApply.ts`: static import of `needsReview`, `takeReviewConfirmation` (no new load edge: `irisScriptApply.ts` already imports the review module statically). In the field branch, after the list and script dispatch and before `prepareFieldChanges`: `needsReview(p) && !takeReviewConfirmation(p)` returns `{ kind: 'failed' }`. No parameter is added to `applyIrisProposal`, `IrisApplyDeps` or any caller (no `ack`).
4. `src/ts/iris/irisScriptApply.ts`: import path and `takeReviewConfirmation` rename only.
5. `src/lib/Others/IrisProposalCard.svelte`:
   - import `IRIS_CARD_COLLAPSE_OVER` in place of the local constant (both `body` and the toggle condition);
   - `untrack` block: `if (needsReview(card.proposal)) createReview(card.proposal)`;
   - proposed-side toggle: when the click opens it and `sideIndex === 1 && change.path === "backgroundHTML"`, call `markFullOpened(proposal, "backgroundHTML")`; the mark stays after collapse; the before side never marks;
   - add `data-side={sideIndex === 0 ? "before" : "after"}` to the toggle so tests address the proposed side;
   - in the field branch, after the changes, when `card.state === "pending" && needsReview(proposal)`: the tick with the `IrisScriptChanges.svelte` pattern (`data-part="iris-background-confirm"`, checkbox `disabled={!unlocked}`, `aria-describedby` to the hint while locked, `onchange` writes back `reviewTicked`), and the hint `data-part="iris-background-hint"` while locked;
   - Apply: `disabled={running || applyingAny || (needsReview(proposal) && !reviewReady(proposal))}`;
   - display unchanged: text interpolation of `escapeForApproval` output; no `{@html}`, `ParseMarkdown` or preview (I10). The link line is unchanged.
6. `src/lib/Others/IrisScriptChanges.svelte`, `src/lib/Others/IrisCodeChange.svelte`: import path and renamed readers only.
7. `src/lang/en.ts`: 2 keys under `iris` (below).
Tick never persisted: the record stays a module `WeakMap` of `$state` objects; no store, DB, conversation or turn write is added (Gate 2 checks the diff for any storage import in the review module).

### Locale (I8, MC-058)
New keys in `language.iris`, next to `codeConfirm`:
- `backgroundConfirm`: "I have read this background embedding and want to use it."
- `backgroundConfirmLocked`: "Open the full text to confirm."
`codeConfirmLocked` ("Open the full code to confirm.") is not reused: it pairs with the script card's "Show full code" button and says "code", while this card's control is "Show more" and the field label is "Background Embedding" (`en.ts` `backgroundHTML`); one term per screen (ui-copy checklist 5). The tick copy states the user's choice and makes no execution claim. The translator writes `backgroundConfirm` and `backgroundConfirmLocked` in all 7 locales in the same PR; `localeParity.test.ts` passes.

## Expected files
App: `src/ts/iris/irisReview.svelte.ts` (renamed), `src/ts/iris/irisCardClip.ts` (new), `src/ts/iris/irisApply.ts`, `src/ts/iris/irisScriptApply.ts`, `src/lib/Others/IrisProposalCard.svelte`, `src/lib/Others/IrisScriptChanges.svelte`, `src/lib/Others/IrisCodeChange.svelte`, `src/lang/en.ts`.
Tests: `src/ts/iris/tests/irisReview.test.ts` (renamed from `irisScriptReview.test.ts`), `src/ts/iris/tests/irisApply.svelte.test.ts`, `src/ts/iris/tests/irisScriptApply.svelte.test.ts`, `src/ts/iris/tests/irisScriptSession.svelte.test.ts`, `src/ts/iris/tests/irisScriptProposeLoads.test.ts`, `src/ts/process/mcp/tests/irisGate.test.ts`, `src/lib/Others/IrisScriptChanges.svelte.test.ts`, `src/lib/Others/IrisProposalCard.svelte.test.ts`.
Locales: `src/lang/{cn,de,es,ja,ko,vi,zh-Hant}.ts`.
Existing test that must change for the new rule: `irisApply.svelte.test.ts` T1q applies a background proposal with no tick; it gains a tick through the review module's own mutators (dynamic import inside the test) and keeps its assertions.

## Invariants and compatibility
- I1: the only write stays `applyIrisProposal` after a tap; the review is read and consumed there; nothing outside the card's controls can assert it.
- I2: no tool, capability row or auto-approve path is added.
- I5 / MC-350: no persisted member; the tick is page memory. Stored `backgroundHTML` values are not read differently.
- I7: `irisCardClip.ts` has no imports; the review module adds only `writeApproval.ts` (DOM-free) and leaf guards. The load guards (`irisScriptProposeLoads.test.ts` T26, `irisGate.test.ts`) keep asserting the review module is not loaded on the propose path, under its new path.
- I8: 2 keys, 8 files.
- I10: proposed text is shown only as escaped interpolated text; T13 guards it.
- MC-175/MC-223: no format or export change.

## Acceptance scenarios
A1 a background proposal without the tick writes nothing (T1). A2 with the tick it applies through Studio History once (T2). A3 a tick does not carry to an equal-content new object (T5). A4 scripts still need their tick (T6). A5 the review rule: long text locked until opened, short and removal tick at once, length measured on escaped text, non-background fields need no review (T12). A6 the card shows markup as text (T13). A7 the card's flow: tick and Apply disabled for long text until Show more on the proposed side, Apply enabled only after the tick (T14). A8 the rename is complete (grep check above, plus T6).

## Required tests
| id | scenario | class | pre-fix base and expected failure | fixture / file / exact assertion |
|---|---|---|---|---|
| E4-T1 | A1 | R | DESIGNED, NOT DEMONSTRATED. Base ad399c309: `applyIrisProposal` writes the field branch with no check, so `expect(outcome).toEqual({kind:'failed'})` fails with `kind: 'applied'`. The test imports nothing new, so the file loads on base | `irisApply.svelte.test.ts`, harness `build`/`proposalFor`/`run` (real `snapshotProposal` over the live fixture, real owner history service). Cases: (i) `proposalFor({ backgroundEmbedding: '<div>new</div>' })` on `fresh('A')`; (ii) `proposalFor({ description: 'new', backgroundEmbedding: '<div>new</div>' })` with `fresh('A', { backgroundHTML: 'old' })`. Assert `{kind:'failed'}`, `live().backgroundHTML` absent / `'old'`, `live().desc === 'd0'`, `doneIds(service)` equal to before |
| E4-T2 | A2 | C | passes after only (needs the new module); not a reproducer | same file; `const r = await import('../irisReview.svelte')` inside the test; `r.createReview(p)`, `expect(r.setTicked(p, true)).toBe(true)`; outcome `kind === 'applied'`; `live().backgroundHTML === '<div>new</div>'`; `doneIds` grows by 1; a second `run(service, p)` gives `{kind:'failed'}` (record consumed before `prepareFieldChanges`) |
| E4-T5 | A3 | R | mutant-only | same file; `p1`, `p2` from two `proposalFor` calls with the same args; tick `p1`; `run(service, p2)` gives `{kind:'failed'}` and no write; control: `run(service, p1)` then gives `kind === 'applied'` |
| E4-T6 | A4, A8 | C | the same assertions pass on base under the old names and after under the new names (Gate 1 F2) | existing `irisScriptApply.svelte.test.ts` "the confirmation gate" (T1a, T1b, T1d, T1) and the script rows of `irisReview.test.ts` (renamed file); `IrisScriptChanges.svelte.test.ts` T3 rows |
| E4-T12 | A5 | R | mutant-only (importing `irisReview.svelte.ts` on base is a setup failure, which does not qualify) | `irisReview.test.ts` (node env, stores mocked as today), field proposals from `parseProposalArgs` + `snapshotProposal` over a plain character with `backgroundHTML: 'old bg'`. (a) 1,000-char proposed text: `reviewUnlocked` false, `setTicked(p,true)` false, `markFullOpened(p,'backgroundHTML')`, then `setTicked` true, `reviewReady` true, `takeReviewConfirmation(p)` true then false. (b) 100 chars: `setTicked` true at once. (c) 390 chars holding 20 U+200B (escaped length 490, asserted in the test via `escapeForApproval`): `setTicked` false until opened. (d) description-only: `needsReview` false; after `createReview(p)`, `setTicked(p,true)` false. (e) added: escaped length exactly 400 ticks at once, 401 is refused until opened (matches the card's toggle at 401) |
| E4-T13 | A6 | C | compatibility guard: passes before and after, with the toggle selected by `[data-part="iris-proposal-toggle"]` (Gate 1 F1) (field values are already escaped text on ad399c309) | `IrisProposalCard.svelte.test.ts` (jsdom), existing `change`/`cardOf`/`show` helpers; after `'<iframe src="https://h.invalid/"></iframe><script>x()</script><style>@import url(https://h.invalid/x.css);</style>'` + plain padding past 400, click the `data-side="after"` toggle; `root.querySelector('iframe, script, style')` is null; `root.textContent` contains `<iframe` and `@import`. Meaningful (MC-239 spirit): mutant M9 (`{@html}` on the proposed side) must make it fail; the coder records that run |
| E4-T14 | A7 | R | DESIGNED, NOT DEMONSTRATED. Base: no tick, Apply enabled for a background proposal, so the first assert `apply.disabled === true` fails | same file. Long: `change('backgroundHTML', '<div>' + 'x'.repeat(600) + '</div>', 'o'.repeat(500))`: Apply disabled, tick input disabled, hint text `language.iris.backgroundConfirmLocked`; click the before toggle: tick still disabled; click the after toggle: tick enabled, hint gone, Apply disabled; click tick: Apply enabled; collapse the after toggle: tick and Apply stay enabled. Short `'<b>x</b>'`: tick enabled, Apply disabled; tick: Apply enabled. Description-only: no `iris-background-confirm`, Apply enabled |

Targeted run: `pnpm exec vitest run src/ts/iris src/lib/Others/IrisProposalCard.svelte.test.ts src/lib/Others/IrisScriptChanges.svelte.test.ts src/ts/process/mcp/tests/irisGate.test.ts src/lang`, then `pnpm check`.

## Mutants to kill
| id | edit | killed by |
|---|---|---|
| M1 | `irisApply.ts`: delete the `needsReview(p) && !takeReviewConfirmation(p)` refusal | T1 |
| M2 | review module: key records by `${p.chaId}|` + joined change `path`/`id` in a `Map` instead of the object | T5 |
| M3 | `takeReviewConfirmation`: remove `records.delete(p)` | `irisScriptApply.svelte.test.ts` T1b; T12 (a) second take; T2 second run |
| M4 | `unlocked`: field branch returns true (ignores `backgroundHTML`) | T12 (a), T14 |
| M5 | `unlocked`: `change.after.length` instead of the escaped length | T12 (c) |
| M6 | `needsReview`: true for every non-list proposal | T12 (d); T14 description-only; existing card test "a pending card offers Apply and Discard" |
| M7 | card: the proposed-side toggle does not call `markFullOpened` | T14 |
| M8 | card: Apply disabled keeps `isScriptProposal(proposal) &&` | T14 |
| M9 | card: proposed side rendered as `{@html body(escaped, side.id)}` | T13 |
| M10 (added) | card: every toggle marks (drop the `sideIndex === 1` condition) | T14 before-side step |
| M11 (added) | review: `>=` instead of `>` against the clip, or a literal 401 instead of `IRIS_CARD_COLLAPSE_OVER` | T12 (e) |
Mutants run in a scratch copy, never in the worktree; restore and re-run the targeted set afterwards.

## Risks and trade-offs
- Consumed record on a refused apply (stale, wrong state): the user cannot retry that card; same as scripts today, and a fresh proposal is the remedy. Accepted, design-consistent.
- `reviewReady` re-escapes the proposed text on each evaluation; bounded by `IRIS_MAX_CHARS`; acceptable without memoization.
- Rename churn in load-guard mocks (see trap above); covered by the grep acceptance check.
- Hand-built proposals in the card tests: the review reads only `path` and `after`, which the helpers set as `snapshotProposal` does; T12 uses the real producer.

## Same-area follow-ups (gh, 2026-12-22)
Commands: `gh issue list --repo yor42/RisuTanium --state open --search` with "review" (16 results), "IrisProposalCard" (0), "script review" (1), "background" (9), "Iris card" (3), plus "Iris in:title" (16). COMPLETE for these queries.
- #2651 background markup disclosure list: do not fold. It is the irisv2-P11 deferral, depends on #2639 and needs its own sizing and Tier 2 gates.
- #2645 E6 (module background embedding joins `needsReview`): do not fold; separate stage.
- Every other hit (folders, sync, scheduled runs, Hybrid voice, other Iris stages) touches none of the E4 files. Nothing in H-P3's area is touched.
Result: no fold.

## Write ownership
Coder (one application writer): the 8 app files and 8 test files under Expected files, including the two renames. Translator: `src/lang/cn.ts`, `de.ts`, `es.ts`, `ja.ts`, `ko.ts`, `vi.ts`, `zh-Hant.ts`, keys `iris.backgroundConfirm` and `iris.backgroundConfirmLocked` only.

## Premises
REOPENED: every row of the premise table above. INHERITED FROM DESIGN (Gate 1 accepted): the rulings' reading (MC-13893, MC-14193, MC-15060), the E6 extension of `needsReview`, the follow-up pitfalls of #2651.

## Open items
- Open product questions: none. The tick copy is a copy choice within MC-13893's delegation ("how the confirm is worded is left to the designer and Gate 1"); Gate 1 may amend it.
- Placement: written to `Agents/stages/2374/PLAN-E4.md` by the Orchestrator (the designer role writes scratch only), with the Gate 1 fixes applied.
- Demonstrations owed by the coder: T1 and T14 failing on unchanged ad399c309 source with the stated assertion; M1..M11 each failing its named row; T13 failing under M9.
- Proposed decisions: none.
