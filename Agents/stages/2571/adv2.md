PROCEED-WITH-CHANGES

# #2571 store2merge: senior-advisor escalation after three consecutive Gate 1 rejects (adv2)

## Summary

- **Snapshot.** Worktree `C:\Projects\RisuAI\.claude\worktrees\store2merge`, HEAD 16462eb4e.
  - `git status --short` (unchanged by me): `AM Agents/mc/store2merge.md`, `A SIZING.md`, `?? PLAN.md, adv-r1.md, g1-r1.md, g1-r2.md, g1-r3.md`.
  - No application source is dirty.
  - All of this report is reasoning from source. I ran no tests, built no mutants and wrote nothing in the repository.
- **Verdict: PROCEED-WITH-CHANGES, not RETHINK.**
  - The per-id merge, the incremental `advancePrevious` and the read filter stay. Every alternative I checked either breaks a product ruling (MC-14665, MC-14674) or keeps the same critical parts (advance, read, held, busy, tombstone, guard), so it saves little.
  - The three rejections share one root: the plan has **no stated fixpoint invariant** and **no list of state held outside `db`**. Each round found a defect in one of those two blind spots: resurrection through tombstones (outside db), busy on the removal row (outside db), and the order livelock (fixpoint).
  - r4 must add both as explicit sections, each with its own tests.
- **(1) Convergence.** With MC-14674, built as "iterate T, then overlay this page's own changes", a fast-forward over a peer-only change ends with `plan.unchanged`, subject to four conditions (C1 to C4 below). The two-page concurrent add converges after one commit per own change.
  - I found **one more non-converging case**: page grouping by different writer parameters (a tab left open on an older build across a server update, after any change to `PAGE_ENTRIES`/`PAGE_CAP_BYTES`). No guard covers it, so the result is a silent loop. Before the fix this input parks.
  - The chunk-cap version of the same drift is caught by guard B (`ff-revert` park), as adv-r1 F5 said.
- **(3) A new defect class the earlier rounds missed: consent taken before an await.**
  - `deleteAllSavedConversations` asks, awaits, then re-reads the list and deletes everything. A conversation the fast-forward takes from a peer while the dialog is open is deleted silently, although the user never saw it in the count.
  - Delete-oldest (ids fixed before its await) and single delete have milder forms of the same problem.
  - Before the fix the peer change parks, so none of this is reachable today.
- **Blockers for r4:** B1 (fixpoint construction and tests), B2 (consent across an await), B3 (page-parameter drift parks), B4 (outside-db inventory). One optional maintainer question (MQ1, single delete).

## Findings

### Task 1: convergence with the MC-14674 order rule

**What `plan.unchanged` requires (VERIFIED).**
- `unchanged = isUnchanged(tree) && manifestStateEquals(tree.manifest, previous.objects.manifest)` (`codec/scoped.ts:1001`).
  - `isUnchanged` means every unit except the manifest is `reused` (`codec/reuse.ts:402-404`).
- A unit is reused only when the previous encoding holds the same identity with the same type, bytes and digest (`reuse.ts:186-188`; for chunks also a family candidate, `:260-273`).
  - `reuseAt` and family reuse need a digest (`reuse.ts:350`, `split.ts:1357`). A prior without a digest is written fresh.
- Every pass encodes the conversation section (`split.ts:1828, 1898`). A page is `putParent` at `ucp:<index>` over its entries (`codec/conversations.ts:273-274`, `split.ts:284-287`).
  - So the page is reused only when its body bytes, which include the child Refs, equal the previous `ucp:<index>` and that prior has a digest.
- After an `applied` fast-forward the same pass re-judges, plans and returns `saved wrote:false` only when `plan.unchanged && !forced && !saveMine` (`saveLoop.ts:2097-2109, 2193-2201`). Otherwise it commits (`:2214-2220`).

**Fixpoint theorem (the invariant r4 must state).** Suppose this page has no own change since `old`. That means:
- every readable item of M encodes to B's bytes;
- there is no local delete;
- there is no id only this page added.

Then the conversation section the next pass encodes must be byte-for-byte T's section. It holds only when all of the following hold:
- **C1 (taken units carry digests).** Every taken record and chunk, and every `ucp:<i>`, is registered in `next` with a digest. Advance gives a digest only when `source` holds the bytes (`advancePrevious.ts:53-61`), so the read must fetch every page and every changed record or chunk.
  - Without this the next pass writes fresh units and commits. The peer then sees changed keys, takes them and rewrites, which is a loop.
  - So the digest is load-bearing for convergence, not only for churn.
  - **VERIFIED** mechanism; the plan's read rule and "register `ucp:i` with its body" meet it.
- **C2 (I2).** A taken id re-encodes to T's bytes.
  - Record: `{...record, v:1}` (`conversations.ts:261`).
  - Chunks: sealed by this build's cap (`:250, 263-265`).
  - This holds when the caps are equal. With unequal caps, guard B on the taken `uct:` identities parks `ff-revert` (adv-r1 F5, INFERRED), which is no loop.
- **C3 (held items).** An untouched held item emits its `storedEntry` verbatim (`conversations.ts:243-247`).
  - `storedEntryOf` normalizes to `{id, record, chunks}`, with the Refs copied (`codec/assemble.ts:256-259`, VERIFIED).
  - So "same id with identical record and chunk keys" implies an identical canonical entry, except where a Ref array carries elements this build does not write.
  - Recommend the r4 rule compare `canonicalJson(storedEntry) === canonicalJson(T entry)`. That makes C3 exact at no cost. A mismatch parks.
- **C4 (page grouping).** `groupConversationPages(T's entries, this build's params)` gives T's page boundaries (`conversations.ts:154-173`).
  - If a peer of another build grouped with different `PAGE_ENTRIES` or `PAGE_CAP_BYTES` (a writer parameter, explicitly "not format", `:11-22`), then:
    - every id is untouched, but this page regroups and commits;
    - the peer sees its page keys differ, finds every id untouched, regroups back and commits;
    - this repeats forever.
  - `ucp:` has no guard entry, so nothing parks. This is a **new non-converging case (B3)**. Its trigger is a param change plus a stale tab; fast-forward runs only for Node pages (`fastForward/index.ts:222`), and a stale tab across a server update is the realistic way to get two builds.
  - Today it parks `conversations` (`prepare.ts:1089-1090`).

**Order rule: a construction that makes the theorem structural.** Build the merged list by walking **T**, never B or M:
1. `R` = T's entries in T's page and entry order. A repeated id has already parked (MC-14670).
2. Remove from R every id that is **mine deleted**: B has it, T left it untouched, M lacks it (a local delete). A peer-removed id is not in T, so it never enters R; a taken drop needs no removal step.
3. For each id left in R, the content is:
   - taken: T's item;
   - untouched, whether mine changed it or not: M's item (readable or held).
   - Placeholders and every other mismatch have parked before this step.
4. Mine-only ids are those with B none, T none and M readable present, in M order.
   - `anchor(m)` = the nearest item before m in M whose id is in R. Walk back past dropped, locally deleted and other mine-only ids.
   - m goes directly after `anchor(m)`, after the mine-only ids already placed at the same anchor (M order), and before the next id of R. This holds even when the peer inserted ids after the same anchor: this page's run comes first.
   - With no anchor, m goes to the head, before `R[0]`.

Consequences:
- **O1.** With no mine-only id and no own change, the merged list is R, which is T entry for entry. With C1 to C4 that gives `plan.unchanged`.
- **O2.** No writer reorders the list (SIZING premise, inherited), and every page adopts T's order for the ids T holds. So the relative order of any two committed ids never changes afterwards. That keeps "predecessor" stable across pages.

**Traced cases (INFERRED from source plus the rule above):**

| Case | Trace | Result |
|---|---|---|
| Two-page concurrent add (g1-r3 F1) | T0=[A]. Q: M unsaved. P commits T1=[A,N]. Q's anchor(M)=A, so [A,M,N]; Q commits T2. P: no mine-only, so R=T2=[A,M,N]; `plan.unchanged`. | 2 commits in total, one per add. Converges. |
| Both pending while receiving (three pages) | P adds O after N: [A,M,N,O]; others adopt T. | One commit per own change. |
| Concurrent removes of different ids | P removes X (T1). Q removed Y locally: X is dropped, Y is a local delete, so [A]; Q commits. P: Y is `has, removed, digest-equal`, so drop plus tombstone, giving [A]; unchanged. | Converges. |
| Concurrent removes of the same id | Q: `has, removed, absent`, so no-op; R = T; unchanged. | No commit. |
| Changes to different ids with page re-flow | Q keeps its own X and takes Y. Grouping is deterministic over entries, so Q commits once. P takes X (mine digest-equal), Y is untouched, so R = T2; unchanged. | Converges (needs C4). |
| Mine-only whose predecessor the peer removed | M=[A,X,M1], T drops X: anchor(M1)=A. | Deterministic. |
| Adjacent mine-only ids | M=[A,M1,M2,B], T=[A,N,B]: [A,M1,M2,N,B]. | Deterministic. |
| Mine-only at the head | M=[M,A], T=[N,A]: [M,N,A]. P adopts it. | Converges. |
| Untouched placeholder | Kept in T's position; entry equal (C3). | No commit. |
| Placeholder not in T, or touched | Parks. A malformed held item is never written (`conversations.ts:234-241`), so that page parks every peer conversation change for its lifetime. Same as today. | Residual; already parks. |
| Item skipped at `maxPages` | Not placed and not emitted (`conversations.ts:252-258`), so it does not affect R or the pages. | No loop. Reaching it is impractical (`MAX_PAGES = 4096`, `conversationModel.ts:39`). |
| Unequal page params across builds | See C4. | **Loops (B3).** |
| Unequal chunk caps across builds | Guard B hits on the taken `uct:` (`guard.ts:74-77`). | `ff-revert` park. |
| Digest-less unchanged unit (I1 exception (i)) | One fresh write and one commit. The peer takes it with a digest. | Bounded. |

**Precedent.** `mergeChatList` (`fastForward/units.ts:138-194`, VERIFIED) is an existing three-way id-list merge.
- When mine has not reordered the shared ids, theirs is the backbone. Ids missing from it go **before their nearest successor** in mine, else to the end.
- That rule converges as well, but it differs from MC-14674's literal **after its predecessor**: it gives [A,N,M] where MC-14674 gives [A,M,N].
- Do not reuse it for conversations unless the maintainer re-rules. A ~20-line function to the rule above is cheaper.

### Task 2: is the per-id three-way design still the smallest correct mechanism?

| Alternative | What it drops | What it fails |
|---|---|---|
| **Whole-section adopt.** Adopt T when M's whole section encodes to B; otherwise park. | The keep-mine rows, mine-only placement and the order rule (the r3 defect class). | MC-14665 (per id) and MC-14674 (a concurrent add merges). A page with any unsaved conversation write at the peer's commit parks. Conversation writes call `requestSaveNow` (`conversationStore.ts:563, 574`), so the window is short but reached in ordinary use. It still needs advance, read, held, busy, tombstone and guard: everything critical stays. Needs a maintainer re-ruling, and saves perhaps 15% of the plan. |
| **Membership must equal base** (the character-list precedent `mergeMembership`, `delta.ts:359-383`: mine's list differs from base, so `both-changed` parks). | Mine-only placement. | MC-14674 explicitly rules concurrent adds merge. Same re-ruling cost. |
| **Advance without reading changed units.** Register taken identities without a digest. | The read of records and chunks. | Breaks C1. The next pass rewrites every taken unit, and two pages loop. Not viable. |
| **Full `previousOfTree` re-read on every take.** | The incremental advance and the D1 differential. | Reads every record and chunk on every peer commit: up to 500+ conversations of turns, with a Pi 3 server floor. The cost is unbounded, and that is the reason the advance is incremental. |

Conclusion: the per-id design with T-walk order is the smallest mechanism that meets MC-14665, 14666, 14667, 14668, 14671, 14672 and 14674. The simplification worth taking is the construction above: walk T and overlay. It removes "base order plus patches" and makes O1 hold by construction.

### Task 3: remaining defect classes and the evidence each needs

**B2. Consent taken before an await, applied after a take (NEW; SUBSTANTIVE-grade for r4).**

Source, VERIFIED:
- `deleteAllSavedConversations` builds its count from `readableConversations()`, awaits `confirm`, then aborts and clears for the list **re-read** and calls `deleteAllConversations`. That function re-reads again and tombstones and removes every readable conversation (`utilityConversation.svelte.ts:2790-2804`, `conversationStore.ts:579-587`).
- Delete-oldest chooses `deleteIds` before `await whileAsking(... confirmDeleteOldest ...)` (`utilityConversation.svelte.ts:1459-1498`). `deleteOldest(ids)` later deletes those ids, whatever happened to them meanwhile (`:1763-1764`, `conversationStore.ts:590-600`).
- Single delete awaits `confirm` and then deletes by id (`utilityConversation.svelte.ts:2774-2786`).
- Nothing in `fastForward/` gates on an open dialog. A grep for `asking|prompt|dialog|modal` in `fastForward/` found only park-prompt and record-field names. INFERRED: a take can run while any of these dialogs is open.

Reachable sequences:
- **(a) Delete all.** The confirm says N. During it, P creates Z and commits, Q takes Z, and the user says Yes: Z is deleted and tombstoned, and Q commits the deletion to every page. Silent loss of a conversation the user never saw.
- **(b) Delete oldest.** The prompt shows oldest X by title and `updatedAt`. During it, P's scheduled reply lands in X (X is not busy on Q, because busy covers only the open or live id). After Yes, X is deleted together with the new turns. X may no longer even be the oldest.
- **(c) Single delete.** The user deletes X, which they named, including peer turns they have not seen.

Before the fix each of these peer changes parks, so nothing is taken and nothing is lost silently.

Closure (smallest):
- (a) delete exactly the ids that were counted when the dialog opened. This is a derived fix with no product question: it matches the confirmed count.
- (b) capture the saved object of each doomed id at the prompt, and delete only ids whose saved object is unchanged at apply. Writers copy on write (inherited premise), so object identity means unchanged. Skipped ids fall to the next send's ask (`deleteOldest` already filters ids by `indexOfReadable`).
- (c) see MQ1.

Tests:
- A reproducer per path: a pending confirm promise, apply `conversationsStep` taking an add or append, resolve Yes, then assert Z, or X's new turns, survive.
- Mutants: "deleteAll re-reads the list" and "deleteOldest ignores changed records".
- Files: `utilityConversation.svelte.ts`, `conversationStore.ts` (export-list T13 guard, g1-r3 E1), and a new test. They fit Slice 3.

**B3. Writer-parameter drift on pages (NEW non-convergence; see C4).**
- Closure: prepare compares `groupConversationPages(entries of T, current params)` with T's page boundaries, and parks `conversations` when they differ.
  - The page bodies are already read, so the cost is one canonical length per entry.
  - Optionally, also re-seal each taken id at this build's cap and park when the chunk boundaries differ. That turns adv F5's `ff-revert` prompt into an ordinary park.
- Test: a guard (it parks before and after). Host P encodes with `conversationParams:{pageEntries:2}`, and Q prepares with the defaults over P's tree, so Q parks. The plan as written would take, then loop.
- Mutant: "no grouping check". Killed only by a two-host loop test with mismatched `pageEntries` that asserts park, or a bounded commit count.

**B1. Fixpoint evidence (the third rejection's class, generalized).**
- R1/R6 must assert `plan.unchanged === true` directly, not "writes no `uc*`".
- A two-loop harness must count commits:
  - after the last own change, both pages run at least 20 idle ticks;
  - the commit key does not move.
- Add mutant M31 "`ucp:` registered without a digest" (breaks C1), killed by that harness.

**Reactive writers after a take.**
- `$effect(` under `src/ts/process/utility` (non-test): 0 hits. Every `writeRecordField` caller is run-driven or user-driven (`utilityConversation.svelte.ts:753-849`). `reloadOpenConversation` writes view state only (`:2681-2698`). VERIFIED for that scope.
- Not checked: Svelte components under `src/lib/Utility`.
- Evidence: the live check DV-2571-1 adds a step: after step (1)'s take, with Q's view open on X, the server commit key does not change for 60 s on either page.

**Already settled (no new demand), with what I checked:**
- **Tombstones.** The drop tombstones first; a tombstoned peer-add parks (MC-14672). `deleteConversation` and `deleteOldest` tombstone before assigning (`conversationStore.ts:572, 595-597`).
- **Busy.** Every row checks it (MC-14671).
- **Placeholders.** The Refs rule (C3).
- **Guard B.**
  - Entries are per identity, expire after 5 min and are replaced per identity (`guard.ts:17, 63-69`).
  - No conversation writer re-creates a pre-take chunk, because turn ids are unique (INFERRED). So no false-positive demand.
  - Parks need a user answer, Reload or Save mine (`saveLoop.ts:1178-1203, 2493-2498`). MC-14671's "until the page is idle" therefore means "until answered, as today". The r4 text should say so.
- **GC reachability.**
  - Every unit the next commit reuses is named by T: `next` holds only identities T names, plus `uck:` entries filtered to those still named, and held items not named by T park.
  - Commits are compare-and-swap on the current T, so a page commits only after advancing to the latest T.
  - R6's direct walk is the right evidence.
- **Capacity.** A take can push the list past local limits that writers check only at write time.
  - The count and total limits fall to the next send's existing ask.
  - The `maxPages` skip is reported, not silent (`conversations.ts:252-258`).
  - No demand.

**Pattern.** Each round found state the decision table did not model.

### Task 4: what r4 must contain, and maintainer items

**Order and membership section (replaces A2 and the MC-14668 wording; cite MC-14674).** Use the construction under Task 1 verbatim:
- the T walk;
- local-delete removal;
- content per decision;
- anchor = the nearest earlier M item whose id is in R, walking back past dropped, deleted and mine-only ids;
- the run sits directly after the anchor, in M order, before any T id that follows the anchor;
- with no anchor, the head;
- invariants O1 and O2.

**Fixpoint section.** State the theorem with C1 to C4, and map each condition to its enforcement:
- C1: the read and advance;
- C2: I2 plus guard B;
- C3: canonical entry equality, else park;
- C4: the grouping check, else park (B3).

**Tests (all designed, not demonstrated).**

| Id | Scenario | Expected | Class | Pre-fix result / against r3 |
|---|---|---|---|---|
| R14 | Two save loops, one memory backend: T0=[A]; Q adds M unsaved; P adds N and commits first; run to quiescence. | Q commits [A,M,N] exactly once; P's next pass is `saved wrote:false`; total commits after both adds = 2; after 20 idle ticks per page, the commit key is unchanged. | Reproducer | Pre-fix: parks. Against r3: P commits again (count fails). |
| R15 | Seeded property test: random B; random peer sequences (insert at any position, remove, append, record change, re-flow past `pageEntries`); M = B. | `planScopedEncode(db after apply, {previous: advancePrevious(old, RS)}).unchanged === true` | Reproducer | Pre-fix: throws. |
| R16 | Anchor table: (i) M=[A,X,M1,M2,B], T drops X and inserts N after A; (ii) head insert M=[M,A], T=[N,A]; (iii) a predecessor that is mine-only. | (i) [A,M1,M2,N,B]; (ii) [M,N,A]; (iii) the run stays together. | Reproducer | |
| R17 | Three pages, both pending while receiving. | Bounded commits; one order everywhere. | Reproducer | |
| G13 | Mismatched `pageEntries` between peer and this page (B3). | Park `conversations`. | Guard | |
| H5 / H6 / H7 | B2 paths: delete all, delete oldest, and single delete per MQ1. | Per B2 closure. | | |

New mutants:
- **M28** "peer-added appended at the end": killed by R14 and R15.
- **M29** "mine-only appended at the end": killed by R16 (i).
- **M30** "insert before successor (the `mergeChatList` rule)": killed by R16 (i).
- **M31** "`ucp:` without a digest": killed by R14.
- **M32** "no grouping check": killed by G13 run through a two-loop harness, asserting no repeated commit.
- **M33** "deleteAll re-reads the list": killed by H5.
- **M34** "deleteOldest ignores changed records": killed by H6.

Plus:
- the canonical-entry rule for held items, with a mutant "held untouched compared by id only", killed by a held entry with equal id and different chunk keys, which parks;
- an "Outside-db state inventory" table listing, for each of tombstones, open view, runs/preparing, held placeholders, delete confirms, guard B, park state, writer params and GC: its owner, how a take interacts with it, the rule and the test.

**Maintainer items before r4.**
- **MQ1 (optional, small; AskUserQuestion).** When a peer's change to conversation X is taken while this page's "Delete X?" confirm is open, and the user says Yes:
  - (a) delete X as it is now (recommended; they named this conversation);
  - (b) refuse and ask again.
  - Delete all and delete oldest need no question: the fix only honours what the user confirmed.
- No other product question. B3 and the fixpoint are engineering, and MC-14674 already settles order.

## Evidence

**Read in the worktree:**
- `Agents/stages/2571/PLAN.md` (whole), `g1-r3.md` and `adv-r1.md` (whole), `g1-r1.md:1-60`, `g1-r2.md:1-80`, `Agents/mc/store2merge.md` (whole).
- `codec/conversations.ts` (whole), `codec/reuse.ts:100-421`, `codec/scoped.ts:920-1019`, `codec/split.ts` (grep plus `:284-287, 1825-1829, 1895-1899`), `codec/assemble.ts:256-289` (grep context).
- `fastForward/advancePrevious.ts` (whole), `fastForward/guard.ts` (whole), `fastForward/units.ts:120-194`, `fastForward/delta.ts:282-450`.
- `previousOfTree.ts:170-330`, `saveLoop.ts:1021-1044, 1178-1203, 2080-2229, 2378-2557`.
- `utilityConversation.svelte.ts:740-879, 1450-1499, 1680-1814, 2681-2698, 2760-2805`, `conversationStore.ts:100-129, 555-602`.

**Greps (each COMPLETE within its stated path and pattern):**

| Pattern | Path | Hits |
|---|---|---|
| `conversation` | `prepare.ts` | 3 (`:1087-1090`) |
| `\bunchanged\b` | non-test storage | 40 listed; head-limited, PARTIAL, enough to locate `scoped.ts:929/1001` and `reuse.ts:402` |
| `fastForward\|\.unchanged\|peerAdvancedRuns` | `saveLoop.ts` | 15 |
| `writeRecordField\(\|\$effect\(` | non-test `process/utility` | 7, of which 0 are `$effect` |
| `persist*` | non-test `src` | 13 |
| `deleteIds\|deletionCandidates\|deleteOldest` | `process/utility` | 7 |
| `/** Mutation N` | `conversationStore.ts` | 6 |
| `asking\|prompt\|dialog\|modal` | `fastForward/` | 15, none a UI-dialog gate |
| `kind !== 'node'\|advancePrevious\(\|runAfter\(\|readEntityUnits` | `index.ts` | 5 |
| `MAX_PAGES` | `conversationModel.ts` | 1 |

**Not executed:** no tests and no mutants. Every outcome under "Traced cases" and every B item is a prediction from source plus the rule text.

**Labels:**
- VERIFIED: the cited source mechanisms (reuse, unchanged, emit, grouping, storedEntry, delete paths, guard, park).
- INFERRED: the loop and convergence traces, take-during-dialog reachability, no turn-id collision in guard B, and Svelte components with no reactive record writers (not searched).

## Open items
- Whether any `src/lib/Utility` component writes record fields reactively on a view change. Close it with the DV-2571-1 idle-commit step or a grep of the components.
- MQ1.

## Artifacts
- `C:/Users/yor42/AppData/Local/Temp/store2merge/adv2.md` (this file). No repository writes, no git or index operations, no processes started.
