[REJECT]

# Gate 2 critical-contract review: FEASIBILITY.md (#2258), executor E1 security boundary and save format

Reviewer: opus-reviewer, dispatch n1feas-sec-1, 2026-12-18. Round 1 (no earlier rebuttals).

## Summary

On the brief's scale this verdict is **REJECT of the record's wording, not of the E1 direction**. The recommendation (T-A/T-B trigger, E1 native tool-free executor, page as the only store2 writer, MC-13281) is sound and I found nothing that makes it infeasible. But the record states the security boundary as a property ("headers without the key", "no key on disk", "envelope id") that E1 as described does not deliver for several shipped providers. It also leaves out six constraints that the #2194 B-2 design would otherwise inherit silently: credential placement, envelope revocation, transport invariants, Android backup scope, authority fencing (restore, kill switch, caps, dedupe) and the outbox as unmerged user data. Each fix is a text edit to sections 1, 4b, 5 and 7. Exact wording is given below. 6 SUBSTANTIVE (all fix-in-this-PR), 6 EDITORIAL.

Blocking caveat: the platform facts in F3, F4, E3 and E5 (Auto Backup default, redirect header handling, WorkManager internals) are platform knowledge I did not fetch this session. They are labelled UNVERIFIED below. The suggested edits are worded as design constraints with a verification step, so they hold whichever way those facts fall.

## Findings

### F1. SUBSTANTIVE: "headers without the key" misstates where credentials are; "no key on disk" is asserted, not built
- Class: fix-in-this-PR. plan-level: yes (section 4b E1 "How"; section 7 order 2).
- Observation (READ): the page does not always put the credential in a header.
  - Google puts it in the URL query: `google.ts:511`, `:514` (`...streamGenerateContent?key=${apiKey}&alt=sse`). Custom google-format models do the same (`secretRefProviders.test.ts:318`, `urlHasKey`).
  - Bedrock uses the `claudeAPIKey` triple `AKID:SECRET:region` and signs with SigV4. The `Authorization` header is derived from the secret, the body and the timestamp (`secretRefProviders.test.ts:321-323`).
  - Vertex mints an OAuth access token from a private key with a 3600 s `exp` (`vertexToken.ts:92`, `:174`) and caches it in memory.
  - Header names vary: `x-api-key` (`anthropic.ts:618`), `apikey` (Horde, test `:333`), Bearer.
  - A key field may hold one key per line, rotated on 429/402 (`keyRotation.test.ts:2-6`).
- Consequence (INFERRED): if the due copy is "the provider request it would send ... headers without the key", then for Google the key is in the URL and so on disk. For Bedrock a pre-signed header is a time-bound credential on disk and is stale at fire time. For Vertex a minted token is a bearer credential on disk. Stripping "the key header" can't produce a credential-free request for these providers, and E1 cannot run them by native key insertion alone. Section 7 order 2's "no key on disk" is therefore a requirement the record has not yet met, and the record presents it as a property.
- Suggested edit, section 4b E1 "How", replace "headers without the key, the connection key's envelope id" with:
  > the URL, headers and body with every credential replaced by a placeholder, plus a credential slot `{envelope, placement}` where placement is one of a closed set (Bearer `Authorization`, a named header, a named URL query parameter). Before writing, the page asserts that no value of any vault-wrapped field, no derived token and no signature appears anywhere in the URL, headers or body (the `assertNoSecretRef` tripwire pattern, `secretRef.ts:246`). Providers whose credential is derived at send time (Bedrock SigV4, Vertex OAuth) or resolved from the environment (`${NAME}` references), and multi-line rotated key fields, cannot be prepared this way. The design either implements them natively or refuses them at schedule confirmation with a named reason (a product choice for the maintainer if refused).
- Suggested edit, section 7 order 2 critical contracts: replace "(key leaves the Keystore only into the job's memory; no key on disk)" with "(no credential or credential-derived value in the due copy, outbox, WorkManager input data, logs or notifications, enforced by a page-side tripwire test per provider row of `secretRefProviders.test.ts`)".

### F2. SUBSTANTIVE: an "envelope id" cannot be resolved natively, and a copied envelope outlives key revocation
- Class: fix-in-this-PR. plan-level: yes (section 4b E1; section 5 R18).
- Observation (READ): envelopes live only in store2, inside the page's database. No native reader exists (code-facts Q3, `FEASIBILITY.md:27`). `KeyVaultPolicy.unwrap` takes the envelope text (`VaultPolicy.kt:204`). So the due copy must carry the envelope text itself, not an id. The envelope is ciphertext under a non-exportable Keystore key, so a copy of it is no more exposed than store2's.
- Hazard (INFERRED): a copied envelope stays valid after the user swaps the key, deletes the connection or the schedule, or turns off scheduled runs, until the page rewrites the due copy. The stage-1 design deliberately does not disarm on a key swap (`DESIGN.md:252`). That is safe there because the page unwraps the current key at send time, but it is unsafe for E1. A crash between the key-change commit and the due-copy rewrite leaves an unattended job sending a key the user revoked.
- Also: an envelope that returns `INVALIDATED`/`UNREADABLE` (`VaultPolicy.kt:216-217`; the Keystore key is lost) must fail closed.
- Suggested edit, section 4b E1 Blockers, add:
  > The due copy carries the envelope text, not an id (no native store2 reader). A key swap, connection deletion, schedule deletion or switch-off removes or rewrites the affected due-copy entries durably before the change is reported done (a key swap now affects E1, unlike `DESIGN.md:252` for stage 1). An envelope the Keystore cannot open fails that slot closed: no send, no other key (MC-123), one "needs you" notice, the schedule shown as needing attention.

### F3. SUBSTANTIVE: E1's sender must carry `streamed_fetch`'s transport invariants; the record lists only the Keystore boundary
- Class: fix-in-this-PR. plan-level: yes (section 4b E1 "Reuses"; section 7 order 2).
- Observation (READ):
  - `streamed_fetch.rs:3-10` invariants: "Error text never contains a URL or header value", enforced by `error_text`, which calls `without_url()` (`:737-740`) and is tested with `?key=SECRET` (`:1235-1246`).
  - `build_client` (`:815-851`) applies the NetPolicy: checked DNS resolver, literal-IP refusal, `MAX_REDIRECTS`, same-origin redirects.
  - `reply_store.rs:35-36`: "Nothing from the request URL, its headers or its body is written".
  - Section 2 of the record establishes that a job-started process has no Tauri runtime, so these Rust paths are reachable only through Tauri commands today.
- Consequence: E1 sends either through a new Kotlin HTTP path or through a new non-Tauri JNI entry into the Rust code. A new Kotlin path does not inherit any of the invariants above. UNVERIFIED platform knowledge: Android's HTTP stack drops `Authorization` on a cross-host redirect but keeps custom headers such as `x-api-key`. A followed cross-origin redirect could then hand the key to another host, and an exception message can quote a URL that holds `?key=`.
- Suggested edit, section 4b E1 Blockers, add:
  > The native sender keeps `streamed_fetch`'s invariants: no URL, header or body text in any error, log, outbox or notification; the NetPolicy resolver and literal refusals; redirects refused or same-origin only, with the redirect limit. Reusing the Rust implementation through a non-Tauri JNI entry inherits them; a Kotlin re-implementation must re-establish each one with its own test.
- Section 4b "Reuses" should read "reply-record *pattern* (not the Tauri-command code paths, which need the Tauri runtime)".

### F4. SUBSTANTIVE: "device-local" is undefined; Android backup and device transfer would carry the due copy and outbox
- Class: fix-in-this-PR. plan-level: yes (section 4b E1; section 7 orders 1 and 2).
- Observation (READ): `AndroidManifest.xml:15-19` has no `allowBackup`, `dataExtractionRules` or `fullBackupContent`. A grep over `src-tauri` for those names plus `noBackupFilesDir`/`directBootAware` finds only `ExitRecorder.kt:33` (`File(app.noBackupFilesDir, "exit-record")`), which is the existing precedent. The probe app set `allowBackup="false"` (`evidence/probe/src/AndroidManifest.xml:14`), so the probe did not measure the real app's backup scope. Tauri's `app_data_dir` on Android resolves through `getDataDir` (tauri-2.12.7 `src/path/android.rs:152-153`, `PathPlugin.kt:64-68`).
- Platform behavior (UNVERIFIED this session): with the attribute absent, Auto Backup and device-to-device transfer include app files outside the cache and no-backup directories. Whether the dataDir subtree Tauri uses is in the default set is not established.
- Hazard (INFERRED): a due copy restored by Android onto another device or a reinstall would be re-armed by "re-arm on every visible start" or by the boot path. That bypasses MC-13147 (restore disarms until confirmed). Its envelopes are useless there (no Keystore key), but its prompts and endpoints arrive armed. An outbox restored the same way carries reply text outside `.rtb` and `.bin` and could merge into a different database. P5 itself notes that exact-alarm state survives backup and restore.
- Suggested edit, section 4b E1 Blockers, add:
  > Due copy, native claims or ledger, and outbox live under `noBackupFilesDir` (precedent `ExitRecorder`), are never in the database, `.bin` or `.rtb` (like `consent/schedule-state.json`, `DESIGN.md:109`), and carry an install id kept in the same directory. A file whose install id does not match is kept but honours nothing. The design confirms the exclusion on a device (`bmgr` backup/restore row) and decides whether the app declares `dataExtractionRules`.
- Add the same to section 7 order 1's critical contracts: "Android backup and device-transfer exclusion".

### F5. SUBSTANTIVE: authority fencing. Restore/import, kill switch, caps and dedupe must hold without the page
- Class: fix-in-this-PR. plan-level: yes (section 4b E1; section 5 R17 and N3; section 7 orders 1 and 2).
- Observation (READ):
  - Stage 1's restore protection is a page-memory seal plus a chain-serialized single writer of `consent/schedule-state.json` (`DESIGN.md:111-114`), including the caps and ledger (`:109`).
  - The MC-13148 caps (10 runs and 100k tokens a day) and the MC-13210 kill switch are page-side today.
  - E1 "marks the slot done" natively (`FEASIBILITY.md:78`) without saying where.
  - T-A is recommended "with T-B as its persistence partner" (`:66`), so two triggers can exist for one slot.
- Hazards (INFERRED):
  - (a) A restore or import commits, and the process dies before the page rewrites the due copy. The next alarm runs a pre-restore schedule, violating MC-13147. A job already running during a restore writes an outbox record that the page later merges into the restored conversation.
  - (b) If the native job writes `schedule-state.json`, it breaks that file's one-chain single writer (lost update). If it keeps its own ledger instead, the page's daily caps do not see unattended runs on days the app is never opened, so the caps must be counted natively.
  - (c) Two triggers, or the visible stage-1 runner plus the native job, can fire the same slot. UNVERIFIED: WorkManager re-runs a worker the system stopped, which risks a second send after a mid-request kill (MC-13210 "prevent duplicate execution").
  - (d) Turning the kill switch off must stop native work that cannot read store2.
- Suggested edit, section 4b E1 Blockers, add:
  > Fencing: the native job never writes `schedule-state.json`. A durable exclusive claim per (schedule, slot) in the native directory is taken before any send and honoured by both the native job and the visible runner. A claim found without an end is `failed: interrupted` with no resend (as `DESIGN.md:170`); only the MC-13148 narrow retry (connect failure, no response head) may resend. Arm writes the due copy last; disarm, schedule deletion, switch-off, restore and import remove the due-copy entries and cancel alarms and work durably *before* their own writes begin. An outbox record from an arm that is no longer current is held for the person, never merged on its own. The kill switch and the MC-13148 caps are readable by the native job and counted in its own ledger, checked before every send.
- Section 5 R17's mitigation should add: "and never writes `consent/schedule-state.json`".

### F6. SUBSTANTIVE: the outbox is unmerged user data; "merges on its next start" leaves gaps and states no exactly-once mechanism
- Class: fix-in-this-PR. plan-level: yes (section 4b E1; section 7 order 2).
- Observation (READ): the record says the page merges "on its next visible start" (`FEASIBILITY.md:78`, `:141`) and names "merge exactly once" only as a gate topic. `Message.chatId?: string` exists (`database.svelte.ts:2243-2247`, an upstream field). `reply_store` already provides a lock-serialized consume (`reply_store.rs:32-35`) and keeps records it cannot read (`:27-30`).
- Hazards (INFERRED):
  - (a) A run that finishes while the page is open stays unmerged for the whole session. A `.bin`/`.rtb` export made then silently omits that reply (no named-omission warning, contrary to the MC-223/MC-774 spirit). Clearing data or moving device then loses it.
  - (b) A crash between the store2 commit and the outbox consume duplicates the turn on the next start, unless the merge is idempotent.
  - (c) Two pages or listeners (`VaultPolicy.kt:241-242` notes configuration recreation leaves two alive) can merge the same record twice.
  - (d) The target conversation was deleted.
  - (e) A newer-version or damaged record must be kept, never deleted or dropped (MC-350).
- Suggested edit, section 4b E1 Blockers, add:
  > The outbox is user data until merged (MC-350: unreadable or newer records are kept and listed, never deleted). The page merges at start and when a record lands while it is open, and an export first merges or names pending records in its warning. Exactly once: the appended turn's `chatId` is derived from the outbox key, the store2 commit is durable before a lock-serialized consume, and a record whose `chatId` is already present is consumed without appending. A record whose conversation was deleted stays in task history.

### E1. EDITORIAL: FBE wording in section 1 item 3 and section 5 N5
"native key unwrap with no page and no unlock" can be read as "before the first unlock". A grep finds no `directBootAware` component (READ), so nothing of the app runs before the first unlock after a boot (platform rule, UNVERIFIED this session). After that the key, which has no unlocked-device requirement (`KeystoreCipher.kt:26-27`), opens while the screen is locked. Suggested item 3 wording: "native key unwrap with no page and no user authentication, usable while the screen is locked once the person has unlocked since boot (no component is direct-boot aware, so nothing runs before the first unlock)". N5 keeps UNVER until the PIN-locked row runs.

### E2. EDITORIAL: section 4b "keys never leave the Keystore except in the job's memory"
This is inaccurate. The plaintext also exists in the visible page's memory today (`keyAccess.ts:23`) and in the TLS request to the provider, and a JVM `String` cannot be zeroed. Suggested wording: "the plaintext key exists only in app-process memory (the job, and the visible page as today) and in the TLS request to the provider; it is never written to a file, log, notification, outbox, exception text or WorkManager input data."

### E3. EDITORIAL: WorkManager input data and merged manifest
UNVERIFIED platform knowledge:
- WorkManager persists a worker's input `Data` in its own database under the app's data directory. Pass only schedule id and slot, never request content or credentials.
- Adding `androidx.work` merges its own receivers and services (and, I believe, `RECEIVE_BOOT_COMPLETED`) into the manifest. The order 1 design should review the merged manifest for exported components and permissions.

Add both to section 7 order 1 or "Open technical items".

### E4. EDITORIAL: result notification visibility
The existing reply notices use `VISIBILITY_PRIVATE` with a public version (`ReplyNotifier.kt:113-114`, `KeepAliveService.kt:504-505`). Add to order 2: "the result notification follows the existing reply-notice visibility (private on the lock screen)". An unattended reply posted to a locked phone is the new case.

### E5. EDITORIAL: receivers and PendingIntents
Add to order 1: "alarm receiver not exported, explicit and immutable PendingIntent; the boot receiver checks the action and only re-arms (MC-13146(3)); no component starts a send from an intent's extras". UNVERIFIED platform knowledge, stated as a design constraint.

### E6. EDITORIAL: the due copy is a new exposure class
`reply_store` deliberately writes nothing from the request (`reply_store.rs:35-36`). The due copy is the first native file that holds prompt text and endpoints. State the exposure: same class as store2 conversation text, no credentials (F1), in no-backup storage (F4), rewritten from confirmed schedules on every visible start, so it holds nothing the Settings list does not show.

## Answers to the brief's questions

1. **Security boundary.** Partly correct. The plaintext key is in memory only, given F1 to F3. That is not yet true as written for Google, Bedrock and Vertex. The prepared request on disk would expose prompt text, endpoint and, for URL-query providers, the key itself, as written. FBE is mostly right in direction (E1). Missing constraints: credential placement and tripwire (F1); envelope text, revocation and fail-closed (F2); transport invariants (F3); no-backup location and install binding, never in `.bin`/`.rtb` (F4); native-enforced kill switch, caps, claim and dedupe by (schedule, slot), restore fence (F5); WorkManager input data (E3); notification visibility (E4); receiver exposure (E5). Spend caps MC-13148/13210 need a native ledger (F5).
2. **Persisted format.** Versioned, forward migration and unreadable-kept are stated for the due copy and outbox (`:78`, R13). Missing for the outbox: "unmerged user data", newer records listed and never deleted, and the exactly-once mechanism (F6). Commit-order hazards: crash between merge and consume (F6 b); two pages (F6 c); restore/import disarm without the page (F5 a); arm/disarm ordering between `schedule-state.json` and the due copy (F5); a run landing while the page is open, and export (F6 a).
3. **Overstated safety:** section 7 order 2 "no key on disk" (F1); section 4b "headers without the key" (F1) and "keys never leave the Keystore except in the job's memory" (E2); section 1 item 3 "no unlock" (E1); section 5 R17 "page stays the only store2 writer" is true for store2 but silent on `schedule-state.json` (F5); section 4b "Reuses ... reply-record pattern" suggests code reuse the job process cannot reach (F3).

## Simpler path (advisory, MC-777)

One simpler mechanism for F3 and F6: give the existing Rust `streamed_fetch` and `reply_store` code a small non-Tauri JNI entry, loaded in the job process, instead of a Kotlin re-implementation. The sender then inherits the transport invariants and the outbox inherits the record format, its lock, its consume and its keep-unreadable rules. The page's existing native-reply listing becomes the merge path. Whether the Rust library can be loaded and called without tao's `main` running is unverified (`tao ndk_glue.rs:331-379` starts `main` only from `onFirstActivityCreate`, which suggests yes). Advisory only.

## Evidence

All observations are source reads in worktree `C:\Projects\RisuAI\.claude\worktrees\n1feas` (branch `claude/n1feas`, base `bc637622b`), with `FEASIBILITY.md` and `Agents/mc/n1feas.md` uncommitted as of 2026-12-18. No execution, no device or network use. Everything else is reasoning, labelled INFERRED or UNVERIFIED.

Files read:
- `Agents/stages/2258/FEASIBILITY.md` (whole) and `evidence/code-facts.md` (whole).
- `Agents/mc/n1feas.md`, `bgdir.md`, `subrun.md` (whole).
- `AndroidManifest.xml` (whole), `KeystoreCipher.kt` (whole), `VaultPolicy.kt` (whole).
- `reply_store.rs:1-140`, `streamed_fetch.rs:1-22` and `:810-859`.
- `secretRefProviders.test.ts:1-60` and `:290-334`, `secretRef.ts:100-159`.
- `database.svelte.ts:2241-2247`.
- tauri-2.12.7 `PathPlugin.kt` and `src/path/android.rs` (registry copy matching the `Cargo.lock` version cited in code-facts).

Greps:
- `allowBackup|dataExtractionRules|fullBackupContent|noBackupFilesDir|directBootAware` over `src-tauri`: 1 match (`ExitRecorder.kt:33`).
- The same terms over `Agents/stages/2258`: 1 match (probe manifest `:14`).
- Credential placement patterns over `src/ts/process`: 40 shown of more (PARTIAL; only placement evidence used).
- `VISIBILITY_` in Kotlin: 2 files.
- `reply_store` users: 3 files.
- `DESIGN.md` schedule-state, claim and disarm lines: 40-line cap, PARTIAL.
- `vertexToken.ts` token expiry.

Not read: `DESIGN.md` beyond the grep lines; the bodies of `ReplyNotifier.kt`, `NativeReplyNotices.kt` and `net_policy.rs`; the keyRotation implementation (header comment only); the docs-A/docs-B evidence files (the record's DOCS rows were not re-checked); any developer.android.com page.

UNVERIFIED platform claims and the observation that would settle each:
- Auto Backup/D2D scope of Tauri's data dir with no `allowBackup`: `adb shell bmgr backupnow` plus restore on a synthetic install, or the docs page.
- Android redirect handling of custom headers: a probe redirecting cross-host and logging received headers.
- WorkManager input `Data` persistence and merged manifest entries: `processDebugManifest` output and WorkManager docs.
- WorkManager re-running a stopped worker: a docs fetch or a probe row.
- Direct-boot non-start before first unlock: the PIN-locked reboot row already listed in section 6.

## Open items

- Product question if the design refuses derived-credential providers (Bedrock, Vertex) and rotated multi-key fields for unattended runs: maintainer (F1).
- Whether an outbox record from a no-longer-current arm is held or merged after confirmation: design, possibly maintainer (F5).

## Rebuttals

None (round 1).

## Artifacts

This file only. No repository writes, no index operations.
