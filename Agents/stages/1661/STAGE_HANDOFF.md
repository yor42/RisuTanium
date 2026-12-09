# Stage handoff: #1661 sizing and product design (stage 0)

Docs-only stage, PR "Refs #1661". Tier 2 sizing. The issue stays open: this stage plans the work, and the implementation tickets deliver it.

## What this stage produced

- [PLAN.md](PLAN.md): feature map of the maintainer's plugins against the app (issue steps 1-2), data compatibility and the new field (step 3), the one-time plugin-data import (MC-9966), the incremental-backup check (step 4: #1661 adds no backup mechanism; incremental backup stays #410, MC-9964), the ticket split with tier, route, files, acceptance and required tests, and UI notes per surface. The binding Gate 1 round 3 amendments A1-A6 at the end of PLAN.md override contrary text above them.
- [Agents/mc/1661.md](../../mc/1661.md): MC-9960..9969 (block 9960..9969, all used). MC-9969 holds 22 numbered behaviour rulings; items 19-22 were asked after Gate 1 rounds. Lane A folds them.

## Architectural decisions (maintainer, via AskUserQuestion)

- Build in: Grid bulk "Move to folder", order repair check (MC-9960); lorebook bulk tools, Hypa manager extensions, bulk persona per chat, no AI helpers (MC-9961); asset ZIP import/export, bulk rename tools, copy/move between owners, custom library thumbnail, full-screen asset viewer (MC-9962); bulk export, per-character memo, duplicate character, change log (MC-9963).
- Module and plugin management (persona module sets, module presets, plugin reorder and aliases) is wanted as a separate later ticket (MC-9965, T8).
- New per-character data lives in one fork root field `risutaniumCharMeta` in the store2 config root, carried in `.bin` as an extra key, never in card exports or the settings-only `.rtb`, no req token, merged per character entry across pages (MC-9967, MC-9968, MC-9969.19).
- Plugin data is imported once, never modified; the library-wide run loads archived owners one at a time; module unload is built first as prerequisite ticket T5m (MC-9966, MC-9969.7/.8/.21/.22).

## Gates

- Grilling (MC-778): fresh Sonnet adversarial-reviewer, 10 items, all asked and settled (MC-9969).
- Gate 1: opus-reviewer, round 1 [REJECT] (F1-F12), round 2 [REJECT] (N1-N3, E1-E4; mechanism reconsidered, no rewrite indicated), round 3 [EDITORIAL] (D1-D4, carried as amendments A1-A5). Every round used a fresh reviewer and a fresh designer revision. Verdict hashes are at the end of PLAN.md.
- Gate 2 for this docs PR: independent doc-verifier on the changed record claims (see the PR body).

## Implementation tickets (order, from PLAN.md section 5 and A1)

1. Chain on `GridCatalog.svelte`: T1 (Tier 1) -> T4 (Tier 1) -> T2 (Tier 2, Opus coder, opus-reviewer, senior-advisor challenge first, A6) -> T3 (Tier 2) -> T5 (Tier 2; its module-stub part waits for T5m, A2).
2. Chain on `StudioAssetList.svelte`: T6a -> T6b -> T6c (Tier 1 each, conditions in the plan) -> T6d (Tier 2, opus-reviewer, commit order); T5's StudioAssetList mount takes the next slot in this chain.
3. Parallel: T7a, T7b, T7c (Tier 1 each, disjoint files).
4. T5m module unload (Tier 2, prerequisite for T5's module part; may run in parallel with chain 2 and T7).
5. T8 module and plugin management, a proposed follow-up after the maintainer schedules it (its own designer pass).

## Unresolved and owed

- Diagnostics owed in their tickets: T2-D1 (Note 9 config-save time with 500 synthetic meta entries), T5-D1 (AssetGod key spelling through the V3 setDatabase, synthetic), T5-D3 (Note 9 peak memory of the run). Device rows per ticket as listed in PLAN.md; Note 9 only, synthetic data.
- Residual readings R1-R8 in PLAN.md section 7 (none blocks).
- No issues were filed by this stage. Lane A creates the implementation issues from section 5 when the maintainer stages them.

## Instructions for the next stage

Each implementation ticket session reads PLAN.md (its ticket section, sections 2-3 where it touches the field or the import, and the amendments A1-A6 that apply), `Agents/mc/1661.md`, and this file. Its brief pastes the applicable amendments as an MC-329 checklist. Tier 2 tickets run their own Gate 1 on the ticket-level plan derived from PLAN.md; T2 starts with the senior-advisor challenge (A6). New strings go through en.ts plus the 7 locales with the translator role (MC-058) and the ui-copy skill. Every surface gets a frontend-design pass using the `src/styles.css` theme tokens.
