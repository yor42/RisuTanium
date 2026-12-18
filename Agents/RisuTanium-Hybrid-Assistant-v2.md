# RisuTanium Hybrid Assistant and File Access
## Lane A master orchestration specification · Revision 2

| Document field | Value |
|---|---|
| Recipient | Lane A Master Orchestrator, Claude Code |
| Repository | [yor42/RisuTanium](https://github.com/yor42/RisuTanium) |
| Issued | 17 December 2026 |
| Status | Campaign proposal for sizing and maintainer decisions *[R 2026-12-18: each `[R SR-nn ...]` tag classifies the text it follows against primary records (approved / superseded / proposal / conflict); details and quotes in `Agents/stages/hybrid-v2/SPEC-RECONCILIATION.md`. Tags add, no text was deleted]* |
| Supersedes | Revision 1 of the Hybrid Assistant specification for planning purposes |
| Primary validation target | Windows 11 desktop, Korean UI and conversation, existing OpenAI-compatible BYOK connection |

## 1. Mandate for Lane A

Plan a single campaign that lets a user call a familiar assistant, continue an ordinary conversation, and perform approved file tasks across selected folders without changing conversations. Keep the project workspace model intact. Separate the context that shapes a task from the authority to access a resource.

The maintainer requested Persistent Assistant, Hybrid long-term memory (LTM), Quick Chat and the expanded file access direction. A dedicated Local-only policy remains out of scope. Reuse BYOK configuration. All defaults and rollout boundaries below are proposals until reconciled with repository decisions. This document assigns no issue numbers, reserves no MC block and grants no permission to publish or merge. *[R SR-01 direction approved (lane A log 2026-12-17); SR-02 Local-only line and SR-03 BYOK reuse: proposal, design default]*

### 1.1 First orchestration pass *[R SR-04 process, governed by AGENTS.md and the lane workflow]*

1. Read the current repository instructions, campaign workflow, lane handoff, live state and relevant original MC decisions. Verify the base commit, working tree, open issues, board 1 and overlapping PRs. Use the explicit repo flag for GitHub CLI operations.
2. Map existing owners for assistant selection, conversation persistence, model routing, tool advertisement, approval, native roots, folder undo, memory, backup and window lifecycle. Record any drift from section 3 with source evidence.
3. Return a dependency graph, proposed issue boundaries, likely tiers, shared-file conflicts, required reviewers and device rows. Map each acceptance ID in section 10 to one owner. Reuse existing tickets where applicable.
4. Present only unresolved product decisions from section 9, with a recommendation and consequence for each. Continue independent planning while a decision is pending.
5. Produce the first staging brief for the selected ticket using the current Lane A template. Include model route, base, issue, relevant MC IDs, scope, exclusions, evidence, review gates, handoff and stop conditions. Leave ticket implementation to its assigned session under the repository workflow.

### 1.2 End-to-end acceptance story

A user invokes Quick Chat and chats in Korean with their default assistant. They ask it to organize downloaded PDFs into an archive on another drive. The assistant has permission to list Downloads. The user selects the archive folder through a trusted picker and allows only the requested operation. The app previews a finite transfer plan. The user approves two items and rejects a third. The app reports the actual outcomes, offers the supported recovery actions and returns to the same conversation. A later casual chat can recall an explicitly saved preference. It receives neither document contents nor a renewed grant to the archive. *[R SR-05 approved in part (same chat: design owed by MC-12898 (k); MC-12898 (j) batch approval, MC-12701 recall); PDF transfer conflicts with MC-8007 until the D3 wave]*

This story exercises A, B1, C, D1–D3. D4 has a separate acceptance story for disk usage. No live personal files are needed for validation.

## 2. Architecture and invariants

| Concept | Owns | Lifetime |
|---|---|---|
| Assistant | Stable identity, link to a TaskPreset, memory preferences | Across conversations in a profile *[R SR-06 approved by MC-12550]* |
| Conversation | Transcript, assistant binding, optional locked workspace, compaction and usage | Existing conversation lifecycle |
| Workspace | Project instructions, skills, hooks, MCP configuration, existing project folder rules | Existing project lifecycle |
| Folder grant | Device-local consent for a particular subject, root, operations and duration | Operation, session or remembered *[R SR-06 approved by MC-12540]* |
| Run | Advertised tool snapshot, active approvals, budget, cancellation and audit | Existing run lifecycle |
| Quick Chat | Compact view, focus and window state | Desktop presentation *[R SR-06 #2198 ruling, recorded as MC-12895 item 1]* |

- Keep the existing Svelte 5, TypeScript, Tauri 2, Rust and Store2 stack. Maintain one conversation owner, one request path and one authoritative save loop. *[R SR-07 proposal, design default]*
- A workspace-free Hybrid chat can use explicitly granted folders. Selecting a folder never imports AGENTS.md, skills, scripts, application hooks, MCP servers or workspace settings from it. *[R SR-08 grants approved by MC-12540; import exclusion proposal, design default]*
- Preserve the existing workspace lock. A bound conversation uses its workspace policy. **Proposed default:** it does not inherit personal folder grants. An explicit project workflow remains available through normal workspace selection. *[R SR-09 approved by campaign Q4 (lane A paraphrase, no MC); memory crossing is MC-12897 item 2]*
- Keep Utility persona-free. Share the permission machinery where useful. Utility may request a temporary folder in an explicitly enabled workspace-free task, scoped to that operation or session. It cannot inherit a Hybrid assistant's grants or memory. Size this as a separate compatibility slice if needed. *[R SR-10 Utility inclusion approved by campaign Q8 (lane A paraphrase, no MC); details proposal]*
- RP and Iris gain no access through this campaign. Assistant selection, memory, prompts, imported data, shortcuts and tool output can never grant authority. *[R SR-11 proposal, design default]*
- Maintain existing approval, protected-path, deny, audit, capability and cancellation rules. An applicable denial wins. The native layer enforces the granted root and operation at execution. *[R SR-12 approved by MC-12540 and existing rulings]*
- Retain existing BYOK routing. A local configuration alone does not guarantee zero outbound traffic. Disclose which configured model receives selected file data or recalled context. Do not add silent provider fallback, background network services or new cloud dependencies. *[R SR-13 cloud dependencies superseded in part by MC-12745/MC-12743; fallback read as no new hidden fallback (MC-123 stands); not a hard constraint]* *[R "background network services" is not a prohibition on explicitly authorized background execution (MC-13211, pending fold): authorized background calls to the configured provider are allowed; no hidden service, no silent fallback, no unnecessary new cloud dependency; any new one needs its own decision]*

## 3. Source map and implementation constraints

These observations come from static review. Recheck current main and the selected ticket base before treating a path or invariant as current. Paths are relative to the repository root. *[R SR-14 facts; see RECON section 4 and SR-14 for drift]*

| Source | Contract to preserve or deliberately extend |
|---|---|
| `src/lib/Utility/hybridEntry.ts`, `src/lib/UI/Home/homeHybrid.ts`, `src/lib/Utility/utilityGate.ts` | Existing entry guards, saved conversation reopening, native writable Store2 eligibility |
| `src/ts/process/utility/taskPreset.ts`, `utilityPrompt.ts` in the same directory | Literal Hybrid persona, preset instructions, workspace instructions, optional summary and ordered turns. Preserve open JSON fields. |
| `src/ts/process/utility/utilityConversation.svelte.ts` | Shared run owner, locked workspace, caps, plugin suppression, compaction, stop and persistence. Streaming currently depends on workspace absence. |
| `src/ts/process/utility/advertisedFor.ts`, `src/ts/process/request/toolLoop.ts` | A workspace-free run currently offers no folder tools. The gate checks advertised keys. A new explicit access path must reach both sides. |
| `src/ts/process/mcp/folder/folderConsent.ts`, `folderGate.ts` in the same directory | Device-local consent, overlapping workspace rejection, restore seal, exact binding checks, protected paths and change previews |
| `src-tauri/src/folder_fs/roots.rs`, `commands.rs`, `write.rs` | Native root lifecycle, canonical checks and filesystem operations. Preserve drive, profile, app-data and protected-directory exclusions. |
| `src/ts/process/utility/conversations/conversationModel.ts`, `conversationStore.ts` | Read-only tiers, placeholders, unit limits, copy-on-write accounting and tombstones. The last preset on a record does not establish permanent identity. |
| `docs/design/chromemory-spec.md` | Reuse proven keyword retrieval, bounded injection and provenance mechanisms. Verify which parts actually shipped. |
| `src-tauri/tauri.conf.json`, `Cargo.toml`, `Cargo.lock`, `src-tauri/src/lib.rs` | Check actual single-instance, activation, lifecycle, registered commands and platform support before selecting plugins. |
| `Agents/Findings-2026-12-14-hybrid-folder-pc-rows.md` | Prior Windows evidence used a mock provider with streaming off. Repeat affected rows and test real-model behavior separately. |

## 4. A — Persistent Assistant

### A.1 Identity and selection

Use a stable assistant ID scoped to a profile. Recommended fields are an opaque ID, existing preset ID, optional display name and memory setting. Store the optional assistant ID on a Hybrid conversation. Keep the default assistant preference distinct from the most recently used task preset. Store device-local shortcuts and grants separately. *[R SR-15 approved by MC-12550, MC-12554]*

The TaskPreset continues to supply literal persona text, model, instructions and sampling settings. Renaming an assistant or updating its voice/model preserves identity. Duplicating it creates a fresh ID with no grants or memories. Two assistants can reference one preset. Never infer ownership by name, model or the last selected preset. *[R SR-16 approved (A1 rulings MC-12550..12558)]*

Offer Set default, Clear default, Resume, New chat, Memory and Folder access from Hybrid Home. Startup resume is opt-in. Resume the last eligible saved workspace-free chat for that assistant, otherwise open a fresh one. Respect live runs, drafts, unsaved confirmations, read-only state and missing references. Never auto-send, rebind a workspace or replay a tool on launch. Preserve legacy Home behavior when no default exists. *[R SR-17 proposal, design default (A2/A3)]*

### A.2 Lifecycle

Keep existing chats unbound on migration. Do not silently ingest old history. Lock the assistant identity after the first turn. Offer a fresh conversation for another identity. Missing presets require explicit repair before a send. On assistant deletion, confirm consequences, clear defaults, revoke grants, invalidate pending work and remove its LTM while retaining raw history unless deletion was separately requested. Orphaned chats must never resolve to a new assistant by name or recycled ID. *[R SR-18 approved by MC-12552, MC-12550, MC-12554, MC-12553, MC-12555]*

## 5. B — Hybrid long-term memory

### B1. Retrieval and user controls

Enable cross-conversation recall explicitly per assistant. Search eligible saved Hybrid text and user-managed notes using Korean and English keyword retrieval. Reuse ChroMemory's suitable pure components behind a Hybrid adapter. Keep the original conversation authoritative. Do not fabricate an RP character or import RP lore. *[R SR-19 approved in direction by MC-12897 item 4, MC-12553; adapter design default]*

A candidate must belong to the same profile and assistant, remain readable and eligible, and have valid source IDs and text hashes. Exclude other modes, unbound chats, other assistants, workspace chats, unsaved runs, interrupted replies, tool traces, credentials and internal instructions. Treat assistant assertions as attributed context. Only user-confirmed information qualifies as a durable personal fact. *[R SR-20 'workspace chats' superseded by MC-12897 item 2; 'only user-confirmed ... durable personal fact' superseded by MC-12897 item 3; rest approved (campaign Q6 paraphrase, MC-12810)]*

**New boundary for workspace-free file tasks.** Workspace absence alone no longer identifies a private chat turn. Mark an exchange as file-related before storing any access request, selected file, discovery result or file-tool invocation. Exclude the entire exchange from automatic extraction and retrieval, including natural-language answers that quote or summarize files. If prior file content can influence later turns, exclude the remainder of that conversation from automatic indexing until a new clean chat begins. Preserve this status after restart and compaction. When provenance is uncertain, omit the affected material. Manual notes require deliberate user entry. Do not send personal LTM in a tool-enabled request by default. Explain that the existing conversation history can still contain file text. *[R SR-21 marking approved as a turn-level reply note (MC-12701 Ask A, MC-12780); whole-exchange and remainder exclusion superseded for user turns by MC-12701 Ask B1, kept for assistant turns; 'Do not send personal LTM in a tool-enabled request by default' superseded by MC-12842 then MC-12897 item 1; uncertain legacy provenance OPEN (CAND-07)]*

Support note creation, correction, inspection, deletion, source suppression, disable and clear. Show origin, source and recall reason. Explain the difference between deleting a note and suppressing its source. Invalidate dependent notes and derived entries on source edit, deletion, retention eviction, restore or suppression. Never allow stale background work to recreate a deleted record. *[R SR-22 proposal, design default]*

### B1.1 Request integration

Keep existing prompt order. Insert a bounded, labelled historical-context block before recent turns, separate from authoritative rules. Escape retrieved data and treat it as untrusted. Keep memory out of compaction, extraction and tool authorization. Recompute the final request size whenever memory or tools change, including provider overhead and output reserve. Drop low-ranked recall first. Unknown budget or failed lookup falls back to the base send. Empty or disabled memory must leave ordinary prompt content unchanged. *[R SR-23 proposal, design default (safety)]*

Proposed starting limits are eight items, 1,024 tokens total and 384 tokens per item. Deduplicate against recent turns and repeated sources. Use deterministic relevance ordering with recency as a tie-break. Build bounded indices lazily. Measure additional latency, RAM and index growth on synthetic Korean and English histories. No mandatory model call on the retrieval path. *[R SR-24 cap 8 and context fusion approved (MC-12895 item 2); 1,024 and 384 token budgets design default]*

### B2. Optional extraction and semantic recall

After B1, size opt-in extraction from successful saved, eligible exchanges. Use an explicitly configured model, bounded queues, validated output and reviewable candidates with source turn IDs, roles and hashes. Recheck profile, identity, source revision and cancellation immediately before committing. Reject unsupported assertions and malformed output. No tools or hidden provider fallback. Existing embedding support may be added separately with clear provider disclosure and keyword fallback. Avoid automatic historical backfill. *[R SR-25 post-file extraction approval approved by MC-12701 Ask B2 and MC-12897 item 3; rest design default; B2 timing open]*

## 6. C — Desktop Quick Chat

Use a configurable global shortcut while the app is running. Propose Ctrl+Alt+Space as an opt-in default. Reuse the main WebView in a compact presentation first. Preserve the previous window bounds, display, maximized state, draft and focus. Clamp to the current work area after monitor or DPI changes. Report shortcut conflicts and retain the old registration on failure. Unregister on disable or exit. *[R SR-26 chord superseded by #2198 (Ctrl+Shift+Space, off by default); Rust route approved by #2198 (MC-12895 item 1)]*

- Show assistant identity, recent turns, input, Send/Stop, active access indicator, Open full chat and dismiss. Support Korean IME composition, keyboard access, theme tokens and existing rendering policy. *[R SR-27 proposal, design default]*
- A repeated invocation focuses the active presentation and never duplicates a run. Dismissal preserves ongoing generation. Stop cancels the same run from either view. Switching an unrelated live or unsaved chat requires existing confirmation. No default opens the selection UI. *[R SR-27 proposal, design default]*
- When a folder picker, transfer preview or approval needs more room, reveal the authoritative full UI for the same conversation. Keep prompts visible and actionable. Refuse or cancel on loss of approval context. No background consent or automatic execution on resume. *[R SR-27 full-UI hand-off proposal; no background consent approved for hidden runs by #2195 (MC-12894 Q-B2); not a hard constraint]* *[R not a prohibition on explicitly scheduled tasks or pre-authorized scopes (MC-13211, pending fold); still stands: no unintended execution at ordinary startup, resume or UI restore, and never auto-approve model-generated actions; a configured schedule's catch-up is governed by its own rule]*
- A separate window requires proof of narrow IPC, event ordering and one writer. Tray behavior and launch at login remain separate decisions. Do not change normal exit semantics or add Android/web hotkeys. *[R SR-27 tray and login never decided; Android Quick Chat inline reply only into a live process is ruled (MC-12894 Q-Q1, slice S3); the widget form and background reply are not decided; no hotkeys stays]* *[R tray residency with a close setting, explicit Quit and optional launch at login are product direction (MC-13205, pending fold); defaults open; "normal exit semantics" read as: the default is not changed silently (records reading)]*

## 7. D — File access independent of workspace selection

### D1. Multiple approved roots and operation rights

Provide an access manager per assistant on supported desktop builds. A user can add folders through a native picker, label them, review effective rights and expiry, narrow or revoke one grant, or revoke all. Expose a clear indicator in full and compact chat. With no explicit grant or file request, ordinary Hybrid remains tool-free and streamed. *[R SR-28 approved by MC-12540; 'tool-free and streamed' superseded in part by MC-12840 and MC-12744]*

A grant binds the profile, subject type and ID, device, opaque root handle, canonical native root identity, permitted operations, duration, revision and expiry conditions. Resolve native paths in the trusted backend. The model receives only the minimum necessary labels, opaque run-scoped handles, tool schemas and relative paths. Scope handles to a run and reject invented, stale or foreign handles. Never accept a model-supplied absolute path as proof of consent. *[R SR-29 approved by MC-12540]*

| Right | Maximum permitted action | Required distinction *[R SR-30 rights approved by MC-12540]* |
|---|---|---|
| Discover | List names, kinds, dates and sizes within approved bounds | Content search, previews and embeddings require Read |
| Read | Read permitted file contents | Does not imply mutation |
| Create | Add a new file or directory | Must fail on an existing target *[R MC-12898 (j) opt-in scoped Create, no overwrite, finite cap]* |
| Modify | Edit existing content | Existing diff, approval and conflict checks apply *[R MC-12898 (j) diff review kept]* |
| Move | Rename or relocate an item | Validate both endpoints and source removal policy |
| Delete | Remove an item under existing recovery rules | Separate explicit destructive-action approval *[R MC-12898 (j) separate approval kept]* |

No Execute right is introduced. Existing scripts remain subject to their own project policies. Remembering a folder never means automatically approving a change. Default to the narrowest requested set. Display actual effective rights and any blocked operations. *[R SR-31 approved as amended: Remember alone approves nothing; MC-12898 (j) adds a separate opt-in Create scope]*

**Duration semantics**

- **Once** binds a single approved operation or a frozen, enumerated batch. It expires on completion, refusal, cancellation, invalidation or run termination. Retries cannot replay completed mutations. *[R SR-32 superseded by MC-12541 (Once ends at the first approved change or batch); MC-12898 (j) keeps it]*
- **Session** ends on process exit, profile switch, assistant removal or explicit revocation. It never survives restart. *[R SR-33 approved, stricter, by MC-12544 (reload ends Session)]*
- **Remember for this assistant** requires explicit opt-in. Store only in device-local consent storage and revalidate before use. A restored profile, import or ID collision must never reactivate a grant automatically. *[R SR-34 approved by MC-12540]*

Preserve the existing ban on normal folder bindings at drive roots, profile roots, application data and protected directories. Keep workspace overlap rules. Recommended first release rejects overlapping personal roots and conflicts with existing project bindings, explains the conflict locally and offers the existing project workflow. If a future decision allows overlap, prove independent ownership, no inherited rights and no privilege union. Validate on both binding paths. Native retention and revocation must account for all active owners without inadvertently dropping valid workspace roots or leaving forgotten roots usable. Clean abandoned picker registrations. *[R SR-35 approved by MC-8008 item 4, MC-8863, MC-12540, campaign Q4]*

Review the native API as well as TypeScript gates. Prove that approval of one folder cannot be reused to authorize a command for another. Recheck canonical identity, protected paths, symlinks, junctions, reparse points, mount changes, case folding and destination identity immediately before I/O. Use established platform-safe file operations. Fail closed on ambiguity or missing roots. Never silently follow an alias into another root. Respect existing restore seals and refusal wording. *[R SR-36 approved in part by MC-12543; rest design default (D1-DESIGN section 6)]*

### D2. Dynamic requests during ordinary chat

Support a user-initiated Attach folder action and an explicit file-task mode for a single turn. Proposed baseline keeps normal turns free of tool schemas. For a natural-language request that lacks tools, the model may ask the user to activate file access in the UI. In an enabled file turn, allow a narrow request-access tool. Neither path silently expands authority. A later automatic intent router is optional. *[R SR-37 same-chat transition: design instruction MC-12898 (k), sized first; tool-free baseline superseded in part by MC-12840, MC-12744; Attach first design default]*

1. Identify the purpose and minimum rights. Show the requesting assistant, selected model/provider, operation, requested duration and what data may be sent. Treat model-supplied purpose text as untrusted plain text. *[R SR-38 proposal, design default]*
2. User selects a folder through the trusted native UI or chooses an existing grant. The user can narrow rights, shorten duration or cancel. Bind consent to the live profile, assistant, conversation, operation and request nonce. *[R SR-38 proposal, design default]*
3. On denial, return a bounded refusal and continue chat without repeatedly prompting. Do not disclose hidden paths or rules. A declined grant does not revoke unrelated existing grants. *[R SR-38 proposal, design default]*
4. On approval, establish a new authorized request boundary in the same conversation. Rebuild advertised schemas and gate keys from the same snapshot, re-evaluate the memory filter and budget, and revalidate consent at execution. Do not mutate a previously advertised tool set in place or execute an earlier invented call. Keep one logical user turn, linked run accounting and cancellation across the continuation. *[R SR-38 design instruction MC-12898 (k); workspace lock and MC-3374 hold until the design is approved]*
5. Use provider-compatible streaming settings. Replace the workspace-only streaming assumption for authorized tool turns. Use the existing non-streamed tool path where required. Restore ordinary streaming on later tool-free turns. Never retry a mutation to recover from a stream failure. *[R SR-38 needs ruling (CAND-03); MC-3412 stands]*
6. Revocation, profile change, restore, assistant change or Stop invalidates outstanding approvals and pending calls. Stop scheduling new work, reconcile any already-committed effects and report them. Closing a dialog grants nothing. *[R SR-38 proposal, design default]*

Grant acquisition, tool advertisement and per-operation approval are separate checks. A grant never bypasses the latter two. Bind any run allowance to the appropriate scope and revision. Keep existing caps and error handling across all continuations. Record minimal audit outcomes without file contents, secrets or unnecessary absolute paths. *[R SR-39 approved as amended by MC-12898 (j)]*

### D3. Cross-root file operations

Use an application-owned plan executor. A model may propose a finite selection of source and destination pairs. Resolve handles, validate both ends and present an immutable preview showing relative paths under clearly identified roots, item count, total bytes, conflicts, destructive effects and recovery limits. Allow item deselection. Bind approval to the final plan and file identities. Any edit, changed file or changed permission invalidates the affected approval. Reject overwrites by default. *[R SR-40 approved by MC-12898 (j) (plan-scoped batch)]*

| Operation | Source entitlement | Destination entitlement *[R SR-41 proposal, needs ruling (D3 wave)]* |
|---|---|---|
| Copy across roots | Read | Create |
| Rename inside a root | Move, plus existing path policy | Move and Create for a new target |
| Move across roots | Read and Move, plus explicit permission for source removal | Create |
| Independent deletion | Delete and destructive confirmation | None |

Proposed conservative policy requires Delete on the source for cross-root moves implemented as copy then remove. Offer Copy when removal is unavailable. Display that distinction before approval. Do not grant a general delete capability merely because Move was requested. *[R SR-41 proposal, needs ruling (CAND-15); MC-12898 (j) requires a separate approval for removal]*

For different volumes, stage safely in the destination, verify a complete copy and unchanged source, commit with no replacement, then revalidate before removing the source. A failed verification leaves the source untouched. If removal fails, report both copies. Handle cancellation, quota failure, external edits, partial batches and restart with a bounded journal and explicit per-item results. Do not promise atomicity across volumes. Never replay source removal automatically after a crash. Undo rechecks current access and conflicts and cannot overwrite a subsequent edit. Show recovery availability before approval and after completion. Defer recursive directory moves until separately sized. *[R SR-42 Undo line conflicts with MC-8008 item 2 (D3 wave); rest design default]*

Verify existing binary and size restrictions. Start with supported ordinary files, including a synthetic PDF for the primary story. If the current tools are text-only, size the necessary native, binary-safe copy path explicitly. Avoid decoding arbitrary data, putting file bytes in model prompts or using a text write tool for a binary transfer. *[R SR-43 conflicts with MC-8007 text-only (D3 wave)]*

### D4. Drive-level metadata discovery

Provide a separate, opt-in desktop discovery operation for questions such as “Which folders take up the most space on this drive?” Keep drive roots ineligible for ordinary grants. Start with volume capacity and aggregate folder sizes. File-name search is a separate explicit choice because names themselves may be sensitive. *[R SR-44 drive roots stay ungrantable (MC-8008 item 4, MC-8863); rest needs ruling (D4 wave)]*

The user selects a volume and scan scope in trusted UI. Use opaque volume IDs, filtered traversal, strict limits on depth, entries, duration and returned rows, progress and cancellation. Apply protected-path exclusions before aggregation or disclosure. Skip links, external mounts, inaccessible entries and cloud content that would need downloading. Expose partial coverage and the size metric used. Avoid double counting when supported, otherwise label estimates. No content reads, writes, persistent drive-wide index, automatic folder grant or elevation. Opening a result for content requires D1/D2 approval. Gate raw metadata sent to the provider separately from a local aggregate display. *[R SR-44 proposal, needs ruling (D4 wave)]*

## 8. Persistence, compatibility and release boundaries

Persist assistant IDs, bindings, user notes, suppressions and memory eligibility through approved Store2 owners. Trace codec, split, dirty dependencies, size limits, commit ordering, migration, GC, backup and restore. Use the existing conversation writer, preserve copy-on-write and tombstones, and avoid awaits between reading and replacing stored lists. Keep unknown fields and unsupported units intact. Bound derived indices and rebuild them from eligible sources. Do not put authorization into portable profile data. *[R SR-45 approved by MC-12550, MC-12553, MC-12540]*

| Destination | Proposed treatment |
|---|---|
| Full .rtb | Preserve assistant references, eligible history, durable notes and source exclusions. Validate ID collisions. Rebuild indices. Require new device consent. *[R SR-46 approved by MC-12551, MC-12544]* |
| Settings-only .rtb | Follow existing allowlist. Exclude private notes and chat text. Missing bindings stay unresolved. *[R SR-46 assistants approved by MC-12551; notes proposal (B1 wave)]* |
| Upstream .bin | Preserve compatible upstream fields. Apply approved named omission warning and confirmation for fork-only data. Never reinterpret memory as RP lore. *[R SR-46 assistants approved by MC-12551; notes wording under MC-774 in B1a]* |
| Device-local consent | Keep canonical roots, operation rights and approval state outside portable backups. Clear transient state and invalidate pending work on restore. *[R SR-46 approved by MC-12540, MC-12544]* |
| Operation journal | Device-local, bounded and redacted. Keep recovery status independent of portable history. *[R SR-46 proposal, design default]* |

Existing Android profiles must load in place without data loss. Keep native desktop changes gated. Preserve writable Store2 eligibility and existing behavior on Android, hosted web, Node and read-only profiles. Verify other desktop builds before advertising support. Do not expand Android folder access or change unrelated platform capabilities. *[R SR-47 grants Windows-only approved by MC-12540; 'verify other desktops' conflicts with MC-8009(11) for existing workspace folder tools, which stand]*

## 9. Lane A sequencing and decision register

Labels below identify proposed work packages. Split them further when critical contracts or gate sizing require it. Each approved issue follows the current single-session, single-worktree, single-branch and single-PR workflow.

| Package | Dependency | Minimum outcome | Review focus |
|---|---|---|---|
| A | Current-state reconciliation | Stable identity and safe resume | Store2 and ID lifecycle |
| B1 | A, shared file-context eligibility contract | Manual notes and bounded cross-chat recall | Provenance, deletion and budget |
| C | A | Compact desktop presentation | Single owner, focus, approval visibility |
| D1 | A | Multiple folder grants with explicit rights | Native consent lifecycle and enforcement |
| D2 | D1, shared file-context eligibility contract | Same-chat temporary access and tool execution | Advertisement, cancellation and prompt isolation |
| D3 | D2 | Approved multi-root transfers | Data integrity, recovery and approval binding |
| D4 | D1, D2 consent UI | Opt-in, bounded metadata discovery | Privacy and traversal limits |
| B2 | B1 and approved data eligibility | Optional extraction and embeddings | Attribution, provider choice and cost |

Settle the file-context marker and exclusion semantics before B1 and D2 touch the shared send path. If D2 ships first, persist eligibility from its first file task. If B1 ships first, keep new file access disabled until exclusions work. C can proceed independently after A if it hands approvals to the existing full UI. Coordinate edits to the shared send owner, Store2 codecs, UI entry points and locales. Do not serialize independent discovery unnecessarily. *[R SR-48 marker settled first (M1, PR #2200)]*

| Decision for maintainer | Recommended starting point | Consequence |
|---|---|---|
| Identity and deletion | Separate assistant ID, retain old chats, purge associated notes and grants on removal | Supports multiple identities on one preset *[R approved (MC-12550..12558)]* |
| File context and LTM | Exclude file-related exchanges and later turns from automatic memory until a fresh chat | Reduces recall in mixed conversations while preventing automatic file carryover *[R superseded (MC-12701, MC-12780, MC-12897 item 1)]* |
| Workspace interaction | No personal grants inside a bound workspace, reject overlapping roots initially | Some tasks must use their existing project workflow *[R grants approved (campaign Q4, MC-12540); memory: MC-12897 item 2]* |
| Utility parity | Explicit temporary access only, no persistent assistant identity | Keeps Utility independent of persona *[R approved inclusion (campaign Q8); details design default]* |
| Permissions | Once by default, remembered rights opt-in, separate destructive approval | Some recurring tasks require confirmation *[R Remember opt-in approved (MC-12540); separate destructive approval approved (MC-12898 (j)); Once default design default]* |
| Quick Chat | Main-window compact view, optional shortcut, unchanged exit behavior | App must be running to receive the shortcut *[R #2198 settles the shortcut; rest proposal]* |
| Cross-volume transfer | Require source removal permission, copy fallback, no overwrite | Move can finish as a reported partial copy *[R open, D3 wave]* |
| Discovery | Aggregate first, file names only with separate consent | No general drive-root binding *[R open, D4 wave]* |
| B2 and platform reach | Defer optional extraction and other desktop rollouts until measured | Initial release remains keyword-first and Windows-validated *[R open, B1 wave]* |

## 10. Acceptance and evidence

| ID | Test and required result |
|---|---|
| V01 · A | Restart, rename, model change, duplication, deletion and missing preset. Stable identity survives valid edits. No copied grants, crossed memories or auto-send. |
| V02 · A/B1 | Old profile, unknown fields, read-only records, placeholders, interrupted commit, tombstones, full and settings restore, .bin omission, GC and ID collision. No loss or reactivated authority. |
| V03 · B1 | Korean and English preferences recall across eligible chats with source links. Canary facts stay out of another assistant, RP, Utility, workspace, unbound and unsaved histories. *[R amended by MC-12897 item 2 (workspace canaries project-local)]* |
| V04 · B1/B2 | Disable, clear, edit, suppress, evict, delete, restore and late asynchronous completion. No stale recall. Empty memory keeps golden requests unchanged. Tight budgets drop memory first. *[R amended by MC-12897 item 1 (memory present in tool-capable requests)]* |
| V05 · C | Windows hotkey conflict, rebind, IME, focus, DPI, monitor removal, draft, Escape, Stop and full view. Repeated invocation keeps one logical run and one saved turn. *[R amended by #2198 chord]* |
| V06 · D1 | Two disjoint grants with different rights. Reject unknown handles, other subjects, revoked rights, protected roots, overlapping bindings and changed path identities. Test both native and UI entry points. *[R amended by MC-12898 (j) (Create scope rows)]* |
| V07 · D2 | Begin streamed chat without tools. Attach a folder, deny once, then approve a new request. Verify the provider payload and matching advertised keys, one transcript entry, correct non-streamed fallback and return to streaming. *[R amended by MC-12840, MC-12898 (k)]* |
| V08 · D2 | Revoke or switch profile during picker, preview, queued operation and execution. No pending mutation starts after invalidation. Already committed effects are reported accurately. |
| V09 · D3 | Two-volume PDF transfer, partial selection, existing destination, changed source, disk full, cancellation, crash between copy and removal, restart and Undo conflict. Compare hashes and inspect journal. No silent loss or replay. *[R amended by MC-12898 (j); PDF and Undo rows wait on the D3 wave]* |
| V10 · D4 | Aggregate synthetic drive scan with protected names, link loops, inaccessible items, timeout and cancellation. No hidden names or file bytes in payloads. Results confer no access. |
| V11 · B1/D2 | Place a unique marker inside a test document. Quote it in a reply, continue chatting, compact, reopen and start another chat. Marker absent from automatic notes, indices, recall and unrelated prompts. *[R amended by MC-12701, MC-12780, MC-12897 item 2; rewritten target in SPEC-RECONCILIATION section 2]* |
| V12 · All | Exercise existing approval, deny, folder diff, Undo, plugin suppression, run caps, workspace locks and localization. Preserve Android and unsupported-platform gating. *[R adds MC-12840 streaming change]* |
| V13 · Integration | Run section 1.2 with a deterministic mock, then the real configured local model on synthetic data. Separate tool correctness from model choice, tone and hallucination. Record TTFT, recall latency, prompt size and UI responsiveness. |

Follow current gates and ownership. Treat uncertain scope at the higher tier. Use independent Tier 2 design review, senior-advisor challenge for expensive-to-reverse choices and the required critical-contract reviewer for security, storage and durability changes. Every application change receives independent post-implementation review. Recheck CI and stage closeout rules on the actual base.

Use targeted Vitest and native tests, pnpm check, required locale parity and platform checks. Follow translator ownership and existing theme rules. Record base, dirty state, dependencies, configuration, synthetic inputs, commands, observed outputs, limitations and unrun rows. Mock tests establish application behavior only. Native UI and filesystem claims require native evidence. Do not use personal profiles, credentials or external community services for test fixtures.

Each stage handoff records decisions, changed contracts, evidence, remaining risks, follow-up owners and exact next steps in the repository-required location. Lane A verifies the merged state, issue references, board status and disposition of leftovers under the current workflow.

## 11. Ready-to-use Lane A dispatch

> Use this revision as the campaign brief for RisuTanium. Begin with section 1.1. Reconcile it against current main, repository instructions, live tickets, board 1, pending MC entries and lane ownership. Explain any conflicts before proposing changes to a protected contract. Return a dependency-aware ticket map, review classification, acceptance ownership, the smallest set of unresolved maintainer decisions and the first staging prompt. Preserve existing BYOK configuration, project workspace locks and native root exclusions. Prioritize the same-conversation file task in section 1.2. Keep optional semantic recall and drive discovery independently deliverable. Follow the repository approval matrix for all outward actions. *[R SR-51 process]*

## Repository references

- [Working instructions](https://github.com/yor42/RisuTanium/blob/main/AGENTS.md) and [live state](https://github.com/yor42/RisuTanium/blob/main/Agents/Live-State.md)
- [Lane A staging guidance](https://github.com/yor42/RisuTanium/blob/main/Agents/Lanes/laneA-2026-11-27.md) and [review gates](https://github.com/yor42/RisuTanium/blob/main/docs/workflow/gates.md)
- [Conversation owner](https://github.com/yor42/RisuTanium/blob/main/src/ts/process/utility/utilityConversation.svelte.ts) and [advertised tools](https://github.com/yor42/RisuTanium/blob/main/src/ts/process/utility/advertisedFor.ts)
- [Consent](https://github.com/yor42/RisuTanium/blob/main/src/ts/process/mcp/folder/folderConsent.ts), [folder gate](https://github.com/yor42/RisuTanium/blob/main/src/ts/process/mcp/folder/folderGate.ts) and [native roots](https://github.com/yor42/RisuTanium/blob/main/src-tauri/src/folder_fs/roots.rs)
- [ChroMemory design](https://github.com/yor42/RisuTanium/blob/main/docs/design/chromemory-spec.md) and [Windows folder evidence](https://github.com/yor42/RisuTanium/blob/main/Agents/Findings-2026-12-14-hybrid-folder-pc-rows.md)
