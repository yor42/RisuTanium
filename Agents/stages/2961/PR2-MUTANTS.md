# #2961 PR 2: mutants of the writer

Every planned mutant (N1 to N19 with their variants), one for checklist item 7 and one for the guard in `leafFallback.ts` is killed. N3 survived the first tests; a second W3 test was added for it.

Run in scratch copies; each file was restored after its mutant. Every kill is a failure in the planned scenario, not a syntax or import error.

Files: W = codecAltSharedWriter, R = codecAltSharedWriter.rtb, F = ffMergeOracle, C = codecChatAltShared, U = codecReuse, M = codecChunkMemo, V = verdictShadowShared, L = leafFallback.

| Id | Change | Files | Failing test and message | Result |
|---|---|---|---|---|
| N1 | items the live memory holds filtered out of the pool | W | W5 vectors (deep equal); W9 and W18 also fail | killed |
| N2 | position-only `put` | W | W3, "16 units ... <= 4" | killed |
| N3 | sealing without anchor boundary | W | new W3, "10 of 11 units: expected 10 <= 4" | killed after the new test; survived before (40/40) |
| N4 | probe removed | W, F, C | W8 "dirty"/"clean"; W9 reply writes units; R14; F today-form | killed (25 tests) |
| N5a | no override in ReuseOnlyEncoder | W, F | W8 "dirty"/"clean"; F takes "dirty" | killed |
| N5b | no override in CollectingEncoder | W, F | F takes: `park` instead of `applied` (W alone does not catch it) | killed |
| N6 | surplus previous unit ignored | W | W9 last-record-unit removal | killed |
| N7 | probe records before the outcome | U | reuseAll misses: recorded list not empty | killed |
| N8 | compare, then put again | W | W10, 2 frames instead of 1 (30 instead of 15) | killed |
| N9a | token not written | W, R | R: `['chat-alt']` lacks the token, `ok` instead of `newer`; W audit "pool Ref without the token" | killed |
| N9b | token not set for a carried chat | W | W16, false instead of true | killed |
| N9c | token written for a today-form chat | W | W9 reply, W8, W13: token present | killed |
| N10 | key deleted, not `null` | W | W5 vectors; units do not parse | killed |
| N11 | placeholders written into the input | W | W6, `TypeError: Cannot redefine property: summaries` (the deep freeze is the check) | killed |
| N12 | collision check removed | W | W14 | killed |
| N13a | empty list shared | W | W13 empty list: written unit does not parse; W5 | killed |
| N13b | mixed list shared | W | W13 mixed list, `[2, 2]` instead of `[1]` | killed |
| N13c | short items shared | W | W13 below 64 bytes, `[2, 2]` instead of `[1]` | killed |
| N13d | invalid item shared | W | W13 nested 513: "pool[0] is not a pool item" | killed |
| N14a | pool order depends on previous | W | W12, W25 | killed |
| N14b | form depends on previous | W, C | W12, W25, R12 | killed |
| N15 | type 25 through the chunk memo | M | `[25, 8]` instead of `[8]` | killed |
| N16 | charge from stored bytes alone | V | W22 (19250884 >= 28449176), W23 | killed |
| N17 | numbers not counted | V | W22 second case | killed |
| N18a | new byte count for every character | V | W24 (347889, expected 267586) | killed |
| N18b | wide-key term for every character | V | W24 (363586, expected 267586) | killed |
| N19 | only the first chat asked | V | W22 with the converted chat second | killed |
| Item 7 | no 64 bytes per wide-object key | V | W22 third case (1824545 >= 2291651) | killed |
| E3 | guard in leafFallback.ts removed | L | CodecAssembleError "is missing" | killed |

N9a was rerun after the `chatAltShared === true` change. The other mutants ran before that change, the W19 rewrite, the W14 narrowing and the `JsonObject` signature; none of those alters a mutant's scenario.

After Gate 2 one more was added: every kept unit of today's form gets the record count of the first one. It passed the writer and reader tests, because the units of the W8 case all held two records. The new W8 case, "several units that hold different numbers of records keep the count of each", fails with "dirty" instead of "clean".

Two mutants of the reviewer survive and are left: the check for an already claimed key in `reuseAll` (it matters only when a tree names one unit twice, which the app never writes), and the stored size as the lower limit of the memory charge.
