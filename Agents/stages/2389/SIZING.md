# #2389 sizing: Remembered programs (list and revoke saved stdio approvals)

Base: origin/main 68bffb35c. Worktree C:/Projects/RisuAI/.claude/worktrees/stdioforget, branch claude/stdioforget.
Tier 2 (new writer of a consent file: critical contract, persisted write and revoke). Rulings: MC-13810..13815 (Agents/mc/stdioconsent.md), MC-13900..13902 (Agents/mc/stdioui.md), MC-13940..13942 (Agents/mc/stdioforget.md).

## Mechanism today

- `src/ts/process/mcp/stdioApproval.ts` owns `consent/mcp-stdio-approvals.json` (byte store, `getAppStore()`):
  v1 `{ v: 1, approvals: { [ownerKey]: { [hash]: { at } } } }`. ownerKey = module id, or `ws:<workspaceId>`.
  `loadState()` memo: mode `loaded` | `unwritable` (unreadable, wrong shape, newer version: bytes never written for the page).
  Writers: `persist()` (Remember, on `writeChain`) and `clearWorkspaceStdioApprovalsForRestore()` (restore seal; writes the
  file without `ws:` rows, then drops them from memory; never writes an unwritable file; absent file stays absent when nothing to drop).
  In-memory only: `sessionGrants`, `declined`, `declinedWs`, `asks`, `workspaceAsks`, `workspaceSealed`.
- Module hash: `stdioSpecHash(spec)` in `stdioSpec.ts`, spec from `parseMcpUrl(module.mcp.url)` (`stdio-spawn`). Modules: `DBState.db.modules`
  (see `getModuleMcpEntries` in `src/ts/process/modules.ts` for the skip rules: stubs, workspace server URLs).
- Workspace hash: `workspaceSpawnHash(defHash, secretEnv)` in `stdioSpec.ts`; resolution in
  `resolveWorkspaceStdio` (`src/ts/process/utility/runServerTools.ts`): `resolveMcpRefs(workspaceConfigOf(ws), DBState.db.utilityMcpServers)`,
  `liveRecord`, `defHash`, secrets via `vaultCarriers(DBState.db)` + `connectionKey` (`VaultKeyUnavailableError`).
- Prompt text: `formatStdioConsent` / `formatWorkspaceStdioConsent` with `quoteForConsent` (escapes hidden/bidi characters).
- Admission runs at every activity (module: `beginMCPActivity` in `mcp.ts`; workspace: `workspaceStdio.ts` per call), so a revoked row
  simply makes the next use ask again. A running program is not stopped (consistent with the 2026-12-20 Decline-after-Once ruling).
- UI precedent: `src/lib/Setting/Pages/Advanced/WorkspaceToolGrants.svelte` (+ test), mounted in `AdvancedSettings.svelte`;
  copy under `language.utility.toolGrants` in `src/lang/en.ts`.

## Product decisions (settled)

- MC-13940: rows are named by re-hashing current configs; a workspace row no secret-free server matched is named by reading the env-slot
  secrets and hashing locally; values never shown, logged or kept; a failed read leaves the row unidentified.
- MC-13941: rows matching nothing are listed under their owner (or an unknown-owner label) as no longer set up, each with Revoke; no bulk action.
- MC-13942: section "Remembered programs" in Advanced settings next to Workspace tool approvals; button "Revoke".
- Issue constraints: file stays v1 and device-local; unreadable file stays untouched (MC-350): the list shows a notice and no Revoke;
  restore seal and session grants keep current semantics.

## Changed contract (critical)

A third writer of `consent/mcp-stdio-approvals.json`: revoke one (ownerKey, hash) row. Failure scenarios to design against:
1. revoke races a Remember `persist()` or the restore clear on `writeChain` and resurrects or loses a row;
2. revoke writes an `unwritable` file (MC-350 breach);
3. memory and disk disagree after a failed write (row gone in memory but still on disk, or the reverse);
4. revoke touches session grants, declines or the seal;
5. removing the last row: absent-vs-empty file shape (must stay a valid v1 file either way);
6. prototype-named owner keys/hashes (`__proto__`) — the maps are null-prototype; keep own-property checks;
7. a secret value reaching the DOM, a log, the audit log or a persisted place while naming rows.

## Stages

One PR: engine (list snapshot + revoke on the write chain), resolver (rows -> display), Svelte section, copy (en + 7 locales), tests.
Device rows: none expected (Tauri-only spawn; unit and component tests cover the logic). Audit log: decide whether a revoke is logged
(`toolAudit` has a `revoked` decision label already) — designer proposes, Gate 1 judges; no new persisted format.
