STATUS: PLAN READY

# B-1a (#2301) ledger owner and claim behind a port: Tier 2 plan, revision 2

Designer plan. Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\b1a`, `claude/b1a` = origin/main `f220055ca`; untracked `Agents/mc/b1a.md`, `Agents/stages/2301/` only. Nothing run; every test is DESIGNED, NOT DEMONSTRATED. No repository write. Revision 2 answers Gate 1 round 1 (`g1-r1.md`, [REJECT]); see Finding dispositions.

> Orchestrator note (2026-12-19, after revision 1): OQ1 and OQ2 are settled by the maintainer exactly as recommended. MC-13522: switch uns: {on: true}. MC-13523: weekly.days is integers 0-6, 0 = Sunday. MC-13524: caps default and clamp, and a malformed day refuses with day-unreadable and is kept. The rows waiting on them are unblocked.

## Summary
- Engine only, dormant (MC-13520): a `run` action rule, `requestTargetIdentity` extracted from the request path, pure ledger/owner/caps/day rules, a claim port (`claim`, `noteAttempt`, `settle`, `recordOutcome`, `resolveAbandonedClaims`, `caps`) with its state-file implementation, the in-flight set, abort cause `restore`, and the `release()` conversion of stranded own claims. No production caller until B-1b.
- No UI, no `en.ts` key, no hook-file edit, no writer/state-file-version/hook contract change, no `lib.rs` edit.
- `run` claims carry no `rev`; the arm hash is the authorized-revision check.
- `release()` stays `() => void`: it lifts the seal synchronously and enqueues the conversion as the next chain step, which re-checks the seal (R2, ACCEPTED at Gate 1).
- r2: a claim whose grant write straddles a new seal answers `sealed` and is resolved once by release or boot (F1); one per-attempt day-token rule (F2).
- Settled formats: switch `runs: {on: true}` (MC-13522), `weekly.days` 0-6 with 0 = Sunday (MC-13523), caps defaults/clamp and `day-unreadable` (MC-13524).
- The scheduled-runs UI is the "UI follow-up (MC-13521)", a leftover for lane A to file.

## Requirements and scope
Binding: MC-13520..13524, MC-13414 (desktop keeps the state-file port), MC-13411/13412, MC-13144, MC-13148, MC-350, MC-175, MC-223, MC-774, MC-13206, MC-13145; DESIGN 2193 B3.1, B3.3, B3.4 (instants), B3.5 steps 3/6/7 (as callers), B3.7, B6 I-B3/I-B4/I-B8; PLAN 2194 5.4, 5.8, 5.10, section 10 row 3; R-1a1 (2280 PLAN, STAGE_HANDOFF "Next stage"); 2192 PLAN OI1 (a)-(d) (`Agents/stages/2192/PLAN.md:164`).

In scope: (1) `run` rule; (2) `requestTargetIdentity(aiModel, db)` from `request.ts:715-729`, used by the request and as the hash's `model` for `run`; (3) `run` ledger entries (`slot`, `slotAt`, `state`, `reason?`, `at`, `owner?`, `attempts?`, `prior?`), `day`, `caps` (B3.7, MC-13524), the read of `runs.on` (MC-13522); (4) owner type, provider, classifier (PLAN 5.4); (5) port + state-file implementation, in-flight set (R3-E2), abort cause, `release()` conversion, boot conversion op.

Cut line:
- **B-1b (runner):** calculator, runner, triggers, preconditions, preset resolution for the hash, the conversation side of `settle`, notices and the durable report-once marker, `reloadOpenConversation`, UC busy checks, boot wiring of `resolveAbandonedClaims`, `maxSchedules` at creation, DV-1..6, and the caller obligations of O4.
- **UI follow-up (MC-13521):** switch UI and `runs.on` writer, caps editor and writer, set-time card, Settings list, creation of a `run` schedule, locales; frontend-design skill. Leftover for lane A; not assigned to B-1b here.
- **B-2a/B-2b:** process incarnation (Rust, Kotlin), `registerPageInstance`, `nativeClaimPort`, install id, due-copy `rev`, cancel marks, liveSet, W2, `clearScheduledRuns`.
- **R-1a (#2314):** `remind` rule, `rev`/`matchedEntry`, Node arm store, any change to the clear's write.
- Untouched: `pinnedEntry`/preset code, hook files, `scheduleStore.ts`, `scheduleList.ts`, the write inside `clearScheduleArmsForRestore`, `tauriDurableWrite.ts`, `lib.rs`.

## Approach and stages
One PR, three sub-stages (commits); one Sonnet coder; Gate 2 opus-reviewer.

### S1 Pure parts
- `scheduleRunRule.ts` `runRule`: readable iff `target` = `{kind:'utility', conversationId: non-empty string}`, `trigger` = `{kind:'wall', time:{h: int 0-23, m: int 0-59}, repeat}`, `repeat.kind` once (`date` a valid `YYYY-MM-DD`) | daily | weekdays | weekly (`days` a non-empty array of distinct integers 0-6, 0 = Sunday, MC-13523), `run.presetId` and `text` non-empty strings. Any other shape inert; extra members never inert. Never throws.
- `scheduleActions.ts`: frozen null-prototype table holding `run` only; `remind` stays inert.
- `src/ts/process/request/requestTarget.ts`: pure `requestTargetIdentity` = `{aiModel, internalID, format, url, usageKey}`; never mutates `getModelInfo` output (a `pluginmodel` entry is returned shared, `modellist.ts:901-905`). `reverse_proxy`: `db.customProxyRequestModel`, `db.customAPIFormat`, `slotConnection(db,'proxyKey')?.url ?? ''`. `xcustom:::`: model info, `url = slotConnection(db,'customModels:<id>')?.url ?? (known ? '' : undefined)` exactly as `request.ts:724-725`. Else model info, `url: null`. `usageKey = usageModelKey(aiModel, db)` (`src/ts/usage/usageCapture.ts:69-84`). No connection `name`/`id`.
- `request.ts`: the identity is computed once, immediately before the `reverse_proxy` branch (where `request.ts:715` stands), after `targ.aiModel` is final. The two branches and `replyUsageModelKey` read it; branch structure, `leaseArgKey` order and the `targ.modelInfo` writes stay, so `customURL` is still set only on those branches. The one ordering change: the `usageModelKey` read moves from after the `leaseArgKey` awaits to before them, in the same call (same database object; harmless).
- `scheduleLedger.ts` (pure, no value imports): `ScheduleOwner`, entry view, `ScheduleCaps`, `ScheduleDay`; `ownersEqual` (three equal strings; anything else never equal); `classifyClaim(owner, current, inFlight)` -> `own-live | own-stranded | abandoned | pending-instance | other-host` (same host+incarnation+instance: own, live iff in flight; same host, other incarnation: abandoned; same host+incarnation, other instance: pending-instance, kept until B-2a; other well-formed host: other-host, kept; missing/malformed owner: abandoned, O6 ACCEPTED); `readRunEntry` (`claimed|done|failed|skipped|missed` with string `slot`, finite `slotAt`/`at`, else `opaque`): it checks shape only and cannot tell actions apart (a `remind` `missed` entry reads well-formed); callers rely on reading only `ledger[id]` for a run id; `capsOf` (absent or non-finite member -> B3.7 default; finite -> floored, clamped; MC-13524), `dayOf` (mistyped `date`/`runs`/`tokens` -> `unreadable`; MC-13524), `localDayKey(now)`.

### S2 State helper, registry, port
- `scheduleState.ts` gains one export: `updateScheduleState<T>(decide, refusals, after?)`. One `inChain` step: sealed at start -> `refusals.sealed`; store kind not `tauri` -> `unsupported`; fresh read; unreadable -> `unreadable`, no write; `decide(copyOwn view, sealedNow)` synchronously after the read; returns `{next, result}`; `next` written by `putState` only if non-null and not `sealedNow`; then, synchronously after `putState` resolves and inside the step, `after?(result, sealedAfterWrite)` maps the result; a throw -> `failed`. `chain`, `sealed`, `decode`, `copyOwn`, `putState` stay private. Header comment reworded.
- `scheduleClaimRegistry.ts` (value imports `./scheduleState`, `./scheduleLedger` only): `granted` (tickets granted this page life, unresolved) and `inFlight` (`{abort?}`), key `JSON.stringify([id, slot, slotAt])` (F8); `abortScheduledRunsForRestore()` (synchronous; reaches runs registered in flight before the seal; a throwing callback is logged); `convertStrandedClaims()`; `setStrandedClaimListener(fn|null)` (no production registration); `pageScheduleOwner()`: once per page load two 128-bit hex ids from `crypto.getRandomValues`, `host` via lazy `import('src/ts/storage/tauriByteTransport')`: Android -> `'page'`, desktop -> `'desktop'`, else `'node'` (`tauriByteTransport.ts:125-132`); `resetScheduleClaimsForTests()`. Every op that resolves a ticket (write, claim-time conversion, `resolveAbandonedClaims`, release conversion) drops it from `granted`.
- `scheduleClaimPort.ts`: `interface ScheduleClaimPort`, `createStateFileClaimPort({now, owner, graceMs = 15 min})`. Every write copies the raw `ledger` and raw entry and sets only changed members (I-B4, OI1 (c)); null-prototype maps. A non-object `ledger` refuses all ledger writes, bytes kept. A refusal writes nothing and reports nothing (a stranded claim seen by a claim that is then refused stays unconverted and unreported).
  - **Day tokens (F2).** One rule: each token amount is the tokens of exactly one attempt, added to `day` in the same write as the ledger change, after rolling `day` to `localDayKey(now)` at write time (a run crossing midnight adds to the new day). `noteAttempt(n)` carries attempt n-1's tokens; `settle` carries the final attempt's; a run that succeeds on attempt 1 is counted by its settle. A sealed, unowned or refused settle, and every conversion, add nothing. A `day` that reads `unreadable` (MC-13524): claim and `noteAttempt` refuse `day-unreadable` writing nothing; `settle` writes the ledger change and leaves the stored `day` as is.
  - `claim({id, slot, slotAt, armHash, abort?})`, one locked step, in order: `runs.on === true` (MC-13522; anything else -> `switch-off`); `arms[id]` v1 with hash `armHash` (`isArmed`) else `unarmed`; `slotAt >= arm.at` else `before-arm`; `slotAt <= now` else `future` (F4); `ledger[id]`: opaque -> `unreadable`; `slotAt <= entry.slotAt` (instants) -> `resolved`; earlier-slot `claimed`: own-live -> `busy`, pending-instance/other-host -> `foreign`, own-stranded/abandoned -> moved to `prior` as `failed: interrupted` with one report; `now <= slotAt + graceMs` else `late`; `day` unreadable -> `day-unreadable`; rolled day `runs < runsPerDay` else `cap-runs`, `tokens < tokensPerDay` else `cap-tokens`. Grant writes `{slot, slotAt, state:'claimed', at, owner, attempts:1}` (drops `reason`; `prior` as above, else carried) and `day.runs + 1`. Then, in `after` (F1): sealed after the write -> the ticket goes into `granted` only, not `inFlight`, and the answer is `{ok:false, reason:'sealed', reports}`; otherwise `granted` and `inFlight` and `{ok:true, ticket, reports}`. The durable `claimed` entry of a sealed answer is resolved exactly once: by `release()`'s conversion when the restore is declined or fails, or by the boot pass after a reload.
  - `noteAttempt(ticket, n, usedTokens)`: CAS (entry `claimed`, same `slot`, `slotAt`, owner), `n === attempts + 1` else `stale`; adds `usedTokens` to the rolled day; if then `day.tokens >= tokensPerDay` it writes the tokens only and answers `cap-tokens`, else writes the tokens and `attempts:n` and answers ok; in `after`, sealed after the write -> `sealed` (tokens and `attempts` stay written).
  - `settle(ticket, decide)`: refusals before any read, `sealed`, `unsupported`, `unreadable`, `failed`, return that reason without calling `decide` (F3); the caller then ends the run itself, reply discarded (DESIGN B3.5 step 7). Otherwise after the read `decide({sealed, owned})` runs synchronously (the caller's step 7 stretch) and returns `{state:'done'|'failed', reason?, tokens}` or `null`; written, with the day tokens, only if not sealed, owned and non-null. On every end, before and after the read, the ticket leaves `inFlight` at the end of the step; it leaves `granted` only when a write or conversion resolves it.
  - `recordOutcome({id, slot, slotAt, state:'skipped'|'missed', reason})`: `claim`'s ledger rules without arm, grace, day and caps; once per slot.
  - `resolveAbandonedClaims()`: every readable `claimed` classified abandoned or own-stranded -> `failed: interrupted` in place, one report each; writes only if something changed.
  - `caps()`: read only.
- `convertStrandedClaims()`: if every `granted` key is in flight (or none exists), nothing, not even a read. Else one step: sealed at start -> no write, candidates kept; else each candidate still `claimed` with same slot, `slotAt`, owner and not in flight -> `failed: interrupted`; resolved candidates leave `granted`; reports to the listener; no write if nothing changed.

### S3 Restore step (`scheduleRestoreClear.ts` only)
`disarmSchedulesForRestore()`: `const pending = clearScheduleArmsForRestore()` (seals synchronously and queues its step, `scheduleState.ts:186`, `:190`, `:218`); then `abortScheduledRunsForRestore()`; `await pending`; `ok:true` -> `{ok:true, release: () => { result.release(); convertStrandedClaims() }}` (safe to call unbound, as `storeRestore.ts:323`/`:349` do); `ok:false` (already self-released, `:219-222`) -> `convertStrandedClaims()`, result unchanged. PLAN 5.10's "one composed release". The abort comes after the clear has queued its step on purpose: a settle an abort callback starts synchronously queues behind the clear and meets the seal.

Why the seal lifts first (D3, R2 ACCEPTED): (1) existing assertions read `scheduleStateSealed()` false synchronously after `release()` (`binImportConsentPage.test.ts:605`, `restoreClearsScheduleArms.test.ts:180`, `storeRestore.svelte.test.ts:1102`, `recoveryController.test.ts:1681`); (2) the recovery loop calls `release()` before the next clear (`src/ts/storage/store2/ui/recoveryController.ts:219-226`); an in-step lift could lift a newer seal; (3) the seal need not be held: the chain is FIFO, so writes requested after `release()` run after the conversion; after an `ok:true` clear `arms` is `{}` or the file is absent or replaced (`scheduleState.ts:202-211`), so any claim whose step starts between the lift and the conversion, one queued while sealed included, fails the arm check; after `ok:false` nothing was replaced. Hooks (READ): after `release` every site only releases other seals, leaves a card, shows notices or frees locks; none reads schedule state: `rtbRestoreInstall.ts:426-432`, `rtbBootRestore.ts:477-484`, `storeRestore.ts:345-353`, `backuplocal.ts:3882-3886`, `:3942-3948`, `recoveryController.ts:219-228`.

## Expected files
New: `src/ts/process/utility/schedules/{scheduleRunRule,scheduleLedger,scheduleClaimRegistry,scheduleClaimPort}.ts`; `src/ts/process/request/requestTarget.ts`; tests `schedules/tests/{scheduleRunRule,scheduleRunHash,scheduleLedger,scheduleClaimPort,scheduleClaimRelease,scheduleModuleGraph,scheduleOwner}.test.ts`, `src/ts/process/request/requestTarget.test.ts`, `requestTarget.request.test.ts`.
Edited: `scheduleActions.ts`, `scheduleState.ts` (one export, comment), `scheduleRestoreClear.ts`, `request.ts`; tests `schedules/tests/scheduleList.test.ts` (row `:101-106`) and `schedules/tests/scheduleStore.svelte.test.ts` (row `:77-82`, F5), plus the leave-out row of T1d in `scheduleList.test.ts`.
All six schedule modules and `request.ts` are CRLF (checked); preserve. Overlap: R-1a predicted in the three schedule modules; sequence. No locale file.

## Invariants and compatibility
- I1 Dormancy: no production path creates an item, arm, ledger entry or file; `release()` with no grant this life reads nothing; `runs` absent reads off (MC-13522).
- I2 Idempotency (I-B3): one grant per `(id, slot)`, durable before `claim` resolves; a future slot, a slot at or before the ledger's `slotAt` or before `arm.at` never claims.
- I3 CAS: `noteAttempt`, `settle` and conversions write only on this ticket's `claimed (id, slot, slotAt, owner)`.
- I4 One resolution (I-B8): settle, `release()` conversion, claim-time conversion or `resolveAbandonedClaims`, exactly one; in-flight, other-host and pending-instance claims never converted.
- I5 Seal: no op answers ok when the seal stood at step start, after the read, or after its write; a claim granted across a seal is never in flight and is resolved once by release or boot; `release()` lifts synchronously, then converts; a conversion meeting a newer seal writes nothing and keeps candidates.
- I6 MC-350/I-B4: unknown members kept in the file, `ledger`, entries, `owner`, `runs`, `day`, `caps`; `remind` entries never rewritten; unreadable file/ledger/entry/day never overwritten (only R-1a1's clear replaces the file); `runs` and `caps` never written by B-1a.
- I7 MC-13206: writes only on store kind `tauri`.
- I8 Request: per route `customURL`, `modelInfo.internalID`, `modelInfo.format`, `replyUsageModelKey` unchanged; unknown `xcustom` keeps `customURL === undefined`.
- I9 Graph: `scheduleRestoreClear.ts` value-imports only `./scheduleState`, `./scheduleClaimRegistry`; the registry only `./scheduleState`, `./scheduleLedger`; `tauriByteTransport` only by lazy `import()`; no `hostBridge`, `database.svelte`, `scheduleArmHash`, `modellist` (PLAN 5.10 G1 E2).
- I10 Day tokens: every attempt's tokens are counted once, on the day of the write that carries them.
- Compatibility: no `.bin`, `.rtb`, store2 or list-format change; file stays `v:1` and R-1a1's `decode` reads every B-1a file; upstream data untouched (MC-175). One production output changes (F6): `schedulesLeftOut(db)` (`scheduleList.ts:98-107`, used at `backuplocal.ts:1453`, `:1458`) counts a well-formed `run` item as readable, no longer in the "unreadable" sub-count; the warning still names every schedule (MC-774).

## Critical contracts changed (for opus-reviewer)
- CC1 Persisted format (`ledger` run entries, `day`, read of `runs`). Failure: a write rebuilt from a typed view drops a `remind` entry's `rev`; R-1a's `matchedEntry` misses and a reminder posts twice.
- CC2 Durability/commit order of the claim. Failure: `claim` resolves or registers in flight before `putState` resolves; a kill leaves no record; the slot fires again.
- CC3 Seal and composed release. Failure: a grant write straddles a new seal and `claim` answers ok, the abort never reached it, and a run starts against a profile being replaced; or the conversion ignores a newer seal; or `release()` stops lifting synchronously and the recovery retry loses its seal.
- CC4 CAS and single resolution. Failure: a settle without owner/slot check overwrites `failed: interrupted` with `done`, or a conversion hits an in-flight claim.
- CC5 Request destination. Failure: an unknown `xcustom` URL becomes `''` or `leaseArgKey` is reordered; a request goes to a destination or with a key the user never chose.
- CC6 Daily cap accounting. Failure: settle's tokens never reach `day`, or a `cap-tokens` refusal drops attempt n-1's tokens; `tokensPerDay` (MC-13148) never trips.

## Acceptance scenarios
- AS1 Two concurrent claims for one `(id, slot)`: one grant; one `claimed` entry, `attempts:1`, day runs 1.
- AS2 Switch off, stale arm, slot before `arm.at`, future slot, slot at the ledger's instant, past grace, malformed day, over a cap, sealed, Node: nothing written.
- AS3 A clear during a live run aborts it (`restore`); a declined restore's `release()` leaves it; its settle writes once; a settle that met the seal writes nothing and the next `release()` records `failed: interrupted` once.
- AS3b A clear that seals while a grant is being written: the claim answers `sealed`, no abort, nothing in flight; a declined `release()` converts it once; a second `release()` adds nothing.
- AS4 A page that never claimed: all seven hook paths read and write the state file exactly as on base.
- AS5 `remind` entries and unknown members survive every B-1a write deep-equal.
- AS6 Boot conversion: earlier-incarnation or ownerless `claimed` -> `failed: interrupted` once; other host kept.
- AS7 Model, routed model, proxy format or URL change changes the hash; rename does not; requests unchanged.
- AS8 Day tokens: a one-attempt run's tokens reach `day.tokens` at settle and can trip the cap for the next claim; a run crossing midnight adds to the new day.

## Required tests
Base `f220055ca`. No pre-existing defect, so no regression reproducer; new rows are new-rule guards whose base failure (missing module) does not qualify, evidenced by mutant kills. Fixtures (MC-329): the real `scheduleState.ts` chain/decode/write via the `appStore` mock over `createMemoryByteStore` as `scheduleState.test.ts:12-54` (the `folderConsent.test.ts` pattern), with held read/write promises and counters; real `scheduleArmHash`, `scheduleStore`, `readSchedules`; real `modellist`/`slotConnection` on a real database object; `requestChatDataMain` with a fetch spy as `providerOptions.request.test.ts`; injected `now`, owner, transport.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 | `run` rule: readable; each inert shape; weekly 0-6 (MC-13523), 7 and duplicates inert; nested extras readable; table `run` only, `remind` inert; real writer creates, pauses, edits a `run` item keeping nested unknowns | new-rule guard | missing module, not qualifying | real list and writer |
| T1c | `scheduleList.test.ts:101-106` and `scheduleStore.svelte.test.ts:77-82` amended: `remind` inert, a well-formed `run` readable/created | compatibility guard, amended by design | old forms pass on base | existing |
| T1d | `schedulesLeftOut`: a well-formed `run` item counts 1, unreadable 0; a broken one counts in both | new-rule guard (the readable half fails on base: counted unreadable) | base gives unreadable 1 for the `run` item | real list |
| T2 | identity per route (reverse_proxy, xcustom known/unknown, openrouter, nanogpt, ollama, plain); no name/id; no mutation | new-rule guard | missing module | real db object |
| T3 | hash (B-T4 share): aiModel, xcustom id/format, openrouter/proxy/nanogpt request model, `customAPIFormat`, URL change it; name, `paused`, `updatedAt` do not | new-rule guard | missing module | real hash |
| T4 | B-T4p: per route request fields equal literals and the identity | compatibility guard: literal half passes before and after | literal half passes on base | request + fetch spy |
| T5 | `ownersEqual`, `classifyClaim` (5 classes, malformed owner), `readRunEntry` shape-only, `capsOf` default/clamp and `dayOf` unreadable (MC-13524), `localDayKey` | new-rule guard | missing module | pure |
| T6 | port: AS1 with held write (resolve and in-flight only after the write); AS2 rows incl. `future`, `switch-off` with `runs` absent and `{on:false}`, `day-unreadable`, bytes unchanged; DST fall-back (same key, later instant claims; earlier refused; distinct registry keys); own-stranded -> `prior` + report + grant, ticket leaves `granted`; a stranded claim seen by a cap-refused claim stays unconverted, no report; own-live `busy`; other-host `foreign` untouched; unreadable file/ledger/entry refused; AS5 | new-rule guard (B-T6 port share; B-T7 as amended by PLAN 5.4; B2-T3 page share) | missing module | real chain, memory store, held promises |
| T6a | F1: hold the grant's write, call `disarmSchedulesForRestore()`, release the write: `sealed`, no abort call, nothing in flight; a declined `release()` converts once with one report; a second `release()` adds none; same for `noteAttempt` (`sealed`, write kept) | new-rule guard | missing module | held `putState`, real step |
| T6b | F2: one-attempt settle adds its tokens to `day`; a later claim then refuses `cap-tokens`; `noteAttempt` adds attempt n-1's tokens, at the cap writes them without `attempts:n` and answers `cap-tokens`; settle across midnight adds to the new day, runs stay on the old; sealed or unowned settle adds nothing; conversions add nothing; settle with an unreadable `day` writes the ledger, `day` bytes kept | new-rule guard | missing module | injected clock |
| T6c | `noteAttempt` CAS and `n`; `settle` CAS, sealed at start (no `decide`, ticket out of flight), sealed after read, synchronous `decide` (a microtask queued after the read has not run inside it), in-flight removal on every end; `recordOutcome` once; `resolveAbandonedClaims` AS6, ticket leaves `granted`, no write if unchanged; `caps()` | new-rule guard | missing module | as T6 |
| T7 | abort synchronous after the seal; `release()` lifts synchronously; in-flight not converted; sealed settle then `release()` -> one conversion, one report; no grant -> zero reads/writes; newer clear before the step -> no write, converted at next lift; `ok:false` enqueues; AS5 | new-rule guard (B-T3r R3-E2 share) | missing module | real `disarmSchedulesForRestore`, counters |
| T8 | static value imports of the step, registry and ledger modules equal I9 (type-only and dynamic `import()` ignored) | new-rule guard (PLAN 5.10 B2-T5 precedent) | step row passes on base; others missing | `fs` read |
| T9 | provider: host per transport; ids stable in a load, new after `vi.resetModules`; works with `randomUUID` deleted | new-rule guard | missing module | mocked transport |
| T10 | unchanged suites: `scheduleState`, `scheduleRestoreClear`, `restoreClearsScheduleArms`, `binImportConsentPage`, `binImportConsentBoot`, `storeRestore.svelte`, `recoveryController`, `catalogModels.request`, `providerOptions.request` | compatibility guard: passes before and after | passes on base | existing |

Session runs: these files, `pnpm check`, the mutants in scratch. Gate 2 observation: T6a red against MA40.

## Mutants to kill
- Rule: MA1 no `run` entry -> T1, T1d; MA2 unknown `repeat.kind` readable -> T1; MA3 missing `presetId` readable -> T1; MA42 weekly day 7 readable -> T1.
- Identity: MA4 includes connection `name` -> T2, T3; MA5 omits `url` -> T3; MA6 omits `usageKey` -> T3; MA7 request uses model-info format for `reverse_proxy` -> T4; MA8 unknown `xcustom` url `''` -> T2, T4.
- Claim: MA9 no in-step seal check -> T6; MA10 pre-step read (MB11) -> T6 AS1; MA11 slots compared by key (MB52) -> T6 DST; MA12 `<` for `<=` -> T6; MA13 no arm check (MB4) -> T6; MA14 no `arm.at` floor -> T6; MA15 no grace -> T6; MA16 no caps or no day roll -> T6, T6b; MA17 resolves before `putState` -> T6; MA18 writes on Node -> T6; MA19 overwrites unreadable ledger/entry/day -> T6, T6b; MA20 ledger rebuilt from typed view -> T6 AS5; MA41 no `future` check -> T6; MA43 switch read as on when `runs` absent -> T6.
- Seal across the write (F1): MA40 claim answers ok when the seal arrived during its write -> T6a; MA44 such a ticket put in flight -> T6a (abort/conversion counts); MA45 `noteAttempt` answers ok after a mid-write seal -> T6a.
- Tokens (F2): MA46 settle does not add tokens -> T6b; MA47 `cap-tokens` refusal drops tokens -> T6b; MA48 day rolled at claim day instead of write time -> T6b; MA49 sealed settle adds tokens -> T6b.
- Owner: MA21 stranded overwritten silently (MB36) -> T6; MA22 in-flight treated stranded -> T6, T7; MA23 other-host converted -> T5, T6; MA24 earlier incarnation kept -> T6c; MA25 equality ignores `instance` -> T5; MA26 malformed owner = other-host -> T5.
- CAS: MA27 no owner CAS (MB49) -> T6c; MA28 `n` unchecked -> T6c; MA29 `await` before `decide` -> T6c; MA30 a settle refusal keeps the ticket in flight -> T6c, T7.
- Release: MA31 write when unchanged or read with no grant -> T7, T10; MA32 conversion skips seal re-check -> T7; MA33 seal lifted in the step -> T7, T10; MA34 no abort or abort before the seal -> T7; MA35 `ok:false` no enqueue -> T7; MA36 converts in-flight (MB48) -> T7.
- Other: MA37 eager graph import -> T8; MA38 `randomUUID` -> T9; MA39 out-of-range cap unclamped (MC-13524) -> T5.

## Risks and trade-offs
- R1 D1: page-load incarnation; a desktop reload abandons that page's claims (`failed: interrupted` at B-1b's boot pass); B-2a's process id later makes them an earlier incarnation, no migration. Premise (O6, P14): one window under single-instance; a second concurrent window would read a live claim as abandoned and record `failed: interrupted`.
- R2 Seal-first release departs from DESIGN B3.3's wording; ACCEPTED at Gate 1.
- R3 The abort runs at clear start, so a clear that fails has still aborted runs (DESIGN B3.3 order).
- R4 Unknown members of a replaced entry ride on the next occurrence (OI1 (c) read literally).
- R5 `prior` only for converted stranded claims; ordinary replaced outcomes rely on B-1b's report-once marker.
- R6 A malformed `day` blocks claims until a later build or the UI follow-up's banner (MC-13524).
- R7 Shared modules with R-1a; both edit `disarmSchedulesForRestore`.
- R8 Accepted limitation (R-1a1 E3, F7): `putState` counts `flushed:false` as written with a warning (`scheduleState.ts:136-142`), so a grant is rename-durable without a confirmed directory flush; a power loss could drop it and the slot could fire again. Refusing on `flushed:false` is the session's alternative, not adopted.
- R9 A run that crosses midnight counts its run on the claim day and its later tokens on the new day (F2 rule).
- Size (INFERRED): ~650-820 prod, ~1,250-1,500 test.

## Premises
- P1 No ledger/owner/claim code; `chain`/`sealed` private (`scheduleState.ts:37-39`, `:105-117`). REOPENED, READ.
- P2 `release: () => void` (`toolGrants.ts:419`); `ok:false` self-releases (`scheduleState.ts:186-189`, `:219-222`); the seal is checked once per step today (`:149-155`), so a write can straddle a seal. REOPENED, READ.
- P3 Release sites and what follows (S3). REOPENED, READ.
- P4 Synchronous seal assertions after release (S3). REOPENED, READ.
- P5 PLAN 5.4's `rev` is the due-copy revision (PLAN 2194 `:186`); `remind` `rev` is R-1a's (2192 PLAN `:31`). REOPENED, READ; "no `rev` for run" INFERRED.
- P6 `request.ts:715-729`, `src/ts/usage/usageCapture.ts:69-84`. REOPENED, READ.
- P7 Empty-table rows (`scheduleList.test.ts:101-106`, `scheduleStore.svelte.test.ts:77-82`, whose `item()` uses kinds the `run` rule reads inert, `:25-30`). REOPENED, READ.
- P8 `tauriByteTransport.ts` and `platform.ts` both import `@tauri-apps/plugin-os` at module top; the lazy `import()` is what keeps the step graph clean. REOPENED, READ (`platform.ts:1`); `tauriByteTransport.ts:1-2` INHERITED FROM Gate 1.
- P9 Hash and `isArmed` (`scheduleArmHash.ts:22-56`). REOPENED, READ.
- P10 No static-import guard for the step module today. REOPENED, READ.
- P11 B3.2 registrations and durable key present. INHERITED FROM SIZING.
- P12 #2314/#2293 have no diff; #2311 shares locales only. INHERITED FROM SIZING.
- P13 `'page'` = Android page, `'desktop'` = desktop page. INFERRED (PLAN 5.4 `:246-248`).
- P14 Desktop runs one window under single-instance: `lib.rs:944` REOPENED, READ; one `app.windows` entry INHERITED FROM Gate 1.
- P15 `schedulesLeftOut` callers `backuplocal.ts:1453`, `:1458`. INHERITED FROM Gate 1.

## Open items
- O3 Leftover for lane A: "UI follow-up (MC-13521)": switch UI and `runs.on` writer, caps editor and writer, set-time card, Settings list with the unreadable banner, `run` creation, locales; frontend-design skill; theme tokens apply.
- O4 Leftovers for B-1b: boot wiring of `resolveAbandonedClaims`; `setStrandedClaimListener` to notices; report-once marker and when `prior` clears; `maxSchedules`; preset resolution for the hash (`pinnedEntry` stays pure). Caller obligations the port cannot check (F4, PLAN 5.4 claim checks): the item is present, readable, `run`, unpaused and hashes to `armHash` immediately before `claim`, and `slot`/`slotAt` come from the calculator's slots; the runner re-checks the seal synchronously after `claim` (B3.5 step 4) and ends a run on any `settle` refusal without a request.
- O5 Records for the session: PLAN 2194 OI-2 pointer; PLAN 2194 section 10 "Owner shape: already present" is REFUTED (SIZING).
- Settled, no longer open: OQ1 -> MC-13522 (switch, T6 switch rows, MA43) and MC-13523 (weekly, T1, MA42); OQ2 -> MC-13524 (T5 caps/day, T6/T6b cap and day rows, MA16, MA19, MA39); O6 ACCEPTED at Gate 1.

## Finding dispositions (Gate 1 round 1)
- F1 ADDRESSED: post-write seal read through `after` in claim (and `noteAttempt`); `sealed` answer, ticket in `granted` only; I5, CC3, AS3b, T6a, MA40, MA44, MA45.
- F2 ADDRESSED: S2 "Day tokens" rule; I10, CC6, AS8, R9, T6b, MA46-MA49.
- F3 ADDRESSED: settle's pre-read refusals and in-flight removal (S2), T6c, MA30.
- F4 ADDRESSED: caller obligations in O4; optional `slotAt <= now` check adopted (`future`), T6, MA41.
- F5 ADDRESSED: `scheduleStore.svelte.test.ts:77-82` amended (Expected files, T1c).
- F6 ADDRESSED: Compatibility names the `schedulesLeftOut` change; T1d.
- F7 ADDRESSED: R8 accepted limitation.
- F8 ADDRESSED: key `[id, slot, slotAt]`; every resolving op drops the ticket from `granted`; refusals write and report nothing.
- F9 ADDRESSED: `readRunEntry` reworded as shape-only.
- F10 ADDRESSED: identity placement and the moved `usageModelKey` read stated; path corrected; P8 reworded.
- F11 ADDRESSED: status line, Summary and Open items updated; waiting rows point at MC-13522..13524.
- R2 and O6: ACCEPTED by the reviewer; Gate 1's added sentence for reason (3), the abort-order note and the one-window premise are folded into S3, R1 and P14.

## Artifacts
`C:\Users\yor42\AppData\Local\Temp\b1a\PLAN.md` only.

## Gate 1 round 2 ([EDITORIAL], `g1-r2.md`), applied by the orchestrator

Gate 1 passed at round 2. Round 1 F1 and F2 are resolved (`g1-r2.md` "Round-1 findings: resolution check"). Editorials E1 to E9 bind the implementation exactly as `g1-r2.md` words their smallest fixes:
- E1: settle carries only tokens that no `noteAttempt` has carried. That is 0 after a `noteAttempt` that wrote its tokens and then refused. Add a T6b row and the mutant "settle re-adds attempt n-1 after a `cap-tokens` `noteAttempt`".
- E2: I10 names its under-count exceptions. Risks gains: "tokens of an attempt whose write is refused are not counted; at most one attempt per run, on a restore or a malformed `day`".
- E3: settle's `failed` may follow `decide`. The ticket then leaves `inFlight`, stays in `granted` and is resolved exactly once later. Add a T6c row with `failWrite` on the settle write.
- E4: a readable `day` is absent, or a plain object with `date` matching `^\d{4}-\d{2}-\d{2}$`, finite non-negative `tokens` and a finite non-negative integer `runs`. Anything else present is `unreadable`, with its bytes kept. Add T5 rows and the mutant "negative `runs` readable". Risks line: a wall clock moved back across midnight resets the counters.
- E5: one T6 row for each seal point (start, after read, after write), with mutants MA9a, MA9b and MA40, and the same for `noteAttempt`. Add the mutant "unowned settle adds tokens".
- E6: O3 (UI follow-up) also carries 2280 G2 F2 (`updateSchedule` can throw through `change`) and 2280 PLAN R5 (D1-2b `clearedNotImported` wording once arms exist).
- E7: a stranded entry's new `prior` is the converted entry without its own `prior` member. An existing `prior` is returned in `reports` with the new one, and its durable copy is replaced.
- E8: S1 states that `claimed` is a run-only state, which is why `resolveAbandonedClaims` may scan every entry. `remind` entries are `notified` or `missed` only.
- E9: a refusal decided before the write writes and reports nothing. The post-write `sealed` answer and the `cap-tokens` answer keep what they wrote and return their reports.
