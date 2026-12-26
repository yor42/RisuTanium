# Sizing: #2939, workspaces both pages changed

Tier 2, critical contract (persisted read and write with two writers, dirty tracking, conflict handling, consent state). Base `275817092`. Rulings MC-16540 to MC-16544 (`Agents/mc/wsconflict.md`). The predecessor is #2699: `Agents/stages/2699/PLAN.md` slice S4, W1 to W8.

## Trigger
`ff/prepare.ts` "Utility workspaces": when the peer's record list differs and `workspacesMatch(db, old)` is false, the page parks with reason `workspaces`. The compare is over the whole list, so any two changes park.

## Source facts (read on the base)
1. A workspace is one type 28 record (`ws` = every field but files, plus `files[]` with id, path, size, mtime, ref) and one type 29 unit per file (`codec/split.ts` `emitWorkspaces`). Identities are `ws:<id>` and `wsf:<id>:<fileId>`.
2. The acknowledged encoding holds key, ref and mostly digest per unit, plus record extras (`objects.workspaces`). It does NOT hold a record body. What the base name, config, file path and order were is therefore not in memory.
3. The peer read (`ff/read.ts` `loadWorkspaceUnits`) loads changed peer records and the peer files whose key differs from base. `prepare` may return `need` with units (`EntityUnit`), which are read and decided again, at most `ENTITY_READS_MAX` times. `readEntityUnits` parks when a unit is missing.
4. The base record can be read from the store by its key only while the store still has it. After the peer's commit the base manifest is named only if it entered `retained`; collection has a 24 h minimum age (`SWEEP_MIN_AGE_MS`, checked in `gc/pass.ts`). A sleeping page can outlive it. The plan must say what happens without the base record: no change may be dropped silently. Asking about every difference is allowed, parking is the fallback.
5. `workspacesMatch` uses the encoder's workspace memo, so per-file "did mine change" can be asked cheaply; the current function only answers for the whole list.
6. `emitWorkspaces` writes a file without `text` only by carrying base's unit under the same identity. A changed identity for such a file loses the carry. Faulted live workspaces make the strict normalise throw.
7. Paths are unique by `workspacePathKey` (case and normalisation folded) and bounded by `MAX_SEGMENT_BYTES` and `MAX_PATH_BYTES` (`ws/paths.ts`). The encoder does not check path uniqueness or caps; only `commitWorkspaceChange` does. A silent merge of two different files can collide: one renamed onto a path the other created.
8. Conflict rows: `ff/records.ts` (`ConflictRecord`, label kinds, `settle`/`answerFor`), text in `store2/ui/peerUi.ts`. `keepBoth: 'restore-point'` exists for settings rows (mine stays, the peer's tree enters `retained`).
9. Script approvals: byte store `consent/script-approvals.json`, by (workspace, script, content hash), read right before each run. Tool grants: by (workspace, URL, tool); a server URL carries its definition hash. Neither is in the database. Deleting a workspace also removes its grants and approvals (`workspaceModel.svelte.ts` `deleteWorkspaceNow`), so a workspace restored by MC-16542 asks again.
10. `workspaceReplaced` invalidates servers enabled before and not after in this page's runs.
11. Guard B arms `wsf:` units with a digest only; `ws:` records can never match (`codec/scoped.ts`).
12. #2585 (sync5) decides over lineage of whole saves, not over workspace content, and touches `commit.ts` only in `checkTree`. A merge is an ordinary commit to it. No contradiction found.

## Smallest coherent correction
Replace the park by a per-workspace, per-file three-way merge in `ff/` that yields the list, rows for conflicts and guard entries; reuse #2699's record, answer, need and copy-name machinery.

## Boundaries
Not `store2/commit.ts` (#2585), not `utilityConversation.svelte.ts` (#2923), no format change, no migration.

## Points the plan must settle
P1 base record absent; P2 same path added on both pages, identical content converges; P3 rename against edit of one file (same file, so asked); P4 path collisions of different files after a silent merge; P5 keep-both name, extension, collisions, path limits, folder part; P6 files without text (damaged at boot) on either side; P7 settings row with file rows of the same workspace, and MC-16543's restore point; P8 delete against change for file and workspace, deny rules and scripts included; P9 list and file order equal on both pages whoever saves first; P10 unknown fields and record extras; P11 fingerprints while the dialog is open and a reply writes files; P12 a third page; P13 caps (MC-16544); P14 guard entries and the oracle, since the list then equals neither tree; P15 `workspaceReplaced` for each outcome; P16 older builds 0.1.3 and 0.1.4 beside this one; P17 a failure or interruption at every step leaves both versions recoverable.
