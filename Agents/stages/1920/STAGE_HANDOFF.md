# #1920 stage handoff: sizing and plan (docs only)

Date: 2026-12-18. Branch `claude/saf1920`, base `8b8335347`. PR: see the PR that adds this file (`Refs #1920`, no closing keyword; #1920 stays open for the implementation stages).

## Completed

- Sizing of Android SAF folder workspaces (MC-8003, post-0.1.1): `SIZING.md`.
- The Tier 2 plan and its required tests: `PLAN.md`. Designer revision 4 is a delta, followed by revision 3, the full base plan; revision 4 wins where they differ.
- Ten maintainer decisions: `Agents/mc/saf1920.md`, MC-13150..13159. MC-13158 has six items; items 5 and 6 were asked after Gate 1 round 2.
- No application code, no device runs. No phone was needed; the S0 spike results were enough for sizing.

## Architectural decisions (summary; detail in SIZING.md §4 and PLAN.md)

- **Authority.** Rust owns all authority. A thin, policy-free Kotlin adapter sits in an in-tree Tauri mobile plugin `saf-tree`, which has no page capability and a reject-all invoke handler (transport T1). Bytes cross as a detached fd that Rust adopts at once.
- **Shared primitive.** The `TreeIo` trait is the convergence contract for the #410 SyncSink.
- **Store.**
  - A new Android-only store, `<noBackupFilesDir>/.folder-roots.saf.json` (v1).
  - It is strict, keeps unreadable files byte-equal, and keeps unknown `use` rows but does not honour them.
  - Its key is `saf:` plus 32 hex characters. The page never sees URIs. Desktop files are untouched (MC-13155).
- **Security prerequisite (MC-13158(1)).** The existing page content-URI routes refuse tree-form URIs, through an Android `getPathSegments`-mirroring predicate. Without that refusal, a held tree grant would bypass the folder gate.
- **Picks.**
  - A pick is refused before any grant is taken.
  - A pick whose link can't be saved gives back the grant it took (MC-13158(5)).
  - Only externalstorage `primary` and short `XXXX-XXXX` volume ids bind (MC-13152, MC-13158(6)).
- **Writes.** Shipping is read-only first (MC-13150). Overwrite is pre-image, `"wt"`, verify (MC-13151). A move runs each provider step only when it is needed.

## Changed files

- `Agents/stages/1920/SIZING.md` (new)
- `Agents/stages/1920/PLAN.md` (new)
- `Agents/stages/1920/STAGE_HANDOFF.md` (new)
- `Agents/mc/saf1920.md` (new)

## Gates

- **Grilling (MC-778):** done. Its questions went to the maintainer in three batches, plus two follow-ups after Gate 1 round 2.
- **Gate 1 (opus-reviewer; critical security, persisted lifecycle and commit-order contracts):**
  - Round 1 [REJECT]: F1-F7.
  - Round 2 [REJECT]: F1-F7 closed; new N1 (store-write failure) and N2 (same-directory move).
  - Round 3 [EDITORIAL]: everything closed. Its editorial items E6 (the `took` definition in I-14) and E7 (a write failure means `Err`) were applied by the orchestrator.
  - The substantive-reject streak stopped at 2.
- **Gate 2** (the controller routed it to opus-reviewer because the critical contracts are named): [EDITORIAL].
  - 41 claims checked: 40 held and 1 was corrected. The desktop roots file ignores unknown fields rather than rejecting them; MC-13155's answer is unaffected.
  - All of its wording fixes were applied.
- **Not yet run:** the senior-advisor challenge for the expensive-to-reverse parts (new store format, plugin transport). It runs at the start of S1a, before any code.

## Unresolved items and leftovers

- **Other SAF providers** (Drive, other document providers), and `home`/long volume ids: deferred (MC-13152, MC-13158(6)). A follow-up ticket is owed.
- **Persisted URI grant cap (128/512):** UNVERIFIED. The public docs state none, and the AOSP server constant was not read. The design treats eviction as revocation. S1a carries the diagnostic.
- **Probe rows P-1..P-8 in the plan:** UNMEASURED. They run on a leased Note 9 in their stages.
- **#410 SyncSink obligations:** listed in SIZING.md §5. #410 adopts `TreeIo`, and its unknown-`use` collision is PLAN LO-3.
- **SD card:** allowed and untested (MC-13158(4)). No pool phone has a card.

## Next stage

- **S1a, the primitive's read half plus the security prerequisite (Tier 2, critical).**
- **Start rule:** lane A asks the maintainer, then starts a fresh session on a new worktree and branch from origin/main once this PR has merged (MC-3621, MC-3622).
- **The session reads:**
  - this file;
  - SIZING.md §4 and §8;
  - PLAN.md, revision 4 first;
  - Agents/mc/saf1920.md.
- **The session runs:**
  - the senior-advisor challenge;
  - the S1a part of the plan's required tests, regression reproducers first, at the base they name;
  - the mutants M-ids listed for S1a.
- **Stage order:** S1a, then S1b and S2 (S2 is the first shippable), then S3, then S4. See SIZING.md §8.
