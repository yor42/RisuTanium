# #2280 R-1a1 shared schedule list, state file and hooks: sizing packet (revision 1)

Base: worktree `r1a1`, origin/main `b832fc921`. Mechanism evidence: `Agents/stages/2280/inv1.md` (investigator, read-only; its V/I labels stand, and anchors there are current-source anchors). Design references: `Agents/stages/2193/DESIGN.md` B3.1-B3.3 and B9 (DESIGN Bx), `Agents/stages/2192/PLAN.md` 3.1, 3.5, 5 and OI1 (PLAN-2192). Authority: MC-13145, MC-13140..13149 (`Agents/mc/subrun.md`), MC-13200..13212 (`Agents/mc/bgdir.md`, MC-13206 no new Node-dependent storage writers), MC-13290..13299 (`Agents/mc/remind2192.md`, MC-13291 restore disarms and keeps the ledger), MC-13400 (`Agents/mc/r1a1.md`), MC-350, MC-774, MC-223, MC-175, MC-058, MC-2746. Nothing was run; every size is INFERRED.

## Summary
- Tier 2 critical persisted contract: a new config-root list kind (format, `.bin` omission with a named warning, `.rtb` and overlay carriage), a new durable device-local state file (format, commit order, seal), and new clear steps on the four profile-replacing commits (restore and import commit order).
- The maintainer ruled (2026-12-18) that this shared writer lands first, then R-1a (#2192) and B-1a (#2194) build on it. MC-13145 ("the first lander owns the writer") is satisfied by R-1a1 owning it.
- Everything ships dormant: no code path creates a list item or an arm, no UI, no timer, no runner. The only user-visible effect a user can reach is a restore or import that stops because an EXISTING state file could not be written, which no build can produce yet because nothing creates the file.

## Mechanism and subsystems
1. **List** (DESIGN B3.1): root key `utilitySchedules` in the config root; envelope-v1 reader returning the typed view plus the stored raw object; unreadable vs inert; one writer `scheduleStore.ts` (copy-on-write, raw-object rewrite, 96 KiB UTF-8 `canonicalJson` bound on a plain-JSON copy, text at most 4,000 code points, non-array container unwritable with bytes kept, Delete always allowed).
2. **State file** (DESIGN B3.3): `consent/schedule-state.json`, durable (`isDurableKey`), one chain, one seal, `clearScheduleArmsForRestore()`, `release()`, unreadable or newer bytes kept and honoured as nothing except by the clear.
3. **Four hooks**: in-app `.rtb` (`rtbRestoreInstall.ts`), boot `.rtb` (`rtbBootRestore.ts`), `.bin` import and numbered-backup restore (`commitStore2Import`), boot `.bin` (`commitBootImport`).
4. **Arm hash and arm records**: `{hv:1, hash, at}`; hash helper over `canonicalJson({hv:1, item: raw minus {paused, updatedAt}, model?})`, model supplied by the caller.
5. **Registrations** (DESIGN B3.2, 11 files): `database.svelte.ts` type; `.bin` delete, left-out function, confirm, chain and summary input in `backuplocal.ts`; `binLeaveOut.ts`; `dataLeaveOutSheet.ts`; `rtb/settingsFields.ts` `EXCLUDED_BY_NAME`; overlay `importTree.ts`, `importStream.ts`, `storeImport.ts`; en plus 7 locales. Template: `utilityMemory` (inv1 section 1).

## Persisted formats
- F1 `utilitySchedules` (config root, travels in `.rtb` by the config root, omitted from `.bin` with a named warning, kept by the page across `.bin` import through the overlay carry).
- F2 `consent/schedule-state.json` v1 (device-local; never in the database, `.bin` or `.rtb`). R-1a1 writes only `v` and `arms`; `ledger`, `day`, `caps`, `remind` and unknown members are kept byte-for-byte as data.

## Critical contracts and failure scenarios
- **C1 commit order (hooks).** Every profile-replacing commit clears arms before replacing anything; a failed clear replaces nothing; the seal is released on every non-landed end. Failure scenario: a missed `release()` leaves the module sealed for the page life (invisible until R-1a/B-1b consume it, so tests must assert release on every stop path); a clear placed after the replace leaves arms of the old profile live against restored items.
- **C2 dormancy rule (new; DESIGN B3.3 is silent).** All existing clears write unconditionally even when the file is absent (inv1 SUMMARY 2). A copied clear would create `consent/schedule-state.json` on every restore on Tauri and Node (MC-13206). R-1a1 rule: absent file → read only, no write, `ok:true`. The `.bin` hooks are the first consent clears on those paths (inv1 SUMMARY 1).
- **C3 MC-350 forward compatibility.** Unknown members kept at any depth in the list and the state file; unreadable, inert and newer data never edited; only the clear replaces an unreadable or newer state file (empty v1, plus a readable old `remind` member per PLAN-2192 OI1 (a)).
- **C4 `.bin`/`.rtb` (MC-774, MC-223, MC-175).** `.bin` omits the list with a warning naming "Reminders and scheduled runs" (MC-13400), silent when the list is absent or empty; `.rtb` carries it through the config root byte-identically; `.bin` import keeps the page's own list.
- **C5 dirty tracking.** None new: root keys are covered by effect 6a (`dbChangeEffects.svelte.ts:323-341`); the list is outside `CONFIG_PARTITIONED_FIELDS`.
- **C6 bound.** `canonicalJson` throws on non-JSON values; the bound check runs on a plain-JSON copy so the writer refuses instead of throwing (inv1 section 8 item 4).

## Tier, reviews and blast radius
- Tier 2; Gate 1 opus-reviewer (contracts C1-C4); Gate 2 opus-reviewer; mutants; `pnpm check`; targeted vitest; localeParity.
- Blast radius: every `.bin` import, numbered-backup restore, in-app and boot `.rtb` restore, and boot `.bin` import gains one read (and, only when the file exists, one write) before replacing anything. Every `.bin` export gains one silent check.
- Shared-file overlap: open PR #2278 (SR-1) edits the same registration lines in `backuplocal.ts`, `binLeaveOut.ts`, `dataLeaveOutSheet.ts`, `storeImport.ts`, `importStream.ts`, `importTree.ts` and the locales (inv1 section 7, certain textual conflicts on the `Pick<ImportRequest ...>` lines). Implementation of the registrations starts after SR-1 merges, on a fresh merge of origin/main; edits there stay append-only.

## Size estimates (INFERRED, inv1 section 6)
| Part | Prod | Test |
|---|---|---|
| List reader and writer | 250-330 | 350-450 |
| State file | 220-300 | 300-400 |
| Four hooks | 60-100 | 120-250 |
| Arm hash and arm record | 30-50 | 60-100 |
| Registrations and locales | 80-120 | 150-250 |
| Total | 650-900 | 1,000-1,400 |

## Cut line (proposed; Gate 1 to accept)
- **R-1a1 (this ticket):** parts 1-5 above, action-neutral. `remind` and `run` both read as inert in R-1a1 (no action is known yet), so the writer can create nothing a user could reach. `release()` only lifts the seal.
- **R-1a (#2192) adds:** the `remind` action members and inertness rules, its hash branch without `model`, `rev` and `matchedEntry`, the `remind:{notify}` state member writes, the Node `localStorage` arm store and baseline-stamp accessor, `canNotify()`, the page timer, Settings > Reminders, direct creation, limits, PC-4.
- **B-1a (#2194) adds:** the `run` action members and inertness rules, `requestTargetIdentity` and the model hash input, ledger semantics for runs (`slotAt`, `owner`, `attempts`, `prior`), `day`, `caps`, the in-flight set and `release()`'s claimed-entry conversion with the runner abort cause `restore`, Settings, caps, card, hidden switch.
- **N1 native due store** (`Agents/stages/2258/FEASIBILITY.md`): Android, out of R-1a1; R-2 and B-2.

## Settled inputs (cite, do not reopen)
DESIGN B3.1-B3.3 as approved at #2194 Gate 1; PLAN-2192 3.1 and OI1; MC-13145; MC-13291; MC-13400.

## Open design questions for the plan (not product)
- D1 `commitBootImport` has only `cancelled | finished` ends (inv1 section 3 item 4): a new end kind or `cancelled` with an alert.
- D2 store2 feature token (like `mcp-servers`) for the list, or none like `utilityAssistants`/`utilityMemory` (inv1 section 1 note).
- D3 how action-specific validation plugs into the action-neutral reader and writer so R-1a and B-1a add an action without editing the writer's contract.
- D4 hook-failure copy: one new restore-stopped message in the pattern of `restoreFolderClearFailed` (en plus 7 locales).
