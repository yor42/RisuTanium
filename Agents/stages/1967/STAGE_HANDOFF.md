# storesave (#1967, #1960, #1959, #1958): stage handoff after PR 1 (2026-12-13)

PR 1 of two (MC-11482). PR 2 (chat-level dirty evidence, encoder carry, lazy digest hydration; closes #1959 and #1958) has not started.

## Completed in PR 1

- Branch `claude/storesave`, base origin/main 2f9b3a19f. Tier 2, critical contract: dirty-tracking dependencies. Closes #1960 and #1967 (MC-11483: #1967 closes on the PC counter reading).
- Discovery: #1967 measurement (`%TEMP%\risu-b715\storesave\measure-1967.md`: the per-character chunk memo cap of 16 MiB charge holds about 8 MiB of chat text, first come and never evicted, so a heavy character's remaining chunks are framed and digested every pass) and the #1958-#1960 sizing packet (`sizing-1958-60.md`: dirty marks carry no chat granularity; digest hydration cannot be deferred before a chat-level carry; stage order S0 counters, S1 effect tree, S3 carry, then lazy hydration).
- Decisions: `Agents/mc/storesave.md` MC-11480 (every chat keeps per-message tracking through a non-allocating walker), MC-11481 (memo caps unchanged; the cost is removed by the PR 2 carry), MC-11482 (two PRs), MC-11483 (close #1967 on the PC reading; Note 9 counter row with PR 2 planning), MC-11484 (contain throws in the chat-tracking effects), MC-11485 (also contain 6b-front and the character-field effects), MC-11486 (a throw from an unrelated effect in the same update is a known limitation; #1988).
- Plan `plan-pr1.md` (r1 to r5). Gate 1 opus-reviewer: r1 [REJECT] (F1-F6, sweep placement), r2 [REJECT] (G1, throw ordering; mechanism reconsidered, no rewrite), r3 [REJECT] (H1, test rows), senior-advisor direction (`advisor-pr1.md`: patch, freeze the mechanism), r4 [EDITORIAL] (E1, E2). Gate 2 opus-reviewer: r1 [REJECT] (S1, test-only: no row pinned the mark of a throwing run), remediated with r5 rows T21i, T21j, T12c; r2 [EDITORIAL] (E3-E5, comment, commit-message and test-title wording, closed editorially). All files are in `%TEMP%\risu-b715\storesave\`.

## What PR 1 changes

- `src/ts/storage/dbChangeEffects.svelte.ts`: per-chat effect families keyed by chat object identity, held in a refcounted map owned by the 6b-char run; per-index slot holders acquire and release families, and one settle child per flush sweeps unreferenced families after every holder has run. Containment (read in `try`, rethrow from a microtask, the mark in `finally`, and the front too except in 6b-front) for the chat families, the shape, holders and settle child, 6b-front and the field children. 6b-char's own front and mark stay uncontained by design.
- `src/ts/storage/deepRead.ts` (new): a walker that reads the same reactive sources as `$state.snapshot` (svelte 5.57.3 clone.js against the patched proxy) without copying; used for the chat tree.
- `src/ts/storage/store2/codec/types.ts`, `reuse.ts`, `savePassMeter.ts`: MEASURE-only per-pass counters (chunks, memo hits, misses, refusals, payload characters, hit time, bytes framed). Normal builds encode identically.

## Test and gate results

- New test files: `deepRead.svelte.test.ts`, `chatFamilyInserts.svelte.test.ts`, `chatFamilyThrows.svelte.test.ts`, `store2/chunkMemoCounters.test.ts`; rows added in `dbChangeEffects.svelte.test.ts` and `store2/savePassSplit.test.ts`.
- Reproducers red on base 2f9b3a19f; every planned mutant and every Gate 2 mutant killed (`impl-pr1.md`, `fix1-pr1-result.md`, `gate2-pr1.md`, `gate2-pr1-r2.md`). Gate 2 r2 targeted run: 369 of 369 passed; svelte-check 0 errors (pre-existing warnings only). `pnpm check` cannot start in this worktree (the shared node_modules has no usable `.bin`), so svelte-check ran directly with the same arguments; PR CI is the full run.
- Measurements, PC, single runs, soft bars (MC-7895): 200 chats x 200 messages, New Chat 202 families and 394 ms on base vs 1 family and 39 ms; delete 377 ms vs 12 ms; push 368 ms vs 4 ms; mount 557 ms vs 474 ms (heap about the same, +175 MB vs +178 MB, no forced GC). #1967 heavy fixture (40 chats x 900 messages, about 21.8 MB): 430 of 707 chunks refused by the memo, about 13.5 MB framed and digested on every idle pass.

## Leftovers and known limitations

- MC-11486 / #1988: a throw from an unrelated effect in the same Svelte update can leave a changed chat's tracking unreliable.
- Walker and counter paths that JSON-shaped chat data cannot reach are checked by reading, not by a test: a `toJSON` result that refers back to its own instance, and `framedBytes` counted while no section is open (MEASURE-only).
- The 40,000 per-message effect objects of a 200-chat character remain (accepted with MC-11480); #1958's restore and digest hydration costs are PR 2 scope.

## Instructions for PR 2

1. Take the Note 9 counter row under a lease (MC-11483) with the PR 1 MEASURE counters on a heavy synthetic character, and read the existing `normalizeMs`/`emitMs` split for the edit pass (sizing "UNCERTAIN" list), before the designer sizes the carry's benefit.
2. Plan the chat-level evidence channel (effect tree and write hook), the encoder carry with an exact `il`, snapshot/merge handling, then lazy per-chat digest hydration as a separate step (sizing S3). Tier 2, senior-advisor challenge before implementation (expensive to reverse), opus-reviewer per gate.
3. Rebase on main after PR 1 merges; PR 1's keyed families already know the chat identity the evidence channel needs.

## PR 2 progress (2026-12-13, planning)

- PR 1 merged as #1991 at e7c36dc2a; branch `claude/storesave` restarted from it. MC-11487: PR 2 carries the edit, idle-tick and switch passes; lazy hydration may become a PR 3.
- PC measurement (MEASURE dist, synthetic Wide Chats A): a chat-level carry bounds a marked edit pass at about 10% of today's cost; the idle full tick and the post-switch pass cost about as much as the edit pass.
- Idle tick: the full idle-net slot (modules due, or the round-robin resident character) encodes whole with no verdict. Narrowing it needs a value verdict first; marks alone cannot replace the net, which exists to catch unmarked writes.
- Switch pass: the snapshot keeps the sticky front character mark but clears its evidence, so the pass after leaving a wide character treats it as a content mark and encodes it whole. Entering is view-only when the character has a basis, whole on the first visit after load or after a put-back taint.
- Note 9 counter row: debug MEASURE APK built at e7c36dc2a; the row is running under a lease. Next: designer plan from these findings, then Gate 1 (opus-reviewer plus senior-advisor challenge).
