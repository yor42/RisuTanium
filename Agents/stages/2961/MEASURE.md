# #2961: what the memory copies of kept rerolls cost

Measured 2026-12-26 on origin/main 723b4f049. No product change. Synthetic text only.

Script: `Agents/Tools/save-gen/reroll-memory-size.harness.ts` (its header holds the run command; about 50 s). Raw numbers: `measure.json` in this folder. KiB and MiB are 1024-based.

## What is copied

- Every time a reply leaves the shown path (reroll, swipe, branch), `carryBranchState` in `src/ts/process/chatTree.ts` stores a full copy of seven chat fields on the first record that left: the three memory stores (SupaMemory, HypaV2, HypaV3), the SupaMemory resume id, `lastMemory`, the script variables and the chat's memory switch.
- `branchStateOf` is the second place: when one generation returns several candidates, `addRerolls` (`src/ts/process/prereroll.ts`) gives each extra candidate its own copy.
- Nothing is compared first, so an unchanged field is copied too. A kept answer carries one copy; stepping back and forth does not add more.
- In the measured chats 94 to 98 % of the copied bytes are HypaV3 memory.

## The chats

The chats are grown turn by turn with the app's own `detachTail`, so a copy holds the memory as it was at that turn: on average 35 to 49 % of the final size. HypaV3 uses its default of one summary per 6 messages, starting once the chat has outgrown the context (assumed: 40 messages).

| | Small | Heavy | Heavy, bursts | Extreme |
|---|---|---|---|---|
| Messages (half are replies) | 200 | 1000 | 1000 | 2000 |
| Kept rerolls | 20 | 150 | 150, five at a time | 400 |
| Reply, summary (average bytes) | 1200, 700 | 1800, 900 | 1800, 900 | 2500, 1200 |
| Script variables | 10 | 50 | 50 | 200 |
| Resulting memory of the chat | 24 KiB | 188 KiB | 186 KiB | 474 KiB |

Why these sizes:

- In the maintainer's own library on 2026-10-31 the largest HypaV3 memory was 27.0 KiB with at most 5 summaries, and at least 95 % of the 835 chats had practically none (ledger row 4653). "Small" therefore has about as much memory as the largest chat there (24 against 27 KiB, though in 26 summaries against at most 5), and an ordinary chat costs less than the "small" column.
- Heavy and extreme are assumptions about long role-play chats with default settings. No user data supports or excludes them.

## Saved size of one chat

"Without" leaves every copy out. It is a floor, not a design.

| | Small | Heavy | Heavy, bursts | Extreme |
|---|---|---|---|---|
| Save on disk, with | 413 KiB | 13.7 MiB | 15.2 MiB | 96.4 MiB |
| Save on disk, without | 235 KiB | 1.6 MiB | 1.6 MiB | 4.4 MiB |
| `.rtb` export, with | 124 KiB | 5.6 MiB | 6.3 MiB | 39.3 MiB |
| `.rtb` export, without | 94 KiB | 609 KiB | 609 KiB | 1.6 MiB |
| `.bin` export, with and without | 60 KiB | 401 KiB | 404 KiB | 1.0 MiB |

- The save on disk is not compressed: the store writes the blocks as they are. The `.rtb` export compresses them.
- The `.bin` export is the same size with and without, because it leaves kept rerolls out (MC-774). A branch the person continued becomes its own chat there with its memory, as upstream does; that is separate from these copies and was not measured.
- The files hold one character with this one chat and very little else.
- The disk rows count the current save only. The store also keeps up to 20 earlier saves as restore points, normally at most one per 5 minutes, and every block they name stays on disk. Real use is higher by an amount that was not measured.

## What a save writes and costs

| With / without the copies | Small | Heavy | Heavy, bursts | Extreme |
|---|---|---|---|---|
| Written after one new reply | 56 / 56 KiB | 312 / 307 KiB | 204 / 198 KiB | 520 / 502 KiB |
| Written after one more reroll of the last reply | 175 / 83 KiB | 501 / 342 KiB | 391 / 228 KiB | 1001 / 545 KiB |
| Written after showing another kept answer early in the chat | 398 / 196 KiB | 1.3 / 1.3 MiB | 15.1 / 1.3 MiB | 94.9 / 3.7 MiB |
| Time to encode the chat after one new reply | 12 / 6 ms | 196 / 23 ms | 204 / 31 ms | 1547 / 66 ms |

- A new reply does not write the stored copies again. The blocks of kept rerolls stay as they are.
- It does read and encode them again: a changed chat is encoded whole before unchanged blocks are recognised (`narrowedRead` and `splitAlt` in the store2 codec). The times are single runs in Node on a shared PC with the full encoder. They show the order of the difference, not what a phone needs. No phone was measured.
- Showing another kept answer far up in the chat can rewrite every later block of kept rerolls, because the blocks are filled in order and shift. Whether it happens depends on where the block borders fall: it did in the small, burst and extreme chats, not in the heavy one.

## What a fix would have to do

| Extra bytes on disk above the floor | Small | Heavy | Heavy, bursts | Extreme |
|---|---|---|---|---|
| Today | 178 KiB | 12.2 MiB | 13.6 MiB | 92.0 MiB |
| Store each identical field once | 177 KiB | 12.2 MiB | 13.6 MiB | 92.0 MiB |
| Same, with the summary list apart from the pick list | 120 KiB | 8.0 MiB | 2.7 MiB | 54.9 MiB |
| Store each summary once | 13 KiB | 358 KiB | 361 KiB | 3.3 MiB |

- Skipping a whole unchanged field saves almost nothing. The memory field also holds the list of summaries picked for the last request (`metrics` in `src/ts/process/memory/hypav3.ts`). Every generation writes it again, a reroll included, and with default settings part of the pick is random.
- Storing an unchanged summary list once, apart from the pick list, saves a third to 40 % of the extra bytes with single rerolls and about 80 % with bursts of five.
- Storing each summary once saves over 90 %. Its row is a simple size model and leaves out some bookkeeping.
- All three store references in place of data, so each is a change of the saved format.

## Not measured

- HypaV2 and SupaMemory chats. HypaV2 keeps each summary's text twice, so its copies would be larger per summary.
- Memory use of the page while such a chat is open, and any time on a phone.
- The space that restore points add.
- Compressing the blocks on disk, which would also shrink these copies.
