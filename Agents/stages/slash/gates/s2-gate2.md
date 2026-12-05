# Slash S2 (#1399) Gate 2 record, 2026-12-05

Reviewer: fresh native Sonnet adversarial-reviewer (dispatch slash-s2-gate2-1), working tree on 3323c218f. F1 was fixed after the verdict (import indented); F2 and F3 are carried as leftovers in STAGE_HANDOFF.md.

[EDITORIAL]

# Gate 2 verdict, slash S2 (#1399), reviewer slash-s2-gate2-1

## Summary
No SUBSTANTIVE defect found. Three EDITORIAL items (all known-limitation / trivial). Premise differences (no Back layer, empty `/trigger` list in groups, trigger rows only with non-empty query, Korean strings) are acceptable: each is consistent with the plan's "hides on blur / Esc" and R-rulings, and none loses data or blocks a send.

## Findings
F1 EDITORIAL (known-limitation). src/lib/ChatShell/ShellComposer.svelte, import line `import SlashSuggest from '../ChatScreens/SlashSuggest.svelte'` is at column 0 while its neighbours are indented 4 spaces. Style only; fix by indenting.

F2 EDITORIAL (known-limitation). SlashSuggest.svelte loads slashSuggest/modules/chatOrigin on the first focused draft containing `/`. A user who types `/he` and presses Enter before the first import settles sees no list, so Enter takes the existing path (sends `/he`, today's behaviour). Only the first slash per page life; harmless, no data loss. The import-failure path resets `loading`, and the next draft change retries (no stuck state).

F3 EDITORIAL (known-limitation). No test pins "slash handler runs before `enter.observeKey`" in ShellComposer: observeKey only sets hardwareSeen for isTrusted events, which jsdom cannot produce, so swapping the order is not detectable. Source order is correct (ShellComposer keydown, `if (slash?.handleKey(event)) return` precedes `enter.observeKey`; DefaultChatScreen's handler checks it first). Consequence of the order: arrow keys the list takes do not mark a hardware keyboard; intended by the plan.

## Verified (execution)
- `pnpm exec vitest run` on the four new test files: 4 files, 59 tests passed (34 s).
- A wider run adding src/ts/themePack: 94 files passed, 2 failed with "Hook timed out in 10000ms" in ShellComposer.slash beforeAll (dynamic imports under 96-file parallel load); the 4-file rerun passes, and the coder's scan-run2 (439 files) passed. Load-timeout, not a defect.
- Read mut-indep.txt: mutants M21-M26 each fail 1-6 tests for the stated reason (full-name Enter, IME guard, dimmed rows, tap reopen, `|||`, loaded-module triggers).

## Verified (reading)
- slashSuggest.ts: segment via splitCommandLine; `insideQuotes` (quote parity matches the splitter's toggle) and `insidePipeRun` (3+ run) null out; group owner returns no triggers; module triggers via injected reader, `getModuleTriggers` reads loaded state only; `typeof name === 'string'` guard; 8-row cap; Enter-not-taken when `fullName`; argument stage only for registered `source`.
- SlashSuggest.svelte: IME guard via isImeComposing, locked and ctrl/alt/meta/Shift+Enter/Shift+Tab not taken; pointerdown+mousedown preventDefault; blur closes; writes only via `onaccept` (composer writeDraft in both composers); caret restored after `tick()`; Esc keyed dismissal; option ids `${listId}-option-${i}` match aria-activedescendant; `min-h-11` (44 px) rows; list `bottom-full` above the composer (ShellComposer CSS lifts it over the persona tab; DefaultChatScreen adds `relative` in the non-sticky case, sticky already positions). description/reason shown only when `typeof === 'string'`.
- Translate field keydown shares `keydown`, but the list's `focused` follows only the main input, so `shown` is null there and no key is taken. Ctrl+M path unaffected (ctrlKey returns false).
- `available` is only evaluated (`reasonOf`); no built-in defines one yet, so no dimmed row occurs in production data (tested via injected entry). Type and en/7 locale keys present (ko diff checked: 명령어 / `${n}개 일치`).
- areaParts.ts: six chat-slash-* names added to SHARED_CHAT_PARTS and CHAT_PART_NAMES (sorted position correct); themePack tests passed in the wide run.

## Limitations
Did not run pnpm check or mutants myself (relied on the supplied svelte-check 0 and mut-indep.txt, read not rerun). No device behaviour assessed (plan devices D1, D2 outstanding).
