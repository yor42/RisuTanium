[EDITORIAL]

# Gate 2 incremental re-check (rc1): #2620 M2, commit e7c48116b and merge 94d125fbf

Reviewer: opus-reviewer, fresh, read-only in the repository. Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\nodem2` at HEAD 94d125fbf (parents e7c48116b and 5ed599ab9), `git status --short` empty before and after my runs, `core.autocrlf=true`. This is an incremental check, not a Gate 2 restart; g2-r1's rulings on secret handling, key-slot refusal and scheduled-run advertising are reused, and I re-checked only what the commit and the merge could have changed.

## Summary

- (a) The committed application tree is the Gate 2 snapshot plus exactly the one requested assertion. No other `src` blob differs; no line-ending drift in the index.
- (b) The merge is clean in content as well as in text: every file is taken from the side that changed it, and the 8 locales (the only files both sides touched) keep both sides' hunks intact. No merged-in code reaches the Node sender, its gate, its tripwire or the OAuth-bound skip.
- (c) STAGE_HANDOFF.md is accurate on what it states, including the G21 leftover, but its Leftovers list is incomplete and its evidence section does not name the pre-merge snapshot. Both are record wording, so EDITORIAL. No SUBSTANTIVE finding.

## Findings

### F1 (EDITORIAL): Leftovers omit three Gate 2 advisories and one mutant advisory

- `Agents/stages/2620/STAGE_HANDOFF.md` "Leftovers" lists G21 (g2-r1's N2) and I4, but not g2-r1's N1 (`signInAppOnly` shown for any Node 401, untrue for a server with its own header or bearer key; a ui-copy Q9 imprecision with desktop parity), N3 (`mcpServerRows.ts` import weight) or N4 (Node workspace row label "Needs local network access" with no page control), nor mutants.md's K2b advisory (status-swapped mark rows; equivalent against today's server, a gap against the "the mark decides" contract; not closed in impl-report-2.md).
- MC-2747 wants every leftover dispositioned. Smallest fix: one line each in Leftovers (dropped, known-limitation, or "for S4b's opener"). Follow-up class: fix-in-this-PR (record only) or known-limitation.

### F2 (EDITORIAL): handoff evidence does not name its snapshot after the merge

- The handoff was committed in e7c48116b, before the merge, yet line 3 says origin/main was merged in before the PR. The "Gates and evidence" bullets (`pnpm check` 0 errors, target suites pass) are pre-merge results (g2-r1 snapshot), and the merged-tree run (48 files, 762 tests, `merged-vitest.txt`) and the merged `pnpm check` are not recorded.
- Smallest fix: state that those results are for 3b2136957 plus the working tree, and add the merged-tree results once `pnpm check` finishes (as #2677 did with its "merge re-check" record commit). Follow-up class: fix-in-this-PR (record only).

No other finding.

## (a) Commit equals the Gate 2 snapshot plus change 1

- `git diff --stat 3b2136957 e7c48116b`: 32 files. `src`: 24 files = 19 modified (8 locales, 4 Svelte components, `mcpServerRows.ts`, `mcpServerRows.test.ts`, `untrustedFetch.ts`, `mcpOAuthStore.ts`, `libraryTransport.ts`, `gateBypassInventory.test.ts`, `runServerTools.ts`) + 5 new tests (`McpServerNodePage.svelte.test.ts`, `nodeLibraryFetch.test.ts`, `libraryTransport.node.test.ts`, `runServerToolsNode.svelte.test.ts`, `nodeLibrarySender.test.ts`). Matches g2-r1. Non-src: 8 files under `Agents/stages/2620/`. No `server/` change.
- Reference for the reviewed snapshot: g2-r1's scratch copy `g2scratch\wt\src` (its mutated files were restored, per g2-r1 Evidence 5). Script `rc-scratch\cmp.mjs` compared every one of the 7860 `src` blobs in e7c48116b against that copy by git blob SHA (raw or CRLF-normalized): 7859 equal, 1 differs, 0 missing. COMPLETE.
- The one differing file, `src/ts/storage/tests/nodeLibrarySender.test.ts`, differs by exactly one added line (`git diff --no-index --ignore-cr-at-eol`):
  `+            expect(Object.keys(hit.headers)).not.toContain('risu-header')`
  inside "the upstream never sees the page auth or the proxy headers". The row already asserts `fake.hits.length > 0`, and `hit.headers` is Node's `IncomingHttpHeaders` (lowercase keys), so the new assertion is not vacuous. It is a compatibility guard (passes before and after; the server already drops every `risu-*` name), as g2-r1 F1 intended.
- Line endings: all 24 changed blobs contain no CR (`blobCR=false`). Working-tree EOL matches g2-r1's description (3 new files CRLF, `libraryTransport.node.test.ts`, `nodeLibrarySender.test.ts` and `mcpServerRows.test.ts` LF). `git ls-files --eol` on the merged tree: locales `i/lf w/crlf`, `nodeLibrarySender.test.ts` `i/lf w/lf`.
- Stage records: `PLAN.md`, `g1-r1.md`, `g2-r1.md`, `impl-report.md`, `impl-report-2.md`, `mutants.md`, `tr-report.md` in `Agents/stages/2620/` equal their `%TEMP%\nodem2` originals after CRLF normalization (7/7 identical).

## (b) Merge 94d125fbf

- `git diff --name-only 3b2136957 5ed599ab9`: 94 files; branch side 32; union 118. Intersection: exactly the 8 locale files (`src/lang/{cn,de,en,es,ja,ko,vi,zh-Hant}.ts`). `gateBypassInventory.test.ts` was not touched by main.
- Script `rc-scratch\merge.mjs`: every non-intersecting file's merged blob equals the blob of the side that changed it (0 mismatches, no merge-only change). For each locale, the branch's `-U0` hunks (base to e7c48116b) equal main-to-merge, and main's hunks equal branch-to-merge: 8/8 both true.
- Locale semantics: main added `toolApprovalAutoCreate*`, `sideChat*`, folder `auto*` keys, `'auto-create'` and `autoCreate`; none collides with `needsServerLan`/`signInAppOnly`. Grep on the merged tree: each of the two keys appears exactly once per locale (16 occurrences, 8 files), next to `appOnly` in the same server-notice object (cn/de/zh-Hant use quoted keys).
- Reachability of the sender from merged-in code: across the 66 main-side `src` files, no added line references `libraryTransport`, `untrustedFetch`, `runServerTools`, `mcpServerRows`, `mcpOAuthStore`, `libraryNativeFetch`, `nodeLibrary*`, `McpServer*`, `WorkspaceServers`, `createLibraryClient`, `fetchNative`, `proxy-library` or `nodeStorage` (0 matches; zero is the result).
- Production callers on the merged tree: `listWorkspaceServerTools` is still called only at `utilityConversation.svelte.ts:2107`, inside `if (workspaceId !== null && !toolFree)`; `libraryNativeFetch` callers are `libraryTransport.ts` and `speech/transport.ts`, both unchanged by the merge (g2-r1 covered both).
- Dark gate: main's `utilityConversation.svelte.ts` change adds only `sideChatTargetCleared` and its use in the record target; `utilityGate.ts` changed only a doc comment. `utilityAvailable()` (unchanged, desktop/Android store2 only) still makes the prepare step return `available: false` (`:1523`), and `runSendWith` fails the turn at `:2027` before the listing at `:2107`. Side chats go through the same `runSendWith`, so a Node page still never lists. The tripwire, the stream bound and the OAuth-bound skip are in files main did not touch.

## (c) STAGE_HANDOFF.md claims

Checked against the copied reports and source:
- 77 mutants, 65 killed, 5 equivalent, 7 gaps: matches mutants.md line 1.
- Gaps K16b, K19m, K5b, K5c, K9g, K9i, K19q closed in impl-report-2.md, each KILLED: matches its table.
- NR rows fail at base, 77 of 133 with the seam stub: matches mutants.md "Run B".
- Mark mapping (blocked-private, redirect-refused, others a plain Error, reported as `network`) and the SSE bound of 2: match `untrustedFetch.ts:270-343`.
- Gate 1 [EDITORIAL] with E1-E5 applied; Gate 2 [EDITORIAL] with three contracts holding; editorial applied and passing: match g1-r1/g2-r1 and my run.
- G21 leftover: accurate. g2-r1 lists it as mutant G21 (SURVIVED 0/50) and advisory N2, "a missing concurrency guard against a future regression, not a defect today". The handoff calls it the same and leaves it for S4b's opener, which is a valid disposition for an advisory.
- Not checked (session-process statements): the guard `worktree=none` note and the grant sequence.
- Gaps: F1 and F2 above.

## Rebuttals from the previous round

None (g2-r1 had no SUBSTANTIVE finding; its F1 is applied and verified above).

## Maintainer questions

None.

## Evidence

1. `node rc-scratch\cmp.mjs <worktree> e7c48116b g2scratch\wt 3b2136957`: output quoted in (a). Executed.
2. `git diff --no-index --ignore-cr-at-eol` of the scratch copy against `git show e7c48116b:src/ts/storage/tests/nodeLibrarySender.test.ts` (`rc-scratch\sender-commit.ts`): one added line. Executed.
3. `node rc-scratch\merge.mjs <worktree> 3b2136957 5ed599ab9 e7c48116b 94d125fbf`: output quoted in (b). Executed.
4. In the worktree at 94d125fbf, `node node_modules\vitest\vitest.mjs run src/ts/storage/tests/nodeLibrarySender.test.ts src/ts/process/mcp/tests/gateBypassInventory.test.ts src/lang/localeParity.test.ts src/lib/Utility/tests/utilityGate.test.ts`: 4 files, 49 tests passed, exit 0 (vitest 4.1.12). Log `rc-scratch\rc-vitest.txt`. `git status --short` afterwards: empty.
5. Session evidence read, not rerun: `merged-vitest.txt` tail shows 48 files and 762 tests passed; `suites.txt` has 48 entries including the 5 new suites, `gateBypassInventory`, `usageCallSites` and `localeParity`. `merged-check.txt` was still in progress (last line `$ svelte-check ...`); I did not start a second `pnpm check`.
6. Reasoning, not execution: the dark-gate and side-chat reachability argument in (b), from source reads at the cited lines.

## Artifacts (outside the repository)

- `C:\Users\yor42\AppData\Local\Temp\nodem2\g2-recheck.md` (this file)
- `C:\Users\yor42\AppData\Local\Temp\nodem2\rc-scratch\cmp.mjs`, `merge.mjs`, `sender-commit.ts`, `rc-vitest.txt`
- No repository writes, no git or index operations other than reads.
