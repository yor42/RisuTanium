# #707 stage c handoff: warnings, token totals, drag, keys, open state, expand all, per-item names

Date: 2026-12-02. Session: #707 stage c ticket session (lane A staging prompt `t707-c`). Branch `claude/707-c`, base origin/main (rebased before push). PR: `Closes #707` (the last stage; see "Parity" below). Tier 1, native Sonnet; no history-core file touched. No new MC entry (rulings MC-6690 and MC-6691 already exist in `Agents/mc/707-spec.md`).

## Delivered

- `templateCheck.ts`: pure `templateWarnings(list)` returning codes with parameters (non-object entries skipped; an empty list gives 5 codes); `templateCheck(db)` maps the codes to classic's unchanged English strings.
- `StudioPresetTemplate.svelte`:
  - Warnings box (`role="status"`, `aria-live="polite"`, titled `settingsPage.warning`) above the list for any preset, recomputed from the live list; 8 new `studioPresetTemplateWarn*` keys.
  - Fixed and exact totals under the list through Studio's counter route (new `ts/studio/presetTemplateTokens.ts`), debounced with the LT pause, never cached; the chip names the active model (`studioPresetTemplateTokensModel`); an online-only model makes no request and shows `ltTokEstOnline`; an unavailable plugin tokenizer shows `ltTokEstUnavailable`; estimates carry a leading approximation mark.
  - Drag over `createListDrag` with `nearestScroller` (now exported from `windowHost.svelte.ts`), drop line, post-removal `to` through the stage-a `templateMove` and the existing structural helper; the flush runs inside `flushSync` before `drag.start`, with the dragged item read from the live list afterwards; an effect over the list and `editable` aborts.
  - Open state set (all collapsed at start, a new item opens, re-mapped on move and removal), Expand all / Collapse all header button and Ctrl+Alt+O (gated by `keyEventBlocked`), Alt+ArrowUp/Down on a card header, focus rules and a hidden status line for move, add and remove announcements.
- `StudioPromptItemCard.svelte`: `li` root, grip handle (touch-none, `data-panel-gesture="off"`, `aria-hidden`), one open button (`aria-expanded`, `aria-controls`), per-item names for the move and remove buttons (6 new keys); collapsed bodies are not mounted.
- `StudioPresetAdvancedForm.svelte`: the note and the classic button now show only for a stored list the kind cannot read.
- Locales: 15 new `en.ts` keys and all 7 non-English locales (translator); `localeParity` passes.
- Spec `PRESET_TEMPLATE_SPEC.md`: the stage-a corrections 1 to 9 and the stage-c facts applied in the same PR; parity rows delivered by stage c marked.

## Gate 2

Fresh native Sonnet `adversarial-reviewer`, report `%TEMP%\risu-b715\707c\gate2-707-c.md`. Round 1 **[REJECT]**: three test gaps (model/tokenizer settings recount, in-flight stale result and unmount cancel, open-middle-card removal re-map), each showing a surviving mutant, plus two editorial code points (stale in-flight request not dropped on a list change; empty flex child under a collapsed card). Code behaviour was found sound. Remediation: the three tests added (each kills its mutant, re-run by the reviewer), `totalsRequest` bumped in the totals effect, the collapsed body no longer an empty flex child. Round 2 (fresh reviewer, `gate2b-707-c.md`): **[APPROVE]**, no substantive finding. One mutant survives by design: removing `totalsRequest++` from the teardown is unobservable after destroy (equivalent; kept as defence).

## Tests

- Stage c new files: `templateCheck.codes.test.ts`, `presetTemplateTokens.test.ts`, `StudioPresetTemplate.warnings.svelte.test.ts`, `StudioPresetTemplate.drag.svelte.test.ts`, `StudioPresetTemplate.keys.svelte.test.ts`. Existing tests updated: the template and fields tests (cards start collapsed, so the mount helper presses Expand all), one focus test (a type change replaces a button move), and the AdvancedForm template test (T-c8: button gone for a readable list; the unreadable-list case stays in T-a12).
- Source-scan set (191 files incl. every `readFileSync` test, areaParts, StudioPresetAdvancedForm.provider P-a6/P-aC, localeParity, fieldRegistry, PromptDataItem, PromptSettings, template files): 191 passed, 6191 tests passed, 3 skipped, run after the rebase and before remediation. `svelte-check` (8 GB heap): 0 errors, 5 pre-existing warnings.
- Mutants M-c1, M-c2, M-c3, M-c4, M-c5a/b, M-c8 killed (coder, in place with hash-checked restore, not in a scratch tree). Gate 2's mutants run on a scratch copy: flush `flushSync`, open-set re-map, `{{slot}}` replaceAll, abort effect killed.
- Part-name guards (areaParts, P-a6/P-aC) green.

## Parity (MC-4030 table, spec section 13)

Rows 9, 10, 12, 27 to 32, 36 and 37 are delivered by this stage; rows 1 to 8, 11, 13 to 26 by stages a and b; rows 33 to 35 are out of scope. Nothing in the table is left over, so the PR uses the closing keyword. The device rows below are verification owed, not missing behaviour.

## Known limits

- The open set is positional: after a change from outside (undo, restore) it can name a position that now holds another card (spec 4.6, design default).
- Totals show the previous list's numbers during the 500 ms debounce window.
- Enter/Space on the open button rely on native button behaviour and are not tested in jsdom.
- Mutants ran in place, not in a scratch tree (hash-checked restores).

## Korean proposals (maintainer's wording wins; provisional strings are in `ko.ts` only for parity)

| Key | Proposal |
|---|---|
| `studioPresetTemplateMoved(n, total)` | `${total}개 중 ${n}번째 위치로 이동함` |
| `studioPresetTemplateMoveUpItem / MoveDownItem / RemoveItem` | `${item} 위로 이동`, `${item} 아래로 이동`, `${item} 삭제` |
| `studioPresetTemplateExpandAll / CollapseAll` | `모두 펼치기`, `모두 접기` |
| `studioPresetTemplateTokensModel(model)` | `${model} 기준으로 계산` |
| `studioPresetTemplateWarn*` | `메인 프롬프트 항목 없음`, `메인 프롬프트 항목이 둘 이상`, `글로벌 노트 항목 없음`, `글로벌 노트 항목이 둘 이상`, `설명 항목 없음`, `로어북 항목 없음`, `'채팅 끝까지'로 끝나는 채팅 항목 없음`, `채팅 범위가 이어지지 않음: [${list}]` |

## Device rows owed (R3 to R6; not run, lane A queues them)

Note 9 through the device-runner, synthetic data only, phone layout, targets 44 px:

- **R3 touch drag.** Drag a card by its grip handle with a real touch: with sideways drift the side panel does not open; started with the soft keyboard up in another card's field, the keyboard closes, the drag continues, one step results and the held text stays on its own card; past the top and bottom of the visible form (autoscroll); release over a collapsed and over an opened card: one step, correct order; a vertical swipe on the card body still scrolls the page. Real touch through CDP; autoscroll feel by the maintainer.
- **R4 buttons and keys.** Move by the buttons and by an external keyboard Alt+Arrow: same list; focus lands as spec 4.9 says; the move announcement reads "Moved to position n of total". TalkBack only if the maintainer asks.
- **R5 warnings and totals.** The warnings box and the two totals follow an edit; the chip names the active model; with an online-only model the chip shows the estimate label and no network request is made. adb screenshots.
- **R6 scale.** A 100-item synthetic template: scroll, Expand all, drag one card, type a sentence in a card's text with an IME composition: no visible stall and no dropped keystroke; thermal and memory notes per the checklist (stage a's PC timing is the lower bound).

## Next stage

None. #707 closes with this PR once lane A merges it on green CI.
