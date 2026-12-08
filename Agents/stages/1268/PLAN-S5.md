STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #1268 S5 plan: MCP server UI

Placement: this r1 plan and its en-key appendix are superseded in part by PLAN-S5-r2.md (read both; r2 wins).

## Summary
1. UI over the merged S1-S2b model; base origin/main 2558dcc5c; no persisted change.
2. Library page, editor (the "server's page"), add sheet, workspace section, plus pure helper `mcpServerRows.ts`.
3. Non-UI edits: `FILESYSTEM_STARTER_VERSION = '2.4.2'`; read-only `workspaceStdioDeclined` in stdioApproval.ts.
4. LAN consent before `signInServer` closes S2b-2 F3; O-4 needs no gate text change. #1455 stays separate.
5. O-1 and O-2 are non-blocking, with defaults.

## Requirements and scope
In: PLAN.md S5 row and S2b-2 "Next stage"; T51 final; en.ts plus 7 locales. Rulings: MC-7990, MC-7991, MC-7993, MC-7995, MC-7996, MC-7998, MC-8562, MC-8681, MC-8684, MC-8897, MC-8898; brief: 2.4.2, two starters. Out: module stdio, run path, gate, OAuth flow, Hybrid.

## Approach and stages
- WorkspaceManager: `libraryView` adds `'server-sheet' | 'server-page'`; buttons "Add server from library", "Server library"; mounts `WorkspaceServers` after skills (WorkspaceHooks precedent).
- WorkspaceServers (new): rows from `resolveMcpRefs(config, DBState.db.utilityMcpServers)`; unreadable config: `skills.configUnreadable`, no mutators. Row: state, `rowRunState` label, Accept change (only `changed`) -> `acceptMcpChange(ws, id)`; Remove -> `removeMcpServer(ws, row.index, row.raw)`; shadowed note; Ask again (desktop stdio, `workspaceStdioDeclined({workspaceId, entryId})`) -> `resetWorkspaceStdioDecline` same pair, notice `askedAgain`.
- McpServerSheet (new, LibrarySheet pattern): readable unshared records -> `enableMcpServer(ws, id)`; "Added"; unreadable or shared: `needsNewer`, no Add; unreadable config disables Add.
- McpServerLibrary (new, lazy like LibraryPage): `readServerList` rows (name, kind, URL or command bidi-escaped, badges); Edit; Remove -> `removeServerRecord(entry.raw, confirm)` with the live element (a copy answers `changed`, mcpServerModel.svelte.ts:608-613), confirm from the MCP `workspacesReferencing` (libraryImport.ts:410 has the same name), then `revokeServerLanConsent(id)`. Unreadable or shared: label, Remove only. List unreadable: no add, no starters. Starters: `copyStarter('deepwiki')`; Filesystem: trimmed non-empty folder -> `copyStarter('filesystem', {folder})`, marked desktop-only, copyable everywhere (R4).
- McpServerEditor (new): name; kind (new only); URL; command; one input per argument (arguments may hold newlines); env rows; secret slots (name, use header/bearer or env, header name). New -> `addServerRecord`; edit -> `editChange(stored, draft)` -> `writeServerRecord(id, change, 'rename' | 'user-edit')` (name only is rename; changed fields only); hint `urlSignsOut` when `oauth` exists. Edit mode adds:
  - Sign in (http, admissible with LAN on, no header/bearer slot): if `admitServerUrl(url,false)` is `needs-lan` and neither `getAllowPrivate()` nor `hasServerLanConsent(id,url)`: `grantServerLanConsent(id, name, url, alertConfirm)`; a decline stops silently. Then `signInServer(id)` (default ui shows notices); disabled while pending.
  - Sign out (`oauth` present): `signOutServer(id)`, notice `signedOut`; no confirm.
  - LAN toggle (needs-lan URLs): grant or revoke; `persisted:false` -> `lanNotSaved`.
- Secrets: `TextInput hideText`, value starts `''`, never filled from the vault; the UI never names `connectionKeyForUi` or `connectionKey`. Placeholder from `connectionHasKey`/`connectionNeedsReentry` on the live slot (`vaultCarriers`). Only typed values or Clear (`''`) enter `secretValues` (both mint `rev`, model :445-447); inputs reset after save; no value in notices; `reference-only` mapped; inline `isCodeEnvName`, header and duplicate-name checks.
- O-4: none. Sign-out invalidates like an edit (MC-8897); the step label stays "server changed" (MC-8681); toolAuthorize.ts:287 is model text, outside ui-copy scope.
- F3: the LAN prompt precedes `signInServer`, so a LAN server no longer reaches `endpointRefused` naming its own host.
- `declinedOnPage` (en.ts:5900) says restart; the remedy becomes Ask again.
- #1455: separate ticket. stdioSpawn.ts adds the newline only under `opts`, the workspace branch (:104-108), and settles notifications only there (:181-188); module lines parse raw (:134-145). A non-UI spawn file, module behaviour (MC-175; MC-8566/8567 made it a follow-up), its own tests and PC run; no shared cause. OPEN (`gh issue view 1455`, 2026-12-08).

Dispatches, one writer at a time: C1 Sonnet (mcpStarters, stdioApproval, mcpServerRows, en.ts; U1-U5, U16); C2 Sonnet (Library, Editor; U6-U13, U20, U17 part); C3 Sonnet (Sheet, WorkspaceServers, WorkspaceManager, inventory; U14, U15, U17, U18); translator after C3 (U19). Then targeted tests, `pnpm check`, scratch mutants, Gate 2.

## Expected files
- New: `src/lib/Utility/{McpServerLibrary,McpServerEditor,McpServerSheet}.svelte`; `WorkspaceServers.svelte` (reason: WorkspaceManager is 34 KB; hooks precedent); `mcpServerRows.ts` (reason: testable seam).
- Changed: `WorkspaceManager.svelte`; `mcp/library/mcpStarters.ts`; `mcp/stdioApproval.ts` (reason: decline query, admission untouched); en.ts plus ko, cn, zh-Hant, ja, vi, de, es.
- Tests: four component tests, `mcpServerRows.test.ts`; changed `mcpServerModel.svelte.test.ts` (:542 unpinned row), `mcpWriterInventory.test.ts`, `stdioApprovalStore.test.ts`.
- Not touched: WorkspacePicker.svelte (`needWorkspace` already names servers).

## Invariants and compatibility
- I-S1 Changes go only through the model, config mutators, sign-in/out and consent APIs; the UI never assigns `utilityMcpServers`, `enabledMcp`, `oauth` or names a non-user reason; no UI variable named `oauth` (scan, inventory :66-69).
- I-S2 No secret value read or rendered (I7). I-S3 No sign-in to a private-IP http server before its LAN consent (R3). I-S4 Unreadable or shared entries never offered or rewritten (MC-350). I-S5 Stdio off desktop listed, marked, nothing asked (R4).
- MC-175/223/350: no format change.

## Acceptance scenarios
AS1 CRUD, rename, remove naming workspaces, starters. AS2 secrets masked, re-entry mints `rev`, row shows Changed, reference-only refused. AS3 LAN consent before sign-in; toggle. AS4 sign in/out; none for header/bearer servers. AS5 sheet, accept, remove, run-time states, Ask again. AS6 desktop-only, needs-newer. AS7 360 px, labels.

## Required tests
Base 2558dcc5c. RR rows DESIGNED, NOT DEMONSTRATED. Fixtures (MC-329): records from the real writers ("newer" = writer output plus a labelled key); workspaces via `createWorkspace` + `enableMcpServer`. Real model and config; mocks only for `signInServer`, `alertConfirm`, consent, `stdioSpawnRefusal`, keyAccess state. jsdom.

| id | scenario | class | base failure | file |
|---|---|---|---|---|
| U1 | filesystem copy ok, args end `server-filesystem@2.4.2`, folder | RR | `unpinned` | model test |
| U2 | `declinedOnPage` names Ask again | RR | says restart | rows test |
| U3 | `editChange` rename vs user-edit, changed fields only, untouched secret absent, Clear present, none -> null | NM | n/a | rows test |
| U4 | `rowRunState` desktopOnly, needsSecret (temporarily unavailable not flagged), needsLan, needsSignIn (O-1), ok | NM | n/a | rows test |
| U5 | refusal maps total; `declined` -> null | NM | n/a | rows test |
| U6 | library rows; unreadable/shared Remove only; list unreadable | NM | n/a | Library |
| U7 | remove names both workspaces; gone; refs Missing; decline keeps; LAN revoked | NM | n/a | Library |
| U8 | starters; empty folder writes nothing; off desktop marked, copyable | NM | n/a | Library |
| U9 | masked; `''` with a stored value; canary absent from DOM and notices; name-only keeps `rev`; typed mints; `${KEY}` refused | NM | n/a | Editor |
| U10 | rename on a record over today's argument limit succeeds | NM | n/a | Editor |
| U11 | `http://192.168.1.2`: lanWarning before `signInServer`; decline: no call, no grant; accept: grant then call; global on, https, loopback: no prompt | NM | n/a | Editor |
| U12 | Sign in hidden for stdio, header/bearer; Sign out calls `signOutServer(id)` | NM | n/a | Editor |
| U13 | LAN toggle grant, revoke, not-saved, needs-lan only | NM | n/a | Editor |
| U14 | sheet Add writes defHash ref; Added; unreadable; config unreadable | NM | n/a | Sheet |
| U15 | Accept only on changed; Remove by index+raw; Ask again only with a decline on desktop, exact pair | NM | n/a | WorkspaceServers |
| U16 | `workspaceStdioDeclined` false, true after a declined admit, false after reset, per pair | NM | n/a | stdioApprovalStore |
| U17 | buttons `min-h-11`; inputs named; rows `flex-wrap`, text `min-w-0 break-words` | NM | n/a | components |
| U18 | T51 lists below; UI never names `'oauth-write'`, `'sign-out'`, `'wrap-swap'`, `'restore-apply'`, `'boot-wrap'`, `connectionKeyForUi`, `connectionKey(` | DX | n/a | inventory |
| U19 | locale parity | CG, before and after | n/a | localeParity |
| U20 | names, URLs, commands bidi-escaped | NM | n/a | Library |
| U21 | existing Workspace and Library tests | CG | n/a | existing |

T51: addServerRecord [MODEL, EDITOR]; writeServerRecord [OWNER, MODEL, EDITOR]; removeServerRecord, copyStarter [MODEL, LIBRARY]; enableMcpServer [CONFIG, SHEET]; removeMcpServer, acceptMcpChange [CONFIG, WS_SERVERS]; signInServer [SIGNIN, EDITOR]; signOutServer [OWNER, EDITOR]; grantServerLanConsent [CONSENT, EDITOR]; revokeServerLanConsent [CONSENT, EDITOR, LIBRARY]; resetWorkspaceStdioDecline [stdioApproval, WS_SERVERS]; other rows unchanged.

## Mutants to kill
MU1 input filled from `connectionKeyForUi` (U9, U18); MU2 untouched secret sent as `''` (U3, U9); MU3 name-only as user-edit (U10); MU4 no LAN prompt (U11); MU5 prompt for https/loopback (U11); MU6 Sign in on header/bearer or stdio (U12); MU7 remove passes a copy (U7); MU8 confirm omits names (U7); MU9 empty folder copied (U8); MU10 desktop marking inverted (U4, U15); MU11 Ask again wrong pair or no decline (U15, U16); MU12 unreadable offered Edit/Add (U6, U14); MU13 Accept on ok (U15); MU14 needsSecret from `slot.key` (U4); MU15 reference-only generic (U5); MU16 value in a notice (U9); MU17 `min-h-11` or label dropped (U17); MU18 toggle off keeps consent (U13); MU19 remove keeps consent (U7); MU20 extra caller or reason literal (U18); MU21 version null (U1); MU22 bidi dropped (U20).

## Device rows owed to lane A (synthetic data)
- D7 Note 9 360 px: stdio "Desktop app only" in library, sheet, workspace; no Ask again; run asks nothing, `desktopOnly` notice; no horizontal scroll; buttons >= 44 px.
- P3 PC: editor add/edit/remove; Filesystem copy; consent shows `npx -y @modelcontextprotocol/server-filesystem@2.4.2 <folder>`; record whether npx resolves 2.4.2 and tools list.
- D8a Note 9 + PC (PLAN-S2B.r1.md:276-279): one refresh, lists, no dialog; `invalid_grant` -> needsSignIn, refresh slot cleared, `oauth` kept; AS down -> needsSignIn, all kept.
- D9b Note 9 + PC: token endpoint 307 to another host: nothing reaches it; notice; tokens kept.
- D8b Note 9 via the button (PC too): other-origin AS hosts named; decline sends nothing; accept and paste sign in, next run has a bearer; tampered state refused; PC http loopback reaches clear-text confirm.
- S5-U1 PC + Note 9: `192.168.x` http Sign in: prompt names host; decline: server logs nothing; accept: clear-text confirm next.
- S5-U2 Note 9: saved secret field empty, masked; CDP: `key ''` + `keyWrapped` (unprinted); re-entry -> Changed.
- S5-U3 PC: decline stdio consent; `declinedOnPage`; Ask again; next run asks.
- S5-U4 PC: remove a server two workspaces use: both named, both Missing.

## en.ts keys
Full list (names and English text, ui-copy skill, sentence case, straight quotes) in the companion appendix PLAN-S5-en-keys.md (place it beside this plan). New groups under `language.utility.servers`: `page` (24 keys), `editor` (38), `refusal` (19 incl. `restoring` and `read-only` with the skills wording; other ModelRefusalReason values use `editor.failed`), `workspace` (15 top-level, incl. `state`, `run`, `refusal` maps; other ConfigRefusal reasons reuse `library.skills.refusal`), `sheet` (6). Changed English: `servers.declinedOnPage` now names Ask again. `refusal['reference-only']` contains a literal `${NAME}`, so it is a plain string, not a template.

## Risks and trade-offs
- The decline query reads a plain Map; a decline made while the section is open shows on the next render.
- 2.4.2 is the maintainer's pin; P3 records whether npx resolves it.
- The PLAN row names a Sonnet Gate 2; U9/U11 enforce secret and LAN handling, so the orchestrator may pick opus.

## Premises
REOPENED: mcpServerModel.svelte.ts (whole); mcpServerRecord.ts:1-110, 335-587; mcpStarters.ts; mcpOAuthSignIn.ts:1-144, 300-448; mcpOAuthStore.ts:300-372; mcpServerNetworkConsent.ts; stdioApproval.ts:230-289; stdioSpawn.ts:8-17, 95-214; runServerTools.ts:278-338, 505-590; workspaceConfig.ts:225-307, 470-562; keyVaultStore.svelte.ts:155-205; mcpWriterInventory.test.ts; en.ts:5887-6160; WorkspaceManager, LibrarySheet, LibraryPage, WorkspacePicker, TextInput; toolAuthorize.ts:281-287; mc/1268-s4.md; PLAN-S2B(.r1).md device rows; S2b handoffs; #1455 state.
INHERITED FROM SIZING: PLAN.md rulings, stages, amendments; `getAllowPrivate` semantics; locale file set.

## Open items
- O-1 (product, non-blocking): needs-sign-in derives only from the record. Recommended: "Sign-in needed" when `oauth` exists and the refresh slot has no key, else "Signed in"; nothing without `oauth`. Cost: a server issuing no refresh token shows it right after a working sign-in. Alternative: no badge.
- O-2 (orchestrator): if stdioApproval.ts must stay untouched, show Ask again on every desktop stdio row (the tap may do nothing).
- Artifacts: this file and PLAN-S5-en-keys.md, both in %TEMP%\1268-s5-design; the repository Write was denied. No location survey needed.
