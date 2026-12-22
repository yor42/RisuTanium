STATUS: DONE (all named mutants killed or argued equivalent; 6 rows added; final run green)

# E3b mutant run (dispatch e3b-mutants, #2641)

Worktree C:/Projects/RisuAI/.claude/worktrees/e3b, uncommitted diff on 79978f89d. Mutants applied by byte-exact in-place edit and restored from a byte backup (scripts mut.ps1 and mut2.ps1, logs run-<name>.txt, backups bak-*.bin, all under Temp/risu-e3b/mut/). No git writes.

## Summary
- 12 Gate 1 r2 named mutants + design list + T-rows: every one killed except two layered-guard survivors, argued equivalent below. The coder's "propose drops persisted" survivor is now killed (new row). The "drop entry run check" survivor is now killed (new row T13d). The double-tap guard at entry is killed by a new row (T13e).
- Rows added: 6 new tests + 1 strengthened (see Rows added). One finding for the orchestrator (source-side, no amendment demanded): see Observations.

## Mutant table
Result column: KILLED by `file > row` (failing assertion in the named row). Line numbers omitted on purpose; every row listed failed in the mutant run (logs in mut/).

| Mutant | Edit | Result |
|---|---|---|
| M-F1a lookup ignores scopeOf | coder | KILLED irisClient "T18 the lookup refuses a listable character outside the run's scope" (also re-killed inside F1c) |
| M-F1b lookup accepts a cold stub | stub check forced false in `characterIdLookup` | KILLED irisClient.test "T18 a character-id target resolves only when listable, sole, resident and in scope" |
| M-F1c (E3 killing form: lookup ignores scopeOf AND is registered on every loop) | appDataOwner admit scope = `new Set([chaId])`; irisclient registers the lookup before the app-data branch | KILLED irisTarget "T-ID a character-id target names no run subject, so every handler refuses it"; irisClient "T-ID a character-id target on a loop with no app-data registration is refused" and "T18 the lookup refuses a listable character outside the run's scope" |
| M-F2a isLive drops run check | coder | KILLED irisCardApply T13b (re-run: ISLIVE_RUN, same row) |
| M-F2b discarded maps to decided `discarded` | `case 'discarded': return 'discarded'` in `decisionOf` | KILLED irisCardApply "T13b a run that starts while the applier waits ... stays pending" |
| M-F2c isLive drops stored-item check | coder | KILLED irisCardApply T13c |
| M-F7 duplicate n accepted | `|| seen.has(n)` removed in `readIrisCardShapes` | KILLED irisCardsCompat "T16c a member with two items sharing n ... reads newer" and "T16c a member with a repeated n is refused as newer and nothing changes" |
| M-NB1 sink ignores allowed | `input.allowed() !== true` removed | KILLED irisCardSink "T3b a sink called after the run stopped being allowed refuses and stores nothing" |
| M-NB3 load irisCardNote on every send | `holdsIrisCards ?` -> `true ?` | KILLED hybridAppDataRun "T14b a conversation with no suggestion card never loads the note module" |
| M-NB4 propose text skips redactor | redaction skipped for list tools on app-data loops | KILLED irisClient "T23b a list refusal that names a row holding a configured key ..." and "T23 the lorebook read redacts ..." |
| M-F4 persona left default | `persona="iris"` | KILLED IrisTurnCards.svelte.test "a live card for the open character shows the plain-voice title and no Open chip" |
| M-F5 name line on every regex row | (a) `named ? null :` removed (named rows get a name line); (b) name entry added to `regexText` (module and preset rows get it) | both KILLED appDataText "T24 an unnamed character regex row carries the name ..." and "lore, regex, greetings, scripts ... compose their own fields only" |
| T1 honour propose under readOnly | coder | KILLED advertisedForAppData "propose is honoured only with appData and never in a read-only request" |
| T1 propose drops `persisted` | `const propose = appDataInput !== null` | KILLED (NEW row) hybridAppDataRun "T1 an opted-in run whose first send could not be saved reads app data but offers no propose tool and no open tool" |
| T3 drop stillAllowed / interceptorsSuppressed | coder | KILLED irisClient T3 rows |
| T4 irisTargetOf without the latch | `currentTargetOf(loop)` -> `irisTargetOf(ctx)` in callOnAppData | KILLED irisClient "T4 a dropped initial target refuses the proposal with no read in between" |
| T5 snapshot without parse | parse refusal branch disabled in `rebuild` (character tool) | KILLED irisCardLive "T5 stored arguments a tool's own parse refuses read unusable ..." |
| T5b drop path re-check | coder | KILLED irisApply T5b |
| T6 spread stored members | raw stored item spread over the rebuilt proposal | KILLED irisCardLive "T6 an extra member on the stored item never reaches the proposal ..." |
| T7 skip fp | coder | KILLED irisCardLive T7 |
| T7 serve a cache hit without the re-check | early return of the cached proposal before `rebuild` | KILLED irisCardLive "T7 after a reload ...", "a list card whose row changed ...", "a script card reads live ..."; irisCardApply "T7 a live edit makes Apply refuse ..." |
| T8 not-open settles refused | a `failed` decision written when not selected | KILLED irisCardApply "T8 a resident character that is not selected answers not-open and stays pending ..." |
| T9a require residency / not-resident answer dropped in Apply | `read.kind === 'not-resident' && false` | KILLED irisCardApply "T9 a store2 stub answers not-open ..." |
| T9b cache not-resident | a cache entry set for a stub | KILLED irisCardLive "T9 a store2 stub reads not-resident and is not cached ..." |
| T10 confirmation not required | `&& !review.reviewReady(...)` -> `&& false` | KILLED irisCardApply "T10 a script card applies only after the tick on the cached object ..." |
| T11 count this run only | `storedPending +` dropped | KILLED irisCardSink "T11 with a limit of 3 and 3 pending in earlier turns the fourth is refused ..." |
| T12 half budget / cap / reserve zero | coder | KILLED irisCardSink T12 (two rows), irisCardsCompat T12 |
| T13 drop entry `utilityRunLive` | `if (applying.has(key)) {` | was SURVIVED (coder: argued equivalent). Not equivalent: for a gone target the Apply settles `unusable` through `decide` with no `isLive` check, so a live run did not stop that write. KILLED now by NEW row irisCardApply "T13d Apply of a card whose target is gone is refused at entry while a run of the conversation is live: no decision is written" |
| T13 drop entry `applying.has` (double tap) | `if (utilityRunLive(...)) {` | KILLED (NEW row) irisCardApply "T13e a second tap that would finish before the first is ignored at entry ..." (with the mutant tap 2 decides applied). The older T13 row did not kill it: with both taps started back to back the first finishes first. |
| T13 isLive drops `applying.has(key)` | | SURVIVED, equivalent, see argument A |
| T14 keep args on decided | `args`/`fp` added in `decidedItem` | KILLED irisCardsCompat "T14 a decided item keeps parts and outcome and drops args, fp and every extra member"; irisCardApply "T14 the next request carries the decided card as a [Note] line ..." |
| T14 replace reminder note line instead of merging | `? lines : lines` (two variants: replace, reversed order) | was SURVIVED in both files (no row had a reminder card and an iris card in one turn). KILLED now by NEW row hybridAppDataRun "T14 a turn that holds a reminder card and a decided suggestion carries both [Note] lines, the reminder line first" (both variants) |
| T16 drop unknown items | writer keeps only the decided item | KILLED irisCardsCompat (3 rows: "only the named pending item is replaced ...", "it refuses absent, no-turn ...", "pendingCount ...") and irisCardApply (T16, T19, T14, Discard) |
| T17 add a risuaccess write tool to the propose set | (a) `risu-set-character-info` added to `hybridIrisTools`; (b) a tool with `mcpURL: internal:risuai` added in `advertisedFor` propose branch; (c) readOnly early return removed | (a) KILLED pureToolsRun "T17 ... advertisedFor {...appData:true, propose:true...}" x4 (also advertisedForAppData x3, hybridAppDataRun x1); (b) same 4 rows; (c) KILLED subRun "T17 a read-only request is offered the pure tools alone ..." |
| T18 accept a trashed holder | `slot.trashTime ||` removed from `listable` | KILLED irisClient "T18 a character-id target resolves only when listable ..." and irisCardLive "T21 ..." |
| T19 rebuild all items / evict the whole conversation on a decide | `evictIrisCards(conversationId)` in `decide` | KILLED irisCardApply "T19 applying one card on a turn keeps its sibling cards live with their ticks ..." |
| T20 keep `id` in args | (a) `delete args.id` dropped in `rebuild`; (b) `delete copy.id` dropped in the sink | (a) KILLED irisCardLive "T20 a rename through another card keeps this one live ..."; (b) KILLED irisCardSink "T2 a draft holds the tool, the character target, the arguments without id ..." |
| T21 gone shown as changed | `unusable` -> `changed` for a gone holder | KILLED irisCardLive "T21 a trashed, duplicated or private target reads unusable"; irisCardApply "Discard decides discarded ... unusable ..." |
| T22 serve risu-get on an app-data loop | `|| !HYBRID_TOOL_NAMES.includes(toolName)` removed | KILLED irisClient "T22 risu-get tools and the creator-notes read are refused on an app-data run and never reach RisuAccess" |
| T23 unredacted fallback read / private character | (a) redactor replaced by identity; (b) private-character refusal disabled | (a) KILLED irisClient "T23 ..." and "T23b ..."; (b) KILLED irisClient "T23 the lorebook read redacts a configured key, and a private character is refused" |
| T24 / T25 | | T24: see M-F5; T25 (reuse sheet descriptions: `hybridWording` skipped) KILLED advertisedForAppData "T25 every tool name in any string of a Hybrid tool ..." |
| T26 chip opens without a tap | the open call placed in the render path of (a) the not-selected line, (b) the stub line | (a) KILLED IrisTurnCards.svelte.test "a card for a character that is not open shows the open line and a chip that changes nothing until tapped"; (b) was SURVIVED (stub test never asserted that nothing opened before the tap), KILLED now by the strengthened row "a store2 stub shows the not-resident line with the Open chip". Note: my first form `onclick={openCharacter(row.chaId)}` is not a mutant in Svelte 5 (the expression is wrapped lazily in the click handler); dropped. |
| T3b sink drops allowed | coder / M-NB1 | KILLED irisCardSink T3b |

### Survivors and equivalence arguments
A. isLive drops `applying.has(key)`: `applying` receives a key only in `applyHybridCard` just before its `try`, and loses it only in that call's `finally`. The entry guard (`applying.has(key)` -> `ignored`, killed by T13e) means a key has exactly one holder at a time, so while the applier's synchronous `isLive` block runs, the key is always present: the term is always true. There is no await between the entry guard and the holder's own `finally` in which any other code deletes the key. With the entry guard gone the term would matter (a second tap's `finally` removes the key); that combination is the T13e mutant and is killed. The two guards are layered, but only the entry guard is observable.
B. The coder's "drop `applying.has` double-tap guard / isLive applying check" survivor: split above. The entry guard half is NOT redundant (killed by T13e, a window the older row missed: tap 2 finishing before tap 1); the isLive half is equivalent (argument A).
C. The coder's "drop entry run check" survivor: not equivalent, killed by T13d (window: the gone-target `unusable` settle runs before any `isLive`).

## Rows added (test files only, all within allowedWrites)
1. irisCardApply.svelte.test.ts: "T13d Apply of a card whose target is gone is refused at entry while a run of the conversation is live: no decision is written" (reproducer for the entry check; mutant-only evidence, new module).
2. irisCardApply.svelte.test.ts: "T13e a second tap that would finish before the first is ignored at entry: the first tap writes the character once and decides it".
3. hybridAppDataRun.svelte.test.ts: "T1 an opted-in run whose first send could not be saved ..." (cap-declined path: filler conversation + `setConversationWriterParams({ pageEntries: 1, maxPages: 1 })`; send reports `saved: false`, the run still reads app data).
4. hybridAppDataRun.svelte.test.ts: "T14 a turn that holds a reminder card and a decided suggestion carries both [Note] lines, the reminder line first".
5. IrisTurnCards.svelte.test.ts: stub row strengthened (nothing opened before the tap; one open on tap).
6. pureToolsRun.svelte.test.ts: describe "T17 MC-14714 ..." : 32-shape `advertisedFor` table (utility/hybrid x workspace/none x appData x propose x readOnly, pure/checklist/remind/delegate on) asserting no `internal:risuai` URL, no `risu-*` name, advertised set matches; a plugin-model scope row (no tools); a real-send forged `risu-set-character-info` row per mode (refused as unadvertised, fake risuaccess never built, character untouched). Class: compatibility guard (passes before and after), labelled "guard".
7. subRun.svelte.test.ts: A-T1 table gains `internal:risuai` write and read tools (refused on a read-only loop, risuaccess fake never built or called); new "T17 a read-only request is offered the pure tools alone, in every shape, and a forged risu-set call on a loop that never advertised it is refused". Class: guard.

Classes: T13d, T13e, "could not be saved", reminder-merge rows and chip row are reproducers evidenced by the mutants above (the modules are new, no pre-change base to run them on); T17 rows are guards.

## Production-file integrity (sha256 before == after for every mutant run, identical=True in each log)
- src/ts/process/mcp/appdata/appDataOwner.ts 292A4EDE...7365
- src/ts/iris/irisCardApply.ts CACD1939...00D5
- src/ts/process/mcp/irisclient.ts 1940CA83...F144B
- src/ts/process/utility/conversations/irisCards.ts D671740E...A941
- src/ts/iris/irisCardSink.ts 9AC9C573...5764
- src/ts/process/utility/utilityConversation.svelte.ts 956E7960...E4187
- src/lib/Utility/IrisTurnCards.svelte D25683EB...2204
- src/ts/process/mcp/appdata/appDataText.ts 044B3E88...ADFBD3 (full values in mut/run logs: hashBefore/hashAfter lines)
- src/ts/iris/irisCardLive.ts D4A7397B...556A
- src/ts/process/utility/conversations/conversationStore.ts F69477A9...7EDD
- src/ts/process/mcp/appdata/appDataAdmit.ts CA0331D1...EE55F
- src/ts/process/utility/advertisedFor.ts C948B6EB...3A0EE
Mutants that failed to apply (old string not found/not unique) left files untouched (restore only happens after a write); a no-op control mutant on each of irisCardApply.ts and IrisTurnCards.svelte ran the rows green (17/17 and 6/6), proving the new rows pass on the unmodified code. `git status --short -- src` shows the same 39 entries as before the mutant runs (no new or removed paths).

## Final run
Command (worktree, from the worktree root): `node node_modules/vitest/vitest.mjs run` on the 13 allowedWrites files + irisTarget.test.ts + conversationStore.svelte.test.ts + src/ts/themePack.
Result: Test Files 114 passed (114); Tests 6006 passed, 1 skipped (6007). Log: mut/final.txt.
svelte-check (`node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --threshold error`, 8 GB heap): 12306 files, 0 errors, 9 warnings (pre-existing, same as impl report). pnpm itself not used (junction).

## Observations and source-amendment requests (none required)
- O1 (T13 family, informational): in `applyHybridCard`, the `unusable` decisions after `readIrisCard` (read.kind `unusable`) and the entry `gone` settle are written through `decide` with no `isLive` re-check. A run that starts during `readIrisCard`'s awaits therefore does not stop an `unusable` settle (only the entry check stops a run already live). The write is to the stored item, never the character, and the outcome would be the same without the run; plan F2 ("never writes once a run has started") is about the character. Not a defect claim; if the plan wants the item write guarded too, that is a source change for the orchestrator.
- O2: the cap-declined fixture needed `setConversationWriterParams({ pageEntries: 1, maxPages: 1 })` plus one filler conversation; `resetConversationWriter` in the file's `afterEach` restores defaults.
- Not killed by any row and not in scope: `propose` undefined vs false in `advertisedFor` (`!== false` mutant) is killed by advertisedForAppData, not by the pureToolsRun/subRun tables, which pass booleans.
