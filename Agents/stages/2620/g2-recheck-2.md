[EDITORIAL]

# Gate 2 remediation re-check 2: #2620 M2, advisories N1-N4 folded in

Reviewer: opus-reviewer, fresh (dispatch `nodem2-g2-rc2`). I did not write or plan this code. I made no repository writes and no git or index operations other than reads.

Snapshot reviewed: worktree `C:\Projects\RisuAI\.claude\worktrees\nodem2`, HEAD 94d125fbf (a merge of origin/main onto e7c48116b), plus the uncommitted working tree:
- 19 modified files (`git diff --stat`: 167 insertions, 47 deletions);
- 4 untracked files: `Agents/mc/nodem2.md`, and the report copies `Agents/stages/2620/g2-recheck.md`, `impl-report-3.md` and `tr-report-2.md`.

`git status --short` showed the same 23 entries before and after my runs.

## Summary

There is no SUBSTANTIVE finding, so the token is [EDITORIAL]. The six questions:

1. **N1 matches MC-15560.** HOLDS (source and execution).
2. **N3 is behaviour-neutral.** HOLDS. The secret-handling, key-slot refusal and scheduled-run advertising contracts are untouched.
3. **N4 matches MC-15561 in both surfaces.** HOLDS. Desktop is unchanged.
4. **The N2 row pins the concurrency property.** HOLDS: a microtask-level split is killed.
5. **Copy.** Acceptable under ui-copy. Two wording ambiguities are listed as advisories. The 7 locales are sane.
6. **Record edits.** The new text is accurate, but parts of `STAGE_HANDOFF.md` it did not touch are now stale, and one new leftover line is wrong. See F1 (EDITORIAL, fix-in-this-PR).

## Findings

### F1 (EDITORIAL): STAGE_HANDOFF.md misstates the final head in places

File: `Agents/stages/2620/STAGE_HANDOFF.md` (working tree, LF).

The new lines 33 and 55-67 are accurate, and the `g2-recheck-2.md` citation is this report. The problems:

- **Line 21 is stale after N1.** "On `node`, `auth-required` also gives `signInAppOnly` (I3)." After N1, a server with its own header or bearer key gets `keyRejected` (`runServerTools.ts` `failureNotice`).
- **Line 23 is stale after N3.** "`oauthBoundShape` is exported from `mcpOAuthStore.ts`." It now lives in `mcpServerRecord.ts`, and `mcpOAuthStore.ts` no longer exports it.
- **Line 28 (Copy) is incomplete.** It lists only `servers.needsServerLan` and `servers.signInAppOnly`. It omits the 3 new keys: `servers.keyRejected`, `servers.page.needsServerLan` and `servers.workspace.run.needsServerLan`. Lines 58 and 61 cover them only in part.
- **Line 74 (new leftover) is wrong.** "Gate 2's K2b equivalence (against the current server) stands as argued in `mutants.md`." `mutants.md` lists K2b as an equivalent survivor with a suggested row. `impl-report-2.md` (line 14 and table row K2b) added that row, and K2b was KILLED 1/50. The row is in `src/ts/network/tests/nodeLibraryFetch.test.ts`: a marked 403 with `PROXY_REQUEST_INVALID` gives a plain Error, and `PROXY_DESTINATION_BLOCKED` at 502 is still blocked-private. `g2-r1.md` line 89 also records K2b as killed after the strengthening. So no K2b leftover exists, and line 43's gap list could add K2b.
- **Line 66: "the 48 suites ... plus localeParity" overcounts.** `suites.txt` has 48 entries and `localeParity.test.ts` is one of them (`merged-vitest.txt`: 48 files, 762 tests).
- **Line 60: "dependency-free `mcpServerRecord.ts`" is loose.** The module imports `src/ts/connections/connections` (`mcpServerRecord.ts`, first import). The accurate claim is that it has no OAuth-store or reactive-state import: `mcpServerRows.test.ts` now passes with the `stores.svelte` mock removed, as executed below.

Follow-up class: fix-in-this-PR. These are wording-only record fixes, and the next stage's opener reads this file (MC-3621).

### F2 (EDITORIAL): small stale wording in code and test names

- The `rowRunState` doc comment in `src/lib/Utility/mcpServerRows.ts` still says "a private-address http URL without consent is `needsLan`". The new `onNodePage` field documents the Node variant, but the function summary does not mention `needsServerLan`.
- The test name "a private-address row follows the server: needs-LAN when privateProxy is off, ..." in `McpServerNodePage.svelte.test.ts` (workspace describe) now asserts `run.needsServerLan`. The name still reads loosely true, but "needs the server to allow it" would match the sibling row the coder renamed.

Follow-up class: fix-in-this-PR (optional) or known-limitation.

## Rulings on the six questions

### (1) N1 against MC-15560: HOLDS

- **Node, record with its own key.** `failureNotice(ref, failure, route, ownKey)` returns `keyRejected:<id>` for `auth-required` when `route === 'node' && ownKey`.
- **Node, no key of its own.** It returns `signInAppOnly:<id>`.
- **Any other route.** It returns `needsSignIn:<id>` unchanged.
- **Route on desktop and Android.** The route is `tauri ? 'native' : caps !== null ? 'node' : null` (`runServerTools.ts`, `listInto`). Desktop and Android are both Tauri, so they take `native`. `failureNotice` has one call site, which passes `route ?? 'native'`.
- **"Has own key" reads no new secret.** `ownKey` is `slots.length > 0` at the `prepareHttpRef` return.
  - `slots` holds only `header` and `bearer` slots (the loop `continue`s on any other `use`).
  - Each value was already read for sending, and a blank value skips the server earlier with `needsSecret`.
  - So `ownKey` is true exactly when the record carries at least one header or bearer slot. No `readKey` call was added.
- **The value survives the slot wipe.** `ownKey` is a stored boolean. The `finally` that wipes `result.ref.slots = []` cannot change it. Mutant R3 shows that reading `slots.length` at notice time would break it.
- **The OAuth-bound skip is unchanged.** `if (route === 'node' && oauthBoundShape(record))` still returns before the LAN read, the slot loop and the bearer line.
- **Status mapping.** `auth-required` comes from an upstream 401 (`libraryTransport.ts`, the `response.status === 401` branches). The bearer-source path cannot run on Node, because there the bearer is null.

### (2) N3 behaviour-neutral: HOLDS

- **The predicate moved verbatim.** `oauthBoundShape` is byte-for-byte the same body, now exported from `mcpServerRecord.ts`. `mcpOAuthStore.ts` imports it, and `liveCheck` still calls it.
- **One definition, every caller on it.** The listing (`runServerTools.ts`) and `rowRunState` (`mcpServerRows.ts`) import it from `mcpServerRecord`.
  - Grep across `src` shows exactly one definition and no remaining import of it from `mcpOAuthStore` (COMPLETE).
  - No test mocks it.
- **Mutant R8 proves the agreement.** It removes the header/bearer exclusion in the moved predicate. That fails `mcpOAuthStore.svelte.test.ts` (R11, no source for a record with a user slot), `runServerToolsNode` and `mcpServerRows`.
- **Contracts untouched.** These files are not in the diff: `untrustedFetch.ts` (the tripwire, serialization and stream bound), `mcpServerModel.svelte.ts` (the slot writers' `${NAME}` refusal), `libraryTransport.ts` and `utilityConversation.svelte.ts` (the sole `listWorkspaceServerTools` caller, behind `!toolFree`). The `gateBypassInventory` suite passes.

### (3) N4 against MC-15561: HOLDS

- **Shared state.** `rowRunState` returns `needsServerLan` instead of `needsLan` when `context.onNodePage === true`. Every other branch is unchanged.
- **Workspace rows.** `WorkspaceServers.svelte` passes `onNodePage: nodePage` (`libraryOnNodePage()`, a platform constant) and maps `needsServerLan` to `text.run.needsServerLan`.
  - On desktop, `nodePage` is false, so the state stays `needsLan` and reads "Needs local network access".
  - The consent control and its `lanKnown` path are untouched.
- **Library rows.** `McpServerLibrary.svelte` adds a `serverLan` `$state` filled once per mount from `nodeCaps().privateProxy`, only when `nodePage`. The effect has a `live` cleanup, and a caps failure sets false.
  - The label shows when `nodePage && serverLan === false` and the record's http URL is a private literal.
  - On desktop, `nodePage` is false, so no label and no caps read. The library had no LAN label before, so desktop is unchanged.
- **The listing notice still names the operator remedy.** It stays `needsServerLan` (`prepareHttpRef`).
- **Unknown caps (null) show no label.** That is the implementer's choice. MC-15561 is silent on the loading state, and it matches the workspace's `serverLan ?? true`.

### (4) N2 pins the concurrency property: HOLDS (execution)

- **Mutant R1.** It inserts `await Promise.resolve();` between the limit check and `openStreams++` in `nodeLibraryFetch`.
  - The only failing row out of 51 is "three GETs started together without awaiting: exactly one is refused and two are sent".
  - This is a stronger split than the coder's 5 ms timer, because a single microtask already over-admits.
- **The row is a regression guard, not a reproducer.** It passes on current code, since the check and the increment are synchronous today. That matches `impl-report-3.md`.

### (5) Copy and locales

Executed checks:
- `localeParity` passes.
- `${server}` is present in `keyRejected` in all 8 locales. The two label keys have no placeholders.
- Every changed locale file is pure CRLF (byte count: `lf=0` in each), the same as before.

ui-copy review questions for the 3 new en keys:

1. **Rules.** `keyRejected` is a recoverable error: it states the problem, the remedy ("Check the key in the server's settings") and the scope ("unavailable in this reply"). The two labels are a short state badge (risk proportionality).
2. **Keys and placeholders.** Keys are new, the signatures match their neighbours, and parity passes.
3. **Nothing lost.** The labels name the actor who decides. The listing notice still carries `RISU_PROXY_ALLOW_PRIVATE=1`.
4. **Context.**
   - I read both components. The library label sits in the badge row next to "HTTP" and "Sign-in needed".
   - The workspace label sits in the row's run-state slot.
   - `keyRejected` is a listing notice.
5. **No new caveat or friendliness.**
6. **American English.**
7. **Tests updated.** The tests that pinned `run.needsLan` on Node pages were updated in the same diff.
8. **Plain text only.**
9. **Every path to `keyRejected`.** Its only source is a Node 401 for a record with a header or bearer slot, and that matches the ruling. The remedy is wrong only if the header slot is not an auth header (for example a tenant id) while the 401 is about something else. MC-15560 explicitly covers "header or bearer key", so this is accepted by the ruling.
10. **Agreement with adjacent text.** See the advisories on "Server" ambiguity below.

Locale sanity:
- The term for "key" is consistent: ko 키, ja キー, cn 密钥, zh-Hant 金鑰, de Schlüssel, es clave, vi khóa.
- Korean particles are correct (`${server}이(가)`).
- de, es, vi and the Chinese forms mirror the English "its key" construction.
- No locale dropped the "unavailable in this reply" sentence.

### (6) Record edits

- **`Agents/mc/nodem2.md`.** MC-15560 and MC-15561 carry `Kind: product ruling` and match the implemented behaviour.
- **`STAGE_HANDOFF.md`.** The new paragraphs are accurate. The stale and incorrect lines are listed in F1.

## Rebuttals from the previous round

None. g2-r1 and g2-recheck were [EDITORIAL] with no rebuttal on file. g2-r1's F1 (assert that `risu-header` is absent upstream) is recorded as applied on handoff line 46, and I did not re-examine it: it is outside this diff.

## Maintainer questions

None.

## Non-blocking improvements (advisory; no effect on the token)

- **A1. "Server" is ambiguous in the badge "Server must allow local addresses".**
  - The badge sits on an MCP server's row, so "Server" can read as that MCP server rather than the RisuAI host. That points the user at the wrong machine.
  - MC-15561 phrases the remedy as "the server's operator must allow local addresses".
  - An option that keeps it a short badge: "Host must allow local addresses", or "Needs the server operator's permission".
  - Cost: one en string plus 7 translations. This is a copy choice for the maintainer.
- **A2. `keyRejected` reads awkwardly.**
  - "rejected its key" grammatically suggests the server rejected its own key.
  - In a listing where `needsServerLan` uses "The server" to mean the host, "the server's settings" may also read as the host's settings.
  - An option: "`${server}` didn't accept its key. Check the key in `${server}`'s settings." Or name the place in the UI: "Edit the server in the library to check its key."
  - Cost: one en string plus 7 translations.

## Evidence

All runs on Windows 11, Node via `node_modules/vitest/vitest.mjs` v4.1.12. `node_modules` is the worktree's real folder; a scratch junction points to it.

1. **Suite run (execution, worktree snapshot above).**
   - Suite list: the union of the 48 suites in `suites.txt` and every `*.test.ts` under `src` matching `mcpServerRecord['"]|mcpOAuthStore['"]` (rg: 32 files), deduplicated to 61 files.
   - The list includes `src/ts/process/mcp/library/tests/mcpServerRecord.test.ts` and `src/lang/localeParity.test.ts`. It is in `rc2-scratch\suites-rc2.txt`.
   - Command: `node node_modules/vitest/vitest.mjs run <61 files>` from the worktree.
   - Result: **Test Files 61 passed (61), Tests 1090 passed (1090), exit 0.** Log: `rc2-scratch\run1.txt`.
   - The suites importing the record or the store via a different string form, such as relative `./mcpServerRecord`, are covered by the regex, which matches the module-name suffix. It is COMPLETE for that pattern.
2. **`pnpm check`.** Not run, per the brief: the session is running it separately.
3. **Mutants (execution, scratch copy only).**
   - The copy is at `rc2-scratch\wt`: `src`, `server`, `util`, `patches`, `public` and the root configs, with `node_modules` as a junction to the worktree's.
   - Driver: `rc2-scratch\mut.ps1`. Log: `rc2-scratch\mut-log.txt`. Per-mutant output: `out-R*.txt`.
   - After the run, the six mutated files hash-equal the worktree's.

| id | mutation | result |
|---|---|---|
| R1 | `await Promise.resolve()` between the stream-limit check and `openStreams++` | KILLED 1/51 (the N2 row only) |
| R2 | `ownKey: false` always | KILLED 2/19 (header and bearer 401 rows) |
| R3 | notice reads `result.ref.slots.length > 0` (wiped in `finally`) instead of the stored `ownKey` | KILLED 2/19 |
| R4 | `keyRejected` branch on `route === 'node' \|\| ownKey` (leaks to Tauri) | KILLED 1/19 (Tauri guard row) |
| R5 | `rowRunState` ignores `onNodePage` | KILLED 5/33 (rows unit, library label x2, workspace x2) |
| R6 | library caps failure sets `null` instead of `false` | KILLED 1/14 |
| R7 | workspace passes `onNodePage: false` | KILLED 2/14 |
| R8 | moved `oauthBoundShape` loses the header/bearer exclusion | KILLED 3/88 (`mcpOAuthStore`, `runServerToolsNode`, `mcpServerRows`) |
| R9 | library label on `serverLan !== true` (shows while unknown and when allowed) | KILLED 1/14 |

4. **Line endings (execution, byte count of LF vs CRLF on every changed file).**
   - All `src` files are uniform CRLF except `mcpServerRows.test.ts`. That file is uniform LF, as g2-r1 recorded, and its index blob is LF.
   - `STAGE_HANDOFF.md` and `Agents/mc/nodem2.md` are uniform LF.
5. **Source read.**
   - The full code diff (`rc2-scratch\..\rc2-diff.txt`, 373 lines).
   - `runServerTools.ts:253-275`, `:440-560`, `:567-663`.
   - `untrustedFetch.ts:245-324`.
   - `mcpServerRows.ts:100-152`.
   - `McpServerLibrary.svelte:1-215`.
   - The `WorkspaceServers.svelte` grep for `nodePage` and `serverLan`.
   - The `libraryTransport.ts` grep for `auth-required` and 401.
   - The `mcpServerRecord.ts` imports.
   - `Agents/mc/nodem2.md`, `STAGE_HANDOFF.md`, `mutants.md:150-171`, `impl-report-2.md` and `g2-recheck.md`. Report claims were treated as unverified and checked above.
   - The `.claude/skills/ui-copy/SKILL.md` review questions.
6. **Reasoning, not execution.**
   - That desktop and Android take the `native` route (read from the route expression).
   - The equivalence of the moved predicate (read from the diff).
   - The copy judgements A1 and A2.
   - That the scheduled-run advertising is untouched (the file is not in the diff, and `gateBypassInventory` passed).

## Artifacts (all outside the repository)

- This report: `C:\Users\yor42\AppData\Local\Temp\nodem2\g2-recheck-2.md`
- `C:\Users\yor42\AppData\Local\Temp\nodem2\rc2-diff.txt` (code diff snapshot)
- `C:\Users\yor42\AppData\Local\Temp\nodem2\rc2-scratch\` holds:
  - `suites-rc2.txt` and `run1.txt`
  - `mut.ps1`, `mut-log.txt` and `out-R1.txt` to `out-R9.txt`
  - `wt\`, the scratch copy. Its `node_modules` is a junction to the worktree's folder: remove it as a link only, never recursively.
