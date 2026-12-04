# #1267 sizing packet (T4: workspace configuration record, per-workspace enable, library)

Date: 2026-12-04. Base: origin/main f53034f77. Evidence: Agents/Findings-2026-12-04-utility-mode-gaps.md (G-2, G-3, G-4, G-5), MC-3336..3338, 3369, 3371, 3374..3377, 3409, 3413, MC-350, 685, 774, rulings MC-7210..7213 (Agents/mc/1267-plan.md).

## Mechanism
1. `UtilityWorkspace` (database.svelte.ts, files only) gains an additive `config` object: `enabledSkills` (references id+version), `enabledMcp` (references), `hooks` (reserved, shape owned by T7), `folder` (reserved, shape owned by T6), `presetId`, instruction scope. Store2 already keeps unknown workspace fields: split.ts `normalizeWorkspaces` returns `ws: omitFields(plain,['files'])`; previousOfTree.ts extras handling.
2. A library: bundled entries (app-shipped, `?raw` like irisSkills.ts) plus a global user-import store (new persisted kind, MC-7210). Entry kinds: skill (SKILL.md plus bundled resources), MCP server spec (http url or desktop stdio), hook (reserved until T7).
3. Run assembly: `buildWorkspaceInstructions` (instructionSources.ts) reads enabled skills from the registry in addition to workspace SKILL.md files; MCP list is the enabled set only. Iris moves to the same registry (MC-7211).

## Subsystems and critical contracts
Format/migration (workspace record, library store), `.rtb` rows (store2/rtb), `.bin` leave-out (backuplocal.ts 295, 974; binLeaveOut), GC/referencedSet, dirty tracking for `ws:` units, restore (grants cleared on restore, toolGrants.ts), Iris skill move (src/ts/iris/irisSkills.ts), UI (WorkspacePicker.svelte), en.ts + 7 locales.

## Cross-ticket interfaces (to state in plan)
T2 #1265 gives capability class names; library entries declare classes, never grants; skill/library text cannot widen grants. T3 #1266 keys conversation by workspace id; T4 guarantees stable id without ':' and a dangling-reference rule. T5/T6/T7 fill `enabledMcp` runtime, `folder`, `hooks`.

## Open for the designer
Library persistence (store2 kind riding .rtb vs device-local), dangling references after restore without library, version/hash pinning, secrets (never in record), unit-type numbering/manifest coordination with T3's new kind.
