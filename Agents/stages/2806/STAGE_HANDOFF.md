# Stage handoff #2806: stores the browser loses after a pull

PR 3092, branch `claude/syncrevert`. Plan: `PLAN.md` (accepted in Gate 1 round 2: `GATE1-R1.md`, `GATE1-R2.md`). Engine sources read: `ENGINE-FACTS.md`. Review: `GATE2.md`, re-check `GATE2-RECHECK.md`. Windows rows: `WINDOWS-ROWS.md`.

This closes the scope cut MC-15734. No new maintainer decision was needed.

## How it works

- **IndexedDB stores** (Iris conversations, Google Search data, HypaMemory search cache, plugin data, MCP tool calls): `flushForageDb` (`src/ts/drive/rtb/forageFlush.ts`) commits one strict transaction, which makes all earlier writes of that database durable. It has to write something: an empty transaction syncs nothing.
- **Plugin settings in localStorage** can't be flushed. `settleBrowserSide` (`src/ts/drive/sync/sideDurable.ts`) stores a random receipt durably in the small database `risutanium-sync-marks` and then writes it to localStorage as the last write. localStorage reaches the disk in write order, so a missing receipt means that the restore may be lost.
- **Before the base moves:** `flushFailures` (`pullCommit.ts`) settles every browser store the pull replaced. A failure stops the pull with `replace-failed`, cause `flush`, and the next Sync tries again.
- **At the next Sync:** `findReverted` runs once per run. If the receipt is missing and the store isn't at the value of the base's root, the store becomes an ordinary held entry, so the existing `held-store` question comes before anything is uploaded.
- **Same protection** for the write-back of held stores (`heldSides.ts`) and for "Keep this PC's data" over a landed pull (`syncRun.ts`). The second one tries and goes on: it is the way out for a store that can never be settled.
- No change to the folder format, the sync record or `.rtb`/`.bin`. An older build reads the held entry as before.

## For the next stages

- **#2588, Android:** the TypeScript part is the same code there. The platform must give an IndexedDB that honours `durability: 'strict'`, a localStorage that reaches the disk in write order, and the existing file flush and `held_side`. The session of #2588 has this.
- **A new synced browser store:** an IndexedDB store needs only its line in `STORE_KINDS`. A second localStorage store needs a receipt of its own or has to share this one: `RECEIPT_SIDE` names a single store.
- **A backend without `flushForage`** can't finish a pull that replaces a browser store. A new page or platform must provide it.

## Known limits

1. A plugin change that was uploaded without a pull can still fall back in a power cut and be uploaded over the newer one.
2. The database part rests on the engine and the disk. It was read in source and tested with fakes; no power cut was made. After a very large restore a short gap may remain.
3. A store that can never be settled stops the pull. After two more Syncs, each after a restart, "Keep this PC's data" finishes it. Until then a store that waits for its repair is reported as incomplete.
4. Two failures in a row can still upload old plugin settings without a question.
5. One unneeded question is possible after a forced end and a plugin write before the next Sync.
6. A power cut between two stores of one pull gives the existing `mixed` question.

The browser saves localStorage after 5 seconds at the earliest and under load much later, so don't describe this window as "seconds".

## Release note, proposed

None. The sync folder hasn't been in a release yet, so no user has seen the old behaviour.
