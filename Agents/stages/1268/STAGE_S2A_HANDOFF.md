# #1268 (T5) STAGE_S2A_HANDOFF: slots at rest and in travel (KeyCarrier host union)

## Completed
- PR from `claude/1268-s2a` (`Refs #1268`), stage S2a of Agents/stages/1268/PLAN.md rev 4 (section c).
- `KeyCarrier = {id, name, key, keyWrapped?}` in `connections/keyVaultStore.svelte.ts` (the leaf; its imports are unchanged). `VaultHost.findConnection`/`listConnections`, every store reader and writer, `exportKeySnapshot`, `rtbKeyRecords` and the six `keyAccess` exports take it; `exportKeyReader` returns `CarrierKeyReader`, still assignable to `ExportKeyReader` for the `.bin` callers. Connection call sites are unchanged.
- `process/mcp/library/mcpServerRecord.ts`: `mcpSlotCarriers(db)` (the live raw slot objects of readable, non-shared records, never reader copies), `vaultCarriers(db)` (connections first, then slots; first holder of an id wins), `isMcpCarrierId`.
- `connections/vaultBoot.ts`: the host lists and finds over `vaultCarriers(getDatabase())`, so pending write and verified swap, leave flush, boot unwrap, boot wrap, staged restore apply and wrap, and `vaultKnownPlaintexts` all cover slots. These paths never call `writeServerRecord`, so they never mint `rev`.
- `connections/vaultNotifier.ts`: one re-entry notice, one cadence key over all ids; MCP slots get their own sentence (`vaultMcpSecretNeedsReentryNotice`, en.ts plus 7 locales; the Korean text was written by the session, the maintainer reviews it). Keep-plain is not split (device-wide condition).
- `drive/exportKeys.ts`: `liveRtbExportKeys` snapshot and lines over the carrier union (one joint confirm names slot labels; decline writes nothing). `.bin` (`binExportConnections`, `binKeySnapshot`, binTranslate) is untouched and connection-only.
- `mcpServerModel.svelte.ts`: commit first, then `setConnectionKey` on the live slot re-found by carrier id through `vaultCarriers(DBState.db)` (`writeSlotValue` removed); a `${NAME}`-only value is refused (`reference-only`); a carrier id held by a connection is refused (`invalid`), clears included.

## Architectural decisions (stage-level, inside PLAN rev 4)
- Stage amendments accepted at the stage Gate 1: SR-A1 `mcpServerRecord.ts` hosts the carrier helpers (cycle-free: its only value import is `connections.ts`, which imports types only); SR-A2 `vaultNotifier.ts` split; SR-A3 en.ts plus 7 locales.
- Undecryptable slots follow the shipped connection path (Gate 1 ruling E1): the full `.rtb` config unit carries `key ''` plus the opaque envelope, no side line, after the one confirm names it; cancel writes nothing. That is the MC-3074/3076 implementation (#495 is closed), and MC-7996 asks for nothing more. AGENTS.md's line "#495, still open, enforces this" is stale (governance text, for lane A).
- A slot value is read only from the slot object `vaultCarriers(db)` returns (identity); S3h's slot reader relies on it (Gate 1 E2).

## Test results
- New rows: T28 (new `mcpServerVault.svelte.test.ts`), T28s (`vaultKeySaved`), T43, T42, T-N1, T-U8 boot, T46w (`vaultBoot`), T-N2 (`vaultNotifier`), T29a, T29b, T-U8 export, T-B (`rtbExportKeys`), T-R, T-C (model), T-U (record).
- Reproducers at a197f7f64: 27 assertion failures on the intended defect (T28, T28s, T43, T42, T29a, T29b, T-N1, T-N2, T-R, T-C); T-U fails only as missing exports (new-behaviour rows, not reproducers); T-U8, T-B and the clear rows are compatibility guards. Gate 2 re-ran T28s, T43 and T29a at base independently.
- Mutants (scratch): M17, M33, M36, M70-M79 killed (test-warrior, session and Gate 2 runs); Gate 2's X5 (raw/reader id pairing check removed) is equivalent, because the reader fails the whole record on any bad slot.
- Regression set (connections, drive/tests/rtb, mcp library, vaultKeySaved, backupConnectionKeys, keyAccessBoundary): 114 files, 2130 passed. Repo-wide source-scan files (218: readFileSync scanners, areaParts, fieldRegistry, StudioPresetAdvancedForm provider, localeParity): 6778 passed, 3 skipped. `pnpm check`: 0 errors.

## Gate record
- Stage Gate 1: round 1 [EDITORIAL] (E1 #495 closed, slots follow the connection path; E2 identity rule and clear-covered collision check; E3 shared-record limit; E4 M73 attribution; E5 late-confirm wording left to S5; E6 `rtbKeyRecords` widening), folded into the implementation.
- Gate 2: round 1 [EDITORIAL] (F1 exportKeys header overstated `.rtb` snapshot coverage), fixed in this PR.

## Unresolved and leftovers
- Known limits: slots of unreadable or shared-id records are not carriers (MC-350): never wrapped, unwrapped or named in the confirm; the `.rtb` carries them unchanged; their secrets do not restore. A newer record's staged lines restored into an older build are dropped. Only crafted or corrupt data makes a shared id.
- Copy left to S5's pass: the keep-plain notice and `vaultExportKeysLeftOutLate` still say "connection keys"; "its server's settings" names a screen S5 builds (no slot exists before S5, T51).
- The S1 reasons `wrap-swap`, `restore-apply` and `boot-wrap` in `writeServerRecord` have no caller; S5 or S2b removes them or keeps them unused.
- T51 holds: no non-test app code imports `mcpServerModel`.
- No new maintainer decisions in this stage, so no MC entries (block MC-8130..8139 unused).

## Device rows owed (synthetic data; Note 9 and the PC sandbox profile; none run in this session)
- D6b: a PC full `.rtb` holding a writer-shaped record with a plain slot, restored on the Note 9: after the next boot a read-only CDP read shows the slot as `key ''` plus `keyWrapped`; logcat and the fetch log hold no plaintext.
- D6: a full `.rtb` exported on the Note 9 restores on the PC, where the slot reads plain; a `.bin` from the Note 9 lacks `utilityMcpServers`.
- D5 (S2a part): the at-rest half only, through D6b's boot wrap. The typed write needs S5's editor (first UI writer, T51) and "a server sees the header" needs S3h.
- Seed: no UI writes a record before S5, so the seed `.rtb` comes from a scratch harness over the real export path, outside the repository; the device build must include S1 (the `mcp-servers` token). If the app refuses the harness file, D5/D6/D6b move to S5 as a stage amendment.

## Next stage
S3h (scheme, module filter, transport O1, epoch O2, run-owned clients, invalidation wiring, listing, caps, LAN consent, RD JS and Rust), its own session, worktree and PR, started only after the maintainer is asked. Read PLAN.md section d, this file and the repository; earlier transcripts are not needed.
