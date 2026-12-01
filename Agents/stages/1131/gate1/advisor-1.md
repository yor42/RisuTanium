DIRECTION: PROCEED WITH CHANGES - the mechanism is right in kind for MC-6330, but its Android gain is unmeasured and one existing measurement contradicts the quoted 9x; retire three items before stage A.

# #1131 plan r2 - senior-advisor challenge (2026-12-01)

Trigger: standing use (expensive-to-reverse plan). Read-only; nothing built or run. Read: PLAN-r2, PLAN-r1 entry order, sizing, grill, transport-1140, Agents/mc/1131.md, feasibility candidate 2; worktree source at 84305ee89 (backuplocal.ts 100-185 and 1320-1470, inlayBackupExport.ts 280-385, tauriByteTransport.ts 30-50 and 286-343, export_append.rs 100-166, storeImport.ts 286-320, keyVaultStore.svelte.ts 652-666); slice0 and slice1-spike findings and the 1033 handoff from the local origin/main ref 2a54dcbc3 (not fetched). Labels: V read in source, M measured in a cited record, E estimated here.

## MISSED INSIGHT

1. The only like-for-like native-vs-JS row on the Note 9 with small files says about 1.0x, not 9x. Slice 1 spike SP2 (Findings-2026-11-30-rust-slice1-spike.md): native copy 17.3 MB/s, JS import 18.3 MB/s, about 5 ms per file, 92 KB ranges (M). The 120 MB/s the plan context quotes is Slice 0 N5 with about 5 MB per file (M; 23.1 GB over about 215 files per loop). The real library averages about 87 KiB per asset (E: 32 GiB over 383,742 assets). Export has no per-file sync or rename, so it should land well above SP2, but it is unmeasured, and D1/N1 arrive only after A and B are built. A 32 GiB Android export: 44 min at today's 13 MB/s, 5 min at 120 MB/s, 32 min at 18 MB/s (E).
2. The plan base is stale: #1033 D is merged (PR #1139, 2ba8f042b; 20 commits past 84305ee89, +804 in native_import.rs, 23 lines in backuplocal.ts, V by diff --stat). Rebase and re-pin T1 now. #1033 C has no diff yet and its Note 9 rows D1-D7 are still owed, so the slot/reattach pattern this plan copies is not device-proven.
3. The pre-start window is page-driven and on Android slower than today for page entries. Staging uses the 1 MiB default: 147 ms per MiB = 6.8 MiB/s serial (M, ledger row 2146), against today's 4 MiB export chunks at about 11-12 MiB/s (M). Inlays (chat images, video, audio; parts up to 64 MiB, V) all cross before `start`. 1 GiB of inlays is about 150 s pre-start against about 85 s today (E). During that window a frozen page stalls and a reload aborts silently (MC-6334). MC-6334's recommendation rested on "the window is short" (grill Q5); that holds only if page-entry volume is small, which is unmeasured.
4. Risks 3 "exposure class unchanged" omits one fact: the export database carries connection keys in plain text (`exportKeyReader.keyOf` unwraps stored envelopes to the plain key, V), where the store holds them wrapped. A named plaintext copy in app-private `derived/` that survives a kill until the next boot is a new at-rest state. It was traded in to drop the byte command for the #1140 request. That is a security choice for the maintainer, not a Gate 1 call.

## Q1 Mechanism and size

- Held SAF descriptor plus the JS loop: about zero gain (E, at most 10 %). The loop already runs at the base64 bridge rate (13 MB/s loop against 11.2 MiB/s serial `write_chunk` at 4 MiB, both M); the per-chunk reopen is not the limit. Reject.
- A byte-free "append these asset keys" command inside the existing writer, JS order kept, page drives batches: same asset rate as the plan, about a third of the Rust and under half of the TS (E), no slot, staging, card, strings or boot follow. It cannot finish with the page asleep (hidden pages freeze after 60-79 s, recorded), which is the purpose of MC-6330 and MC-326 item 6. So r2's extra size buys two things: completion while asleep and reload survival. Neither matters on desktop.
- Consequence: stage A alone is worth about 40 s per 4 GB on the PC (E: 55-57 s M today, native rate unmeasured) at full mechanism cost. It is justified only as the offline test bed for B; if B fails on the device, A is sunk cost on the non-mission platform.
- Size is otherwise proportionate. Possible trim: the cross-piece framing parser in `take` (R7 out-stream, M15) guards against the page's own writer; the db-file seal and T9 already pin I1.

## Q2 Expensive to reverse

| item | reversible? | justified? |
|---|---|---|
| Entry order (page entries, assets, db last) | No, files persist | Yes: readers are name-based or db-last (V in r1 and storeImport.ts). Pull PC2 forward, see strategy 4 |
| `derived/export-staging/` | Yes, no persisted contract | Location yes; plaintext db there needs the maintainer (insight 4) |
| Slot, states, 9 commands | Yes, code cost only | Yes given MC-6330. `take` exists only for the #1140 request; if #1140 option B never ships it is permanent double-write for a one-constant benefit. Acceptable |

## Q3 Stage split

The A, B, C cut and order are right (MC-6338) once the spike below passes. Changes: rebase onto current origin/main first; B must not start before #1033's D1, D5 and D6 rows pass (same slot and reattach pattern); B should follow #1140 slice 1 (larger `WRITE_CHUNK_BYTES`) or carry a measured statement of the page-entry slowdown.

## RECOMMENDED STRATEGY (top 3 to retire before stage A, then extras)

1. Android gain and held `wt`: one diagnostic row on the never-merged spike branch (Slice 0/SP2 style). Rust reads the spike fixture's 17,000 assets of 48-130 KiB from app data and appends framed entries to one held `wt` descriptor from the save picker; Downloads and the external-storage provider (both used in SP1); screen off for one run. Record MB/s, ms per file, `sync_all` result, final size, and the real JS export of the same profile as the other arm.
2. Page-entry share: on the PC, one JS-route export of a real-scale synthetic profile with inlays, using the existing MEASURE write notes, to get bytes by class (assets, inlays, cold and stubs, database). Shares are platform-independent.
3. Staged plaintext database: ask the maintainer now (AskUserQuestion): named file in `derived/` cleared at boot, against r1's unlinked file with a byte command. The answer changes the command surface, so it must precede A.
4. Extras, cheap: reorder an existing golden `.bin` in scratch (page entries first, database last) and run it through `LoadLocalBackup`, the native import listing and the upstream reader models before any Rust is written; T11 should assert the second encode after a fallback gives an equivalent database, not only intact inputs (Risks 5 says "time only" without evidence).

## NEXT INVESTIGATION (decidable branches)

- Row 1: at least 3x the JS arm and held `wt` clean on both providers: proceed A, B, C. Held `wt` fails but the rate holds: keep the job, reopen in append mode per large batch inside Rust (per-call reopen is what ships today, V export_append.rs) and re-ask MC-6332. Under 3x: the remaining Android value is completion while asleep only; that is a product trade-off for the maintainer before A starts.
- Row 2: page entries under about 200 MiB or 5 % of bytes: proceed as planned. Above: make B depend on #1140 slice 1, or plan native inlay bodies (`inlays/b-*` are plain files, V; the page sends the header prefix and a key) as a follow-up, and tell the maintainer the MC-6334 silent-abort window can last minutes.
- Row 3: maintainer keeps the named file: proceed with r2. Otherwise return to r1's staging for the database only and keep chunked-writer pieces for the out stream.

## DO NOT

- Do not start stage A on the 13 to 120 MB/s ratio: different file sizes and direction; SP2 already broke that ratio once for import.
- Do not build the held-descriptor-only variant: bridge-bound, no gain.
- Do not let Gate 1 settle the plaintext staging: the approval matrix gives it to the maintainer.
- Do not pass a private `chunkBytes` to win back the 4 MiB rate: it defeats I10 and the #1140 request; fix the shared constant instead.

## UNCERTAINTY

- Native export rate on small files, held `wt` over minutes, a second provider, `sync_all` on SAF: all UNKNOWN until row 1.
- Inlay and database volume in real libraries: UNKNOWN until row 2.
- The 87 KiB average joins two records (32 GiB memory note, MC-328 census); E.
- The PC 40 s figure is E on best-case hardware.
- Whether a second encode after fallback differs: not traced.
- Open-PR state not confirmed (`gh pr list` returned empty); 1033 status is from the local origin/main ref.
