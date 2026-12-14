# Raw runner results, storemeasure device measurement (2026-12-15)

Verbatim result files of the device-runner and device-tester dispatches (scratch `%TEMP%\risu-b715\storemeasure\`), plus the source trace. Observations only; the judgement is in `Agents/Findings-2026-12-15-storesave-device-measure.md`. Per-rep raw JSON stayed in scratch.

---

## trace.md

STATUS: DONE (source trace only; nothing executed, no repo writes)

### storemeasure trace-1: what a tester can do in the real UI, and what the meter shows

Snapshot: worktree C:\Projects\RisuAI\.claude\worktrees\storemeasure, HEAD 1330a9029 (merge of #2086). Reading only. All paths below are under that worktree's `src\`. "file:line" is verified against this snapshot. INFERENCE is labelled; everything else was read in source.

## Summary (read this first)

1. REFUTED premise (C2): no ordinary UI action taints the save marks without also changing saved content. The write hook taints only on `placed`, `listShape`, `listWhole`, `root` and `fallback` marks (characterSaveMarks.ts:264-299). Settings-panel edits, theme, language, persona and rename are `setting` or `owner` marks and never taint (dbWriteHook.ts:295-297, :223; characterSaveMarks.ts:280-285). A tainted pass that writes nothing is not reachable by clicking; the only tainted-and-unchanged windows are the boot install taint (no resident has a basis then, INFERENCE) and a sequence like create-then-permanently-delete inside one 500 ms debounce (not touch-drivable). C2 needs a source overlay or a code-driven write.
2. REFUTED premise (C3): "rename / delete / duplicate / create" are not interchangeable. Trash and delete (`removeChar`, characters.ts:1456-1473) set `requiresFullEncoderReload` (:1460), which makes the next pass `whole` (kind `whole`, every resident encoded whole, saveLoop.ts:2175 context / scopeOf saveEncoder.ts:739-742). That re-proves every basis, so it cannot show "carried residents lose their basis". Rename is a content `owner` mark (no taint). The simplest taint+commit WITHOUT a whole pass is create-new-character (`createNewCharacter`, characters.ts:46-52, push, no reload flag) or duplicate (`duplicateCharacter`, characters.ts:62-88), and character import by push (characterCards.ts:69).
3. C4 premise partly refuted: the grant is not overwritten by "an acknowledge step after the restore" in general; it is lost only when the restore lands between a plan's pass over the character's list slot (seen as a stub, so not in `scoped.kept`) and that plan's `acknowledge`. A restore before the plan reaches the slot, or after the acknowledge, keeps the grant.
4. There is no global that exposes DBState or per-character stub state in a MEASURE build. The page-readable stub/resident evidence is indirect (section A).

## C1 (#2030/#2071): put-back of a resident wide character, then re-entry

### Becoming a candidate (CONFIRMED)
- Keep-set = selected character (+ its group members) + the previous selection (+ its group members): `putBackKeepSet`, process/memory/characterPutBack.ts:136-146; `baseKeepInline`, keepSet.ts:21-31.
- Selection runs `onSelection` (characterPutBack.ts:372-385) -> `collectStore2Candidates` (:317-339): every loaded (restored this session) character outside the keep-set joins `pending`, then `arm()` asks for `fire` after the next save commit (:148-153).
- INFERENCE-free consequence: to stub character A you must select A, then B (A is "previous", kept), then C (A is now a candidate; B is previous). So at least 2 other selections after A. There is no "residency limit" count: no cap on how many characters stay loaded. Stubbing is decided only by keep-set + verdict. Everything is a stub at boot when archiving is on (residency policy `residentSetOf`, residencyPolicy.ts:16-35); a restore installs the full character (coldCharacterRestore.ts:285-299).
- Needs a commit after the selection: the selection effect marks a pass (comment at characterPutBack.ts:335-337; changeChar writes `lastInteraction`, characters.ts:2083, a view mark).

### Small vs large (CONFIRMED)
- Large = `restoredBytesOf(chaId) > 1 MiB` (LARGE_BYTES, characterPutBack.ts:69; byte count from restoredBytes.ts:27-31, inflated unit payload noted at restore, coldCharacterRestore.ts:310). Wide Chats A (200x200) and B (50x1000) are almost certainly large (INFERENCE from message counts, not measured).
- Small: judged in the foreground `fire` at the next commit: verdict then swap in one synchronous task (characterPutBack.ts:259-285). At most 3 fingerprints per fire and one swap per fire (`break`, :284); more candidates wait for the next commit (:301-303, comment :74-80).
- Large: the foreground fire moves it to `deferredLarge` (:249-254) and calls `armQuiet()` (:304-306). The quiet trigger (putBackQuiet.ts) runs the callback when either (a) the document is hidden and the save is committed (`onVisibility`, :47-52; `evaluate`, :71-74), or (b) `IDLE_MS` = 30 000 ms (:15) have passed with no `pointerdown`, `keydown`, `wheel` or `touchstart` (capture listeners on `document`, :20, :53-55), then a `requestIdleCallback` (timeout 2000 ms, :18, :30-36), then `isSaveClean()` is true (:101-104; otherwise it waits for the next commit). Then `fireQuiet` -> `runFireStore2(.., true)` (characterPutBack.ts:192-199), which repeats the checks (busy/choke points :213-217, `isWriting` :244-248) and does the verdict + swap.
- Dirty verdict on the candidate: marks the character, counts it, at most 3 dirty verdicts (`MAX_DIRTY_VERDICTS`, :72, :286-295) before it is left loaded until reselected.
- Practical minimum for a large wide character: >= 30 s with no input events and a clean save after the last selection, page visible. Harness pitfall: `element.click()` does not fire `pointerdown`/`touchstart`, so a synthetic click does not reset the 30 s clock; CDP `Input.dispatch*` does (INFERENCE: standard browser behaviour, not traced in the engine).

### The swap (CONFIRMED) - what #2030 changed
- `withQuietCharacterInstall(() => characters[index] = stub)` then `markCharacterForSave(chaId)` then `markIdentitySeen` (characterPutBack.ts:269-278). The quiet scope drops the list-index placement mark (dbWriteHook.ts:318), so no `placed` taint. The follow-up pass is a normal marked `edit` pass that carries the stub and writes nothing (comment :265-270).

### Re-entry (CONFIRMED path, #2071)
1. Rail click (section C) -> `changeChar` -> `restoreColdCharacter` -> `restoreOnce` (coldCharacterRestore.ts:224-312): quiet install (:285), `residency.installed(loaded)` (:297) which queues digests and calls `encoder.grantRestoreBasis` (residency.ts:383-399; saveEncoder.ts:1570-1587: needs unsplit core, no pending attempt, `basisOf === previous`, entry equal to the acknowledged entry). Grant = `viewBasis.add(u)` (:1582).
2. `changeChar` then writes `lastInteraction = Date.now()` (characters.ts:2083), a view-only `owner` mark (dbWriteHook.ts:225-231 `isViewWrite`), debounced 500 ms (globalApi.svelte.ts:1372).
3. Expected pass after the debounce: kind `edit`, `marksOf` puts the id in `viewOnly` (saveLoop.ts:1567-1573) when hook trusted, no taint, not whole; with a held basis the entry is written from the acknowledged entry without reading the body (scoped.ts:641-655, `viewed.push`, `basis.add`). It is NOT in `encoded`.
4. Failure mode 1 (#2071, fixed by the `markHeld` hold): an idle-net slot for that character falls inside the 500 ms debounce, the verdict is dirty on `lastInteraction` alone, the slot's pass is a `tick` with `net.chaId` = the character -> `scopeOf` adds it to `characters` -> encoded whole (saveEncoder.ts:746-748; saveLoop.ts:1691-1692). Hold: saveLoop.ts:2941-2957 (`markHeld`), pruned at :2823-2827; conditions need `backstopMs > 0`, page visible, not backed off, hook trusted, no taint, evidence `view`, and `wholeOwed` not owing the character.
5. Failure mode 2: no basis (grant refused or later dropped) -> `viewEntryFor` returns null (scoped.ts:519-523 `hasBasis`), the id was in `viewing` so it is named (:658) and encoded whole as an `edit` pass.

### Meter signature (field by field)
Handle: `window.__risuSavePassMeter` (installed lazily at the first pass after the switch is on, savePassMeter.ts:1484-1494, :1461-1463). Switch: localStorage `risu-measure-savepass` = `on` (:544, :1453-1459), read per call; reload recommended (doc :14-15).
- Whole encode of the re-entered character: a `last()/all()` record with `characters >= 1` (`characters` = `scoped.encoded.length`, saveEncoder.ts:1457; record built at savePassMeter.ts:1522), `split.characters[]` containing `{chaId, normalizeMs, emitMs}` (first 50 kept, `charactersCount` and `charactersMs` cover all; types :158-164, :172-212), large `ms` (1.1-1.7 s on PC per the 2071/2030 handoffs), `split.unitEncodeMs`, `puts`, `framedBytes` large. `kind` = `tick` (#2071 failure mode 1) or `edit` (failure mode 2) (savePassKindOf, :1473-1481). A matching `signalAcks()` entry `{kind:'ack', chaIds:[A]}` (saveLoop.ts:1842 passes `plan.encoded`).
- View-only pass: `kind: 'edit'`, `characters: 0`, `split.characters` empty and `charactersCount` 0, small `ms` (8-94 ms on PC in the 2071 handoff), `signalAcks()` `ack` with `chaIds: []`. The meter has no `viewed` field (grep: no match in savePassMeter.ts); a view-only pass is recognised only by the absence of the character in `split.characters`/`characters` plus (INFERENCE) a committed `units()` record that holds only `shard:` units (`unitCounts.shard`, no `character`).
- Which verdict ended a net slot: `verdicts().slotEnds` (`verdictClean`, `verdictDirty`, `verdictSkipped` etc., types savePassMeter.ts:363-366) and `signalSlots()` (fields in :449-481: `reason`, `chaId`, `outcome`, `residents`, `selectedChaId`, `hidden`). The `markHeld` hold shows as a `verdictSkipped` slot (saveLoop.ts:2956) with `noteSignalSkipped(chaId)`; a plain clean-clock skip (:2938) ends with the same reason, so they are not told apart by `reason` alone (INFERENCE: tell them by `chaId` and timing vs the selection).
- Put-back itself: `__risuPutBackMeasure.snapshot()` (section A).

## C2 (#2072): tainted pass that writes nothing

### What taints (CONFIRMED, characterSaveMarks.ts:254-300, dbWriteHook.ts:254-353)
| Mark | Written when | Taints |
|---|---|---|
| `owner` (content or view) | field write under a tagged character record | no |
| `setting` | write under `db.<key>` | no |
| `placed` | untagged character object stored into a list index, or an index store with no usable id (dbWriteHook.ts:307-319) | yes |
| `listShape` | list `length`/move/other index write | yes |
| `listWhole` | `db.characters = ...` | yes (:296) |
| `root` | write directly on the root object (`DBState.db = ...`) | yes (:287-289) |
| `fallback` | tagless character record or a hook error (:207-211, :348-352) | yes |
| front-call throw | `frontUnshiftSelected` throws (dbChangeEffects.svelte.ts:486-491, :573-578) | yes |
| hook install | `installDbWriteHook` (dbWriteHook.ts:379) | yes (first snapshot after boot) |

### Reachable from the UI without a content change? (answer: not by a normal click)
- Opening/closing panels, toggling a setting and toggling back, language/theme/persona edits: `setting` marks, no taint.
- Import and create: taint but they write (new character unit and list).
- The same-array reassignment `DBState.db.characters = chars` in `removeChar` (characters.ts:1459) taints but is paired with a content write (trashTime or splice) and the whole flag.
- INFERENCE: create a character then permanently delete it before the first pass: listShape/placed taint, pass finds nothing to write. Trash alone sets `trashTime` (content). Permanent delete needs the empty-trash confirm dialog (`removeTrashedCharacters`, characters.ts:1497-1549), not doable inside one 500 ms debounce by touch.
- At boot all characters are stubs so no basis exists; the boot taint therefore exercises nothing (INFERENCE).
- Consequence: C2 cannot be exercised on a MEASURE APK from the page without a source overlay (or a code path that issues a hook-visible list write with no net change). Name the observation that would settle it: a one-line overlay that does `DBState.db.characters = DBState.db.characters` (or `characters.splice(i,1,characters[i])`) from a console handle.

### Mechanism (CONFIRMED), for reading the meter if an overlay creates the taint
- Plan with `viewBasisReset` (saveLoop.ts:1688): `resetBasis()` empties the set, remembers `prior` and the new set as token (saveEncoder.ts:1433-1437).
- Unchanged exit (saveLoop.ts:2175-2184) calls `plan.settleUnchanged()` (saveEncoder.ts:1465-1482): gives back `scoped.basis ∩ prior` only if the token set is still live and `scoped.unchanged`. Gives back only characters this pass encoded whole.
- Meter tally: `basisGiveBack()` = `{settles, taken, givenBack}` (savePassMeter.ts:150-156, :1134-1146). `taken` is `prior.size` (every basis held before the reset, saveEncoder.ts:1480), `givenBack` the number re-added. `settles` counts every unchanged tainted pass with a reset; the call is skipped (no tally) if the token no longer matches. Cumulative until `reset()`. Counts the unchanged exit only; committing tainted passes are not counted (stage-2072 handoff, Gate 2 F3).
- Characters that the tainted unchanged pass did NOT encode (carried resident, view-only) lose the basis: they are in `prior` but not in `scoped.basis`, so `givenBack < taken`. Their next view mark is then whole (`characters >= 1`), the one-time cost; after that whole commit the basis is rebuilt (`scoped.basis`, acknowledge saveEncoder.ts:1516).
- Observable: tainted-pass record (`ms` large if it was a named whole encode) -> `basisGiveBack().givenBack` delta -> next visit of a given-back character is `edit` with `characters: 0`; next visit of one not given back is `characters: 1`.

## C3 (#2087): tainted pass that commits

- Simplest real UI taint+commit with no reload flag: create new character (homeEmptyActions.ts:14 calls `createNewCharacter`, characters.ts:46-52). Also duplicate (`duplicateCharacter`, characters.ts:62-88: push + `markCharacterForSave`) and card import by push (characterCards.ts:69, cardUpdate.ts:444). `push` stores an object: `placed` (new valid chaId) then `length` -> `listShape`; both taint.
- Do NOT use trash/delete as the experiment: `removeChar` sets `requiresFullEncoderReload.state = true` (characters.ts:1460) so the pass is `whole`, which re-encodes every resident and rebuilds bases (kind `whole` in the meter). Rename = content edit of one character (encodes that character whole only; no taint).
- Settings-level actions (UI theme, language, persona): `setting` marks; no taint, no basis loss (CONFIRMED by the table above). They commit settings units only (no character encode).
- What a committing tainted pass does to bases (CONFIRMED): plan resets the set (saveEncoder.ts:1433-1437); on commit `acknowledge` builds `nextBasis = scoped.basis ∪ (basisHeld ? scoped.kept ∩ viewBasis : ∅)` (:1513-1525). After the reset `viewBasis` is empty, so every carried resident (in `scoped.kept`, scoped.ts:731-733) loses its basis; only characters the pass encoded whole (the new one) get one.
- How to count whole encodes after it: for each previously visited resident R, visit it (rail click) and read `all()` after the 500 ms debounce: `edit` with `characters: 1` and `split.characters[0].chaId === R` = whole encode (cost 1.1-1.7 s for wide on PC). After that commit R has a basis again. Count of passes with `characters > 0` naming the carried residents. Do not read `basisGiveBack()` for this (it is not touched by commits).
- Pitfall: any idle-net verdict of R in the window before the visit does not use the basis (verdicts compare live vs acknowledged), so a slot cannot give a whole encode unless it is dirty.

## C4 (#2088): restore grant overwritten at acknowledge

- Grant: `grantRestoreBasis` adds `u` to the live `viewBasis` set in place (saveEncoder.ts:1582), called from `residency.installed` in the restore step (residency.ts:395).
- Overwrite: `acknowledge` replaces the set wholesale: `viewBasis = nextBasis` (saveEncoder.ts:1524) where `nextBasis` holds `scoped.basis` and the `scoped.kept` residents that held a basis (:1516-1523). `scoped.kept` contains only characters the plan saw as non-stub and carried (scoped.ts:731-733); a character the plan carried as a stub is not in it.
- So the grant is lost iff: the plan reached the character's slot while it was a stub, the restore (and grant) happened during the rest of plan or during commit, and then the plan acknowledged (grant check passes because `pending === null` and `basisOf === previous`, :1572). The acknowledge also changes `previous`, which is why the grant cannot survive by `basisOf`.
- What reads it afterwards: `hasBasis(u)` = `basisOf === previous && viewBasis.has(u)` (saveEncoder.ts:866-868), used by `viewEntryFor` (scoped.ts:519-523) and the narrow read (scoped.ts:663-665).
- UI sequence (INFERENCE for timing, mechanism CONFIRMED): make a long commit (a content edit in a wide character B, whole encode 1.1-1.7 s + commit) and, while it runs, click a stubbed character A in the rail. For the plan to have already passed A's slot as a stub, A should sit earlier in the list than B. Then the next view mark for A (500 ms after `lastInteraction`) finds no basis.
- Meter signature of the resulting whole encode: `kind: 'edit'`, `characters: 1`, `split.characters[0].chaId === A` right after A's selection although it was just restored; no `tick` (distinguishes it from #2071), `basisGiveBack().settles` unchanged (distinguishes it from C2), no `viewBasisReset` taint in the sequence (no list/root write in the window). Compare with a restore that is NOT concurrent with a commit: the same click gives `characters: 0`.
- The result is a performance cost only (one extra whole encode); nothing is lost (stage-2072 handoff "Out of scope").

## (a) Reading the resident set / stub state from the page (MEASURE build, no overlay)
- No global for DBState or the character list (stores.svelte.ts:126 is a module export; no `window.DBState`).
- `window.__risuPutBackMeasure.snapshot()` (putBackMeasure.ts:244-302, global at :324-326; always on in a MEASURE build unless localStorage `risu-measure-putback` = `off`, measureFlag.ts:23-29). Useful fields: `counters.clean` (swaps = stubbed), `counters.dirty/busy/writing/kept/gone`, `fire.byOutcome`, `candidateWait.byExit.swap`, `candidateWait.stillPending`, `retainedCount` (number of loaded records held; drops on a swap), `restoredBytesOutside`, `dirty.samples[].chaId`. It names the chaId only for dirty verdicts, not for swaps (INFERENCE: track the swapped character by the delta of `retainedCount`/`counters.clean` after you know which one was a candidate).
- `__risuSavePassMeter.signalSlots()` records `residents` (resident count after prune), `selectedChaId`, `chaId` judged; `verdicts().slotTimings[].scanStubs` is the stub count of the page at each slot (savePassMeter.ts:422-424, :464).
- `__risuSavePassMeter.textReads()` (neither `reset()` nor an export clears it, :334): a restore performs a `read_range_text` read, so a delta marks a restore (INFERENCE: not traced to each unit read).
- Per-character stub state is not readable; the rail shows no stub flag that I traced (UNCERTAIN). The observation that would settle it: read the DOM of the rail/grid for an archived marker, or add a source overlay exposing `characters.map(c => !!c.coldstorage)`.

## (b) Console commands
```
localStorage.setItem('risu-measure-savepass','on'); location.reload()   // once, before the run
const m = window.__risuSavePassMeter                                   // exists after the first pass
m.reset()                                                             // clears passes, units, tallies
m.all().map(r => ({seq:r.seq, kind:r.kind, chars:r.characters, ms:Math.round(r.ms), modules:r.modules,
   named:(r.split?.characters ?? []).map(c => c.chaId), hidden:r.hidden}))
m.last()                       // one record incl. split.{charactersCount, charactersMs, unitEncodeMs, puts, framedBytes, carried, read, narrowed}
m.units()                      // committed units per pass (join on seq): look at unitCounts and unit identities
m.signalAcks()                 // {kind:'ack'|'unchanged'|'adopted'|'init', chaIds} = whole-encoded chaIds
m.verdicts().slotEnds          // verdictClean/verdictDirty/verdictSkipped ...
m.signalSlots().slice(-10)     // per slot: reason, chaId, outcome, residents, selectedChaId
m.basisGiveBack()              // {settles, taken, givenBack}
m.liveCheck(); m.textReads()
window.__risuPutBackMeasure.snapshot()   // counters.clean, retainedCount, candidateWait
```
Ring limits: 1000 pass records (`RECORD_LIMIT`, savePassMeter.ts:541), 50 named characters per record (:543). `ms` is the whole planning pass wall time including yields, not a main-thread slice (doc :20-25). Timers sit inside the work, so MEASURE numbers are slightly higher than a switch-off build (doc :56-60). `console.log` of records is stripped in vite builds (doc :15-17), so the global is the only output.

## (c) Selecting a character from the page
- Rail: container listens for `click` (SidebarRail.svelte:823-826, handler :816-821); the entry is `div[data-rail-entry=<key>][aria-label=<character name>]` (:1085-1088). A click calls `changeCharOrAlert('rail.pick', index, {reseter})` (:737) -> `changeChar` (characterPick.ts:38-59; characters.ts:2034-2111). Keyboard activate also works (:801-802). A CDP click or `el.click()` is enough for selection; nothing in the selection path needs a real finger. The rail pointer machine and drag use pointer events (:840+); not needed for a plain pick (UNCERTAIN: not traced whether the rail is collapsed on a phone-width layout; the Home grid `GridCatalog.svelte:312,329` and `HomeStoryShelf`/`CharacterSimpleList` also call `changeChar`).
- Note a resident character's re-selection takes the non-cold branch (characters.ts:2106-2110) and calls `characterFormatUpdate(index, {updateInteraction})`; where `lastInteraction` is written there was not traced (UNCERTAIN; characters.ts:1151 holds `cha.lastInteraction = Date.now()`). For a cold re-entry the write is at :2083 after the restore and group-member restore.
- `changeChar` awaits the restore read; a later call supersedes (`latestChangeChar`, :2045, :2074): do not click a second character before the first selection settles if you want both to count.

## (d) Pitfalls
- View marks are debounced 500 ms (globalApi.svelte.ts:1372); each new mark restarts the wait (INFERENCE: trailing debounce; `createSaveScheduler` not read). Wait >= 600 ms plus pass time before reading `last()`.
- Idle-net slot: one resident per slot, base interval 2000 ms (saveLoop.ts:163), so with R residents a given resident gets a verdict turn about every R x 2 s; a resident judged clean within 30 s (`NET_VERDICT_BACKSTOP_MS`, :172, check :2930-2939) is skipped. On the PC a slot is about 2.1 s (brief). After 60 s of no activity on a visible clean page the net goes quiet and scans at most every 30 s (:181-184, gate :2753-2760): the #2071 race is likelier right after activity and rarer after a quiet wait (the 30 s put-back wait itself puts the net in its quiet cadence only after 60 s idle). A restore ends the back-off (`noteResidentLoaded`, coldCharacterRestore.ts:290; INFERENCE on the effect, not traced).
- 2071's own PC measurement did not hit the race in 17 + 17 re-entries (Agents/stages/2071/STAGE_HANDOFF.md), so the hold is unproven on any device; Note 9's longer selection block makes it likelier (handoff). The signature of a hit is a `tick` with `characters: 1` naming the re-entered character shortly after the selection.
- Put-back 30 s timer needs `document` input silence and a page that is visible (or hidden and saved); a hidden page runs it as soon as the save is clean (putBackQuiet.ts:47-52, :71-74). Idle input via CDP `Input.dispatch*` counts as input.
- Put-back candidate waits for a commit after selection: a quiet page with no commit never fires the foreground path; a swap itself always marks a pass (characterPutBack.ts:271).
- The keep-set includes the previous selection, so a put-back needs two moves away (C1).
- Wide characters make `verdict` expensive: a quiet fire fingerprints one wide character in the foreground task (cost not measured here); `isBusy`/choke-point/`isWriting` defer it (characterPutBack.ts:213-217, :244-248).
- Whole passes (`kind: 'whole'`, from trash/delete or from `requiresFullEncoderReload` elsewhere, globalApi.svelte.ts:1251) and `rewriteAll` rebuild all bases; do not interleave them with C2/C3/C4 measurements.
- Taint is per snapshot window: it is cleared when the pass takes its snapshot (saveLoop.ts:482). A mark in the window before a pass taints that pass even if the write is unrelated.
- Meter global is installed only when a pass runs with the switch on; first `all()` right after reload can be undefined/empty.
- `basisGiveBack()` is MEASURE-only and counts only unchanged tainted passes; committing tainted passes (C3) and the grant overwrite (C4) have no tally. They are only seen as extra whole encodes.

## Open items (UNCERTAIN) and the observation that settles each
1. Is the rail visible/collapsed in the phone layout during the run? Observation: DOM query for `[data-rail-entry]` on the Note 9 viewport.
2. Does a resident re-selection (non-cold branch) write `lastInteraction` and does `characterFormatUpdate` write other fields with equal values (which would be a content mark and a whole encode)? Observation: `all()` after re-selecting a resident that was not stubbed, expecting `characters: 0`.
3. Per-character stub state: no probe; settle with the DOM or a one-line overlay.
4. Trailing vs leading semantics of the 500 ms debounce (`createSaveScheduler`, not read).
5. Whether wide fixtures exceed 1 MiB restored bytes (choice of the 30 s quiet path vs next-commit path). Observation: `candidateWait` samples and the time to swap after the third selection (about 30 s = large, next commit = small).
6. C2/C3/C4 timing windows (concurrent restore during a commit) are mechanism-confirmed but not run.

## Evidence base
Read: characterPutBack.ts, putBackQuiet.ts, restoredBytes.ts, keepSet.ts, putBackMeasure.ts, measureFlag.ts, residencyPolicy.ts, residency.ts (60-179, 340-399), coldCharacterRestore.ts (200-350), characters.ts (40-110, 1425-1550, 2015-2111), saveEncoder.ts (60-160, 736-910, 1405-1634), scoped.ts (612-756), saveLoop.ts (160-191, 425-495, 1540-1720, 2120-2240, 2735-3005), characterSaveMarks.ts (100-360), dbWriteHook.ts (1-130, 190-450), dbChangeEffects.svelte.ts (40-160, 380-640), savePassMeter.ts (1-540 selectively, 540-630, 1380-1547), SidebarRail.svelte (715-850, 1070-1110), characterPick.ts, globalApi.svelte.ts (1340-1430), the five handoff/MC files named in the brief. No tests or commands were run. Not read: createSaveScheduler, GridCatalog, characterFormatUpdate body, `afterNextSaveCommit`/`isSaveClean` bodies, netSignalMeter.ts.
Scratch artifacts: none (this file only).


---

## p1/result.md

STATUS: RAN steps 1-10 (observations only). No STOP, no exit 89/92/93/95/97, no stray input.

### P1 result (storemeasure, Note 9 phone 2, serial 2ac80128013f7ece, lease request sm-phone-1)
RUN = C:\Users\yor42\AppData\Local\Temp\risu-b715\storemeasure\p1\ ; guard log RUN\adb-commands.log ; tools RUN\tools. Lease renewed before every step; token never printed or written. Helper `end` NOT run; lease NOT released.

## Step 0 / start net-status
- `node adbg net-status --serial 2ac80128013f7ece --log RUN\adb-commands.log` -> `wifi_enabled=off associated=no validated=no`, exit 0.
- Model: sign-install result.json device.model = SM-N960N, android 10 (WebView field null there; CDP Browser version `Chrome/156.0.8078.47`).

## Step 1 reset helper
- `node workflow-device-reset.mjs start --request sm-phone-1 --token <redacted> --run RUN` -> `"status": "ok"`, resetDone true, removedHelpers [], stranded []; census-start.txt and reset-start-evidence.md in RUN. Exit 0.

## Step 2 sign + install
- Unsigned APK SHA-256 (Get-FileHash) = 29BD943D5F231CA02DA0A2CB19A614EBB5E4A77209E9CA5AEEAF6FEFFAC1208F (matches pin).
- `pwsh sign-install.ps1 -OutDir RUN\install -Kind release -Apk <unsigned> -Serial 2ac80128013f7ece -AllowedSerials 2ac80128013f7ece -AllowClear` -> `verdict=pass reason=installed, debuggable=False`, exit 0. installOutput: Streamed Install Success (no signer mismatch reported).
- Signed APK sha256 (result.json build.apkSha256) = 089FF5DFBA911A39072337107D21F1353059DF61FAC2F7BF565FF891E9F0FF42. test-key-sha256 = 69c387cd7c3fbc161f5551228da6049d91ef044e347c972e1a84a38b69a29aaf (created=False).
- Battery before install (guard `shell dumpsys battery`): level 100, temperature 289 (28.9 C), USB powered true.
- `shell pm list packages -3` (after install): io.github.yor42.risutanium present plus io.github.yor42.tbprobe, io.github.yor42.tbdriver and Samsung/Google/Mozilla preinstalls (census handled by helper).

## Step 3 device-prep
- `pwsh device-prep.ps1 -OutDir RUN\prep -Serial 2ac80128013f7ece` -> `verdict=pass reason=settings applied and read back`. NOT reverted (last phase does it).

## Step 4 fixture
- wide-n9.bin: 200,036,378 B; SHA-256 A79A16081BC912C05567A3238620B6906CBC9B39C280A08C5B7F698A4440882F. Manifest beside it: wide-n9.bin.manifest.json (8,197,142 B; not hashed).
- `pwsh fixture-push.ps1 -OutDir RUN\fx -Serial 2ac80128013f7ece -AllowedSerials 2ac80128013f7ece -FixturePath <file> -RemoteName wide-n9.bin` -> pass, pushed to /sdcard/Download/wide-n9.bin, device SHA verified, 6.09 s.
- OBSERVATION: the first import attempt from that /sdcard/Download path ended with the app's Error dialog "Couldn't import the backup because the file was unreadable." (s06.png). Per the R1-raw precedent I then ran guard `push <file> /sdcard/Android/data/io.github.yor42.risutanium/files/wide-n9.bin` (exit 0, 200036378 bytes in 6.15 s, 31.0 MB/s) and the second import from that path worked. Path used for the successful import: /sdcard/Android/data/io.github.yor42.risutanium/files/wide-n9.bin.
- Both copies are still on the device (not removed).

## Step 5 launch + CDP
- reverse --list (start) -> empty, exit 0. `shell am start -n io.github.yor42.risutanium/.MainActivity` exit 0. `shell pidof io.github.yor42.risutanium` -> 12380. `forward tcp:6312 localabstract:webview_devtools_remote_12380` exit 0 (prints 6312). /json/list: exactly one page target (title RisuTanium, http://tauri.localhost/). net-status again off/no/no.
- First screen: Welcome wizard "Step 1 of 6", info notice "No saved data was found..." (s01.png), dismissed by finger tap on OK after the screenshot (s02/s03).

## Step 6 import
- Tools: RUN\tools\ev.mjs (Runtime.evaluate), RUN\tools\chooser.mjs (Page.setInterceptFileChooserDialog + DOM.setFileInputFiles), RUN\tools\reload.mjs.
- Flow (finger `shell input tap` only after a fresh screenshot identified each button): Restore a backup (scrolled into view by CDP scrollIntoView, then tapped) -> Confirm "Restore from a backup? All current data will be lost." YES -> chooser opened, files set -> Confirm "Continue with the restore? All current data will be lost." YES.
- Attempt 1 (path /sdcard/Download/wide-n9.bin): chooser.out 22:14:15.1Z chooser opened/files set; result Error "file was unreadable" (s06.png); dismissed with OK tap. Not counted.
- Attempt 2 (path /sdcard/Android/data/.../files/wide-n9.bin): chooser.out2 22:14:59.595Z chooser opened, 22:14:59.615Z files set (= "file chosen"). After the two confirms, the large-backup memory warning appeared (s10.png: "This backup holds 40515 files... needs about 0.7 GB free... about 101 MB saved data... may run out of memory"; 102.9 GB free); answered YES by finger at 22:15:09.9Z (the tap is after file chosen; the second Confirm preceded it).
- Progress: 22:15 "Restoring a backup / Read the backup" (s11.png); 22:17:48Z "Finish copying files 70.9 MiB / 190.8 MiB"; 22:18:43Z 82.5 MiB / 190.8 MiB; 22:20:37Z "Load the backup. Still working. Large files can take a while." ; 22:22:27Z, 22:24:18Z, 22:26:08Z CDP text read empty string (page between contexts/reloaded; not screenshotted at those instants); 22:26:~15Z Home read via CDP (text starts "RisuTanium ... Characters (505) ...") and screenshot s12.png shows Home with the info dialog about archiving at startup.
- Time file chosen (22:14:59.6Z) to Home first confirmed (22:26:~15Z) = about 11 min 15 s. The exact first-Home instant is not known: the last observation before was "Load the backup" at 22:20:37Z and my 110 s polls from 22:22:27Z read an empty body. Home therefore appeared between 22:20:37Z and 22:26:15Z (6-11 min after file chosen at the widest; precise time unknown).
- OBSERVATION: after Home, "Characters (505)" shown. The startup notice "To keep memory use low, this app now stores each character's full data separately at startup..." was dismissed with an OK finger tap at 22:26:22Z (s13.png shows Home with no dialog). Nothing else changed in settings.

## Step 7 library
- CDP DOM text query `names.js`: Wide Chats A true, Wide Chats B true, Heavy Bench true; chars text `Characters (505)`; no OK buttons open.

## Step 8 meter
- Runtime.evaluate `localStorage.setItem('risu-measure-savepass','on')` -> read back "on". `reload.mjs` (Page.reload; no beforeunload dialog event printed) at 22:26:38Z. 25 s later: performance.now()=35747 ms (page reloaded about 35 s earlier), localStorage still "on", library shown again (3 names true, Characters (505)).
- After >20 s: `typeof window.__risuSavePassMeter` = "object"; `typeof window.__risuPutBackMeasure` = "object" (both present; no save pass had been triggered by me).

## Step 9 layout probe
- `document.querySelectorAll('[data-rail-entry]').length` = 23. aria-labels of the 23: Synthetic 0 ... Synthetic 22.
- `[data-rail-entry][aria-label="Wide Chats A"]`, `"Wide Chats B"`, `"Heavy Bench"` -> 0 matches each (null rect). The 3 ordinary characters I probed (rail entries Synthetic 0, Synthetic 1, Synthetic 2): 1 match each, bounding rect x=0,y=0,w=0,h=0, display block, visibility visible, inViewport false. The rail entries' parent (DIV class "group relative flex items-center px-2") also has a zero rect (display flex). So on the Home page the rail exists in the DOM but is not laid out.
- Where Wide Chats A/B and Heavy Bench are listed on Home (not by rail): in the character list (scrollable container DIV role=listbox-like `overflow-y-auto ... [data-charlist-total]`, items DIV `[role][aria-setsize][aria-posinset][data-charlist-key]` containing BUTTON `[data-part]` rows) and in the "Continue your story" card list: `LI > BUTTON.risu-focus-ring[data-part][data-cha-id][data-archived][aria-labelledby]` with name in `SPAN[data-part][id]`. Rects (CSS px, viewport 411x773, DPR 2.625): Wide Chats B continue card BUTTON [16,703,374,78], Heavy Bench [16,874,374,78], Wide Chats A [16,788,374,78]; in the list, charlist rows at y 1454 (Wide Chats B), 1518 (Wide Chats A), 1591 (Heavy Bench), x=16, h=73 (offscreen, below the viewport at that scroll). Screenshots: s13.png, s14.png (Home top: "Continue your story" cards Bare Img, Asset Bench, Wide Chats B visible). Nothing was clicked that selects a character.

## Step 10 end state
- `net-status` -> `wifi_enabled=off associated=no validated=no`.
- `reverse --list` -> empty (no reverses; none created). `forward --list` -> `2ac80128013f7ece tcp:6312 localabstract:webview_devtools_remote_12380` (own forward, LEFT IN PLACE for the next phase).
- App left running, pid 12380, one page target on 6312. Battery (guard dumpsys battery): level 100, temperature 317 (31.7 C).
- Left on device: /sdcard/Download/wide-n9.bin, /sdcard/Android/data/io.github.yor42.risutanium/files/wide-n9.bin, device-prep settings (not reverted), localStorage risu-measure-savepass=on, app data = imported wide-n9 profile. wm density not touched (never changed).

## Deviations / disclosures
- One call, `exec-out screencap -p --out x` placed after the `--` (wrong form; the guard README says `--out` after `--` is refused), was sent by mistake together with a redirected-away output; it was not part of the plan. No file `x` exists in RUN or in the shell's cwd; no state change observed. Disclosed for completeness.
- Finger taps (`shell input tap`) used as the brief directs; the BRIEF-TEMPLATE section 2 does not list that form, the brief did. All succeeded exit 0.
- CDP text read at 22:22:27Z-22:26:08Z returned an empty string; reason not determined.

## Rows not run
None skipped. Step 10 forward kept deliberately.


---

## p2a/result.md

STATUS: DONE for the reps that ran (C0 n=5, C1 n=5, all with a swap detected); observations only, no acceptance judgment. No STOP, no exit 89/92/93/95/97, no stray input.

### P2a result (storemeasure, Note 9 phone 2, serial 2ac80128013f7ece, lease request sm-phone-1)
RUN = C:\Users\yor42\AppData\Local\Temp\risu-b715\storemeasure\p2a\ ; guard log RUN\adb-commands.log ; raw per-rep JSON RUN\raw\ ; tools RUN\tools (nav.mjs, run.mjs, drive.ps1, tab.mjs) ; per-rep detail RUN\tab.md ; screenshots RUN\shots. Token never printed or written. Lease renewed before every rep and step (and between reps); not released; reset helper `end` NOT run. CDP used only as Runtime.evaluate (no Input.dispatch*); the only adb calls were net-status, screencap, `shell dumpsys battery` (temperature field only kept) and `reverse --list`.

## Commands (guard form: node adbg.mjs --serial 2ac80128013f7ece --log RUN\adb-commands.log --own-ports 6311,6312 --own-package io.github.yor42.risutanium -- <args>)
- Start: `net-status` -> `wifi_enabled=off associated=no validated=no`, exit 0.
- Screencaps: the guard requires `--out <png>` BEFORE `--` (`... --out <png> -- exec-out screencap -p`); the form in the template (after `--`) exited 2 once, "--out is an adbg option and goes before --", nothing sent. Retried once in the accepted form: exit 0. Screens: shots\n0-home.png (Home), n1-selA.png (chat of Wide Chats A), n2-sidebar.png (sidebar open), n3-menu.png (rail Menu popover: settings/home/playground/character), n4-home-again.png, n5-end.png.
- Battery (`shell dumpsys battery`, temperature only, deci-C): 312, 314, 316, 318, 320, 323, 325, 327, 329, 330 before the ten reps (31.2 to 33.0 C); the 40 C pause was never needed.
- End: `net-status` -> `wifi_enabled=off associated=no validated=no` exit 0; `reverse --list` -> empty, exit 0 (no reverses created or present). Forward tcp:6312 left in place; app left running on Home (n5-end.png: Home with "Wide Chats A / just now" first).

## S. Discovery (selectors recorded in RUN\tools\nav.mjs)
- Select: Home "Continue your story" cards are `button[data-cha-id]` (data-part=home-story; name in `span[data-part][id]`); the six cards on Home were Bare Img, Asset Bench, Wide Chats B, Wide Chats A, Heavy Bench, Synthetic 499; the three targets are always among them (a selected character moves to the first card). `btn.click()` selects (page-side t0 = performance.now() at the click).
- Settled: no `button[data-cha-id]` in the DOM AND a `textarea` present (composer). First check: click at t0 196465, chat visible by ~200444 (about 4 s; probes were 3 s apart because the main thread was busy).
- Home from a chat: click `button[aria-label="Sidebar"]` (header, opens the sidebar and lays out the rail), click the rail's top `button[aria-label="Menu"]` (leftmost, x<100; the chat header also has an aria-label Menu button), then `button[aria-label="Home"]` in the popover. A first goHome that picked the header Menu failed (reported false); goHome in nav.mjs now takes the leftmost Menu. About 0.35-2 s.
- Rail: while Home is shown `[data-rail-entry]` has 22 entries with zero rect; `el.click()` on `[data-rail-entry][aria-label="Synthetic 3"]` still selected that character (chat settled 482 ms after the click). With the sidebar open 23 entries are laid out (22 Synthetic + the selected Wide Chats A); Wide Chats B and Heavy Bench are not rail entries, so Home cards were used for the runs. The discovery selected Wide Chats A once and Synthetic 3 once (before the meter-recorded reps).

## Reps (page times are the meter's own `at` = performance.now(); "+Ns" is relative to the re-entry click)
Per rep, C0 = A, wait 8 s, B, wait 8 s, re-select A, observe 12 s; C1 = A, 8 s, B, 8 s, Heavy Bench, no click/tap/CDP input events, poll `__risuPutBackMeasure.snapshot().counters.clean` every 5 s up to 90 s, then +5 s, re-entry A, observe 20 s. Between steps the page went Home by clicks (el.click, which fires no pointerdown/touchstart). Between reps 20 s on Home. Reps ran in order C0-1..3, C1-1..3, C1-4..5, C0-4..5 on one continuous app session (library state and resident set carried between reps; no `reset()`).

| case | rep | temp C | click-to-settle ms (re-entry) | swap after Heavy click | whole encodes (chars>0) since re-entry click | passes since re-entry click: kind / characters / ms / time after click / named / normalize+emit ms | raw |
|---|---|---|---|---|---|---|---|
| C0 | 1 | 31.2 | 1574 | - | 1 | tick / 1 / 2265 / +1.6s / A / 1505+709; edit / 0 / 120 / +4.5s; tick / 0 / 729 / +7.3s | raw\C0-1.json |
| C0 | 2 | 31.4 | 1397 | - | 0 | edit / 0 / 139 / +2.4s; tick / 0 / 697 / +5.7s | raw\C0-2.json |
| C0 | 3 | 31.6 | 1356 | - | 1 | tick / 1 / 1763 / +1.4s / A / 1056+666; edit / 0 / 119 / +3.8s; tick / 0 / 698 / +4.4s | raw\C0-3.json |
| C0 | 4 | 32.9 | 8453 | - | 2 | edit / 0 / 85 / +0.4s; edit / 1 / 4277 / +1.0s / B / 2262+1334; edit / 1 / 3343 / +9.7s / B / 1811+854 | raw\C0-4.json |
| C0 | 5 | 33.0 | 1386 | - | 0 | edit / 0 / 121 / +2.3s | raw\C0-5.json |
| C1 | 1 | 31.8 | 4780 | 12.2s | 1 | edit / 0 / 94 / +0.7s; edit / 1 / 637 / +5.7s / Heavy / 346+193; edit / 0 / 134 / +11.7s; tick / 0 / 720 / +18.3s | raw\C1-1.json |
| C1 | 2 | 32.0 | 4143 | 11.4s | 1 | edit / 0 / 93 / +0.2s; edit / 1 / 631 / +4.8s / Heavy / 342+203; edit / 0 / 111 / +10.8s; tick / 0 / 802 / +15.2s | raw\C1-2.json |
| C1 | 3 | 32.3 | 3960 | 11.3s | 1 | edit / 0 / 74 / +0.4s; edit / 1 / 619 / +4.6s / Heavy / 319+204; edit / 0 / 120 / +10.6s; tick / 0 / 740 / +15.1s | raw\C1-3.json |
| C1 | 4 | 32.5 | 5058 | 9.3s | 2 | edit / 0 / 107 / +0.2s; edit / 1 / 1092 / +0.9s / Heavy / 230+224; edit / 1 / 1226 / +6.2s / Heavy / 257+214; tick / 0 / 727 / +10.8s | raw\C1-4.json |
| C1 | 5 | 32.7 | 3355 | 9.2s | 1 | edit / 0 / 49 / +0.2s; edit / 1 / 1071 / +4.4s / Heavy / 218+211; tick / 0 / 733 / +11.0s | raw\C1-5.json |

"Swap" = `counters.clean` greater than its value read just before the Heavy Bench click, first seen at the 5 s poll (so the time has about 5 s resolution; it is the page time of the poll that saw it minus the Heavy click). `counters.clean` is cumulative over everything the app put back, and `snapshot()` does not name which character was swapped.

## Observations per case
- In every C1 rep the passes since the re-entry click contain NO pass naming Wide Chats A (e0bdd73f); the one-or-two characters>0 passes name Heavy Bench (1ec14953) only, 4.4-6.2 s after the click (and in C1-4 also one at +0.9 s), kind `edit`, not `tick`.
- In C0 reps 1 and 3 the re-selection of A was followed by a `tick` pass with characters 1 naming A (1.4-1.6 s after the click, 1.8-2.3 s). In C0-2 and C0-5 no pass named A. In C0-4 two `edit` passes named B (4.3 s and 3.3 s), A not named; this rep's click-to-settle was 8453 ms (steps selB 7245 ms, reselA 8453 ms, the longest of the run).
- Passes between the Heavy Bench click and the re-entry click (C1-1..3): `edit` with characters 1-2 naming Heavy and/or B (544 ms to 2786 ms, one with both B and Heavy in C1-1), occurring 16-19 s before the re-entry click, i.e. roughly 0-3 s after the Heavy Bench click. C1-4 and C1-5 show only three characters-0 `edit` passes (46-140 ms) in that window and no characters>0 pass.
- Signal acks (RUN\tab.md per rep) in the C1 windows list ack[B] or ack[Heavy] entries only; none names A after re-entry. `signalSlots` in the re-entry window show verdictSkipped/verdictClean slots for A (e.g. C1-2 +4.2 s verdictSkipped A residents=3, +12.4 s verdictClean A) with no `tick` pass naming A. In C1-4/5 the residents count was 1 during the Heavy stay and 2-3 after the re-entry.
- `basisGiveBack()` stayed {settles:1, taken:0, givenBack:0} in all ten reps; `__risuPutBackMeasure.snapshot()` counters at the end of the last rep: clean 22 (C1-5), later 26 (C0-5), dirty 0, busy 0, writing 0, retainedCount 0 throughout.
- `all().length` at rep end: 25, 34, 43 (C0-1..3), 59, 74, 89 (C1-1..3), 104, 118 (C1-4,5), 130, 137 (C0-4,5); `units().length`: 5, 8, 11, 15, 19, 23, 27, 31, 34, 37.
- Thermal: 31.2 C rising to 33.0 C over the run, never near 40 C.

## What did not run / deviations
- Everything in the brief ran: S, C0 n=5, C1 n=5 (no NO-SWAP rep occurred), end checks. Ran in the order listed above (not C0 first then C1), driven by a background script (tools\drive.ps1) that renewed the lease before each rep.
- Caveats (kept apart from interpretation): the swap time is quantised by the 5 s poll; the library/resident state carried across reps and across the two cases, so the C0 reps 4 and 5 ran after C1 put-backs; the Heavy Bench selection ran with clicks via el.click (no pointerdown/touchstart), so whether the put-back's 30 s input-silence clock was in play is not visible in these data; the Wi-Fi was off throughout (net-status at start and end).
- Discovery used two ad-hoc selections (Wide Chats A, Synthetic 3) and a sidebar/menu open before the first recorded rep; no typing, no sending, no settings changes. `wm density` not touched.


---

## p2b/result.md

STATUS: PARTIAL (budget 20 min exceeded; stopped after CTL n=3, C3 n=2, C4A n=1; C4B-1 errored). Observations only, no acceptance judgment. No STOP, no exit 89/92/93/95/97, no stray input.

### P2b result (storemeasure, Note 9 phone 2, serial 2ac80128013f7ece, lease sm-phone-1)
RUN = C:\Users\yor42\AppData\Local\Temp\risu-b715\storemeasure\p2b\ ; guard log RUN\adb-commands.log ; raw RUN\raw\ ; tools RUN\tools ; full per-rep tables (steps, passes relative to clicks, acks with ackAt, slots, giveBack, counters) RUN\tab.md ; screenshots RUN\shots (add1.png, add2.png).
Token never printed or written. Lease renewed before every rep (driver) and not released; reset helper `end` NOT run. CDP = Runtime.evaluate only. adb calls: net-status, reverse --list, screencap (--out before --), `shell dumpsys battery` (temperature only). Pass `at` = meter pass start (same convention as P2a).

## Commands / checks
- Start: net-status -> `wifi_enabled=off associated=no validated=no` (exit 0); `reverse --list` empty (exit 0); CDP: one page target.
- End: net-status -> `wifi_enabled=off associated=no validated=no`; `reverse --list` empty exit 0; CDP page target still up (app running, forward 6312 in place, left as is).
- Battery before reps: 32.9 to 33.8 C; no pause.

## Discovery (create)
- Home has button text "Add Character" (library header area; found only after Home finished rendering; the first C3-1 attempt failed to find it right after goHome, that rep's file was deleted and re-run with a 5 s wait for the button). Click opens a dialog (role=dialog) with Choose from RisuRealm / Import Character / `Create from Scratch` / Create Group Chat / Cancel. `Create from Scratch` el.click() creates ONE character named "Unnamed" (Chat 1) and selects it at once (chat view with composer, no text typed, no further dialog). One exploratory create was done in discovery (chaId 35ad043e, before the meter reps; left as is). Library count went 505 -> 506 (discovery) -> 507 (C3-1 create... count at start of reps: CTL-1 n/a, C3-1 506, CTL-2 506, CTL-3 507, C3-2 507, C4A-1 508).
- Cleanup (trash) UI was NOT found: sidebar Chat tab (Edit/Branches/Bookmarks/New folder...), Character tab (Basic Info, Character Display, Lorebook, Speech, Scripts, Advanced Settings, Share/Export), Advanced Settings buttons show no delete/remove; Home has a "Trash" button (view toggle, not tried). Per brief step 4: left in place and recorded. Created characters left in the library: 35ad043e (discovery), 6c997922 (C3-1), 972a3e92 (C3-2), cade01a5? (see C4A-1: unverified whether that id is Synthetic 10 or a created character; library count rose 507 -> 508 between C3-2 and C4A-1 start, which equals the one C3-2 create... count read at C4A-1 start was 508 so no extra create in C4A).

## CTL (steps 1,3 only; A 8 s, B 8 s, revisit A observe 10 s, revisit B observe 10 s)
| rep | revisit A passes since click (kind/ch/ms/+s/named) | whole A | revisit B passes | whole B |
|---|---|---|---|---|
| CTL-1 | edit/0/137/+1.9; tick/0/697/+7.7 | 0 | edit/0/130/+2.1 | 0 |
| CTL-2 | tick/1/2550/+1.7/A (norm+emit 1428+837); edit/0/128/+4.9; tick/0/821/+5.5 | 1 | edit/0/50/+2.5 | 0 |
| CTL-3 | edit/0/151/+4.9 | 0 | edit/0/140/+2.4 | 0 |
Settle ms revisit A/B: CTL-1 1213/1449, CTL-2 1249/1475, CTL-3 1122/1369. Raw: raw\CTL-1..3.json.

## C3 (A 8 s, B 8 s, Home, Add Character > Create from Scratch, observe 10 s, revisit A 10 s, revisit B 10 s)
| rep | create click -> new char | passes after create (rel create click) | revisit A passes | whole A | revisit B passes | whole B |
|---|---|---|---|---|---|---|
| C3-1 | 1584107; selected = new char (Unnamed 6c997922), composer shown | edit/1/167/+1.1/[6c997922] n+e 2+6 (the create's commit); then edit/0 667,821,1365,693,709,794 ms at +2.2,+3.5,+4.9,+6.9,+8.2,+9.5 | tick/0/603/+1.6; edit/1/2644/+2.7/A (1086+698); edit/0/110/+6.1 | 1 | edit/0/71/+0.6; edit/1/2766/+1.3/A (1235+714); edit/1/2385/+8.3/A (1120+674); edit/0/124/+11.4 | 2 (both name A, not B) |
| C3-2 | 1773229; new char 972a3e92 selected | edit/1/139/+0.9/[972a3e92] n+e 2+4 (create commit); then edit/0 742,563,722,810,589,741,835 ms at +2.1..+9.8 | tick/0/665/+1.5; edit/1/2631/+3.0/A (1074+691); edit/0/107/+6.3 | 1 | edit/0/43/+0.3; edit/1/2709/+0.9/A (1250+700); edit/1/2380/+8.0/A (1101+711); edit/0/670/+11.3 | 2 (both name A) |
Settle ms revisit A/B: C3-1 1525/7059, C3-2 1493/6697 (B settle 7 s vs 1.4 s in CTL). Raw: raw\C3-1.json, C3-2.json; acks and slots in tab.md. In both C3 reps the revisit-A and revisit-B windows hold whole encodes naming A (3 total in 3 windows per rep; B was never named); `signalSlots` show verdictClean A/B/new-char entries in those windows (see tab.md). Residents rose to 4 in C3-1 during the revisit window.

## C4 (Synthetic N restore click about 1.0 s after the target click; N from the rail while on Home)
| rep | target | Synthetic | click offsets | passes since target click (kind/ch/ms/+s from target click; start/end relative to Synthetic click) | Synthetic named? |
|---|---|---|---|---|---|
| C4A-1 | Wide Chats B | Synthetic 10 | syn click +1.08 s after B click | edit/2/3578/+4.2/[cade01a5, b4199f8d] norm+emit 123+153 and 2343+879 (start +3.11 s, end +6.69 s after Synthetic click); tick/0/954/+8.6; edit/0/111/+15.9 | the 2-char pass names cade01a5 plus B; cade01a5 NOT verified as the Synthetic 10 chaId (the run read the id from a Home card, which was wrong); the Synthetic click preceded that pass start by 3.1 s, so the restore did not land inside a pass in this rep, but did precede the pass |
| C4A-2, C4A-3 | - | - | not run |
| C4B-1 | Heavy Bench | Synthetic 12 | ERROR: the Heavy Bench Home card was no longer present (Home Continue cards were pushed by new "Unnamed" characters); selectChar returned no click time, raw\C4B-1.json holds only the error; no Synthetic click was made |
| C4B-2 | - | - | not run |
Raw: raw\C4A-1.json, C4B-1.json (error).

## What ran / did not run
- Ran: CTL-1..3, C3-1, C3-2, C4A-1. Did not run: C3-3..5, C4A-2, C4A-3, C4B-1 (errored, no data), C4B-2; trash cleanup (UI not found). The driver was killed after C4B-1; two earlier planned reps of the first plan (an aborted first C3-1) were discarded.
- Order of runs: CTL-1, CTL-2 (first plan; the first C3-1 failed on the missing Add Character button), then C3-1, CTL-3, C3-2, C4A-1, C4B-1.
- Caveats: library/resident state carried across reps (no reset()); the created characters and the shift of Home cards (Heavy Bench no longer on Home) affect later reps; chaId of the restored Synthetic was not captured; Synthetic 10 may or may not have been selected earlier in this session (rail entries are 22; N 30+ do not exist in the rail, so N=10..14 were used, no check that they had not been loaded earlier).


---

## p2c/result.md

STATUS: COMPLETE (all 5 reps ran: CTL-4, C3-3, C3-4, CTL-5, C3-5, in that order). Observations only, no acceptance judgment. No STOP, no PAUSE (thermal), no ERROR in run.out.

### P2c result (storemeasure, Note 9 phone 2, serial 2ac80128013f7ece, lease sm-phone-1)
RUN = C:\Users\yor42\AppData\Local\Temp\risu-b715\storemeasure\p2c\ ; raw per rep RUN\raw\{CTL-4,C3-3,C3-4,CTL-5,C3-5}.json ; full per-rep tables (every pass in the rep with time relative to the create click and its window, acks, all slots, slotEnds, giveBack, counters) RUN\tab.md ; guard log RUN\adb-commands.log ; tools RUN\tools (copied from P2b; changes below).

## Commands / checks
- Start: `adbg.mjs net-status --serial 2ac80128013f7ece --log ...` -> `wifi_enabled=off associated=no validated=no` exit 0; `reverse --list` (guard form, own ports 6311,6312) empty, exit 0; CDP :6312 one page target.
- End: net-status -> `wifi_enabled=off associated=no validated=no` exit 0; `reverse --list` empty exit 0; CDP page target still present (1).
- Lease: token read from phone.tok, never printed; renew (renew.ps1) before and after every rep; never released; no `end` helper run. CDP = Runtime.evaluate only; DOM el.click() for timed clicks.
- Battery before each rep (dumpsys battery, temperature only): CTL-4 33.6, C3-3 33.6, C3-4 33.6, CTL-5 33.8, C3-5 33.9 C; no pause.
- Tool changes vs P2b (no change to measured steps): 5 s wait after Home renders before looking for Add Character; Home card lookup by name with a list-scroll retry (no scroll was needed, run notes empty); CTL reference time = a goHome after the B 8 s step (the CTL analogue of the create click, "t0" in tab.md); slot buffer kept 400 entries instead of 60; new per-pass table (tools\tab2.mjs).
- Wide Chats A (e0bdd73f) and B (b4199f8d) were found on Home by name in every rep (card lookup succeeded first try; no error). Library count at rep start: CTL-4 508, C3-3 508, C3-4 509, CTL-5 510, C3-5 510 (the three C3 reps each created one "Unnamed" character: cf4fde71, 51bc53bb, 56bc2a44; left in place, no trash UI used).

## Per-rep summary (times in s relative to the create click, or the CTL reference point)
Windows: "pre" = A 8 s + B 8 s + Home before the reference point; CREATE = reference to revisit-A click (10 s observe after create plus Home); revisitA = revisit-A click to revisit-B click (about 14 s here); revisitB = after revisit-B click.
| rep | steps (settle ms: selA/selB/revA/revB) | whole encodes naming A (all) | pre | CREATE | revisitA | revisitB | whole B | create pass (C3) |
|---|---|---|---|---|---|---|---|---|
| CTL-4 | 3748/6607/1293/1497 | 2 | 2 (edit 2536 ms at -18.3, edit 2364 at -8.5) | n/a | 0 | 0 | 0 | n/a |
| C3-3 | 1145/7292/1380/7702 | 5 | 2 (edit 3479 at -33.7, edit 2546 at -26.1) | 0 | 1 (edit 3074 at +16.4) | 2 (edit 2520 at +28.9, edit 2510 at +36.8) | 0 | edit/1/108 ms at +1.07 named cf4fde71 (n+e 1+4) |
| C3-4 | 1141/7659/1222/6455 | 6 | 3 (tick 1786 at -43.2, edit 3290 at -31.9, edit 2382 at -24.2) | 0 | 1 (edit 2478 at +16.6) | 2 (edit 2491 at +29.9, edit 2468 at +36.3) | 0 | edit/1/134 ms at +0.93 named 51bc53bb (n+e 2+4) |
| CTL-5 | 1700/7437/1218/1340 | 3 | 2 (edit 3625 at -16.6, edit 2513 at -8.9) | n/a | 1 (tick 2279 at +1.6) | 0 | 0 | n/a |
| C3-5 | 1719/6993/1189/6337 | 5 | 2 (edit 3431 at -30.5, edit 2418 at -22.9) | 0 | 1 (tick 2598 at +14.8) | 2 (edit 2450 at +28.7, edit 2871 at +34.8) | 0 | edit/1/101 ms at +1.06 named 56bc2a44 (n+e 1+3) |
Observation: in all three C3 reps, no whole encode of A occurred in the create window; the only whole-encode pass in that window was the 1-character pass naming the new character. Every whole encode that names A (other than "pre") falls in the revisit A or revisit B windows. B was never named by a whole pass in any rep. In the CTL reps the revisit B window held 0 whole encodes; the revisit A window held 0 (CTL-4) and 1 (CTL-5, a tick).
Note on the B step: selB settle was 6.3-7.7 s in every C3 rep and in CTL-4/CTL-5 (6.6, 7.4 s); the revisit-B settle was 6.3-7.7 s in all three C3 reps (1.3-1.5 s in CTL). (Raw: steps[].clickToSettleMs.)

## Verdict slots for A in the 3 s before (to the end of) each whole encode of A
Slot `at` vs pass start; a negative offset means the slot preceded the pass start. "none" = no slot naming A in [pass start - 3 s, pass end].
| rep | whole A pass (kind, at, window) | slots A in [-3 s, end] |
|---|---|---|
| CTL-4 | edit -18.3 pre; edit -8.5 pre | none; none |
| C3-3 | edit -33.7 pre; edit -26.1 pre; edit +16.4 revisitA; edit +28.9 revisitB; edit +36.8 revisitB | none for all five |
| C3-4 | tick -43.2 pre; edit -31.9 pre; edit -24.2 pre; edit +16.6 revisitA; edit +29.9 revisitB; edit +36.3 revisitB | -24.2 pre: verdictClean/clean res=6 at -1.01 s; the other five: none |
| CTL-5 | edit -16.6 pre; edit -8.9 pre; tick +1.6 revisitA | -16.6 pre: verdictClean/clean res=6 at -2.89 s; the other two: none |
| C3-5 | edit -30.5 pre; edit -22.9 pre; tick +14.8 revisitA; edit +28.7 revisitB; edit +34.8 revisitB | -30.5 pre: verdictClean/clean res=6 at -2.89 s; +28.7 revisitB: verdictClean/clean res=7 at -1.68 s; the other three: none |
Observation: of 21 whole encodes naming A (all reps), 4 had a verdictClean/clean slot for A within the preceding 3 s; 17 had none. The slot buffer was cut at the last 400 slots at the end of each rep, and slots before each rep's window start are not in the per-rep list (tab.md lists all slots in the window).

## Not run / caveats
- All five planned reps ran. Not run: nothing from the brief. Heavy Bench not selected; no Synthetic restore (C4) reps.
- Library state carried between reps (no reset); each C3 rep adds one character (508 -> 510 at the last rep start; 3 created this phase, plus 3 or more from P2b, all left in place).
- The "pre" windows in the C3 reps contain whole encodes from the Wide Chats A/B first selection that are outside the create window; they are counted separately above so they are not mistaken for create or revisit effects.
- Interpretation was not attempted; tab.md carries the raw timing for the reader.


---

## p2d/result.md

STATUS: COMPLETE (all 5 reps of C4 ran: d = 0.5, 1.0, 2.0, 3.0, 4.5 s, in that order). Observations only; no acceptance judgment. No STOP, no thermal PAUSE, no ERROR in run.out.

### P2d result (storemeasure, Note 9 phone 2, serial 2ac80128013f7ece, lease sm-phone-1)
RUN = C:\Users\yor42\AppData\Local\Temp\risu-b715\storemeasure\p2d\ ; raw per rep RUN\raw\C4-1..5.json ; full per-rep tables (every pass from tA-6 s on relative to tA, acks, slots, slotEnds, giveBack, counters, chat timeline) RUN\tab.md ; guard log RUN\adb-commands.log ; run output RUN\run.out ; tools RUN\tools (copied from P2c; new: run4.mjs, drive4.ps1, tab4.mjs, probe*.mjs).

## Commands / checks
- Start: `node adbg.mjs net-status --serial 2ac80128013f7ece --log RUN\adb-commands.log` -> `wifi_enabled=off associated=no validated=no`, exit 0. `adbg ... --own-ports 6311,6312 --own-package io.github.yor42.risutanium -- reverse --list` -> empty, exit 0. CDP :6312: one page target (plus one worker).
- End: net-status -> `wifi_enabled=off associated=no validated=no` exit 0; `reverse --list` empty exit 0; CDP page target still present (1).
- Lease: token read from phone.tok, never printed; renew before every rep, after every rep, and by a background loop every 150 s; never released; no `end` helper run. CDP = Runtime.evaluate only; DOM el.click() for all clicks.
- Battery temperature before each rep (guard `shell dumpsys battery`, temperature only): rep1 33.6, rep2 33.6, rep3 33.8, rep4 33.9, rep5 33.9 C; no pause.
- Rail entries on Home have width 0 (collapsed) but el.click() on `[data-rail-entry][aria-label="Synthetic N"]` selected the chat (probe: home buttons 6 -> 0, textarea present). `data-rail-entry` value has the form `["c","<uuid>",0]`; the uuid inside is recorded as the character id.
- Per rep (run4.mjs): goHome, Wide Chats A (card click, settle), 8 s, goHome, Wide Chats B, 8 s, rail click Synthetic X (X = rep number 1..5), poll counters.clean every 5 s up to 90 s, +5 s after a rise, goHome, 3 s, read rail ids of Y1/Y2 (Synthetic N1/N2 = 12/13, 14/15, 16/17, 18/19, 20/21, a fresh pair per rep, none selected before in this phase), then ONE Runtime.evaluate: click Wide Chats A card at tA = performance.now(), setTimeout d, rail click Synthetic Y1 at tY = performance.now(); a 150 ms in-page poll recorded changes of (home buttons, textarea, first 60 chars of body text when no home buttons). Observed 20 s after the Y1 click, then took the snapshot; 20 s wait on Home between reps. Y2 was only read (never clicked).
- A = e0bdd73f-4968-4cd1-81a5-439dfe7b4b23, B = b4199f8d (as in P2c). Y1 ids: rep1 be17cd78-400a-482a-8e94-27452e3de742 (Synthetic 12), rep2 d38f6356-cff2-4e3e-83ee-26a0853faffc (14), rep3 3e7e44e8-126d-4647-8f43-b6b4ed1c1e36 (16), rep4 6cec55d4-4f62-49e7-86e1-1b952fe0246b (18), rep5 26ff6187-d346-4fa7-8b67-09d9e93ee976 (20). Y2 ids in raw.

## Combined table (times s relative to tA; full detail RUN\tab.md)
| rep | d s | actual gap tA->tY (ms) | step 1 (swap delay after X click) | clean counter before tA -> end | passes naming A after tA | whole encodes naming A after tA | passes naming Y1 | Y1 click vs A-naming pass | A chat visible (ms after tA) | Y1 chat-text change (ms after tY) |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 0.5 | 516 (within 150 ms of d) | SWAP 5.8 s | 51 -> 51 | 0 | 0 | 1 whole (1 char, 141 ms, start +1.99, end +2.13, ack +3.03) | no A-naming pass | 1364 (first poll with 0 home buttons and textarea) | none seen |
| 2 | 1.0 | 1030 (within 150 ms) | SWAP 10.6 s | 56 -> 56 | 0 | 0 | 1 whole (1 char, 67 ms, start +2.30, end +2.37, ack +2.60) | no A-naming pass | 1463 | none seen |
| 3 | 2.0 | 3710 (NOT within 150 ms; actual gap recorded) | SWAP 5.0 s | 61 -> 62 | 0 | 0 | 1 whole (1 char, 169 ms, start +4.84, end +5.01, ack +5.56) | no A-naming pass | 3701 | 404 |
| 4 | 3.0 | 3779 (NOT within 150 ms; actual gap recorded) | SWAP 7.0 s | 65 -> 66 | 0 | 0 | 1 whole (1 char, 198 ms, start +4.90, end +5.10, ack +5.59) | no A-naming pass | 3717 | 512 |
| 5 | 4.5 | 4516 (within 150 ms) | SWAP 6.9 s | 69 -> 70 | 0 | 0 | 1 whole (1 char, 191 ms, start +5.78, end +5.97, ack +6.70) | no A-naming pass | 4334 | 648 |

Step 1 (all reps): X click then a clean-counter rise at 5.0 to 10.6 s (never NO-SWAP). basisGiveBack at the end of every rep: `{"settles":1,"taken":0,"givenBack":0}`. Putback counters at rep end: clean 51/56/62/66/70, dirty 0, busy 0, writing 0, gone 0, kept 50..53, cleared 5 (all reps).

## Observations (no interpretation)
- In no rep did any pass name A (character A's chaId) after tA: "A-naming passes after tA: none" in all five reps. So the question "Y1 click before / inside / after the pass(es) that named A" has no case to place; there was no A-naming pass in the window.
- Exactly one pass named Y1 in each rep, a whole encode (characters=1, 67 to 198 ms), starting 1.99 to 5.78 s after tA, and in reps 1 and 2 about 1.5 s after tY, in reps 3 to 5 about 0.1 to 1.3 s after tY (rep3 tY +3.71, pass +4.84; rep4 tY +3.78, pass +4.90; rep5 tY +4.52, pass +5.78; rep1 tY +0.52, pass +1.99; rep2 tY +1.03, pass +2.30). No later pass named Y1 in any rep.
- All other passes in the 20 s window had characters=0 (edit/tick); reps 1 and 2 had 12 to 13 such passes (about 0.5 to 1.1 s each, roughly every 1.3 s), reps 3 to 5 had 1 to 2.
- In reps 3, 4 and 5 the in-page setTimeout fired 1.7, 0.8 and 0.0 s late (gap 3710 / 3779 / 4516 ms for d 2000 / 3000 / 4500); the textarea/A-chat first appeared at 3701 / 3717 / 4334 ms after tA, i.e. at or just before tY. In reps 1 and 2 the Y1 click (516 / 1030 ms) happened before the first chat-visible poll (1364 / 1463 ms), and no further text change was recorded after it (the chat shown at 1364 / 1463 ms is not identified by text; the timeline holds only one chat-visible entry).
- Slots naming A in the window: rep3 verdictSkipped A at +3.70 and verdictClean A at +6.07; rep4 verdictClean A at +21.08; rep5 verdictClean A at +22.72; reps 1 and 2: none. Slots naming Y1: rep4 verdictClean Y1 at +18.85, rep5 verdictClean Y1 at +20.48.
- Acks in the window: one `ack[Y1]` per rep (ackAt +3.03, +2.60, +5.56, +5.59, +6.70) plus `unchanged[]` acks; no ack named A.
- Library carried between reps; Wide Chats A and B were found on Home by name in every rep; no created characters this phase.

## Not run / caveats
- Everything in the brief ran. Not run: nothing. Heavy Bench and Y2 clicks were not part of the brief; Y2 was only read.
- Y1 chat-visible time is not measured directly (chat text prefix change used as a proxy; reps 1 and 2 have none). The A chat-visible time is the first poll with 0 home buttons and a textarea (poll 150 ms).
- The brief's rule "accept the click only if the gap is within 150 ms of d, else record the actual gap" was applied by recording: reps 3 and 4 exceeded it (setTimeout delayed by the page being busy after the A click); the clicks were not repeated.
- Whether A was a stub at tA is read from the clean-counter rise at step 1 (+1 in every rep), not from a direct stub flag.
- Interpretation was not attempted.


---

## p2e/result.md

STATUS: COMPLETE (5 of 5 reps ran, N = 3, 5, 6, 7, 9). Observations only; no acceptance judgment. No STOP, no thermal PAUSE, no ERROR in run.out.

### P2e result (storemeasure control for P2d, Note 9 phone 2, serial 2ac80128013f7ece, lease sm-phone-1)
RUN = C:\Users\yor42\AppData\Local\Temp\risu-b715\storemeasure\p2e\ ; raw per rep RUN\raw\E-<N>.json ; full per-rep tables (every pass from click on, acks, slots, slotEnds, giveBack, counters, chat timeline) RUN\tab.md ; guard log RUN\adb-commands.log ; run output RUN\run.out ; tools RUN\tools (copied from p2d\tools; new: run5.mjs, drive5.ps1, tab5.mjs).

## Commands / checks
- Start: `node adbg.mjs net-status --serial 2ac80128013f7ece --log RUN\adb-commands.log` -> `wifi_enabled=off associated=no validated=no`, exit 0. Guard `reverse --list` (own-ports 6311,6312, own-package) -> empty, exit 0. CDP :6312: one page target.
- End: net-status and `reverse --list` re-run (see Closing line below).
- Lease: token read from phone.tok, never printed; renewed before every rep and after every rep; never released; no `end` helper run. CDP = Runtime.evaluate only; DOM el.click(); no Input.dispatch*.
- Battery temperature before each rep (guard `shell dumpsys battery`): 33.7, 33.6, 33.5, 33.4, 33.3 C; no pause.
- Per rep (run5.mjs): goHome (app was already on Home), 3 s, read `data-rail-entry` of `Synthetic N`, snapshot, then one Runtime.evaluate: start a 100 ms in-page poll of (home buttons, textarea, text prefix) and el.click() the rail entry, t = performance.now() at the click. No other selection in flight. Then 15 s of waiting, then snapshot; then goHome; 20 s wait before the next rep. The phone's Home was the state at every start (rail entry was found each time).
- N and uuid (from `data-rail-entry` = `["c","<uuid>",0]`): 3 f2ede8ae-5d7d-42f4-8bf5-72c72ce91524; 5 14f48380-4c68-462b-859f-57e335e6a205; 6 4556fd51-61fd-497d-8b91-5633f6385c55; 7 c0a869ae-0a8f-40ff-8eb6-9e025edc3b01; 9 1fae0605-0685-483b-8675-c0fab13fc47b. None of these N were selected in P2d; whether they were selected earlier in the session by other work is not known to me beyond that.

## Table (times relative to click t; detail in RUN\tab.md)
| rep | N | passes in 15 s window | pass whole-encoding (characters>0) the clicked character | chat visible (first poll 0 home btns + textarea), ms after t | ack naming clicked (ackAt s) | clean counter before -> after |
|---|---|---|---|---|---|---|
| 1 | 3 | 10 (1 whole) | YES: edit, 1 char, 173 ms, start +2.87, end +3.04 | 921 | +3.18 | 71 -> 71 |
| 2 | 5 | 1 (1 whole) | YES: edit, 1 char, 168 ms, start +1.68, end +1.85 | 524 | +1.99 | 73 -> 73 |
| 3 | 6 | 2 (1 whole) | YES: edit, 1 char, 193 ms, start +1.86, end +2.05 | 657 | +2.48 | 74 -> 74 |
| 4 | 7 | 2 (1 whole) | YES: edit, 1 char, 173 ms, start +1.98, end +2.15 | 625 | +2.85 | 75 -> 75 |
| 5 | 9 | 1 (1 whole) | YES: edit, 1 char, 188 ms, start +1.87, end +2.05 | 749 | +2.76 | 76 -> 76 |

- Pass split on the whole encodes (normalize+emit ms): 60+42, 56+27, 60+40, 55+33, 62+38.
- Other passes in the windows: rep 1 had one tick (0 ch, 777 ms, +1.50) and eight edit passes with 0 characters (about 0.7 to 1.1 s each, about every 1.3 s); rep 3 one tick (0 ch, 217 ms, +11.62); rep 4 one tick (0 ch, 206 ms, +1.19, before the whole encode); reps 2 and 5 none.
- Exactly one pass named the clicked character per rep; no later pass named it within the 15 s.
- Slots naming the clicked character: verdictClean at +5.58 (rep 2), +9.22 (rep 3), +13.78 (rep 4), +3.26 (rep 5); rep 1 none in the window.
- basisGiveBack() at the end of every rep: `{"settles":1,"taken":0,"givenBack":0}`. Putback counters at rep end: clean 71/73/74/75/76, dirty 0, busy 0, writing 0, gone 0, kept 53, cleared 5, retained 0.
- Chat-visible time varied 524 to 921 ms; the whole encode started 0.9 to 1.9 s after chat-visible in each rep.

## Per-rep state (observation requested)
Whether a pass whole-encoded (characters>0) the clicked character: rep 1 (N=3) yes; rep 2 (N=5) yes; rep 3 (N=6) yes; rep 4 (N=7) yes; rep 5 (N=9) yes. Five of five.

## Not run / caveats
- Everything in the brief ran. No `end` helper, no lease release (per brief).
- Whether the clicked characters were stubs at the click is not measured directly (no stub flag read); the clean counter did not change across the window in any rep.
- Rail click was made from Home with the 0-width collapsed rail, as in P2d. The click was preceded by a snapshot call and a 3 s settle after goHome; no selection was in flight.
- Interpretation was not attempted.

## Closing checks
See the last lines appended below by the runner.
End: net-status -> wifi_enabled=off associated=no validated=no (exit 0); reverse --list empty (exit 0); CDP page targets: 1.

