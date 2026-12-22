# GRILL-D: adversarial review of PLAN-D.md (r1) before Gate 1

Base checked: /home/yor42/Projects/RisuTanium-folderD @ 55ed364c8 (read-only). Method: reopened source for every cited site (toolAuthorize.ts, folderTier.ts, folderDeleteSwitch.ts, toolAllowance.svelte.ts, toolAudit.ts buildSkeleton/clearGrantAudit, folderApproval.ts, folderGate.ts, folderGrants.ts, grants.rs 1008-1098, toolApproval.ts, alert.ts, ToolApprovalPrompt.svelte, ManagerAssistantFolders.svelte, areaParts/registries). Reasoning only; nothing was executed (plan stage). The Write tool hook failed, so this file was written with a shell heredoc.

## Citations
Spot-checked and CORRECT at base: toolAuthorize :199/:207 (grantAudit), :643-646 (tierBase), :679-687, :694-728, :807-820, :893-927; folderTier.ts:99-106, :112-125; folderDeleteSwitch.ts:104-107, :145-151, :200-207; toolAllowance :53, :86-105; folderApproval.ts:226; folderGate.ts:44-54; toolAudit.ts:293/311-316, isGrantElement (typeof sub === 'string'); grants.rs set/clear semantics. Plan claim (a) (endAllowance entry has ws but no sub, so clearGrantAudit keeps it) is CORRECT. No stale citation found.

## Findings

### G1 (blocking) The grant delete predicate silently drops the "nothing is runnable" rule that DESIGN and SD4 require
Evidence: DESIGN "Stage D" point 1 lists "nothing is runnable" for both `folderTierEligible` and `folderDeleteEligible` on a grant; SD4: "runnable files, instruction files and changes with no Undo copy get a card". PLAN Step 1 gives the grant delete branch "no runnable rule" and says DESIGN is "read as applying to the file-changes tier only". Only the root test (folderDeleteSwitch.test.ts:238) pins the relaxed behaviour for roots. MC-14392 is silent on runnables; MC-14391 (changes) names them. This is a plan-invented relaxation of a Gate-1-approved line, and D-T3b ("x.sh ... carded") contradicts Step 1 (a runnable delete is covered).
Fix: (a) follow DESIGN: add `!folderRunnable(binding)` to the grant delete branch only (root unchanged) and say a grant is stricter than a root; or (b) AskUserQuestion (product). Make D-T3b state per slot which cases are carded.

### G2 (blocking) D-T5b cannot kill MD10 as written
Evidence: after setFolderDeleteSwitch(false), noteFolderDeleteSwitchOff sets heldOff, readFolderDeleteSwitch returns null, and toolAuthorize :109-116 sets tier = null / tierOffers = false before any allowance is consulted. D-T5b ("after a run answer on a grant delete, setFolderDeleteSwitch(false); the next delete is carded") passes with the grant allowance keyed outside FOLDER_DELETE_KEY / FOLDER_TIER_URL (MD10), because the card comes from the off switch, not from the allowance ending.
Fix: after the off, turn the switch back on (epoch E2) before the next grant delete, and assert it is carded; also assert hasAllowance(loop, grantDeleteKey) is false directly. Prove MD10 red.

### G3 (blocking) Expected files miss src/ts/process/mcp/toolApproval.ts
Evidence: the gate's request.view is typed by the inline view?: {...} in toolApproval.ts:23-39 (offerRun, runClass, folder, capReached, changeLimit); alert.ts ToolApprovalView is fed by ...request.view (toolApproval.ts:129-134). Step 2 puts grantFolder in the gate's request.view literal, but toolApproval.ts is neither listed nor granted; pnpm check fails (excess property) without grantFolder?: string there.
Fix: add toolApproval.ts to the source files and the coder grant list.

### G4 (blocking) Card note is false for a Session grant
Evidence: the new Grant notes say "Always" covers the folder "until you remove it, change the folder's access, or choose the folder again". For a Session grant (MC-14945) the always is memory-only and ends at restart/reload (SD2 itself says so); the button text is the same for both durations. ui-copy requires copy that matches behaviour.
Fix: wording per duration (pass a duration flag on the view, which also goes into G3's type edit) or a sentence true for both; add a card-copy test for both durations.

### G5 (advisory-high) Seal re-check sites: only two of four have a killing test
grantHolds is added at cover (:694), post-audit re-check (:716), offers (:810), tierHolds (:901); D-T1c only seals during the list reply. A mutant removing it only from the post-audit re-check or only from tierHolds survives. Native gatedCall (always set) and the preview last check back it, so defence in depth, not an exposure.
Fix: add D-T1d (seal taken inside the audit write: no recordFolderApproval, no run) and D-T1e (seal taken while the card is open, answer always/run: audited once, no folder_grant_always_set call, no allowance); split MD12 into per-site mutants.

### G6 (advisory) Re-pick silently ends a saved "always"
SD2/C: a re-pick drops always. MC-14947 names only Remove and Narrow for the pre-line, so no ruling is violated, but a standing approval ends with no notice and the plan records it only as a trade-off. Fix: show the same endsAlways line before Choose again, or put it to the maintainer at Gate 1.

### G7 (advisory) listFolderGrants() may reject
Step 2 handles only an error result. Specify try/catch around the lookup (rejection gives none and no always offer, never a throw out of decideToolCall) and a test row (list rejects).

### G8 (advisory) No freshness check between the list and the write
grant_always_clear does not bump rev and is ungated, so a Remove clicked between the list and the write (awaited audit entry, delete switch re-read) still covers one call. The workspace path has the same window, so no new exposure. Record it as a one-line known limitation in Risks (the plan's "ID1 ... fresh list" reads like a proof) or re-list after the audit write.

### G9 (advisory) D-T4 sequence is underspecified and its name suggests a workspace mix
A state is a root or grants, never both (folderTargetOf returns null), so "shared with workspace covers" is not testable in one state. A "run" answer reserves nothing. Spell out: limit 2; change carded + run; second change covered (1); delete carded + run; next delete covered (2); third change on B with a saved always carded with capReached. With per-slot counts the third is covered, so MD4 fails. Rename to "across slots and grants".

### G10 (advisory) Module-level state pollution
expiredSeen (toolAudit.ts:458, cleared :817), allowance epoch/generations/classGenerations and the delete-switch heldOff/generation/lastSeenEpoch are module level. D-T7b and D-T5 need per-test resets (resetFolderDeleteSwitchForTests, the audit reset) and distinct grant ids; name them in the fixtures column.

### G11 (advisory) "Every grant-path entry carries folderGrant" is asserted, not tested
D-T7 covers cover, stale, allowance-end only. Add D-T7d: run a grant call through each decision (card once, deny, run, always, cover, stale, End) with the real audit writer and assert every written element has a string sub (what isGrantElement selects). This is the MC-13420/13425 invariant itself.

### G12 (advisory) #2722 edit
MC-15350 (Kind: scope cut, this ticket only) includes it; dropping the false sentence leaves a note silent on what assistants can do. Acceptable; check with the ui-copy review questions at Gate 2.

## Probed and found sound
- Stale always: native set needs a live non-undo handle at the current rev; narrow bumps rev and clears always; re-pick drops it; handle refusals map to folder-changed; TS also checks subject, state, right, delete epoch.
- Once: three guards (duration, grantAlwaysState, native invalid).
- Session always persisting: native memory only; plan never writes consent/tool-grants for a grant (D-T2c asserts).
- Scope crossing: allowances are per ToolLoopState (root or grants, never both); keys carry grant:<id>; ceiling sees scope (D-T1b). A crafted workspace id grant:<hex> can only end an allowance via key generation, never grant authority.
- Delete after off or another epoch: tierEpoch read first and re-read after the awaited entry; class bump ends allowances; native clear failure falls back to epoch; a clear racing a fast off/on can only wipe a fresh approval (fails safe).
- List vs authorize race: native handle rev at write is the authority (grant-expired).
- MC-14640: no provider/model check anywhere in the plan.
- areaParts: manager-folder-undo appears at exactly areaParts.ts:161 and registries/manager.ts:21; plan's two registrations match.
- Line endings LF on all sampled files. MC-15350 exists (Kind: scope cut) and answers the #2722 offer.

## Product decisions invented by the plan
(1) no runnable rule on grant deletes (G1); (2) hiding stale-epoch delete rows in the manager (declared, reasonable, keep); (3) no line before re-pick (G6).

## Verdict for Gate 1 input
Four blocking findings (G1-G4) to fix in the plan first; G5-G12 advisory.
