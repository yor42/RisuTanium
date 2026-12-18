[ACCEPT WITH EDITS]

# Gate 2 round 2 (remediation check): FEASIBILITY.md (#2258), security boundary and save format

Reviewer: opus-reviewer (fresh), dispatch n1feas-sec2-1, 2026-12-18. Round 2; round 1 was `evidence/sec-review.md` ([REJECT], wording) and `evidence/verify.md` (PASS WITH FIXES).

## Summary

All six substantive findings (F1-F6), all six editorial ones (E1-E6) and C1-C5, C7 and C8 are APPLIED. C6 is PARTLY applied: section 6 was softened, but the same causal claim survives unsoftened in the section 4a T-B row. I found no contradiction with MC-13146 (with its addendum), MC-13147, MC-13148, MC-13204, MC-13206, MC-13207, MC-13210, MC-13211 or MC-13281, and every repository citation newly added in section 4c checks out. There are no SUBSTANTIVE findings and nothing blocks the record. Four EDITORIAL edits are given below: one finishes C6, and three are small wording fixes to newly added or neighbouring text. Gate-token equivalent: [EDITORIAL] (0 SUBSTANTIVE, 4 EDITORIAL). Blockers: 0.

## Disposition of round-1 items

| Item | Status | Where / note |
|---|---|---|
| F1 credential placement, "no key on disk" | APPLIED | E1 "How" now has placeholders plus a slot `{envelope, placement}` with a closed set (`FEASIBILITY.md:78`). The tripwire, derived-credential providers, `${NAME}` references and rotated keys are covered, with refusal as a maintainer choice (4c item 1, `:90`; section 8 `:167`). Order 2 has the verbatim replacement (`:153`). |
| F2 envelope text, revocation, fail closed | APPLIED (nit) | `:78` ("carrying the envelope text itself") and 4c item 2 (`:91`). The suggested closing clause "the schedule shown as needing attention" was dropped. "one 'needs you' notice" keeps the intent, so this is not a finding. |
| F3 transport invariants | APPLIED | 4c item 3 (`:92`). "Reuses" now says "the pattern, not the Tauri-command code paths" and gives the JNI option (`:78`). Order 2 cites item 3. |
| F4 location and backup | APPLIED | E1 says outbox under `noBackupFilesDir` (`:78`). 4c item 4 (`:93`). Order 1 has the due file under `noBackupFilesDir` and lists "Android backup and device-transfer exclusion" (`:152`). |
| F5 fencing without the page | APPLIED | 4c item 5 is verbatim in substance (`:94`). R17/R28 mitigation adds "never `consent/schedule-state.json`" (`:117`). Order 1 lists fencing. Order 2 names the N8 controls. |
| F6 outbox as unmerged user data | APPLIED | 4c item 6 (`:95`). E1 adds "and when a record lands while it is open" (`:78`). Order 2 has "merge exactly once, section 4c item 6". |
| E1 FBE wording | APPLIED | Section 1 item 3 (`:15`). N5 stays UNVER (`:119`). See new editorial N3 on the label. |
| E2 "keys never leave the Keystore" | APPLIED | E1 Blockers (`:78`). |
| E3 WorkManager input data, merged manifest | APPLIED | Order 1 (`:152`), with the merged-manifest part labelled UNVERIFIED. |
| E4 notification visibility | APPLIED | Order 2 (`:153`). |
| E5 receivers and PendingIntents | APPLIED | Order 1 (`:152`), stated as a design constraint. |
| E6 due-copy exposure class | APPLIED | 4c item 7 (`:96`). |
| C1 INFERRED shown as READ | APPLIED | Section 1 item 2 (`:14`). Section 2 rows for the Tauri runtime and page code (`:24-25`) are now marked INFERRED and "not observed". |
| C2 "appendix H P-12" | APPLIED | The T-A row now reads "DOCS P13; the alarm-to-expedited-work chain is MEASURED, not documented" (`:66`). Grep for `appendix H` and `P-12`: 0 matches. |
| C3 "called it the largest" | APPLIED | E4 claim status (`:81`). Grep for `largest`: 0 matches. |
| C4 P18 WRONG | APPLIED | P18 (`:55`). The correction note in `docs-B.md:55` supersedes the "NOT FOUND". |
| C5 force-stop "as documented" | APPLIED | Section 1 item 4 (`:16`). |
| C6 N-B/N-C "no network" | **PARTLY** | Section 6 (`:131`) is softened. The T-B row (`:67`) still says "the network-constrained rows on a phone with no network never started (N-B, N-C, expected: the constraint was unmet)". See finding N1. |
| C7 "cannot reach assets or IPC" measured | APPLIED | Section 8 (`:163`): "reads from the wry source ... INFERRED, not measured; store2 boot and key unwrap inside a WebView were not tested". |
| C8 R14 "(and jobs)" | APPLIED | R14 (`:114`): "(jobs INFERRED, not measured)". |
| C9 (optional) T-E | APPLIED | `:70`: "Not approved: a push channel needs its own maintainer decision (MC-13211, MC-13200)". |

Raw count: 20 required items (F1-F6, E1-E6, C1-C8) plus the optional C9. Listed: 21. COMPLETE.

## Findings (new this round)

### N1. EDITORIAL: finish C6 in the section 4a T-B row
- Class: fix-in-this-PR (wording). plan-level: no.
- Observation (READ): `FEASIBILITY.md:67` still asserts what verify.md C6 found unsupported. Only the Wi-Fi state was recorded, and mobile data and the SIM were not checked.
- Edit: in the T-B row, replace "the network-constrained rows on a phone with no network never started (N-B, N-C, expected: the constraint was unmet)" with:
  > the network-constrained rows on the Note 9 never started (N-B, N-C; Wi-Fi was off and mobile data was not checked, so the constraint was probably unmet)

### N2. EDITORIAL: section 4c item 1 can be read as saying `assertNoSecretRef` already does the plaintext check
- Class: fix-in-this-PR (wording). plan-level: no.
- Observation (READ): `secretRef.ts:240-266`. `assertNoSecretRef(headers, url)` throws only when a header value or a URL query value is a whole `${NAME}` reference. It does not look at the body and does not detect plaintext or vault-unwrapped values (see also `secretRef.test.ts:245`: a plain `Bearer sk-plain` passes).
- Problem: item 1 (`:90`) says the page "asserts that no vault-wrapped value, derived token or signature appears anywhere in URL, headers or body (the `assertNoSecretRef` tripwire pattern in `secretRef.ts`)". The word "pattern" hedges, but a design reader could take the existing function as the check. The order 2 test commitment (`:153`) depends on a new check.
- Edit: replace "(the `assertNoSecretRef` tripwire pattern in `secretRef.ts`)" with:
  > (a new check modelled on the `assertNoSecretRef` tripwire in `secretRef.ts`, which today catches only whole `${NAME}` references in header and URL query values, not plaintext values or the body)

### N3. EDITORIAL: section 1 item 3 states an unfetched platform rule without its label
- Class: fix-in-this-PR (wording). plan-level: no.
- Observation: "no component is direct-boot aware" is READ. The grep over `src-tauri` for `directBootAware` found 0 matches, which I confirmed this round. But "so nothing runs before the first unlock" and "usable while the screen is locked once the person has unlocked since boot" are platform behavior that round 1 labelled UNVERIFIED (E1), and N5 (`:119`) keeps them UNVER. Section 1 item 3 (`:15`) gives them no label.
- Edit: after "so nothing runs before the first unlock" insert:
  > ; the platform rule is not fetched, N5

### N4. EDITORIAL: section 4c item 2's revocation triggers name only key and lifecycle changes, not changes that alter the prepared request
- Class: fix-in-this-PR (wording) or known-limitation for the B-2 design. plan-level: no.
- Observation (READ):
  - `Agents/stages/2193/DESIGN.md:252` lists, "for awareness (no disarm)", a key swap, `vertexRegion` (`google.ts:424`) and a proxy's `autofillRequestUrl` (`anthropic.ts:95`) as endpoint changes outside the MC-13147 addendum.
  - Item 2 (`:91`) handles the key swap. Item 5 (`:94`) handles "disarm", which by MC-13147 covers model and endpoint-URL changes.
  - Nothing names a change to a setting that alters the URL, headers or body without disarming.
  - The page re-prepares only "on every visible start and every schedule edit" (N6, `:120`).
- Hazard (INFERRED): a setting change made while the app is open, followed by closing the app, leaves a due copy that sends to the previous endpoint until the next visible start. This is a staleness and endpoint-choice issue, not a credential leak, because the envelope is still the user's current key. It does not change the recommendation.
- Edit: in 4c item 2, replace "A key swap, connection deletion, schedule deletion or switch-off removes or rewrites" with:
  > A key swap, any change to a setting the prepared request was built from (including endpoint-shaping fields outside MC-13147's disarm list, `DESIGN.md` "for awareness"), connection deletion, schedule deletion or switch-off removes or rewrites

### Optional nits (not findings)
- Section 2 "Provider HTTP" row (`:26`) still says "(including the plaintext key header)". Google puts the key in the URL query (`google.ts:511`, `:514`). Could read "(including the plaintext credential, in a header or the URL query)".
- Order 2 (`:153`) says "page merges the outbox ... on its next start". 4c item 6 adds "and when a record lands while it is open". The contracts column already points to item 6.
- R14 mitigation (`:114`) says "the page re-arms from the due copy". Item 7 (`:96`) makes the due copy a derived file "rewritten from confirmed schedules on every visible start". "Re-arms from its confirmed schedules, rewriting the due copy" would match item 5's restore fence.
- Item 5's "MC-13148 narrow retry (connect failure, no response head)" is narrower than MC-13148's addendum, which also allows "an existing provider overload signal". Narrower is safe for an interrupted claim, where no signal was received, so no change is needed.

## MC consistency check

| Entry | Record text checked | Result |
|---|---|---|
| MC-13146 item 1 | Section 8 (`:163`): spike placed after E1 as a recommendation, not a ruling; measured vs inferred split | Consistent |
| MC-13146 addendum, item 3 | T-A is inexact; T-C "belongs to N2"; T-D re-arm only; order 1 has `RECEIVE_BOOT_COMPLETED` and "boot receiver ... only re-arms" | Consistent |
| MC-13147 and addendum | 4c item 5: disarm, restore and import fence durably before their own writes; item 4 install-id binding blocks re-arming a restored copy | Consistent. See N4 for fields outside its list. |
| MC-13148 and addendum | 4c item 5: caps counted natively; narrow retry | Consistent (narrower phrasing, see the nit) |
| MC-13204 | R10, R14 accepted; section 1 item 4 | Consistent |
| MC-13206 | R17/R28; E2 needs a hand-over after #2235 | Consistent |
| MC-13207 | Tool-free first; R19/R20 | Consistent |
| MC-13210 | Kill switch and dedupe in 4c item 5 and order 2 | Consistent |
| MC-13211 | T-E "Not approved" | Consistent |
| MC-13281 | Section 1 item 3, N6, order 2, section 8 | Consistent |

No label upgrade found in the revised text apart from N2 and N3. Section 4c's own label line (READ where cited, INFERRED otherwise, UNVERIFIED platform facts) matches how its items are marked.

## Evidence

Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\n1feas`, branch `claude/n1feas`, HEAD `bc637622b`. `git status --short`: only `?? Agents/mc/n1feas.md` and `?? Agents/stages/2258/` (untracked, so no diff; reviewed as full text). I read `FEASIBILITY.md` in full as revised on 2026-12-18. Method: reading and grep, no execution of application code, no device, no network.

Files read:
- `Agents/stages/2258/evidence/sec-review.md` and `verify.md` (whole).
- `FEASIBILITY.md` (whole, 172 lines).
- `Agents/mc/n1feas.md` (whole).
- `Agents/mc/subrun.md:40-78` (MC-13145..13149).
- `Agents/mc/bgdir.md:53-142` (MC-13204..13212).

Spot-checks of section 4c citations, all READ this round:
- `src/ts/process/request/google.ts:511`, `:514`: `?key=${apiKey}`. CONFIRMED.
- `src/ts/process/request/vertexToken.ts:92`: `exp: time + 3600`. CONFIRMED.
- `src/ts/secretRef.ts:246-266`: `assertNoSecretRef` checks header values and URL query values for `${NAME}` references only. CONFIRMED; the basis of N2.
- `src/ts/process/request/secretRefProviders.test.ts:319`, `:322`, `:333`: `x-api-key`, `AKIDSENTINEL:SECRETSENTINEL:us-east-1`, `apikey`. CONFIRMED.
- `src-tauri/gen/android/app/src/main/java/io/github/yor42/risutanium/VaultPolicy.kt:204` `fun unwrap(envelopeText: String)`, `:119-120` and `:216` INVALIDATED/UNREADABLE. CONFIRMED.
- `ExitRecorder.kt:33`: `File(app.noBackupFilesDir, "exit-record")`. CONFIRMED.
- `src-tauri/gen/android/app/src/main/AndroidManifest.xml:15-19`: `<application>` has no backup attributes. CONFIRMED. A grep over `src-tauri` for `noBackupFilesDir|allowBackup|dataExtractionRules|fullBackupContent|directBootAware` found 1 match (`ExitRecorder.kt:33`).
- `src-tauri/src/streamed_fetch.rs:5` ("Error text never contains a URL or header value"), `:31` `MAX_REDIRECTS`, `:739` `without_url()`, `:825` `CheckedResolver`, `:830` `same_origin_redirects`, `:845` `literal_refusal`. CONFIRMED.
- `src-tauri/src/reply_store.rs:35` ("Nothing from the request URL, its ..."). CONFIRMED.
- `Agents/stages/2258/evidence/docs-B.md:55`: C4 correction note present. CONFIRMED.
- `Agents/stages/2193/DESIGN.md:252`: no disarm on key swap; `vertexRegion` and `autofillRequestUrl` noted. CONFIRMED; the basis of N4.

Residual-string grep over `FEASIBILITY.md` for `appendix H|P-12|largest|\(and jobs\)|had no network|no key on disk|without the key|job's memory|no unlock|behave as documented|envelope id|cannot reach` found 2 matches:
- `:134`: the N-F row description "no unlock", which is a scenario description and correct.
- `:163`: "cannot reach", now labelled INFERRED.

The T-B residue in N1 was found by reading, not by this grep.

## Rebuttals

None were submitted against round 1. All round-1 items were applied rather than rebutted.

## Open items

- None that block. N4 can be carried as a B-2 design constraint instead if the owner prefers not to edit item 2 now.

## Artifacts

This file only (`%USERPROFILE%\AppData\Local\Temp\risu-b715\n1feas\sec-review-2.md`). No repository writes, no index operations, no secrets read.
