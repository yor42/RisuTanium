# #745 stage B handoff: undoable replace of a stored list that is not an array (`objListSet`)

Date: 2026-12-02. Session: the #745 stage B session. Base: origin/main `9a0353e16` (stage A PR #1196 and #707 stage a PR #1198 merged). Branch `claude/745-b`. Plan: `PLAN.md` Stage B (r3, with r2/r1 where it says so) and amendments A1-A5, accepted at Gate 1 round 2.

## Pre-B checks (run before the coder started)

### O1: can a non-array list occur in a loaded database? POSITIVE

Investigator report (read-only, scratch outside the tree), spot-checked by the session: `characterCards.ts` keeps `triggerscript: data?.extensions?.risuai?.triggerscript ?? []`, and the scratch codec run output was re-read.

| Producer | trigger list | lore | regex |
|---|---|---|---|
| Card import (`importCharacterCardSpec`) | kept as stored (`?? []` only for null/undefined) | `globalLore` normalised to an array (`convertCharbook`) | `customscript` kept as stored |
| Module JSON import | kept as stored | kept as stored | kept as stored |
| store2 save codec (`encodeDatabase` → `assembleDatabase`), executed | kept as stored | kept as stored (character, chat `localLore`, module) | kept as stored |
| Load-time defaults | nullish-only (`??=`, `?? []`); no `Array.isArray` repair | module `lorebook`: `moduleLorebookRepair` asks, and "keep" leaves it in place | none |
| Upstream `.bin` restore | no field-level normalisation (read, not run) | same | same |

Executed: a scratch test built a character (`triggerscript {a:1}`, `customscript "str"`, `globalLore {g:2}`), a chat (`localLore {a:1}`) and a module (`lorebook`, `regex`, `trigger` non-arrays), ran the codec round trip, and read back every value unchanged.

Consequence: the "tell the maintainer before building" branch does not fire. Test fixtures are built with the store2 codec (`codecFixtures.ts` `dbWithCharacters`/`encodeWith` + `assembleDatabase`); card-decoder fixtures only for `triggerscript`/`customscript`.

### #707 stage a (`caa2b2975`) impact: NONE

Under `src/ts/studio/history` it changes `fieldAccess.ts`, `fieldRegistry.ts`, `sessionKinds.ts` (one line) and `historyModel.ts` (an import and the `FieldValue` union). `LiveReader`, `isOpAllowedFor`, `invertOp`, the per-op groups, `objectListOps.ts`, `ownerHistory.svelte.ts`, `studioHistoryStore.ts`, `studioSetters.ts` and `StudioScreen.svelte` are unchanged since the plan base `c75f83029`. `promptItemList` is a session-only set path, and `sameJsonValue` applies to set values, not to obj-family ops, so the `objListRaw` readers and the keep check (`CAP_BYTES`, `ownerCapFor`, `stepPart`, `planFull`, `applyStudioWrite` order) are unaffected. Plan line numbers are approximate. Current anchors include `isOpAllowedFor` at `historyModel.ts:511`, `LiveReader` at `:941-969`, `OBJ_ACTIONS` at `objectListOps.ts:152`, `parseObjOp` at `:583`, `removalRefusal` at `ownerHistory.svelte.ts:1618`, `planFull` at `studioHistoryStore.ts:745`, and the stage A `rawList` read at `StudioScriptsForm.svelte:207`.

### RB9 (diagnostic, before Gate 2)

Hardware: i9-13900KF, 64 GB, Windows 11, Node 24 (best case; phones are slower). Real cap `CAP_BYTES` 4 MiB, owner share 2 MiB; a stored step costs about 1.1 KB plus 2 bytes per character of the old value.

| Measure | Coder | Gate 2 reviewer (own run) |
|---|---|---|
| Largest old value that lands, 0 deleted items | 1,048,016 chars | 1,048,019 chars |
| Same, 50 deleted lore items | 979,803 chars (items of about 1,000 chars) | 1,011,269 chars (items of 400 chars) |
| Time | whole `objEdit` Reset with the check, median of 5: 3.7-4.7 ms | `planFull` probe alone with 50 deleted items: about 0.9 ms (1 MB), 1.5 ms (2 MB) |

No optimisation is needed.

## Completed in this stage

- Stored op `objListSet {op, list, before, after}` (`objectListOps.ts`): `ObjFamilyOp`, `isObjFamilyOp`, `parseObjOp` (exact keys, any `ObjListName`, exactly one side canonical `[]`, the other a non-array non-null JSON value, no tag or `created`), `invertObjOp` swap, draft `{op, list, after: []}`, label action `reset`. `unreadableTableListOf` skips only this draft.
- Completion reads `LiveReader.objListRaw?(list)`, which returns `{present, value} | null` (deviation from the plan's bare value: the inverse must tell an absent property from a non-list). A reader without it refuses with `precondition` (session owners, A1).
- Planner: one working state per list (rows or a raw non-array value, plus presence at seeding). Forward requires the working value to equal `before`; inverse requires empty working rows and a present property (never the raw live value).
- `historyModel.ts`: `objListRaw?` on `LiveReader`, `isOpAllowedFor` → `holdsObjList`, invert delegation, the obj-family groups, `ObjRefusal.kind` `tooLarge`.
- Writers (`studioSetters.ts`): `writeObjInPlace` before the `listOfHolder` return, `applyCharacterWrites`, `applyChatWrites`, `buildWrittenModule` with a `replaced` map; readers `objListRaw` on character, chat and module. `groupTarget.ts`/`presetTarget.ts` narrow their write types.
- `applyStudioWrite` (`ownerHistory.svelte.ts`): `historyCapBytes?` dep (default `CAP_BYTES`); the phase refusal (`removalRefusal`) before the session branch; the keep check right after `planned.land` (carried step: top of `undone` on an undo replay, else top of `done`; `planFull(...).baseline.parts.has(stepPart(id))` with `ownerCapFor`); `fireSave` after an emptying landing.
- `objListCopy.ts`: `tooLarge` → `studioHistoryNoRoom`; trigger and lore `reset` step texts. `triggerOps.ts`: `buildListReset(expected)`.
- `StudioScriptsForm.svelte`: Replace button `data-part="studio-scripts-unreadable-reset"` in the non-list body, no confirm (MC-6708), toast `studioScriptsListReplaced` with Undo. `StudioScreen.svelte`: the Ctrl+Z/Ctrl+Y notice reads `objRefusalText` first.
- en keys `studioScriptsUnreadableReset`, `studioScriptStep.Reset`, `studioScriptsListReplaced`, `studioHistoryNoRoom` plus 7 locales (translator). Korean is provisional (the plan's proposals, see "Korean").
- `SCRIPTS_SPEC.md`: 4.1 label, T1 exception, 4.5 with MC-6707's rule and K10, D14, every-list acceptance, census (+1 part, 69 names). Parts guard 65 → 66.
- `HISTORY_FORMAT_VERSION` stays 2; `studioHistoryStore.ts` changes by a comment only.

## Gates and tests

- Coder: native `sonnet-coder` on Sonnet (the controller routes it to Sonnet only); both gates on Opus, as in stage A.
- Gate 2 (fresh `opus-reviewer`; contracts save-format, dirty-dependencies, persisted-read-write-gc): **[EDITORIAL]**, no substantive finding. `pnpm check` 0 errors; 259/259 targeted and 6468 tests in 272 related files passed; 24 of 25 reviewer mutants killed, A1's MB22 (phase refusal after the write) included.
  - E2 (spec named session owners under the phase refusal), E3 (stale `writeObjInPlace` header comment), E4 (census total): fixed in this PR by the session.
  - E5 (RB9 record): above. E6 (A4 later-loss lines): in the PR body.
  - E1 and E7: known limitations below.
- Red on base `9a0353e16` (coder, scratch archive): listReset 30 of 32 fail (2 RA0-style guards pass by design); listSet 22 fail, 11 refusal guards pass; builder 6/6 fail; form 2/3 fail; parts and RB13 fail. RB8a passes on base (a compatibility guard by design).
- Mutants (coder): 27 of 29 killed; MB10 survived (see E1); the coder's MB22 (old wording) survived as unreachable, and Gate 2 ran A1's MB22, which was killed.
- RB8b (an older build reading a stage B record): the Gate 2 reviewer produced a record in scratch (`g2scratch/rb8b-shared.json`); see its report. The coder did not run it.
- After the rebase on `fea16cec3`: source-scan set plus the stage B files, 178 files, 6191 passed, 3 skipped; `pnpm check` (8 GB heap) 0 errors, 5 pre-existing warnings.

## Known limitations (PR lines)

- K10/A4: the keep guarantee holds at landing only. The old value can still leave History later: after 100 newer steps; when newer steps or deleted items fill the owner's share; by store-wide eviction; after a new edit following an undo of a revert of a Reset (that clears `undone`, the only stored copy); and when the save after the landing answers `kept`, `notLoaded` or `unwritable` (the value is then in page memory only). History is in IndexedDB only, in no backup.
- K11: the other-tab refusal reads "Open this character in one tab to remove assets" (MC-6707's chosen same message).
- K12: the replace is unavailable wherever the owner is `memoryOnly`, including a hosted build over plain HTTP without Web Locks.
- E1: mutant MB10 (module `created` dropped on a replace) survives; reaching it needs outside edits that delete the property between steps. The code is correct; a writer-level row would pin it.
- E7: RB1′ covers character, chat and module kinds only; preset and group acceptance was checked by the reviewer in scratch, not in the suite (no runtime reach today, O6/A1).
- Lore, regex and member lists accept the stored op, but no button exists for them (MC-6703).

## Process incidents

- The session's working directory was the main checkout, so the worktree write grant did not apply; exact grants were registered per instance (ownership.md). Before its grant covered them, the coder created four test files with PowerShell `WriteAllText` (the hook does not see shell writes). The translator also edited the locales through PowerShell under its exact grant. Every such file was reviewed at Gate 2.

## Korean (maintainer's wording; provisional strings applied)

- `studioScriptsUnreadableReset`: 빈 목록으로 바꾸기
- `studioScriptsListReplaced`: 스크립트 목록을 빈 목록으로 바꿈
- `studioScriptStep.Reset`: 읽을 수 없는 스크립트 목록을 빈 목록으로 바꿈
- `studioHistoryNoRoom`: 기록에 이 변경을 보관할 공간이 없어 아무것도 바꾸지 않았습니다.

## What remains for #745

- This is the last planned #745 stage. The issue's asks (row repair, stage A; list repair, stage B) are delivered. Leftovers: O5 (`postDeleted`'s hard-coded `failedText`, filed as #1197), the Korean wording, and E1/E7 optional tests. Lane A decides on closing the issue after asking the maintainer.
- SC-11 (#708 V1 editor) shares `StudioScriptsForm.svelte` and `StudioScreen.svelte`; it starts after this PR merges.
- Device rows: none required.
