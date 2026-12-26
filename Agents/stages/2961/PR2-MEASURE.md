# #2961 PR 2: what the written form costs

Measured 2026-12-26 with `Agents/Tools/save-gen/reroll-memory-size.harness.ts` on the code of 3bfaab76b. The product code changed after that in one place only: a field of the manifest builder became optional. The chats and the old numbers are those of `MEASURE.md` and `measure.json`. Synthetic text only. Desktop Node on a shared PC, memory backend; no phone, browser or real store.

KiB and MiB are 1024-based; MB is 1,000,000 bytes.

## Size

Share of the extra bytes removed. "Extra" is everything above the same chat without memory copies.

| | small | heavy | bursts of 5 | extreme |
|---|---|---|---|---|
| Required | 75 % | 90 % | 90 % | 90 % |
| HypaV3 | 76.7 % | 94.5 % | 95.0 % | 95.1 % |
| HypaV2 | 79.2 % | 94.3 % | 94.5 % | 95.5 % |

Bytes on disk:

| | before | now | without copies |
|---|---|---|---|
| small | 423,040 | 283,133 | 240,633 |
| heavy | 14,394,726 | 2,344,809 | 1,644,490 |
| bursts of 5 | 15,931,174 | 2,373,483 | 1,653,949 |
| extreme | 101,053,536 | 9,349,785 | 4,621,215 |
| HypaV2 small | 616,497 | 338,004 | 265,024 |
| HypaV2 heavy | 25,225,462 | 3,133,260 | 1,796,622 |
| HypaV2 bursts of 5 | 27,781,403 | 3,198,566 | 1,779,134 |
| HypaV2 extreme | 187,148,308 | 13,154,704 | 5,030,570 |

The `.bin` bytes are those recorded before.

## Writes

Bytes of kept-reroll units per action in a chat that has the new form:

| Action | small | heavy | bursts of 5 | extreme |
|---|---|---|---|---|
| Reply added, live summary edited or replaced | 0 | 0 | 0 | 0 |
| Last reply rerolled | 34,927 | 28,847 | 28,252 | 47,848 |
| Older kept answer shown | 191,533 | 1,108,705 | 1,132,249 | 2,927,439 |
| Kept reroll removed from the middle | 29,625 | 78,638 | 57,572 | 41,582 |
| First conversion, once | 73,873 | 1,004,376 | 1,019,316 | 5,815,106 |
| First conversion, HypaV2 | 103,988 | 1,629,535 | 1,714,136 | 9,224,222 |

HypaV2 stores each summary's text twice, so its first conversion is larger (accepted, MC-16685).

## Times

Median and range of five runs in milliseconds. The PC was busy: single figures move by a factor of up to 2.2. Only differences whose ranges do not overlap count.

| | before | now | |
|---|---|---|---|
| Encode after a reply, extreme, timed as in `measure.json` | 1867 [1607-1993] | 749 [557-856] | 0.40 of before (accepted, MC-16686) |
| Same, heavy | 285 [209-421] | 147 [128-212] | ranges touch |
| Encode after a reply, chat not converted yet, extreme | 4163 [2249-5050] | 3873 [2945-4079] | no difference shown |
| Same, heavy | 598 [546-797] | 584 [573-595] | no difference shown |
| Longest slot of the idle check, four heavy chats | 690 [494-848] | 436 [260-511] | ranges touch |
| Put-back check, character of 806,133 bytes stored | 477 [341-758] | 300 [193-414] | ranges touch |

- The first two rows and the rest use different chats in memory, so compare within a row only.
- Ids of the shared summaries: 4.0 ms in the heavy chat, 8.0 ms in the extreme one.
- The item rule costs the writer 4.8 ms (heavy) and 29 ms (extreme, worst run 69 ms) per encode.
- Message chunks hit the chunk memo as before.
- A character that falls below 1 MiB stored is put back in the ordinary fire instead of the quiet run; its check took about 300 ms in one stretch here.

## 0.1.5 and the new form

Run with the source of 0.1.5 (038304591) on a store that 0.1.5 wrote and the new code converted:

| | Result |
|---|---|
| Start, desktop and Node kind | refused: "This data needs a newer RisuTanium", nothing read, every byte unchanged |
| A 0.1.5 page that is already open | its save stops and offers a reload; it writes nothing |
| `.rtb` made from the converted store | refused as made by a newer version; current data unchanged |
| Store and `.rtb` without kept rerolls, written by the new code | open in 0.1.5 |

0.1.3 and 0.1.4 were not run; their token list is the same.

## Not measured

A phone, a browser, a Tauri or Node server run, real write times, heap use, SupaMemory, and the space restore points hold.
