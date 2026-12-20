STATUS: PLAN READY

## Summary
#2389, Tier 2, critical contracts: persisted write (a third writer of `consent/mcp-stdio-approvals.json`) and the security boundary (secret reads while naming rows). One PR:
- An engine snapshot and a single-row revoke on `writeChain`. The revoke writes first and drops the row from memory after, like the restore clear. The memory drop touches only the target hash, and the owner only when live memory's owner map is empty.
- A resolver that reuses `resolveWorkspaceStdio` as the only workspace-hash producer. It never rejects.
- A `RememberedPrograms.svelte` section and 18 en keys plus 7 locales.

The format is unchanged (v1). A revoke is audit-logged with existing labels only.
OQ-1 to OQ-3 are settled: MC-13943 (OQ-1 option a) and MC-13944 (OQ-2 a+b, OQ-3). Revision 1 answers Gate 1 F1 to F7.

## Requirements and scope
- MC-13940: name rows by re-hashing the current configs. Secrets are read only for workspace rows no secret-free server matched. Values are never shown, logged or kept. A failed read leaves the row unidentified.
- MC-13941: rows that match nothing are listed under their owner, or an unknown-owner label, as "no longer set up". Each row has Revoke. No bulk action.
- MC-13942: the section sits in Advanced settings next to Workspace tool approvals. The button says "Revoke".
- MC-13943: a row whose module is an unloaded stub is listed under the module name as "not shown while this module isn't loaded", with its own Revoke. No module body is loaded.
- MC-13944: a workspace row is set up only when a server enabled in that workspace matches it. The section uses Workspace tool approvals' visibility gate. An unreadable file shows only the notice; rows held in memory that page are not listed.
- MC-350: an unreadable file shows a notice, no Revoke, and is never written.
- The seal, session grants and declines keep their behaviour.
- Running programs are not stopped. The next use asks again, because admission runs per activity.
- Out of scope: format changes, Revoke all, listing session grants, and any edit to the prompts or to `resolveWorkspaceStdio`.

## Approach and stages
**S1 Engine, `stdioApproval.ts`.**
- `listStdioApprovals()`: awaits `loadState()`.
  - `loaded` mode returns `{mode:'loaded', rows}`, with `rows` a fresh array of `{ownerKey, hash, at}`.
  - `unwritable` mode returns `{mode:'unwritable'}` with no rows (MC-13944).
- `revokeStdioApproval(ownerKey, hash, audit:{url:string|null})` returns `{ok:true} | {ok:false, reason:'unwritable'|'failed'}`. It never rejects. It adds one step to `writeChain`, in the same chaining form as `clearWorkspaceStdioApprovalsForRestore`. Inside the step:
  1. `loadState()`. If the mode is `unwritable`, return `unwritable` with no write and no memory change (scenario 2).
  2. If the row is absent (own-property check at both levels), return `ok` with no write and no audit.
  3. Build the next maps with `emptyMap()` at both levels, never `{}` (scenario 6). Omit the target, and omit an owner left empty in this snapshot. The snapshot is used only for encoding.
  4. Write `{v:1, approvals}` with `'unconditional'`.
  5. Only after the write returns, change live memory (`state.approvals`) in exactly two ways (scenario 3):
     - delete `state.approvals[ownerKey][hash]`, the target hash only;
     - then delete `state.approvals[ownerKey]` only if that live owner map now has no own keys.
     Owner emptiness is never taken from the encoded snapshot, and the snapshot's owner map is never copied or assigned back into memory. A Remember of another hash for the same owner can land in memory while the write is awaited (`recordStdioConsent` adds synchronously), and it must survive. A write that throws: `console.error` with a fixed message, return `failed`, memory untouched.
  6. Then `auditSpawnRevoked`.
- Removing the last row writes `{"v":1,"approvals":{}}`. The file is not deleted, so it stays a valid v1 file that reads as `loaded` (scenario 5).
- No access to `sessionGrants`, `declined`, `declinedWs`, `asks`, `workspaceAsks` or `workspaceSealed` (scenario 4). A revoke while sealed is allowed, because a removal resurrects nothing.
- **Race (scenario 1).** All writers are serialized on `writeChain`. `persist()` encodes memory when its step runs, so:
  - a Remember queued before the revoke lands first and is then overwritten without the row;
  - a Remember queued after it encodes memory without the row, and with any other hash remembered for the same owner during the write (step 5 keeps it);
  - a revoke after the restore clear finds the row absent.
- **Audit: log it.**
  - Why: the log's help says it records "approvals that ended", and grant revokes from settings are already logged (`logRevoked` in `toolGrants.ts`).
  - New `auditSpawnRevoked({url, ws})` next to `auditSpawnDecision` in `toolAudit.ts`. It calls `appendAudit({dec:'revoked', src:'settings', cap:'stdio-call', url, ws})`. All values already exist, so there is no format change.
  - `ws` is the id after `ws:`, or null for module rows. `url` is the identified URL or null.
  - `auditServer` reduces the URL to `stdio:<hash>` or `wsmcp:stdio/<id>/<defHash>`. These are the same `srv` values the spawn decision logged, with no secret (scenario 7).

**S2 Resolver, new `src/ts/process/mcp/stdioApprovalList.ts` (reads the database).**
`listRememberedPrograms(seams?:{readKey?})` returns `{mode:'unwritable'} | {mode:'loaded', groups}`.
- **It never rejects.** Each row is resolved inside its own catch. A throw while resolving a workspace candidate counts as a failed read for that row (`unidentified` when nothing matched). A throw while resolving a module row gives `notSetUp`. A row-level error never drops the row or the listing.
- A group is `{ownerKey, kind:'module'|'workspace', ownerName:string|null, rows}`.
- A row is `{ownerKey, hash, at, status:'current'|'notSetUp'|'unidentified'|'notLoaded', serverName, lines:string[], auditUrl:string|null}`.
- Groups use a `Map` (scenario 6). Order: modules, then workspaces, each in database order; unknown owners last. Rows are newest first.
- Owner kind follows the `ws:` prefix rule.

Module rows (`DBState.db.modules`, first holder per id, as `moduleListOf` does):
- Owner gone: `ownerName` null, `notSetUp`.
- `isModuleStub` with entry `mcp:true`: `notLoaded` (MC-13943, no body load). A stub without `mcp`: `notSetUp`.
- `typeof module.mcp?.url !== 'string'`: `notSetUp`. This check runs before `parseMcpUrl`, which calls `mcp.startsWith` and would throw on a non-string.
- A string `mcp.url` that is not a workspace URL and parses as `stdio-spawn`: `stdioSpecHash === hash` gives `current`, with lines and `auditUrl = mcp.url`. Anything else: `notSetUp`.

Workspace rows:
- Workspace gone: `notSetUp`, no reads.
- Candidates come from a new export in `runServerTools.ts`, `workspaceStdioCandidates(workspaceId)`, which returns `{entryId, defHash, envSecrets}[]`. It uses `isServerOffered`'s filter (non-shadowed, ref not null, state `ok`/`changed`, `liveRecord` of kind `stdio`) plus `defHash = resolved.current.hash`.
- **Pass 1:** candidates with `!envSecrets` go through `resolveWorkspaceStdio({workspaceId, entryId, hash:defHash, signal:null, readKey})`. That path never calls `readKey`.
- **Pass 2:** per workspace, only while that workspace still has unmatched rows after pass 1. A workspace with no rows, or with all its rows matched in pass 1, gets no pass 2 and no `readKey` call. The `envSecrets` candidates go through the same call, each at most once per listing.
- From a `ready` result the resolver keeps only `spawnHash`, `serverName` and `consentViewOf(spec)`, then drops the result.
- Any other result (`needsSecret`, `secretUnavailable`, `changed`) is a failed read. No match plus any failed read gives `unidentified`; otherwise `notSetUp`.
- A match gets `auditUrl = buildWorkspaceServerUrl({kind:'stdio', id, hash:defHash})`.
- The resolver writes no logs.

Lines: a pure `programDetailLines(view: WorkspaceStdioConsentView)` in `stdioSpec.ts`.
- Built from the prompt's line keys (`mcpStdioConsentCommand`, `mcpStdioConsentArgument`, `mcpStdioConsentEnvironment`, `mcpStdioConsentSecretEnvironment`) with `quoteForConsent`.
- A module spec's env becomes `plainEnv` in `Object.entries(spec.env)` order, because the module prompt shows its values in that order.
- The formatters are untouched. R1 pins equality with the prompts' detail block (defined in R1).

**S3 UI, new `src/lib/Setting/Pages/Advanced/RememberedPrograms.svelte`.** It goes after `<WorkspaceToolGrants />` inside the same `utilityVisible` block in `AdvancedSettings.svelte` (MC-13944). Its markup mirrors `WorkspaceToolGrants`:
- `h2` heading, help text, and a card `rounded-md border border-darkborderc bg-darkbg p-3` per owner.
- Owner name in bold, or the unknown label plus the raw id in `break-all text-sm text-textcolor2`. A kind label says Module or Workspace.
- Per row: the server name in a `bdi`, each line in `bdi break-all` as plain text (never `{@html}`), the status labels in `text-draculared`, and the date when `at > 0`.
- Revoke: `Button styled="danger" className="min-h-11 min-w-11"` with aria-hidden visible text and an sr-only `revokeLabel(program, owner)`. `program` is the quoted command when the row is `current`, otherwise `unnamedProgram`.
- **When it lists:** `listRememberedPrograms` is called from `onMount` and after a revoke settles, and nowhere else. It is never called inside `$effect`, `$derived` or any other tracked context, because it reads `DBState.db` and, in pass 2, vault secrets, and a tracked call would re-run (and re-read secrets) on every database mutation. This follows `WorkspaceToolGrants.svelte`'s `onMount(refresh)`.
- States: loading, empty, unwritable (notice only, no rows, no buttons), rows, and list failed.
  - The resolver never rejects (S2). The component still catches a rejected listing, so it never stays on loading: it shows the `listFailed` line with role=alert, no rows and no buttons, and logs one fixed `console.error` message without the error object.
- Revoke, then list again. `failed` shows the alert-role `revokeFailed` line. `unwritable` lists again and so shows the notice.
- No Revoke all. Theme tokens only, `DBState.db`, no `any`. The implementer applies the frontend-design rules within this markup.

**S4 Copy.** Keys under `language.utility.rememberedPrograms` in `en.ts`:
- heading "Remembered programs"
- help "Programs you chose to remember when a module or Utility workspace asked to start them. Revoke one and you're asked again the next time it starts. A program that's already running keeps running. These approvals stay on this device."
- loading "Loading remembered programs…" (match en.ts ellipsis style)
- empty "No programs are remembered."
- unreadable "The saved list of remembered programs can't be read, so it's kept as it is and can't be changed here."
- listFailed "Remembered programs couldn't be shown."
- kindModule "Module"; kindWorkspace "Workspace"
- unknownModule "Unknown module"; unknownWorkspace "Unknown workspace"
- noLongerSetUp "No longer set up"
- unidentified "Can't show this program: a secret it uses couldn't be read."
- notLoaded "Program not shown while this module isn't loaded." (MC-13943)
- rememberedOn (date) => `Remembered ${date}`
- revoke "Revoke"
- revokeLabel (program, owner) => `Revoke ${program} for ${owner}`
- unnamedProgram "this program"
- revokeFailed "The approval could not be revoked."

The translator adds all 7 locales in the PR, and `localeParity` must pass (MC-058).

## Expected files
| File | Change | Size |
|---|---|---|
| `stdioApproval.ts` | snapshot and revoke | ~90 |
| `toolAudit.ts` | `auditSpawnRevoked` | ~5 |
| `stdioSpec.ts` | `programDetailLines` | ~20 |
| `runServerTools.ts` | new export only | ~25 |
| new `stdioApprovalList.ts` | resolver | ~190 |
| new `RememberedPrograms.svelte` | section | ~160 |
| `AdvancedSettings.svelte` | mount | +2 |
| `en.ts` + 7 locales | keys | ~20 each |
| new `stdioApprovalRevoke.test.ts` | engine tests | — |
| new `stdioApprovalList.svelte.test.ts` | resolver tests | — |
| new `RememberedPrograms.svelte.test.ts` | component tests | — |
| `AdvancedSettings.{nodePrivateProxy,privateNetwork}.test.ts` | add a `vi.mock` of the new component, as for its siblings | small |

Totals: about 510 application lines, about 1000 test lines and about 170 locale lines.

## Invariants and compatibility
- The file stays v1, device-local, and outside `.bin`/`.rtb` (MC-175/223 untouched). Older builds read the revoke's output.
- An unwritable file is never written, and a failed write changes nothing (MC-350).
- A revoke removes exactly one hash from memory and the file. Any other row, including one remembered for the same owner while the revoke's write is in flight, survives in memory and on disk.
- Prompts, admission, the restore clear, session grants and declines are unchanged.
- No secret value reaches a return value, the DOM, a log, the audit log or the store.
- No module body is loaded.
- The listing never rejects and is never run from a tracked reactive context.

## Acceptance scenarios
- A1: rows are listed under their owners with the prompt's lines.
- A2: a revoke removes one row from memory and the file, and the next use asks again.
- A3: no Remember ordering resurrects or loses a row, including a Remember for the same owner during the revoke's write.
- A4: an unwritable file shows the notice, and a revoke of a row held in memory refuses with 0 writes and identical bytes.
- A5: after a failed write the row still admits and is still listed, and the bytes are unchanged.
- A6: session grants, declines and the seal are untouched.
- A7: revoking the last row leaves `{"v":1,"approvals":{}}`, which reloads as `loaded`.
- A8: `__proto__` keys are safe.
- A9: no read when a secret-free server matches, reads only for unmatched rows of the workspace that has them, a failed read gives `unidentified`, and the secret never leaks.
- A10: gone, edited, disabled or malformed configs give `notSetUp`, and a stub gives `notLoaded`.
- A11: one audit entry per successful revoke and none otherwise.
- A12: the UI states (including list failed), labels, accessible names, failure message, listing only on mount and after revoke, and no bulk action.

## Required tests
There are no regression reproducers: the APIs do not exist at base 68bffb35c, and an import failure does not qualify. Each acceptance test is falsified by a mutant below. Every mutant kill is DESIGNED, NOT DEMONSTRATED until the implementer runs it.

Fixtures (MC-329):
- Rows come from the real producer, `admitStdio`/`admitWorkspaceStdio` answered Remember. Workspace `spawnHash` comes from `resolveWorkspaceStdio` over the same database.
- Records come from `addServerRecord` plus `enableMcpServer` with a CANARY secret (the `workspaceStdio.svelte.test.ts` `boot`/`addStdio` pattern).
- Stubs come from `stubModule` (`moduleStubOf`).
- Only the unreadable and v2 bytes are seeded literally, as T59 does.
- Byte store: `createMemoryByteStore` (`failWrite`, `writes`). It has no hold hook, so a held write wraps `store.write` and holds after encoding. A fresh page is `vi.resetModules`.

| id | scenario: assertion | class |
|---|---|---|
| E1 | A1: snapshot rows and `at`; an absent file gives loaded, [] and no write | acceptance |
| E2 | A2: row gone from file and memory; others parse equal; next `admitStdio` prompts +1 | acceptance |
| E3 | A3: first write (Remember B) held, then `revoke(A)`, then release: stored has B and not A; revoke unsettled while held | acceptance |
| E4 | A3: revoke write held, Remember B (different owner) meanwhile: final stored = {B} | acceptance |
| E4b | A3: m1 owns only h1 (Remember through `admitStdio`). Hold the revoke write of (m1, h1). While it is held, Remember (m1, h2) through `admitStdio` with m1's second spec (as after an edit of m1's URL). Release. Stored file and memory hold m1/h2 and not m1/h1. After `vi.resetModules`, admitting h2 for m1 gives 0 prompts | acceptance |
| E5 | A4: for v2 bytes and for invalid bytes: answer Remember for module A in that unwritable mode, so memory holds the row (`persist()` returns early). Revoke A: result `unwritable`, `writes` [], stored bytes identical to the seed, A still admits this page with 0 prompts, snapshot is `unwritable` with no rows | acceptance |
| E6 | A5: `failWrite`: `failed`; bytes identical; `isStdioApproved(A)` with 0 prompts; still listed; works after the failure clears | acceptance |
| E7 | A6: session S and decline D, then revoke A: S admits and D refuses, both with 0 new prompts; `workspaceStdioSealed()` unchanged (also when sealed) | acceptance |
| E8 | A7: exactly `{v:1,approvals:{}}`; reload is loaded and []; a new Remember writes; an emptied owner key is absent | acceptance |
| E9 | A8: `__proto__` module row survives a revoke of m1 across reload and can itself be revoked; `revoke('constructor','x')` is ok with no write | acceptance |
| E10 | A11: success gives one `{revoked, settings, stdio-call, ws, url}`; unwritable, failed or absent give none | acceptance |
| R1 | A1: the compared block is `formatX(...).split('\n')` from the element after the first `''` up to, not including, the last `''`, i.e. without the header line, its blank line, the trailing blank line and the question. Case 1, module: a spec parsed by `parseMcpUrl` from a real module URL with two args (one containing `‮`) and two env entries; `programDetailLines({command, args, plainEnv: Object.entries(spec.env), secretNames: []})` equals the block of `formatStdioConsent(name, spec)`. Case 2, workspace: a view from `consentViewOf` of a resolved spec with plain env and two `secretNames`; `programDetailLines(view)` equals the block of `formatWorkspaceStdioConsent(ws, server, view)` | compatibility guard (pins display = prompt; passes as soon as the function exists) |
| R2 | A1/A10: module `current` with `auditUrl`; edited, deleted or workspace-URL module gives `notSetUp`; deleted owner gives `ownerName` null | acceptance |
| R3 | A10: stub with mcp gives `notLoaded`; without mcp gives `notSetUp`; the slot stays a stub | acceptance |
| R4 | A9: W1 has a secret-free server whose row matches in pass 1: `current`, `auditUrl` = urlOf(id). W2 has an env-secret server enabled and (a) no rows, then (b) only a row matched in pass 1 by a secret-free W2 server. In both variants `readKey` is called 0 times for the whole listing | acceptance |
| R5 | A9: env-slot match is `current` with a `(secret)` line; readKey only for that server; `JSON.stringify(listing)` lacks CANARY | acceptance |
| R6 | A9: changed secret gives `notSetUp`; `VaultKeyUnavailableError`, another error or '' gives `unidentified` | acceptance |
| R7 | A10: workspace gone gives unknown owner, `notSetUp`, 0 reads; server disabled gives `notSetUp` | acceptance |
| R8 | A9: after list and revoke, console args, audit inputs and `writes` bytes lack CANARY | acceptance |
| R9 | A8: `__proto__` owner is its own group; one owner's rows form one group | acceptance |
| R10 | A4: unwritable gives no groups and 0 reads | acceptance |
| R11 | A10: a remembered module row whose module's `mcp.url` is then set to a number, and another to an object: the listing resolves (does not reject), both rows are `notSetUp`, and other rows in the same listing are unaffected | acceptance |
| C1-C9 | A12 (jsdom, mocked list module, engine and `$state` DBState): loading until a deferred listing settles; empty; unwritable notice with 0 buttons; labels, unknown owner with raw id and dates; Revoke arguments and re-list; `failed` gives role=alert and the row stays; sr-only label; `<img src=x onerror=x>` command renders as text; buttons === rows | acceptance |
| C10 | A12: after mount and the first listing settles, mutate `DBState.db` (assign a new module array and a workspace field) and flush; the list mock was called exactly once. After one Revoke it was called exactly twice | acceptance |
| C11 | A12: the list mock rejects: the loading text is gone, the `listFailed` line has role=alert, 0 Revoke buttons, and `console.error` was called with the fixed message and no error object | acceptance |
| G1 | Existing `stdioApprovalStore`, `restoreClearsStdioApprovals`, `workspaceStdio.svelte`, AdvancedSettings tests (with the mock) and `localeParity` | compatibility guard (passes before and after) |

## Mutants to kill
| Mutant | Rule broken | Test that must fail |
|---|---|---|
| M1 | revoke writes off `writeChain` | E3 |
| M2 | no memory drop after the write | E2, E4 |
| M3 | unwritable refusal removed | E5 (`writes` non-empty, bytes changed) |
| M4 | memory drop before the write | E6 |
| M5 | revoke clears session grants or declines, or resets the seal | E7 |
| M6 | `{}` copy instead of `emptyMap()` | E9 |
| M7 | audit before the write or on failure | E10 |
| M8 | empty owner map kept | E8 |
| M9 | snapshot returns rows when unwritable | E5 |
| M10 | secrets read for all candidates up front | R4 |
| M11 | failed read mapped to `notSetUp` | R6 |
| M12 | grouping with a plain object | R9 |
| M13 | `result.spec` kept in the row | R5, R8 |
| M14 | stub branch calls `useModuleById` | R3 |
| M15 | `{@html}` lines | C8 |
| M16 | Revoke shown when unwritable | C3 |
| M17 | `programDetailLines` without `quoteForConsent` | R1 |
| M18 | owner emptiness or contents taken from the encoded snapshot instead of live memory (`delete state.approvals[owner]` when `next[owner]` is absent, or `state.approvals[owner] = next[owner]`) | E4b |
| M19 | `typeof mcp.url === 'string'` guard removed | R11 |
| M20 | pass 2 runs for every workspace with an env-secret candidate, not only for a workspace with unmatched rows | R4 |
| M21 | listing called from `$effect` instead of `onMount` | C10 |
| M22 | component without a catch on the listing | C11 |

## Risks and trade-offs
- SIZING scenario 1's "same row re-remembered during its revoke write" is unreachable: the row admits in memory during the write, so no prompt for it can open. No compare-and-delete is added, because its mutant could not be killed. A different hash for the same owner is reachable and is covered by S1 step 5 and E4b.
- Inherited: the store has no fresh read. Another page's rows can be overwritten from memory, exactly as `persist()` already does. Not widened.
- A vault secret read can wait on `vaultReadyPromise`, so the section stays on its loading text. Stdio spawning is desktop-only, and pass 2 cannot run on Android because no rows exist there. Accepted.
- `runServerTools.ts` is a heavy import graph, but it is already in the bundle, and component tests mock the list module.
- A module id starting with `ws:` is shown as a workspace, the same as the engine and the clear do.
- `resolveWorkspaceStdio` is read-only here (`readServerStamp` only reads counters). Its `changed` result counts as a failed read, so a row is never falsely shown as "no longer set up".
- Not adopted (Gate 1 advisory, polish only): a generation counter for latest-listing-wins, disabling a row's Revoke while in flight, and skipping pass 2 when `stdioSpawnRefusal() !== null`. The implementer may add them without a plan change.

## Finding dispositions
| Finding | Disposition | Changed section |
|---|---|---|
| F1 SUBSTANTIVE | ADDRESSED | S1 step 5 and Race; Invariants; A3; E4b; M18; Risks first line |
| F2 EDITORIAL | ADDRESSED | Status line; Summary; Requirements (MC-13943, MC-13944); S1, S2, S3, S4 references; Open items |
| F3 EDITORIAL | ADDRESSED | E5 rewritten; A4; M3 kill note; S1 step 1 |
| F4 EDITORIAL | ADDRESSED | S2 "never rejects" and the `typeof` guard; S3 states and catch; S4 `listFailed`; R11, C11; M19, M22 |
| F5 EDITORIAL | ADDRESSED | S3 "When it lists"; Invariants; A12; C10; M21 |
| F6 EDITORIAL | ADDRESSED | R1 (exact block, module and workspace cases); S2 Lines |
| F7 EDITORIAL | ADDRESSED | S2 Pass 2; R4 (second workspace, 0 `readKey` calls); M20 |

## Premises
REOPENED (checked in source for this plan):
- P1, format, memo, writers and clear order: `stdioApproval.ts:56-117,388-438`.
- P2, null-prototype maps: `stdioApproval.ts:47-49,66-78`.
- P3, in-memory-only state: `stdioApproval.ts:36-44`.
- P4, module row = first owner id plus `stdioSpecHash`: `stdioApproval.ts:248-261`, `stdioSpec.ts:76-80`.
- P5, spawn hash = `defHash` plus env-slot values, empty is `needsSecret`, `readKey` seam: `runServerTools.ts:136-203`.
- P6, candidate filter: `runServerTools.ts:103-117`, `workspaceConfig.ts:233-289`.
- P7, stubs carry entry fields with `mcp` a boolean and no URL: `moduleStubMatch.ts:22-26`, `store2/format/types.ts:155-170`. Boot stubs modules: `bootDispatch.ts:342`. Stubs are skipped: `modules.ts:1175`. First holder wins: `moduleRefList.ts:50-68`.
- P8, audit labels: `toolAudit.ts:35-36`. `srv` reduction: `:187-211`. Grant-revoke precedent: `toolGrants.ts:260-277`.
- P9, mount and gate: `AdvancedSettings.svelte:11-16`, `utilityGate.ts:12-14`. Sibling mocks in the two AdvancedSettings tests.
- P10, prompt line keys: `en.ts:1072-1086`.
- P13 (Revision 1), a Remember adds to live memory synchronously and then queues `persist()`: `recordStdioConsent`, `stdioApproval.ts:180-200`. `persist()` encodes `state.approvals` inside its chain step and returns early when not `loaded`: `stdioApproval.ts:104-117`.
- P14 (Revision 1), `parseMcpUrl` calls `mcp.startsWith` first, so a non-string throws: `stdioSpec.ts:34-36`.
- P15 (Revision 1), both formatters build header, `''`, detail lines, `''`, question; module env in `Object.entries` order, workspace plain env then secret names: `stdioSpec.ts:120-170`.

INHERITED FROM SIZING:
- P11: admission runs per activity, and a running program is not stopped.
- P12: spawning is Tauri-only, with no device rows.

## Open items
- Settled: OQ-1 by MC-13943 (option a: list under the module name with `notLoaded`, load nothing). OQ-2 (a) and (b) and OQ-3 by MC-13944.
- Note for the Orchestrator, not blocking: the `listFailed` line (S3, S4) covers a path the resolver makes unreachable by construction (it never rejects). It is a defensive state the Gate 1 correction asked for, not a new product behaviour. If the Orchestrator judges the wording or the state a product choice, ask it; recommended as planned.
- No location survey is needed. Artifacts: this file only (edited in place).

## Revision 1
Gate 1 round 1 [REJECT] (`gate1-verdict.md`), revised 2026-12-20:
- F1: S1 step 5 now names the two live-memory deletions exactly (target hash; owner only if live memory's owner map is empty) and forbids using or copying the encoded snapshot. Added E4b and M18 (killed by E4b).
- F2: status is PLAN READY; MC-13943 and MC-13944 cited in Requirements; OQs moved to settled in Open items.
- F3: E5 seeds a memory row by answering Remember in unwritable mode, revokes it, and asserts `writes` [], identical bytes and `unwritable`.
- F4: S2 states the listing never rejects, adds the `typeof mcp.url === 'string'` guard, and maps row-level errors to `unidentified` or `notSetUp`. S3 catches a rejection and shows `listFailed`. Added R11, C11, M19, M22 and one key.
- F5: S3 lists from `onMount` and after a revoke only, never tracked. Added C10 and M21.
- F6: R1 names the compared block (after the first blank line, before the last) for a module spec and a workspace view with `secretNames`.
- F7: R4 adds a second workspace with an env-secret server and no unmatched rows, asserting 0 `readKey` calls. Added M20.
