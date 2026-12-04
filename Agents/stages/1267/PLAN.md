# #1267 (T4) plan, revision 2: workspace config record, per-workspace enable, skill library

Replaces Agents/stages/1267/PLAN.md and folds in its Amendment 1. Revision after Gate 1 [REJECT] round 1 (F1-F10) and the senior-advisor report. Base: worktree 1267-plan at f53034f77 (origin/main has moved; S4 rebases, see stages). Binding rulings: MC-7210..7216 (Agents/mc/1267-plan.md). Nothing was executed; every RR row is DESIGNED, NOT DEMONSTRATED. Designer: fresh instance, read-only.

## Summary
1. Config stays inside the type 28 workspace record as `ws.config` (unchanged route, Gate 1 confirmed it). Only `v`, `enabledSkills`, `presetId` and `instructions` are typed; `enabledMcp`, `hooks`, `folder` are reserved names kept as unknown keys (T5/T7/T6 define them).
2. Library store route changes to R1 (theme-pack style): small records in config-root field `db.utilityLibrary`, one content-addressed zip asset per entry (`assets/sk-<sha256>.risuskill`), plus one req token `skill-library`. No manifest position, no unit type, no codec or golden-vector change. Bodies load only in `read_skill` and "Copy into workspace".
3. Advisor checks done from source: A holds (config-root asset refs ride the full .rtb), B fails for older builds (their sweep deletes unwalked assets; no acceptance found), so the req token is added, C holds (whole-bytes read on Node and Android; entry zip capped at the store's asset limit).
4. F1/F2/F9 dissolve with the route (no per-position sites, no chunk memo, no manifest list). F3-F5 get explicit rules and tests.
5. Stages: S1 registry/Iris, S2 config, S3a library persistence (opus), S3b import/read/limits (opus), S4 run assembly and `read_skill` (opus, only after T2 #1265 merges), S5 UI and locales.
6. Open product questions Q1-Q7 (Q1 is the persisted-format choice of the route itself), each with a recommendation.

## Requirements and scope
In scope: config record and validation; bundled registry and Iris move (MC-7211, MC-7214 audience); user library (zip import everywhere, folder import where the webview supports it; MC-7210); per-workspace enable by reference (MC-7212); no-workspace rule and one-tap create (MC-7213); workspace preferred preset (MC-7216); adjustable library limits with off state (MC-7215); run index and `read_skill`; .rtb/.bin/settings-only travel; sweep reachability; UI and locales.
Out of scope: URL install (MC-7210); running skill scripts (MC-3376); any grant or capability-class change (T2 #1265); conversation storage (T3 #1266); MCP entries, hooks, folder (T5/T7/T6); adjustable workspace caps (Q6).

## Approach and stages

### 1. Route decision for the library store
Advisor checks (source reads, REASONING):
- A. Full .rtb carries an asset named only by a config-root record: YES. split.ts:1833 derives `al:config` from the config owner each encode via `deriveConfigAssets` -> `collectConfigAssets` (assetList.ts:180-225, theme packs walked at :224). exportClosure.ts:142-145 registers `fixed.configAl` as the config owner's asset list and :367-370 resolves the referenced set. Existing proof for theme packs: themePackRtb.test.ts "T2-8 reproducer" and "T2-8 guard".
- B. Older build: its sweep lists every asset and deletes each one no keep set holds (sweep/run.ts:374-376); the keep set is the stored asset lists plus `residentRefs` = `getUncleanablesSync` (keepSet.ts:221-268, maintenance.ts:87). An older build's collectors have no library walker, so after its first config save `al:config` loses the library assets and they are swept once no retained manifest names them. A stale Node tab after a server update is a realistic older build. Theme packs carry the same exposure with no req token (versions.ts:43); I found no MC accepting it (grep of Agents/ for sweep/clean-up near theme pack: no such ruling). Branch "No": add one req token raised while the library is non-empty; a build without it goes read-only and deletes nothing (versions.ts:4-12). MC-350 satisfied.
- C. Read size: `read(key)` returns whole bytes on Node (nodeHttpStore.ts:1275-1289: ranged read when pieces are recorded, else one GET) and on Tauri desktop/Android (tauriFilesStore.ts:184-197, ranged pieces assembled). The write limit is `storeAssetLimitBytes()` (assetLimit.ts:29-39: 100 MiB on a Node server without pieces, 1 GiB otherwise). Rule: the entry zip must be at most `storeAssetLimitBytes()`, checked before the write.

Comparison:
| route | per-position sites | boot memory with limits off | older build | verdict |
|---|---|---|---|---|
| R1 config-root records + one zip asset per entry + req token | none; config root and `al:config` already cover it | records only (about 0.5 KB each) | read-only via `skill-library` | RECOMMENDED |
| R2 records inside `fixed.workspaces[]` with a discriminant | none new | every file a type 29 unit loaded at boot (MC-3414 eager), F2 memo applies again | main knows `utility-workspaces`, so without a new token it lists library entries as workspaces, lets the user rename/delete/write into them and counts them against workspace caps; a new token makes main read-only anyway | rejected |
| R3 second manifest position with new unit types | tree.ts TREE_READ_TYPES, commit.ts DESCENT, recoveryPick.ts PATH_TYPES, treeBytes.ts boot read and flag kind, baseContent.ts, storeImport.ts withStoredFileRefs, fastForward/prepare.ts park, fastForward/advancePrevious.ts refuse/copy, descentTable TEST_DESCENT, plus F2 memo, F3 framing, F9 manifest list, a UNIT_TYPE race with T3 | eager | read-only via a token | rejected (largest, highest regression risk) |
No fatal flaw found in R1. Route choice is a persisted-format choice: Q1.

### 2. Library store (S3a persistence, S3b import/read/limits)
2.1 Record (config root field `utilityLibrary?: LibraryRecord[]`, not in CONFIG_PARTITIONED_FIELDS, so it is a config-root field like `themePacks`; bodies.ts:13-16, split.ts:62-72):
`{ v: 1, id: uuid, kind: 'skill', name, description, version?, hash, bytes, files, importedAt, source: { type: 'zip'|'folder', name }, asset: 'assets/sk-<64 hex>.risuskill', ...unknown }`
- `hash`: content hash (2.3). `asset` stem: sha256 of the zip bytes. `bytes`/`files`: unpacked totals.
- A record with `v != 1`, an unknown `kind`, or a bad shape is unreadable: kept verbatim, listed as "needs a newer version", refs to it resolve `unreadable`. Only `kind: 'skill'` is defined; `mcp` and `hook` are reserved names (T5/T7).
- Name kebab `^[a-z0-9]+(-[a-z0-9]+)*$` at most 40; description at most 500 with no C0 control characters (bounds config-root framing at 2x); source name at most 200.
2.2 Asset: an fflate `zipSync` archive (the writer exportWorkspaceZip uses) of the entry's normalized files. Read back with `planZipImport` and the library per-file limit. Raw bytes, so control characters do not inflate it (F3).
2.3 Content hash: sha256 hex of UTF-8 of the concatenation, over files sorted by path in UTF-16 code-unit order, of `path + "\0" + text + "\0"`. User files are hashed as stored. Bundled files are hashed after `\r\n` -> `\n` normalization (F4).
2.4 Write order (S3b): text guards and limits -> build zip -> refuse with `entry-too-large-for-store` if zip length > `storeAssetLimitBytes()` -> `saveAsset(zip, 'sk-' + sha, 'x.risuskill')` (it notes the write before I/O, so a concurrent sweep keeps it) -> read back and compare sha -> only then assign a new `utilityLibrary` array on `DBState.db`. Mismatch: no record, `filesDamaged`. An orphan asset from a crash is swept later, harmless. Library text never passes the store2 encoder, so the chunk memo is not involved (F2).
2.5 Read (`readLibraryEntry`, S3b): read `record.asset`; null -> `missing`; sha of bytes != stem or content hash != `record.hash` -> `damaged`; else files. No persistent cache; a per-run memo of the last entry, dropped when the run ends.
2.6 Reachability: a new pure walker `collectLibraryAssetRefs(utilityLibrary, add)` adds every string starting `assets/` anywhere under the field, whatever the record's version or shape (pattern of packRefs.ts:28-51). Called from `collectConfigAssets` (assetList.ts, beside :224; feeds `al:config`, the .rtb referenced set, the closure keep set and legacyList) and from `getUncleanablesSync` (globalApi.svelte.ts beside :2191; `residentRefs`). sweepParityGuard keeps the two in step. Delete or replace drops the record; the old asset is swept after retained manifests stop naming it (restore points keep it).
2.7 Req token `skill-library` (versions.ts KNOWN_REQ; manifest.ts `ManifestParts.skillLibrary` and buildManifest; split.ts sets it when `utilityLibrary` is present and is not an empty array). Never lowered (carryManifest unions req, manifest.ts:48-60). Consequence: once a library has existed, older builds open the profile read-only (as for workspaces). Part of Q1.
2.8 Fast-forward: a config-root field already gets the three-way config merge (prepare.ts:935-975: theirs taken when mine equals base, both changed -> conflict row `config:utilityLibrary`). No new code; guard test T35.
2.9 Travel (theme-pack precedent):
- full .rtb: carried (A); restore brings records and assets.
- .bin export: `delete plain.utilityLibrary` and `delete plain.utilityLibraryLimits` beside backuplocal.ts:298; asset listing filters `sk-` names beside `withoutPackAssets` (:440-446) and the oversize list (:886); leave-out entry `{ kind: 'skillLibrary', count, names }` in binLeaveOut.ts, its input at backuplocal.ts:1140, its label in dataLeaveOutSheet.ts (:67-71, :121-122); new string in en.ts plus 7 locales.
- .bin import: storeImport keeps the page's `utilityLibrary` and limits (pattern `pageThemePacks`, storeImport.ts:706-711) and passes them to importTree (`delete database.utilityLibrary` then set the page's, pattern importTree.ts:273-279) and the importStream Pick list; nativeImportPlan.ts:83 and backuplocal.ts:1963 skip `sk-` entries like pack entries. resolve.ts unchanged (theme packs are not handled there either).
- settings-only .rtb: excluded by the allow-list; add both names to EXCLUDED_BY_NAME (settingsFields.ts:189-209).
2.10 Imports (S3b):
- zip: `planZipImport` gains a per-file limit parameter defaulting to `WORKSPACE_LIMITS.fileBytes`, used at the inflate check (workspaceZip.ts:209), the declared-size check and message (:325-326), the stored method 0 branch and message (:337-338), and the deflate overrun message (:350). Workspace import passes nothing and is unchanged.
- folder (`<input webkitdirectory>`, only where supported; MC-3369 no native picker): the File list goes through the same `normalizeWorkspacePath`, `decodeWorkspaceBytes` text guard, per-file limit and refusal listing, with sizes checked from `File.size` before reading; it does not use planZipImport.
- exactly one SKILL.md at the root or under one top folder; frontmatter per 4.2; a name equal to any bundled name (Iris included) is refused; an `audience` or `allowed-tools` key stays text; same name as a user entry asks once: replace (keeps id, new asset and hash, refs show `updated`), keep, cancel (MC-3411 pattern).
2.11 Limits (MC-7215; config-root `utilityLibraryLimits?: { v: 1, enforce?, fileBytes?, entryFiles?, entryBytes?, entries?, totalBytes?, ...unknown }`, pure `libraryLimits.ts`):
| limit | default | floor | hard (off) |
|---|---|---|---|
| fileBytes | 1 MiB | 1 KiB | 100 MiB (zip unpacked ceiling) |
| entryFiles | 200 | 1 | 10,000 (zip entry ceiling) |
| entryBytes | 5 MiB | 1 KiB | 100 MiB |
| entries | 200 | 1 | 1,000 (config-root record ceiling) |
| totalBytes | 25 MiB | 1 KiB | none |
Plus, always: zip 100 MiB unpacked and 10,000 entries per import (workspaceZip.ts:16-18), entry zip at most `storeAssetLimitBytes()`. The old eager-load hard table, R7 and R8 are dropped: bodies are lazy, so "off" costs storage, .rtb size and per-read memory, not boot (Q4). Absent = defaults, enforce on, nothing written (MC-350). Per field: non-integer -> default, below floor -> floor, above hard -> hard, non-boolean enforce -> true; non-object or v != 1 -> defaults and read-only UI, value kept. Reads never rewrite; the setter refuses out-of-range (`limit-out-of-range`) and assigns a new object on DBState.db. Only growing writes are checked; lowering deletes nothing; delete and shrinking replace stay allowed; the page shows "over limit". Loosening opens the L1 confirm (Q2); cancel writes nothing.
2.12 Delete entry: a confirm lists the referencing workspaces; refs stay and show missing; nothing cascades.

### 3. Config record and references (S2)
3.1 Shape: `UtilityWorkspace.config?: { v: 1, enabledSkills?: SkillRef[], presetId?: string, instructions?: { agentsMd?: boolean, workspaceSkills?: boolean }, ...unknown }`; `SkillRef = { src: 'bundled'|'user', id, hash, version?, at, ...unknown }`. Reserved names (documented, not typed or validated): `enabledMcp` (T5), `hooks` (T7), `folder` (T6).
3.2 Lives in `record.ws` (split.ts:842 `ws: omitFields(plain, ['files'])`; schema keeps `ws` whole). No migration write: absent config = empty; `instructions` default both on (today's MC-3376 behaviour).
3.3 Validation (`workspaceConfig.ts`): at most 64 refs; ids 1..128 chars without `:`; hash 64 lowercase hex; version at most 40; presetId at most 200; config JSON at most 64 KiB. Caps apply to growing writes only. A duplicate ref is refused at write; on read the first is used and the rest kept.
- Whole config unreadable only when `config` is not an object, `v` is not 1, or `enabledSkills`/`instructions` has the wrong container type: object kept verbatim, UI read-only with a notice naming the workspace, run enables nothing, mutators refuse.
- A ref with an unknown `src` or a bad shape degrades only itself to `missing` ("unknown reference"); the rest stays writable.
- Additive fields never bump `config.v`; every mutator spreads the old object, so unknown keys survive.
3.4 Dirty tracking: mutators assign a new `config` on the reactive `DBState.db.utilityWorkspaces[i]`; effect 6a deep-snapshots every top-level key (dbChangeEffects.svelte.ts:261-275). No mutator holds config outside DBState.
3.5 Resolution by `(src, id)`, records only, never throws:
| state | cause | run | UI |
|---|---|---|---|
| ok | entry readable, hash equal | listed | plain |
| updated | hash differs (app update or replace) | listed, follows current content (MC-7212) | badge + "Accept update" |
| missing | no entry, Iris-audience bundled id, unknown src or shape | not sent | badge, kept |
| unreadable | record this build cannot read | not sent | badge, kept |
"Accept update" rewrites the ref's `hash` and `version` to the entry's current values and clears the badge. A ref is removed only by "Remove". Asset damage is found at read time (2.5) and answers a tool or copy error.
3.6 presetId (MC-7216): a task preset id (the Utility screen's `utilitySelection.presetId`; interpretation, Q7). When the user picks the workspace in a conversation with no messages, `applyWorkspacePreset` sets the selection if that task preset exists; otherwise a "preset missing" note shows and `presetId` is kept. A conversation with messages is never changed.

### 4. Registry and Iris (S1)
4.1 Move the 7 files to `src/ts/skills/bundled/<name>/SKILL.md` with static `?raw` imports in registry.ts (as irisSkills.ts:2-8 does today; no glob). Add `.gitattributes` line `src/ts/skills/bundled/** text eol=lf` (precedent lines 8-20) and normalize `\r\n` in code as well, so hashes and goldens are EOL independent (F4).
4.2 Splitter (sync, pure): strip one leading U+FEFF; normalize `\r\n` -> `\n`; the text must start with `---\n`; frontmatter runs to the first line that is exactly `---`; the body is everything after that line's `\n` (one newline consumed, nothing else). No closing fence = not a skill. Reads single-line `name`, `description`, `version`; other keys stay text.
4.3 Audience is set in registry code, never from frontmatter: the 7 Iris entries are `['iris']` only (MC-7214); user entries are always `['workspace']`. `bundledFor('workspace')` feeds sheet, library page, picker and resolver; `bundledFor('iris')` feeds the irisSkills.ts view in today's order. T4 ships no general bundled skill.
4.4 irisSkills.ts keeps `IRIS_SKILLS`, `irisSkillIndex`, `readIrisSkill`, `IRIS_SKILL_LOAD_MAX` as a thin view. I8: each body equals the git-index (LF) text of today's file; descriptions verbatim. Iris skills stay always on (built in, not enabled).
4.5 irisCbsReference.test.ts writer mode (`IRIS_WRITE_CBS_REFERENCE=1`) writes frontmatter + generated body with LF; the check compares the split body with `renderCbsReference`.

### 5. Run assembly and read_skill (S4, after T2 #1265)
- `buildWorkspaceInstructions` gets the resolved refs; after the workspace skill index it adds "Library skills enabled for this workspace. Read one with read_skill before you use it; its scripts are never run." and one `- name: description` line per ok/updated skill, inside the 48 KiB cap and truncation note (MC-3376). `instructions` toggles gate the AGENTS.md and workspace-skill blocks.
- `read_skill({ name, path? })` on `internal:workspace`, class `read` in toolPermission.ts, output capped at READ_FILE_MAX_BYTES, path normalized by paths.ts.
- Resolution scope (F5): only the bound workspace's refs resolved `ok`/`updated` with audience `workspace`. Any other name (Iris entry, non-enabled entry, missing or unreadable ref) answers not-found. Duplicate names among the candidates: the index lists them qualified (`bundled:<name>`, `user:<name>`), a bare name answers `ambiguous` with the qualified names, a qualified name resolves (Q5).
- Advertised only when the bound workspace has at least one candidate, decided from config and records before any body is read; the tool set and `toolLoop.advertised` are fixed before skill text is read. Skill text cannot add a tool, class or grant; `allowed-tools` is ignored; enabling grants nothing; grants stay `(workspaceId, tool)`, device-local, cleared on restore.

### 6. Screens (S5)
WorkspaceManager "Skills" section (rows: name, source, state badge; Remove; Accept update; Copy into workspace through commitWorkspaceChange with its caps and ask-once collision); Add-from-library sheet (one-tap Add/Added); Library page (Import .zip, Import folder where supported, Delete with referencing workspaces, limits with L1 confirm, over-limit line); WorkspacePicker with no workspace: "Library skills and servers need a workspace" + one-tap "New workspace" (MC-7213); preset-missing note. New `language.utility.library.*` keys in en.ts; translator writes 7 locales; localeParity passes in the same PR.

### 7. Cross-ticket
- T2 #1265: S4 edits the choke-point classification table, so S4 lands after T2 merges and rebases on it. Library skills derive no class beyond `read`. MCP class derivation, the StdioOwner discriminant and the MCP entry shape move to T5.
- T3 #1266: workspace ids are UUIDs, never reused, never contain `:`, stable across rename and .rtb restore. Shared files now: versions.ts KNOWN_REQ, manifest.ts ManifestParts, storeImport/importTree/importStream Pick lists, backuplocal.ts, binLeaveOut.ts, dataLeaveOutSheet.ts. All additive; whichever merges second rebases. T4 adds no UNIT_TYPE.
- C2 (T5 vs MC-3375/3413) and C3 (T6 folder) stand as before; nothing is persisted for them in T4.

### Stage order
| stage | content | tier | reviewer | size | device rows |
|---|---|---|---|---|---|
| S1 | registry, splitter, Iris move, .gitattributes | 2 | Sonnet | ~400 | none |
| S2 | config record, resolver, presetId logic | 2 | opus (persisted shape) | ~400 | none |
| S3a | record type, walker in both collectors, req token, .bin export/import, nativeImportPlan, settings-only, leave-out + locales, limits field travel | 2 | opus (req token, sweep keep set, .bin) | ~600 | Note 9: update in place over a main build holding workspaces; data and configs intact |
| S3b | libraryModel, zip/folder import, asset write/read-back, readLibraryEntry, limits validator and enforcement, planZipImport parameter | 2 | opus (asset lifecycle) | ~650 | Note 9: import a synthetic skill zip via the Android picker, restart, Copy into workspace reads it; save time with 200 synthetic records |
| S4 | run index, read_skill, toolPermission | 2 | opus (choke point) | ~350 | none |
| S5 | screens, locales | 2 | Sonnet | ~850 + locales | Note 9 at 360 px: picker create, sheet, library page, zip import, update badge; desktop: folder import |
Order: S1 -> S2 -> S3a -> S3b -> S4 (blocked until T2 #1265 merges; rebase on current origin/main, which changed utilityConversation.svelte.ts and toolLoop.ts in #1274; re-cite lines then) -> S5. S3a needs Q1; S3b and S5 need Q2-Q4.

## Expected files
- S1: new `src/ts/skills/{registry,frontmatter}.ts`; `src/ts/skills/bundled/*/SKILL.md` (moved from `src/ts/iris/skills/*.md`); `.gitattributes`; `src/ts/iris/irisSkills.ts`; `irisSkills.test.ts`, `irisCbsReference.test.ts`; new tests.
- S2: `storage/database.svelte.ts` (types); new `process/utility/workspace/workspaceConfig.ts`; `workspaceModel.svelte.ts`; tests.
- S3a: `database.svelte.ts`; new `process/utility/library/libraryRecord.ts` (validation, asset-name regex, walker); `storage/store2/lists/assetList.ts`; `globalApi.svelte.ts` (getUncleanables); `store2/format/versions.ts`; `store2/codec/manifest.ts`; `store2/codec/split.ts` (token flag); `drive/backuplocal.ts`; `drive/binLeaveOut.ts`; `setting/dataLeaveOutSheet.ts`; `drive/nativeImportPlan.ts`; `drive/storeImport.ts`; `store2/legacy/{importTree,importStream}.ts`; `drive/rtb/settingsFields.ts`; `storage/tests/store2/{sweepParityFixture.ts,sweepParityGuard.test.ts}`; `src/lang/en.ts` + 7 locales.
- S3b: new `process/utility/library/{libraryModel.svelte,libraryImport,libraryRead,libraryLimits}.ts`; `workspace/workspaceZip.ts`; tests.
- S4: `instructionSources.ts`, `mcp/workspaceclient.ts`, `mcp/toolPermission.ts`, `utilityConversation.svelte.ts`.
- S5: `src/lib/Utility/{WorkspaceManager,WorkspacePicker}.svelte`; new `LibrarySheet.svelte`, `LibraryPage.svelte`; en.ts + 7 locales.
- Not touched under R1 (were F1/F8 items of the position route): tree.ts, commit.ts, recoveryPick.ts, treeBytes.ts and the boot FlaggedLeaf kind, baseContent.ts, withStoredFileRefs, fastForward/prepare.ts and advancePrevious.ts, descentTable, refsOf.ts, schema.ts, bodies.ts, resolve.ts, codec/types.ts SkippedItemScope, the `wsf:` label at globalApi.svelte.ts:1212, golden vectors.

## Invariants and compatibility
- I1 A workspace with no config behaves as on main. I2 A config this build cannot read is never rewritten or dropped (MC-350). I3 No store2 codec change: workspace record bytes unchanged.
- I4 A library asset is held by every keep set and carried by the full .rtb while any record (readable or not) names it.
- I5 .bin export carries no `utilityLibrary`, no library asset, no limits, and names the library before writing (MC-774); .bin import keeps the page's library and limits (MC-223).
- I6 No skill text changes tools, classes or grants; `read_skill` reaches only the bound workspace's enabled ok/updated workspace-audience refs. I7 No library record or config holds a secret (no MCP shape in T4).
- I8 Iris bodies equal today's git-index (LF) text; index lines identical. I9 References are never silently dropped; an unknown ref degrades only itself.
- I10 Off never lifts a hard ceiling. I11 No limit change deletes or rewrites data. I12 An unreadable limits value is kept verbatim and enforced as defaults. I13 Iris skills never reach a workspace. I14 Workspace zip import unchanged.
- I15 Once a store has held a library, a build without `skill-library` opens it read-only. I16 A record is written only after its asset reads back with the expected sha.
- MC-175 upstream data untouched; MC-697 no rewrite in T4.

## Acceptance scenarios
A1 old workspace loads, runs, saves unchanged. A2 newer or unknown config (and an unknown ref) kept across save, run, rename, .bin import. A3 enable/remove/accept-update marks the save and survives reload. A4 enabled library skills listed within the cap; `read_skill` returns the body. A5 missing/updated/unreadable refs shown and kept. A6 skill text with `allowed-tools` or injection adds no tool or grant; `read_skill` scope holds. A7 full .rtb round trip restores config, records and assets. A8 .bin export leaves library and assets out with a named warning; .bin import keeps the page's library. A9 settings-only .rtb excludes library and limits. A10 sweep keeps named library assets and collects a deleted entry's asset. A11 an older build without `skill-library` goes read-only; the token is never lowered. A12 Iris equivalent; its skills never listed for workspaces. A13 no workspace -> no enablement; one tap creates and binds. A14 zip and folder refusals listed; same name asks once. A15 changed/off limits govern the next import; hard ceilings hold. A16 lowered limits keep data and block growth. A17 loosening needs a confirm; cancel writes nothing. A18 limits save, travel by 2.9. A19 picking a workspace in an empty chat applies its preset; missing preset noted and kept. A20 a peer tab's library change is merged or raised as a conflict, never overwritten silently.

## Required tests
RR rows: pre-fix base f53034f77, DESIGNED, NOT DEMONSTRATED. CG passes before and after unless stated. NG new rule or API, not runnable before. DG diagnostic.
| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 | A1 | CG | passes before | real encoder, workspace without config; formatGoldenVectors unchanged |
| T2 | A2 | CG | passes before (main keeps `ws.config`) | real encoder with `config: { v: 2, zz: [1] }`; save, rename, .bin import; deep-equal |
| T3 | A2 | NG | n/a | `v: 2`: UI model read-only, run enables nothing, mutators refuse |
| T4 | A2 | NG | n/a | ref with `src: 'zz'` and one with no hash beside a good ref: only those two missing; config writable; additive key kept, v stays 1 |
| T5 | A3 | NG | n/a | page harness (workspaceModel tests): enable, remove, Accept update (hash rewritten, badge cleared) each mark the save |
| T6 | A4 | NG | n/a | buildWorkspaceInstructions: cap, truncation note, toggles |
| T7 | A5 | NG | n/a | deleted id, changed hash, unreadable record, Iris id: states, refs kept, no throw |
| T8 | A6 | NG | n/a | user skill with `allowed-tools: [write_file]` and injection body: advertised set equals the config-derived set; read_skill advertised iff one candidate |
| T9 | A6 | NG | n/a | read_skill: Iris name, non-enabled entry, missing ref -> not-found; duplicate name -> `ambiguous`, qualified name resolves; path normalized; output capped |
| T10 | A7 | RR | base `collectConfigAssets` has no library walker, so the referenced set lacks the asset; assertion fails | real encoder (db with one record naming `assets/sk-...`), exportClosure, then restoreBuild + assemble: records and asset bytes equal |
| T11 | A10 | RR | base keep set does not hold the asset; `holds` assertion fails | real `buildClosureAssetKeepSet` over a real encoded tree via the real backend kit (no stubbed reader), records readable and unreadable; then remove the record, commit, drop retention: asset is a candidate (sweepParityGuard D4 restore-point pattern) |
| T12 | A10 | NG | n/a (expected field list extended) | sweepParityGuard: fixture adds a library record; recorder list adds `.utilityLibrary` |
| T13 | A11 | RR + NG | base manifest of a db with a record has no `skill-library`; assertion fails. NG legs: a reader without the token goes read-only (REQ_WORKSPACES test pattern); emptying the library keeps the token | real encoder |
| T14 | A8, A18 | RR | base plain copy keeps `utilityLibrary` and `utilityLibraryLimits`; `not.toHaveProperty` fails | exportWorkspacesBin harness |
| T15 | A8 | RR | base asset listing keeps the `sk-` key; assertion fails | backuplocalPackAssetSkip pattern |
| T16 | A8 | NG | n/a | leave-out summary `skillLibrary` names entries; sheet label (exportLeaveOutSheet pattern) |
| T17 | A8, A18 | RR | base import loses the page's library and limits; assertion fails | storeImportThemePacks harness, tree and stream paths, .bin carrying its own key |
| T18 | A8 | RR | base classifies `sk-<64hex>.risuskill` as `asset`; assertion fails | nativeImportPlan unit |
| T19 | A9 | CG | passes before (allow-list) | settingsExcludesWorkspaces pattern |
| T20 | A13 | NG | n/a | WorkspacePicker: create and bind in one tap |
| T21 | A14 | NG | n/a | zips from `zipSync` as exportWorkspaceZip writes (MC-329): binary, encrypted, oversize, no SKILL.md, bad name, bundled and Iris name, `audience` key as text, replace keeps id -> ref `updated` |
| T22 | A14 | NG | n/a | folder File list: same refusals, sizes checked before read |
| T23 | A14 | NG | n/a | write order: record only after read-back; mismatch -> no record; store limit seam set small -> `entry-too-large-for-store` before write; control-character file stored at raw size |
| T24 | A4 | NG | n/a | readLibraryEntry: absent asset, sha mismatch, content-hash mismatch, good |
| T25 | A12 | CG + NG | CG: golden captured at base over LF-normalized bodies (sha256 per body, exact index lines); irisPrompt/irisSkills/irisCbsReference green. NG: every Iris audience exactly ['iris'] | moved files |
| T26 | A12 | NG | n/a | splitter: CRLF and LF give the same fields and body; one newline consumed after the fence; BOM; no closing fence refused; bundled hash equal for CRLF and LF |
| T27 | A12 | DG | n/a | splitter vs `yaml` on every bundled file |
| T28 | A12 | NG | n/a | writer mode composes frontmatter + body (writer function seam to a temp path) |
| T29 | A15 | NG | n/a | limits table: v 2, bad types, off; per limit over refused, raised ok, off -> hard, above hard refused |
| T30 | A16 | NG | n/a | lowered: kept, growth refused, delete and shrink ok |
| T31 | A18 | NG | n/a | setter from absent marks the save |
| T32 | A18 | CG | passes before | real encoder: limits `v: 2` with unknown keys verbatim |
| T33 | A17 | NG | n/a | component: cancel leaves db, no save mark |
| T34 | I14 | CG + NG | CG: workspaceZip tests pass unchanged. NG: a 2 MiB file accepted at library limit 4 MiB, refused for workspaces, in method 0 and method 8 entries, with the limit in the message | zipSync fixtures |
| T35 | A20 | CG | passes before (any config field merges) | fast-forward prepare over real encoded trees: peer changes `utilityLibrary`, mine unchanged -> taken; both changed -> conflict `config:utilityLibrary` |
| T36 | A19 | NG | n/a | applyWorkspacePreset: empty chat applies, missing preset notes and keeps, non-empty chat unchanged |
| T37 | A5 | NG | n/a | delete entry: confirm lists referencing workspaces; refs become missing |
No boot-read, import-rejoin or descent-table test: R1 has none of those sites (records are config-root fields; files are assets).

## Mutants to kill
| id | mutant | test that must fail |
|---|---|---|
| M1 | config mutator writes a detached copy, not DBState (F6: in-place half dropped as equivalent) | T5 |
| M2 | drop the walker from collectConfigAssets | T10, T11, T12 |
| M3 | drop the walker from getUncleanablesSync | T12 |
| M4 | walker skips unreadable records | T11 |
| M5 | omit `skill-library` | T13 |
| M6 | lower the token when the library empties | T13 |
| M7 | remove `delete plain.utilityLibrary` | T14 |
| M8 | remove `delete plain.utilityLibraryLimits` | T14 |
| M9 | drop the `sk-` filter from the .bin asset listing | T15 |
| M10 | drop the leave-out entry | T16 |
| M11 | drop the page keep in importTree | T17 |
| M12 | drop the nativeImportPlan skip | T18 |
| M13 | config `v: 2` normalized or rewritten | T2, T3 |
| M14 | an unknown ref makes the whole config unreadable | T4 |
| M15 | resolver drops a missing ref | T7 |
| M16 | read_skill resolves against the whole library | T9 |
| M17 | read_skill reaches an Iris entry | T9 |
| M18 | duplicate name silently takes the first | T9 |
| M19 | read_skill always advertised, or by text | T8 |
| M20 | Accept update leaves the hash | T5 |
| M21 | hash over raw CRLF text | T26 |
| M22 | splitter consumes two newlines after the fence | T25, T26 |
| M23 | an Iris description or body changes | T25 |
| M24 | index escapes the 48 KiB cap | T6 |
| M25 | record written before read-back | T23 |
| M26 | store asset limit check removed | T23 |
| M27 | content-hash check on read removed | T24 |
| M28 | user limit ignored / off lifts hard / bad field -> hard | T29 |
| M29 | read rewrites limits | T32 |
| M30 | lowering trims or blocks delete / non-growing write checked | T30 |
| M31 | limits setter on a detached copy | T31 |
| M32 | L1 cancel writes | T33 |
| M33 | per-file parameter ignored in method 0 or method 8 | T34 |
| M34 | Iris entry gets 'workspace' / audience parsed from frontmatter | T25, T21 |
| M35 | preset applied in a non-empty chat | T36 |

## Risks and trade-offs
- Config-root growth: about 0.5 KB per record, rewritten with every settings save (200 records about 100 KB; 1,000 about 500 KB). Measured by the S3b Note 9 save row. This replaces the F9 manifest cost.
- Per-read memory: `read_skill`/copy reads a whole entry (at most 100 MiB unpacked when limits are off). A failure is a tool error, never a boot failure.
- The req token makes older builds read-only for good once a library existed (Q1).
- Theme packs have the same older-build sweep exposure without a token: an observation for lane A, not T4 scope.
- Folder import may be missing in the Android WebView: hidden there; S5 diagnostic.
- S4 waits on T2. T3 shares additive edits.

## Rewrite alternative
Not proposed for T4. The verdict's Simpler path names a structural cause (per-position knowledge duplicated across descent tables, boot read, rejoin and fast-forward); R1 does not touch that subsystem. Deriving TREE_READ_TYPES, DESCENT and PATH_TYPES from one position table with a position-level guard fits T3, which adds a store2 shard type: Open item O3.

## Simpler path
R1 is the simpler path: no store2 format file except one additive req token, no codec, no golden vector. The reviewer's option 1 (R2) was weighed and rejected (older-build display and write risk, eager file units); option 2 belongs with T3 (O3).

## Finding dispositions
| F | disposition | where |
|---|---|---|
| F1 | ACCEPTED; resolved by the route change: no manifest position, so no per-position sites; real keep-set-over-real-tree test added; P3 corrected | 1, 2.6, T10, T11, Expected files "not touched" |
| F2 | ACCEPTED; dissolved: library text never enters the encoder or chunk memo | 2.4 |
| F3 | ACCEPTED: raw-byte asset, check against `storeAssetLimitBytes()`, control characters refused in record text | 2.1, 2.4, T23 |
| F4 | ACCEPTED: .gitattributes rule plus normalization, exact splitter, writer mode | 2.3, 4.1, 4.2, 4.5, T25, T26, T28 |
| F5 | ACCEPTED: resolution scope and ambiguity rule | 5, T9, Q5 |
| F6 | ACCEPTED: M1 keeps only the detached-copy half | M1 |
| F7 | ACCEPTED; ruled by MC-7216 after Gate 1 | 3.6, T36, Q7 |
| F8 | ACCEPTED: static imports; method 0 branch and messages; folder path; unreadable semantics; leave-out sheet included; `wsf:` label, SkippedItemScope and FlaggedLeaf not needed under R1; S4 rebase | 2.1, 2.9, 2.10, 4.1, stage order |
| F9 | ACCEPTED; moot under R1; config-root cost stated | Risks |
| F10 | ACCEPTED: open questions listed, L3 asked after F2/F3 | Q2-Q4 |

## Premises
| id | premise | status |
|---|---|---|
| P1 | `ws` kept whole | REOPENED split.ts:842; G1 confirmed the rest |
| P2 | unknown req -> read-only, deletes nothing | REOPENED versions.ts:4-12, 26-43; manifest.ts:48-60, 84-93 |
| P3 | (corrected) REFS_TABLE drives the .rtb walk and the mark's manifest level only; parent descent is per position | INHERITED from Gate 1 F1; avoided by R1 |
| P4 | effect 6a covers new top-level keys and nested writes | REOPENED dbChangeEffects.svelte.ts:261-275 |
| P5 | config-root asset refs reach `al:config` and the .rtb referenced set | REOPENED split.ts:1832-1833, assetList.ts:180-225, exportClosure.ts:134-158, 360-370 |
| P6 | sweep candidates are all listed assets not kept; keep = lists + residentRefs | REOPENED sweep/run.ts:334-377, keepSet.ts:221-268, maintenance.ts:87 |
| P7 | whole-bytes read and asset limit | REOPENED nodeHttpStore.ts:1275-1289, tauriFilesStore.ts:184-197, assetLimit.ts:29-39, nodeBodyLimit.ts:8-16 |
| P8 | theme-pack pattern sites | REOPENED packRefs.ts, install.ts:99-121, backuplocal.ts:292-330, 440-446, storeImport.ts:706-711, importTree.ts:263-279, nativeImportPlan.ts:83, settingsFields.ts:189-209, binLeaveOut.ts, dataLeaveOutSheet.ts:67-71, 121-122, sweepParityFixture.ts:54, 84 |
| P9 | config-field fast-forward merge | REOPENED prepare.ts:926-975; split.ts:62-72 |
| P10 | Iris static imports and EOL | REOPENED irisSkills.ts:1-40; `git ls-files --eol` i/lf w/crlf for 7 files; .gitattributes eol=lf precedent |
| P11 | planZipImport limit sites | REOPENED workspaceZip.ts:1-18, 209, 264, 300-350 |
| P12 | Utility uses task presets | REOPENED utilityConversation.svelte.ts:69-72, 222-230 |
| P13 | T2 open, no open PRs | REOPENED `gh issue view 1265` OPEN; `gh pr list` empty |
| P14 | tools fixed before text; stdio owner; grants device-local | INHERITED (G1 P9-P11 at base); S4 re-verifies after rebase |
| P15 | MC-6898 Iris rules; webkitdirectory support | INHERITED FROM SIZING; webkitdirectory unverified |

## Open product questions
- Q1 (persisted format, approval matrix): adopt R1: config-root records + one zip asset per entry `assets/sk-<sha256>.risuskill` + req token `skill-library`, accepting that older builds open a profile that has held a library read-only. Recommended: yes.
- Q2 (L1 notice): confirm when limits go off or above a default, naming larger storage and .rtb, slower reads of big skills, and the remaining hard ceilings; a persistent line while loosened. Recommended: yes.
- Q3 (L2 travel of `utilityLibraryLimits`): full .rtb carries it, settings-only excludes it, .bin drops it silently, .bin import keeps the page's value. Recommended: yes.
- Q4 (L3 hard values): the 2.11 hard column (no total ceiling; 1,000 entries; 100 MiB / 10,000 files per import; entry zip within the store's asset limit). Recommended: yes.
- Q5 (error behaviour): duplicate enabled names are listed qualified and a bare name answers `ambiguous`. Recommended: yes. Alternative: refuse enabling a second same-name skill.
- Q6 (scope): adjustable workspace caps as a separate ticket. Recommended: yes.
- Q7 (MC-7216 detail): the remembered preset is a task preset (the Utility screen's selection). Recommended: yes.

## Open items
- O1 S5 diagnostic: does `<input webkitdirectory>` work in the desktop Tauri webview and the Android WebView?
- O2 Orchestrator: confirm no in-flight ticket edits the S3a shared files (T3 especially) before S3a starts.
- O3 Lane A: consider a T3-side bounded refactor deriving the three descent tables from one manifest-position table with a position-level guard (Gate 1 Simpler path 2).
- O4 Lane A observation: theme-pack assets have no req token against older-build sweeps (B); not T4 scope.
- O5 Copy this file to Agents/stages/1267/PLAN.md (designer has no repository write).

## Artifacts
This file only: C:/Users/yor42/AppData/Local/Temp/risu-1267-design3/result.md. No repository writes. Commands: read-only `git log`, `git ls-files --eol`, `gh issue view 1265`, `gh pr list`; source reads as cited.


---
# AMENDMENT 2 (Gate 1 round 2, F11-F20; MC-7220, MC-7221)

Base f53034f77; unnamed sections as rev 2; new RR legs DESIGNED, NOT DEMONSTRATED; R1 kept (MC-7217).

## Summary
F11 copies the install.ts transaction; F12 reads ignore user limits; F13 yaml 2.9.1 frontmatter, Iris descriptions single-quoted; F14-F20 wording. New questions N1, N2.

## Requirements and scope
Unchanged except N2.

## Approach and stages (replacement text)
- Header: "Binding rulings: MC-7210..7219 (MC-7217 R1 plus `skill-library`; MC-7218 limits; MC-7219 qualified names and task preset)".
- Summary item 6: "Q1-Q5 and Q7 are ruled by MC-7217..7219; Q6 is a scope note; open: N1, N2."
- Q refs: section 1 Q1 and 2.7 Q1 -> MC-7217; 3.6 Q7 and 5 Q5 -> MC-7219; 2.11 Q4 -> MC-7218.

**2.4 (replace), import transaction, after install.ts:198-230.**
1. Before intake, three guards: `refusalWhileOtherWork()` (busy, with ignoreDialogWaits; `restoreInProgress()`), `pageIsReadOnly()`, and `utilityLibrary` neither undefined nor an array (`listUnreadable`).
2. Intake, then the same-name confirm.
3. The guards again, synchronously, then `withBusy('skillLibrary', write)` (new BusyKind). Busy also stops a sweep (maintenance.ts:92) and a .bin load (backupWorkGuard.ts:25-33).
4. Write: zipSync, store-limit check, `saveAsset`, read-back. The sha must equal the stem (no limits); otherwise `filesDamaged`.
5. Synchronously, on the LIVE list:
   - a non-array list answers `listUnreadable`;
   - re-find the replace target by id; if it is gone and another readable user record now has the name, `listChanged`;
   - re-check entries and totalBytes (`overLimit`);
   - update in place as install.ts:173-190 does, so unreadable records stay verbatim;
   - never write a list read before an await.
6. On success, `requestSaveNow()`. A late refusal leaves an orphan the sweep reclaims.

**2.12 (replace), delete.**
Guards; confirm; guards again; re-find by id on the live list (gone: `changed`), splice in place, `requestSaveNow()`. Unreadable records can be deleted.

**3.x: enable, remove, Accept update, presetId.**
- No await: find the workspace and read the record hash on the live lists in one synchronous step.
- Refuse while restoring or read-only.
- A future confirm re-finds after it.
- The limits setter re-checks the guards after L1, then spreads the live value.

**2.5 (replace), reads ignore user limits.**
- `readLibraryEntry` (Copy): stem check, `planZipImport` with per-file `ZIP_UNPACKED_LIMIT` (100 MiB hard ceiling; workspaceZip.ts:16), full content-hash recompute.
- `read_skill`: zip sha != stem -> `damaged`; `unzipSync(zip, { filter: f => f.name === path })` inflates only that file (fflate 0.8.3); fatal UTF-8 decode, capped.
- The memo holds verified zip bytes.

**4.2 (replace), frontmatter.** The fence splitter is unchanged. The block is parsed with yaml 2.9.1 (package.json:95):
- `parseDocument(block, { schema: 'core', uniqueKeys: true })`.
- Refuse on `errors.length > 0`. Never use `logLevel: 'silent'`, which drops errors (public-api.js:72-77).
- Then `toJS({ maxAliasCount: 100 })`.
- Named refusals:
  - `frontmatter-not-map`;
  - `frontmatter-field-type` (name or description missing or not a string);
  - `bad-name` / `bad-description` (2.1 rules after N1).
- Other keys stay text.
- Static import (sync registry).

**4.1 (add) and 4.4 I8 (replace).**
- An Iris file starts `---\nname: <name>\ndescription: '<text>'\n---\n`. No description has `'`; writer mode doubles `'`.
- I8: the parsed description equals today's irisSkills.ts string; bodies are unchanged.

**2.9 (add, F18).** Leaf `library/libraryRefs.ts` (packRefs pattern):
- `LIBRARY_ASSET_NAME = /^sk-[0-9a-f]{64}\.[a-z0-9]{1,16}$/`;
- `LIBRARY_ASSET_KEY = /^assets\/sk-[0-9a-f]{64}\.risuskill$/`;
- `isLibraryAssetName(s)`: basename after the last `/` or `\`, lower-cased, tested against the name form (case folded as in packRefs.ts:14-21);
- the walker.

nativeImportPlan.classify skips these beside `pack`; Rust is unchanged.

**2.11 confirm (replace; MC-7218 reading).**
- L1 opens when an edit sets any limit above its current effective value, or turns enforcement off. Lowering or keeping a value never asks.
- The "loosened" line shows while enforcement is off or any limit is above its default.

**Stage order, last sentence (replace).** "S3a needs no further ruling. N1 gates the S3b intake; N2 gates the folder path."

F20: S2 takes the record type and the pure reader `libraryRecord.ts` (no Database field, no writer). Its resolver takes the raw list; until S3a the app passes none, so user refs are `missing` (none exist before S3b).

## Expected files (add)
- S1: `skills/frontmatter.ts`.
- S2: `library/libraryRecord.ts`.
- S3a: `library/libraryRefs.ts`; optionally a `sk-` row in nativeCopyVectors.ts beside :167.
- S3b: busyActions.ts; `libraryImport.svelte.test.ts` (pattern: install.svelte.test.ts).

## Invariants and compatibility (add)
- I17: no list is written from a pre-await read, and a non-array container is never written.
- I18: reads never use user limits.
- I8 as replaced.

## Acceptance scenarios (add)
- A21: an import or delete racing a restore, busy work or a list change loses no record.
- A22: lowering fileBytes leaves entries readable.
- A23: quoted and folded descriptions import parsed.

## Required tests (add/amend)
T10, T11 and T13-T18 use literals (`'skill-library'`, `'assets/sk-'+64hex+'.risuskill'`, the field names on `Obj` fixtures) and base APIs only, so the base failure is an assertion (chatDraftsKind.test.ts:27-36). T18 adds an `SK-` leg.

| id | sc | class | base failure | fixture |
|---|---|---|---|---|
| T13b | A11 | a NG, b RR | b: base lands the file's `utilityLibrary`; `hasOwn` false fails | rig of chatDraftsImportToken.test.ts:93-117. a: page library and .bin key: page list and token kept. b: no page library: no key, no token |
| T38 | A21 | NG | n/a | busy, restore run or read-only refuses before intake; busy begun during the confirm refuses at the second check, no asset |
| T39 | A21 | NG | n/a | write paused: push B and a `{v:2}` record onto the live list, both kept verbatim; same-name push gives `listChanged`; cap gives `overLimit`; `requestSaveNow` spied |
| T40 | A21 | NG | n/a | `{v:9,items:[]}`: import and delete answer `listUnreadable`; JSON equal; no save mark |
| T37+ | A21 | NG | n/a | insert before the target during the confirm: the right id goes; target gone: `changed`; refused while restoring |
| T30+ | A22 | NG | n/a | 900 KiB file, then fileBytes 64 KiB: `readLibraryEntry` and `read_skill` answer |
| T24+ | A4 | NG | n/a | stem mismatch gives `damaged`; only the requested file is inflated |
| T26+ | A23 | NG | n/a | `"..: .."`, `''`, `>-`, `>` (trim); `\|` multi-line, duplicate key, plain ": " and `name: 123` refused, each with its reason |
| T21+ | A23 | NG | n/a | zipSync zips (MC-329) with quoted and folded descriptions |
| T27 | A12 | CG, must pass; no frontmatter at base | n/a | yaml parse of every bundled file equals the base golden of IRIS_SKILLS |

## Mutants to kill (add; test that must fail)
M36 drop the second guard check (T38); M37 write from the pre-await snapshot (T39); M38 drop unreadable records (T39); M39 non-array list as empty (T40); M40 delete by pre-confirm index (T37); M41 read with user fileBytes (T30); M42 no stem check (T24); M43 yaml errors ignored (T26); M44 description from the raw line (T26, T27); M45 no case fold on `sk-` (T18); M46 limit re-check on the pre-await list (T39).

## Risks and trade-offs (replace two lines, add two)
- **Config root (F15).** Worst case per record: description 1,500 B (500 units x 3 B), source 600 B, other fields about 400 B. That is about 2.5 KB per record and 2.5 MB at the 1,000 ceiling. Rewritten every settings save, snapshotted by effect 6a (dbChangeEffects.svelte.ts:264-272); accepted by MC-7215/7218. S3b Note 9 row: limits off, 1,000 synthetic max-size Korean records against 200; measure save time and config size.
- **Per-read memory (F16).** With limits off, a Copy (up to 100 MiB unpacked, plus the zip, plus UTF-16) can crash the Note 9 renderer, not merely fail. `read_skill` inflates one file. The L1 notice names the crash.
- **F19 known limitation (PR body line).** `saveAsset` keeps an existing key (globalApi.svelte.ts:410-421). A damaged `sk-` file fails re-imports of the same bytes with `filesDamaged` until a sweep, as for theme packs.
- **Bundle.** Static yaml grows the registry chunk; S1 records it (TODO(evidence)).

## Rewrite alternative
Not required; Simpler path 1-3 adopted.

## Finding dispositions
| F | disposition |
|---|---|
| F11 | ADDRESSED: 2.4, 2.12, 3.x, T37-T40, M36-M40, M46 |
| F12 | ADDRESSED: 2.5, T30, M41 |
| F13 | ADDRESSED, option (a): 4.1, 4.2, I8, T21, T26, T27, M43-M44 |
| F14 | ADDRESSED: header, summary, 2.11, stage order |
| F15 | ADDRESSED: Risks (my count 2.5 KB, above 1.5-2 KB) |
| F16 | ADDRESSED: Risks, 2.5, T24, M42 |
| F17 | ADDRESSED: T13b, literals |
| F18 | ADDRESSED: 2.9, T18, M45 |
| F19 | ADDRESSED: known limitation |
| F20 | ADDRESSED: type into S2 |

## Premises
REOPENED at the lines cited above (install.ts, busyActions.ts:134-182, restoreInProgress.ts:60-73, storeImport.ts:560-585 and 778-790, workspaceZip.ts, yaml, fflate, irisSkills.ts, packRefs.ts, nativeImportPlan.ts:71-87). Rest INHERITED.

E2 (executed, scratch probe.cjs on yaml 2.9.1): the 7 single-quoted Iris descriptions parse equal; `>-` folds; `>` adds `\n`; `version: 1.0` gives 1; duplicate key and plain ": " throw.

## Open items
- **N1 (error behaviour).** Recommended:
  - trim the description's ends and refuse inner line breaks;
  - ignore a non-string `version`;
  - refuse a frontmatter block over 64 KiB.
- **N2 (scope, MC-7210).** Recommended: defer folder import until O1 confirms webkitdirectory works; T4 ships zip only.
- Q list replaced by MC-7217..7219; Q6 scope note; O1-O4 unchanged.

Artifacts: this file, scratch probe.cjs; no repo writes.


## AMENDMENT 3 (T2 #1265 interface; MC-7222)

Base f53034f77; T2 plan from origin/claude/1265-plan. DESIGNED, NOT DEMONSTRATED. Deny list: MC-7197.

## Summary
Accept T2 requests except stdio owner kind (to T5). Deny fields live in `ws.config` and ship in S2. No req token, no migration, no codec change. Editor in S5, after T2 S2a.

## 1 Requests and shape
- Stable id: ACCEPT, already true (`crypto.randomUUID`, workspaceModel.svelte.ts:43,130; rename in place :135-141).
- Enablement: ACCEPT as `view.enabled`; mcp/hooks/folder false in T4.
- Folder hint and forbidden contents: ACCEPT (I19-I24). T4 defines no folder and never reads reserved keys.

Shape (S2, workspaceConfig.ts): `config.denyTools?: string[]`, `config.denyPaths?: string[]`. Additive, so `v` stays 1; absent = []; nothing written (MC-350).
- Tool entry `^[A-Za-z0-9_./-]{1,128}$` (name or class id). ASCII case-insensitive match on name, per-call class and base class.
- Path entry, 1..256 units, at most 32 `/` segments; a segment is `**` or text with `*`.
  - Refused: `**` inside a segment; leading `/` or `./`; trailing `/`.
  - The pattern with `*` replaced by `x` must pass `normalizeWorkspacePath` unchanged (paths.ts:37-86). That refuses `\ ? : < > |`, controls, dot and empty segments, and reserved names.
  - Paths can never hold `*` or `?` (paths.ts:25).
  - Match on `workspacePathKey` (NFC, lower case; paths.ts:89). `*` stays in one segment, `**` covers 0+ segments, and a match covers everything below it. Iterative matcher; no RegExp built from an entry.
- Write caps: 64 per list, no case-folded duplicates; config 64 KiB (3.3).
- Read rules:
  - A non-string or out-of-grammar entry is kept verbatim and sets `denyAll` for its own list.
  - More than 1,024 entries: `denyAll` for that list.
  - A deny field that is not an array makes the config unreadable (3.3): both lists denyAll.
  - Never an empty list.
- Mutators:
  - `addDenyEntry(ws, 'tools'|'paths', s)` refuses with `bad-entry`, `duplicate`, `too-many`, `config-unreadable`, `restoring` or `read-only`.
  - `removeDenyEntry(ws, list, index, expected)` refuses with `changed` if the live entry differs.
  - Both spread the config, keep unknown keys and entries verbatim, and assign a new `config` on the live record (effect 6a).
- Travel unchanged: full .rtb via `record.ws` (split.ts:842); `.bin` export drops workspaces (backuplocal.ts:295); `.bin` import keeps the page's (importTree.ts:269-271); settings-only excludes them.
- Older readers keep `config` whole (T4 T2 CG), so rules return intact. A pre-T2 build has no gate, and read-only blocks writes, not model reads, so a token could not enforce. The list is the user's narrowing against the model. No token. A later grammar widening makes an older T4 build deny the scope (fails closed).

## 2 Policy view
Leaf workspacePolicy.ts holds three functions:
- pure `policyViewOf(id, record)`;
- `getWorkspacePolicyView(id: string|null)`, one synchronous live read;
- `denyPathMatches(view, path)`.

The view is frozen: `{workspaceId, state: no-workspace|ok|missing|unreadable, denyTools, denyPaths, denyAllTools, denyAllPaths, unparsable, enabled:{skills, mcp:false, hooks:false, folder:false}}`.
- Null id gives an empty view (T2 fallback a).
- Missing, unreadable or an exception gives deny-all both lists with skills false; it never throws.
- `denyPathMatches` is true when denyAllPaths is set or the path does not normalize.
- No memo.
- Callers: T2's gate on every call, its run owner and `resolveFolderBinding`. T2 owns the one warning.

## 3 Editing UI
Recommended: a minimal editor in T4 S5 WorkspaceManager.
- Add and Remove, with refusal reasons; an unparsable row shows raw with Remove; read-only while the config is unreadable.
- T4 owns the strings; the translator writes the 7 locales; localeParity in the same PR.
- S5 waits for T2 S2a. T2 S6 is only i18n and device rows, so using it would add a second WorkspaceManager writer.

## 4 Conflicts
- K1 T2 names `skills,mcp,hooks,folder`; the record keeps `enabledSkills` and the reserved `enabledMcp`, `hooks`, `folder`. The view maps them; the fields sit in `ws.config`.
- K2 Order: T4 S2 before T2 S2a (otherwise fallback a plus a follow-up); T4 S4 after T2 S1 and S2a; T4 S5 after T2 S2a.
- K3 T2's table has no `read_skill` row. Unlisted means `unknown`, and TS-5 fails. T4 S4 adds `read_skill -> read` in toolCapability.ts and the candidate condition in `advertisedFor`, both T2 files, instead of editing toolPermission.ts.
- K4 Leaf `skill.md` covers the loader (instructionSources.ts:131) and the SKILL.md that Copy writes. T4 adds no instruction name (Q5).
- K5 `search_files` (no prefix) and `list_files` return denied content and names (workspaceclient.ts:20-51); the gate checks arguments only. T2 must filter results (Q3).
- K6 Shared: utilityConversation.svelte.ts, instructionSources.ts (TS-15 green), en.ts; no KNOWN_REQ overlap.
- K7 (C3) T4 adds no path that creates or replaces a workspace record from a file.

## 5 Stages, tests, mutants
Sizes: S2 ~400 -> ~650 (opus: persisted shape, gate matcher); S4 +20; S5 +150 plus locales. All rows NG unless marked.
| id | assertion |
|---|---|
| T41 | non-string, bad char, 129 chars, 1,025 entries -> denyAllTools; entries verbatim |
| T42 | accept `secrets`, `**/*.env`, `*.key`, `**`; refuse with reason `/a ./a a/ a//b .. a\b a?b *** a** con`, a control char, a lone surrogate, 257 units |
| T43 | `secrets` matches `Secrets/A.txt`, not `secretsx`; `*.key` not `a/x.key`; NFD path; unnormalizable path true; 32x255 worst case finishes |
| T44 | null or missing id, v:2, string `denyTools`, one bad path (paths only), `enabledMcp` key ignored, throwing Proxy: never throws, frozen |
| T45 | page harness: add and remove mark the save; every reason; unknowns byte-equal; `changed` |
| T46 | CG, passes before: real encoder with deny entries `{x:1}` and `future-class`; save, rename, .bin import and full .rtb deep-equal |
| T47 | T2 row 20: restored name kept, counted, present after add and save |
| T48 | fuzz: adding an entry never flips a match or denyAll to false |
| T49 | S4: TS-5 green with read_skill; `denyTools:['read_skill']` refused by the real gate and view |
| T50 | S5 editor (jsdom); localeParity CG |

Mutants -> test that must fail:
- M47 unparsable tool entry ignored -> T41, T44
- M48 unparsable path entry ignored -> T42, T44
- M49 wrong container read as [] -> T44
- M50 missing id gives an empty view -> T44
- M51 view throws -> T44
- M52 case-sensitive match -> T43
- M53 no folder coverage -> T43
- M54 `**` spans one segment -> T43
- M55 `*` crosses `/` -> T43
- M56 non-NFC compare -> T43
- M57 unnormalizable path gives false -> T43
- M58 unknowns dropped -> T45, T47
- M59 detached copy -> T45
- M60 mcp read from record -> T44
- M61 add while unreadable -> T45
- M62 no read ceiling -> T41

Invariants:
- I19 Narrowing only and monotone; no allow field.
- I20 Unreadable never means empty.
- I21 Reserved keys are never read.
- I22 Entries are kept verbatim.
- I23 The view never throws.
- I24 No deny data in .bin or the settings-only .rtb.

## Premises
- REOPENED: paths.ts:1-91, workspaceModel.svelte.ts:43,120-154, database.svelte.ts:1746-1759, workspaceclient.ts:20-89, toolPermission.ts:18,83-84, instructionSources.ts:107-141, backuplocal.ts:295, importTree.ts:263-271, T2 PLAN, MC-7190..7198.
- INHERITED from rev 2: split.ts:842, effect 6a, workspace fast-forward.

## Open product questions (recommended answer first)
- Q1 An unparsable entry or over-ceiling list denies its whole scope with one warning. Ignoring it would fail open.
- Q2 The user may remove an unparsable entry, which is shown raw.
- Q3 Denied paths are also hidden from list_files and search_files (T2).
- Q4 The path grammar in section 1 (case-insensitive, covers the folder's contents, no `?`, brackets, braces or negation).
- Q5 Files copied beside SKILL.md stay ordinary for MC-7190.
- Q6 Unreadable config: T2 advertises no workspace tools and shows a hint.

## CONFLICTS for lane A
K2, K3, K5, the stdio owner kind (to T5), K6.

Artifacts: this file, scratch t2plan.md, t2mc.md; no repo writes.


## AMENDMENT 4 (lane A rulings X1, X2; MC-7223)

Supersedes the limits encoding in 2.11 and the silent drop in the `.bin` export bullet (section 3).
- X1 Limits encoding: `db.utilityLibraryLimits` is a plain object of per-key non-negative integers `{ fileBytes?, entryFiles?, entryBytes?, entries?, totalBytes? }`. Absent key = default. `0` = that limit is off. No `v` wrapper and no `enforce` flag. Unknown keys kept verbatim; a non-integer, negative or non-object value is kept verbatim and that key (or the whole object) is enforced as defaults (I12). Hard ceilings still apply when a limit is 0 (I10). Matches T3 (#1266) encoding. L1 confirm opens when a key is raised above its effective value or set to 0. The "loosened" line shows while any key is 0 or above its default. G7 becomes: after L1, re-read live limits and refuse (`limitsUnreadable`) unless it is a plain object. Tests T13/T21-class limit tests assert the new encoding; floors from the 2.11 table apply to non-zero values.
- X2 `.bin` export to upstream: do not delete workspace configuration silently. The leave-out warning (before export starts) names the left-out workspace configuration (workspaces with a `config`: count and names) in addition to the skill library entry. `.bin` still carries no `config`, `utilityLibrary` or `utilityLibraryLimits`. Implement in S3a beside the `skillLibrary` leave-out kind (new kind `workspaceConfig` in binLeaveOut.ts, label in dataLeaveOutSheet.ts, string in en.ts plus 7 locales). Test: leave-out summary names workspaces that carry a config; none listed when no workspace has one. I24 reworded: no deny or config data in the `.bin` or the settings-only `.rtb`, and the `.bin` warning names it.


## CARRIED IMPLEMENTATION CHECKLIST (Gate 1 round 3 [EDITORIAL] items; implementers apply, reviewers check)

- G1 Delete by identity on the live list, so an id-less unreadable record is deletable.
- G2 Catch the `toJS` alias throw as `frontmatter-invalid`; refuse a header over 64 KiB.
- G3 After the write, any same-name readable user record other than the replace target gives `listChanged`; the overLimit re-check reads live limits and excludes the replaced record.
- G4 Header range is MC-7210..7223; folder import deferred (MC-7220), zip only.
- G5 Wording fixes: read back by sha (2.2); stale S3a `libraryRecord.ts` line; stage sizes; T27 class label.
- G6 `.bin` import keeps a defined page container verbatim (a non-array container survives).
- G7 See Amendment 4.
- G8 "Keep" in the same-name ask means keep the existing entry, nothing imported.


## AMENDMENT 5 (Gate 1 round 4 response to review 1267-gate1d: S1, S2, E1-E9; MC-7223 extended)

Supersedes the Amendment 4 X2 implementation sentence and the matching parts of 2.9, Q3, I5, I24, T16, T29, T32 and 2.11 where they differ.
- S1 Per-kind fallback: `confirmOmitSkillLibrary` joins the per-kind chain at backuplocal.ts:1125-1135, so a null or absent `askLeaveOut` never drops the library silently. Its text names entries and limits.
- S2 Trigger: the `skillLibrary` leave-out entry (summary and per-kind prompt) appears when `utilityLibrary` is present and not an empty array (unreadable records and a non-array container counted and labelled by position, as `workspaceLabels` does) or `utilityLibraryLimits` is present. Wording mirrors #1266 T8b. Q3 and I5 no longer say "silently". T16 legs: limits only, unreadable only, non-array container, neither, `askLeaveOut` returning null, `askLeaveOut` undefined (prompt names the entries). Mutant M63: per-kind prompt dropped, killed by the null/undefined legs.
- E1 No new `workspaceConfig` kind: the existing `workspaces` entry (binLeaveOut.ts:19, :70-72) gains a `configured: readonly string[]` field naming workspaces whose skills, deny rules or preset are left out; a non-object `config` and faulted records are counted by position. This removes the kind, label, per-kind prompt and locale string from X2.
- E2 Limits tests are T29-T33 (not T13/T21). Rows with old text are rewritten: T29 and T32 use per-key integers with unknown keys verbatim; 2.11 reader order stated once: `0` = off (hard ceiling still applies), a positive value is clamped to [floor, hard], anything else (negative, non-integer, non-number) is the default; a non-object container is `limitsUnreadable` and enforced as defaults. The confirm opens when a key is raised or set to 0. Mutants M64 `0` read as zero-size limit -> T29; M65 negative read as off -> T29; M66 non-object container spread by the setter -> G7 leg (`limitsUnreadable`).
- E3 `denyPathMatches(view, path)` takes a file path only. With no entries and not `denyAllPaths` it returns false for any input. An unnormalizable path counts as matched only when entries or `denyAllPaths` exist. `dir` arguments go through the workspace client's own trim (`''`, `/`, `.`, trailing `/` mean root); prefixes are T2's result filter (K5). T43 leg: no entries.
- E4 New refusal `config-too-large`; the 64 KiB cap counts UTF-8 bytes of the JSON; T45 leg at the cap.
- E5 `removeDenyEntry` compares `expected` with `===` for strings and structural JSON equality for other values; T45 leg removes `{x:1}`; mutant M67 expected ignored (removal by index alone) -> the `changed` leg.
- E6 "Covers everything below" is an implicit trailing `**`. One iterative two-pointer matcher with last-star backtracking at segment and character level, O(pattern x path) per entry. T43 worst case restated: 1,024 adversarial entries (just under the denyAll ceiling) with several `*`/`**` each against a 1,024-byte path, within a stated time budget.
- E7 Anchoring: patterns start at the workspace root. The S5 editor hint says "patterns start at the workspace root; use **/ for any folder". Recorded as a plan default (MC-7222 silent on anchoring); the maintainer may amend at review.
- E8 Only `id === null` gives the empty view; `undefined`, `''` and non-strings give deny-all. T44 legs.
- E9 `addDenyEntry` applies NFC to the typed string before the grammar check, then stores the NFC form. T42 leg with an NFD input.
- N1 for lane A: #1266 `writeUtilityLimit` should refuse on a non-plain-object stored value like G7 (`limitsUnreadable`); distinct reader names avoid wrong imports (`readUtilityLimits` is #1266's; this ticket's is `readLibraryLimits`).
- N2 Matching on a T6 real folder (8.3 names, case-sensitive file systems) is T2/T6's contract.

### Amendment 5 addendum (re-check 1267-gate1d round 5, [EDITORIAL] R1-R3)
- R1 E1 keeps ONE new string (en.ts plus 7 locales): "of these, N carry skills, deny rules or a preset: <names>", rendered in both the sheet (dataLeaveOutSheet.ts) and `confirmOmitWorkspaces` (backuplocal.ts:1128). `configured` is optional, present only when non-empty, so existing `{kind:'workspaces', count, names}` assertions stay valid for config-less profiles.
- R2 The `skillLibrary` entry type carries `limits: boolean` (`{ kind:'skillLibrary', count, names, limits }`) so the sheet and prompt word the limits-only variant (mirrors #1266 T8b).
- R3 A root listing (`''`, `/`, `.`, trailing `/`) is never passed to `denyPathMatches`; its results go through T2's filter (K5).
