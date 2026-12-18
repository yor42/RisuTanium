# Stage handoff: D1-2b `.bin` import device-consent clears (#2248, campaign #2150)

Branch `claude/d12b` from `origin/main` `a75bfbc38` (D1-2a #2255 included). One PR, one stage. Tier 2, critical contracts: the order of the device-consent clears against the `.bin` import commit, the consent seal lifecycle (security boundary) and the persisted `consent/*` keys. Decisions: `Agents/mc/d12b.md` (MC-13320..MC-13323). Gate verdicts, tests, red-on-base runs and mutant tables are in the PR body.

## What landed

- **`src/ts/drive/deviceConsentClear.ts` (new).** `clearDeviceConsentForImport()` runs the four clears one after another in the `.rtb` order (tool approvals, server program approvals, folder links with `folder_grants_revoke_all`, script approvals), each awaited, with `{ onFailure: 'keep-sealed' }`. It never rejects and never stops the import (MC-223); one handle per store, `cleared` (with `removed`, and `kept` for an unreadable stdio file) or `failed`, each with a working `release`. `settleDeviceConsent(clear, outcome)` applies the D1-DESIGN section 9 seal table once and returns the notices owed.
- **The four `clear*ForRestore` functions** (`toolGrants.ts`, `stdioApproval.ts`, `folder/folderConsent.ts`, `scriptApprovals.ts`) gain the `keep-sealed` overload. A failure then keeps its seal and returns `release` (E3-a). `removed` is read fresh from the byte store (`freshGrants`, `readFresh`, one read in scripts) and only in keep-sealed mode, so the `.rtb` default path is byte-for-byte and I/O unchanged. `stdioApproval.ts` gains the additive `resetStdioApprovalsForTests`.
- **`backuplocal.ts` `loadLocalBackupWith`.** Page: the clears run after `store2Import.guard.check()` and the second `openedFileChanged()`, immediately before `commitStore2Import`; boot: after the write lock, immediately before `commitBootImport`. Never inside `commitStore2Import` (restore points and old numbered-backup rows share it). Every outcome settles, including the `catch`; notices wait with `waitUnreadNotice`, and the unconfirmed wait text is posted again after its notice.
- **Seals:** page landed keeps every seal until the reload; unconfirmed keeps them until the next reload; refused releases all, failed stores included; a page throw keeps all for the page's life with `offUntilRestart`. Boot installed releases cleared stores and keeps a failed one sealed for the page's life; cancelled releases all; reclassify, blocked, exit and a throw keep all (a throw shows `offUntilRestart`, MC-13321).
- **Notices (MC-13320..13323):** `language.binImportConsent` (4 store names, `notClearedPage`, `notClearedBoot`, `clearedNotImported`, `offUntilRestart`) in en and all 7 locales; store lists are `- name` lines. The D-26 list names only stores whose clear removed at least one entry; it shows on every page refusal and boot cancel. A landed page import and a boot install reuse `alerts.mcpStdioApprovalsNotCleared` for a kept stdio file.
- **O-B:** T-OB1 (boot install leaves the cleared consent keys cleared, red on base) and T-OB2 (old data keeps consent) confirm no store2 keep list or GC touches `consent/*`; the boot clears reach the page's selected app store, which the boot target reads.
- No persisted format change, no Rust change, `.rtb` paths unchanged.

## Instructions for later stages

- **D1-3 (gate, tools, undo, audit; ToolLoopGrants, aliases, binding gains alias and handle):** route the remaining grant wrappers through `gatedCall` (D1-2a L5). Any new persisted consent or grant store joins `clearDeviceConsentForImport` (and the `.rtb` clear) with the same `keep-sealed` overload, its own `removed` read fresh from the byte store, a store-name key in `binImportConsent`, and rows in the page, boot and unit suites. Add its test reset to the five `beforeEach` resets of `binImportConsentPage.test.ts`, `binImportConsentBoot.test.ts` and `backuplocalAssetExtensions.test.ts`. Undo journal entries and audit records that name a grant handle must not survive a `.bin` import that cleared grants. If they are persisted, decide (maintainer) whether the import clears them with the grants. `folderLinks` ("Workspace folder links") needs rewording once assistants hold folder grants (D1-4).
- **Records:** D1-DESIGN section 9 cites `storeRestore.ts` `commitStore2Import` as the restore-point commit; it is the old numbered-backup rows (`restoreOldChosen`). A restore point goes through `restorePoint(...)`. T18 guards D-19 only; T18b guards the shared commit (kills M61).

## Known limitations

- D-26 residual: a declined or refused import after the clears leaves those stores empty (accepted, D-26).
- Crash window between the clears and the commit: consent is gone, the profile is unchanged (accepted risk in the plan).
- Seal flags persist across import runs on the same page (Gate 1 F5); stdio across two pages is pre-existing.
- The `tauriDesktopFake` support line's per-row effect in the Risk 3 table was not re-attributed; the 69-file scan passes with it.
- Translator flagged low-confidence terms: de and es `folderLinks`; vi, cn, zh-Hant words for import and app.
