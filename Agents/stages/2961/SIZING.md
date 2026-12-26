# #2961 sizing: store each memory summary once per chat

Tier 2, critical contract (saved format). Decision: MC-16680. Numbers: `MEASURE.md`. Written on main 02856529b.

## Trigger and cause

`carryBranchState` (`src/ts/process/chatTree.ts`) and `addRerolls` (`src/ts/process/prereroll.ts`) put a full copy of the memory on every record that leaves the path. The copies are independent on purpose (MC-917): a later change of the live memory must not alter a kept answer. The cost is in the saved form: type 25 units hold every copy in full.

## Premises read from source

- Type 25 units are built by `splitAlt` and `sealChunks` and read by `assembleChat` (`src/ts/storage/store2/codec/chat.ts`), written by `chatUnitsOf` (`codec/split.ts`) and read in `codec/assemble.ts`. `parseChatAlt` and `isAltRecord` (`format/schema.ts`) check only `m`, `p` and `a`; every other key travels unchecked, so a build that does not know a new form of `mem` would pass it to the app as if it were memory.
- An unknown `req` token makes a build read-only before it reads a unit (`format/versions.ts`). Releases 0.1.3 to 0.1.5 know `chat-alt`.
- The reader of parked memory in the app is `carryBranchState`; `drive/exportBranches.ts`, `parser/chatToggleScope.ts`, `memory/supaResume.ts` and `prereroll.ts` also read or write `alt[].mem`.
- HypaV3 `metrics` differ in nearly every copy; the summaries are what repeats. Whole-field sharing saves nothing.
- A changed chat is read, split and encoded whole on every save.

## Smallest coherent correction

Change only the stored form, at the codec boundary; the in-memory chat, `.bin` and all readers of `alt[].mem` stay as they are. Open to the designer: where the shared summaries live, how a record names them, and how the units stay stable when a reply is added, a summary is added or edited, or a record leaves the middle of the list.

## Endpoints to cover

store2 codec and format, scoped and narrowed saves and their equality checks, fast forward and conflict handling (`store2/fastForward`), garbage collection and restore points, `.rtb` export, verify and restore, the sync folder (`src/ts/drive/sync`), the Node server's unit rules, the inlay and asset lists derived from a character, and the size census.

## Not in this ticket

- The shift that rewrites later blocks when an early kept answer is shown (measured, separate cause), unless the chosen form removes it anyway.
- Memory use of the open page: the in-memory copies stay.
