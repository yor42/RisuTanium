STATUS: PLAN READY r2

# S3a-1 plan r2: Node runner server half (outbox, epoch, pairing) (#2452, part of #2395)

Designer `nodes3a1-des-1`, 2026-12-22, revision r2 after Gate 1 r1 [REJECT] (`%TEMP%\risu-nodes3a1-g1\g1-r1.md`).
- **Source.** Worktree `nodes3a1` at `origin/main` `16462eb4e`.
- **Spec.**
  - D0 r6 (`Agents/stages/2395/D0-DESIGN.md`, cited "r6 §x").
  - Sizing r2 (`Agents/stages/2452/SIZING-S3a.md`).
  - Gate 1 `Agents/stages/2452/g1-r1.md` and `g1-r2.md`.
  - MC-14540 and MC-14630..14635.
  - The 2026-12-22 maintainer rulings:
    - Q1: an unpair route plus an operator path.
    - Q2: fixed caps of 256 records and 64 MiB.
    - Plan questions Q-1..Q-3 and the orchestrator's Q-4, all product rulings, folded in below.
- **This revision** was done by reading only. Nothing was executed.

## Finding dispositions (Gate 1 r1)

| Finding | Disposition | Where |
|---|---|---|
| F1 the enrol order does not converge | ADDRESSED. Keys first: O is read from the binding before any write, then one atomic known-keys write adds N and removes every O, then the binding is written. A deviation from the r6 §2 step order, stated. L-p is rewritten. New fault-then-retry and crash-then-retry cases, with mutants | §3 Enrol, §Risks L-p, T3-1u, Mutants |
| F2 Q-1 not designed | ADDRESSED. `verifyJwt` is split into `parseAndVerifyToken` (every check except the key list) plus the key-list requirement. The heartbeat makes the call-site choice. The 403 body is byte-identical for every non-bound key. No-widening tests and mutants added | §6 Auth, §3 Heartbeat, T3-7s, Mutants |
| F3 no rows for Q-2/Q-3/Q-4; I/O errors unspecified | ADDRESSED. Rows T3-B2 (Q-2 and binding I/O), T3-F3 (Q-3 boundaries) and the Q-4 case in T3-24. `scheduleRunnerPaired()` and `outbox.full()` never throw. Fail-closed answers on a binding I/O error | §3 Binding reads, §2 Totals, §6, tests, Mutants |
| F4 login defect reachable, no reproducer | ADDRESSED. Route-level regression reproducer R-LOGIN, stated to fail at `16462eb4e`. Summary and labels corrected | §4, tests R-LOGIN, Mutants |
| F5 S4a-T6 depends on the login error path | ADDRESSED. Login keeps `await hashJSON` before the synchronous write, so the failure still follows an await and reaches the final handler's 500. S4a-T6 added to CG | §4, CG |
| F6 epoch on disk only outside L-f | ADDRESSED. The claim is reworded, and `guard` now also compares `outboxEpochOf(disk.extra)` with memory (improvement adopted) | §1, §2 append |
| F7 temp sweep on every reload | ADDRESSED. Sweeps run on acquisition only (`acquisitionCount()`); totals still recompute on every `loadGeneration` | §1, §2 Totals, §3 Mint |
| F8 factory and dispatch inconsistency | ADDRESSED. `createRunnerBinding` takes `state`. Dispatches run strictly serially A, then B, then C (B depends on A). Harness labels for the runner files are A's | §3, §Expected files |
| F9 recording fs and outbox-dir sync | ADDRESSED. Dispatch A extends the fake directory open and fsync to `outbox-dir` | §Expected files A |
| F10 coder details | ADDRESSED. Extras copied with `defineProperty`. 32 KiB counted in UTF-8 bytes. Stat before the step-2 read. `schedule-rev` and `schedule-io` listed in the append contract. `publicKey` must be a plain object. Every occurrence of a hash is removed. Temp sweeping stated | §1, §2, §3, §4 |
| F11 stale text | ADDRESSED. Status, answers folded in, write-refused text removed. L-p goes into the PR body | throughout; §Risks |
| Improvement: isRunnerKey re-check | ADOPTED. The route re-checks it in the same synchronous turn as `append` | §6 |
| Improvement: smaller head read | ADOPTED. 4 KiB first, at most 40 KiB | §2 List |
| Improvement: epoch on a put from absent or unreadable | ADOPTED. Any put whose prior mode is not `ok` writes a fresh `outboxEpoch`, so L-k's "all dropped" holds after a hand-deleted doc is recreated | §1, T3-21s |

## Summary

- **Dark and server-only.**
  - No page file changes. `nodeCommandsOpen()` stays false (MC-14540).
  - No page reads `caps.scheduleRunner` or `scheduleOutbox`: 0 non-test hits in `src`, as Gate 1 r1 confirmed.
  - Pairing needs the operator's request file.
- **New modules.**
  - `scheduleOutbox.cjs`: record v1, append, both consume forms, classification, caps, ranged read.
  - `scheduleRunnerBinding.cjs`: mint, enrol keys-first, binding, heartbeat, unpair.
  - `knownKeys.cjs`: one atomic writer shared by login, enrol and unpair.
- **Changed.**
  - `scheduleState.cjs`: `outboxEpoch` on a committed `restore-clear` and on a put from absent or unreadable; the guard compares the epoch; accessors added.
  - `server.cjs`: the `verifyJwt` split, routes, caps, and the login write.
- **One reachable defect is fixed.** At the base, a failed login write leaves the key in memory, and it authenticates until restart (`server.cjs:1805-1806`). Its reproducer is R-LOGIN. Every other row is a new rule proved by mutants, DESIGNED, NOT DEMONSTRATED.
- **Dispatches.** Three serial coder dispatches: A, then B, then C.
- **No `en.ts` keys.**

## Requirements and scope

**In scope:**
- Sizing §2.1.
- r6 D-2..D-4 and D-10 (server).
- r6 §2 Mint, Enrol, Role and §4 routes and caps.
- Rows T3-1, T3-2, T3-7 (server), T3-13, T3-16, T3-17, T3-18, T3-21 (classification and epoch), T3-24.
- Q1: `DELETE /api/schedule/runner`, plus the operator path in `server/node/readme.md`.
- Q2: caps as constants, with no env override.
- Q-1..Q-4 as ruled:
  - Q-1: the heartbeat verifies an unknown key's signature and answers 403 `replaced`.
  - Q-2: an unreadable or newer-`v` binding reads `paired:false`; the file is kept and logged.
  - Q-3: `outboxFull` at `count >= 256 || bytes >= 64 MiB`.
  - Q-4: a body read of an `unreadable` record answers 409 `schedule-outbox-unreadable`.

**Out of scope:**
- page code (S3a-2);
- the storage-write backstop (S3a-2);
- #2570, #2571, S3b (#2454), the Settings button (S4b) and the supervisor (S4a);
- the #2414 `substituteReferences` seam (orchestrator: stays out of S3a-1).

## Approach and stages

### 1. `scheduleState.cjs` (dispatch A)

**`put` (`:384-489`).**
- `nextExtra` is a copy of `memory.extra` when the mode is `ok`, otherwise `{}` (as `:428`). Copy with `Object.defineProperty` per key, as `:89-90` does, never with `Object.assign`, because a member named `__proto__` must stay an own member.
- A fresh `outboxEpoch = randomBytes(16).toString('hex')` is written into `nextExtra` in two cases:
  - (a) `kind === 'restore-clear'` (r6 D-10);
  - (b) the prior mode is not `ok`, which covers a first put, a replace-unreadable put, and a hand-deleted doc that is recreated (adopted improvement).
- An existing member keeps its position, so `encodeStateFile`'s member order holds (`:39-48`).
- A `restore-clear` never takes the unchanged-doc branch (`:434-445`).
- `:477` becomes `memory.extra = nextExtra`, set after `renameSync`, so the epoch commits at the rename (N2).

**`guard` (`:342-378`).**
- The `same` test (`:368`) also requires `outboxEpochOf(disk.extra) === outboxEpochOf(memory.extra)` when the mode is `ok`.
- It costs nothing, because the disk file is already decoded. It applies to every kind; a mismatch reloads and answers 409 `schedule-rev`, as today.

**New accessors** (synchronous):
- `outboxView()` answers `{mode, g, epoch}`: memory on a valid holder, disk otherwise, like `view()` (`:243-249`).
- `holderReady(kind)` is `:403-419` factored out; `put` uses it.
- `guardWrite(kind, tmp)` exposes the guard.
- `loadGeneration()` is raised by every `loadSync`.
- `acquisitionCount()` is raised in `onAcquired` only (`:220-224`).

**Exported helpers.**
- `restoreGenOf(doc)`: a safe integer of at least 0, otherwise 0; an absent doc gives 0.
- `outboxEpochOf(extra)`: the string member, otherwise `''`.

**The S2-built clear.** An S1/S2 `restore-clear` equals a `change` put of the same doc under this build, apart from the epoch renewal: `:104-120` and `:384-401` differ only in the absent-file shortcut and `replaceUnreadable`. Tests produce "an S2 clear" that way (MC-329).

**The epoch claim (F6).** The epoch stamped by an append equals the one on disk, because the guard compares mode, `rev` and epoch immediately before the rename. One gap remains: a same-`rev` collision in an L-f window with an equal epoch. That is S1's existing L-f exposure (r6 §7 L-f) and it cannot change any classification, since the epoch is equal.

### 2. `scheduleOutbox.cjs` (new, dispatch A)

**Factory.** `createScheduleOutbox({fs, saveDir, lease, state, log, randomBytes, wallNow, limits = OUTBOX_LIMITS})`. The fs is S1's synchronous surface plus `mkdirSync`, `readSync` and `fstatSync`, and the module is fully synchronous.

**Constants.**
- `OUTBOX_DIR = '__schedule-outbox'`.
- `KEY_PATTERN` is the lowercase UUID shape: `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/`.
- `OUTBOX_LIMITS`:

  | Member | Value | Note |
  |---|---|---|
  | `count` | 256 | |
  | `bytes` | 64 MiB | |
  | `headerBytes` | 32 KiB | UTF-8 bytes of the stored line |
  | `bodyBytes` | 4 MiB − 64 KiB | twin of `HARD_TURN_BYTES`, `conversationModel.ts:19-20` |
  | `rangeBytes` | 64 KiB | |
  | `headFirst` | 4 KiB | |
  | `headMax` | 40 KiB | |

- `MAX_RECORD_BYTES = headMax + bodyBytes`.
- `REQUEST_LIMIT = 6 MiB`.
- `KNOWN_NEEDS = []`.
- Temps are named `<key>.rec.tmp-<16 hex>`.
- `server.cjs` passes no `limits` (Q2). Only dispatch A's unit tests inject them.

**Record v1 layout.** `serverLine + "\n" + headerLine + "\n" + body`.
- `serverLine` = `{"v":1,"epoch":"<32 hex or empty>","storedAt":ms}`.
- `headerLine` = the posted `header` string, verbatim. This is the interpretation of r6 D-2's "exactly as posted": the equal-record check compares bytes.
- `body` = raw UTF-8.
- `encodeRecord({epoch, storedAt, headerLine, body})` is exported for fixtures (MC-329).

**Append validation** (all before any fs call):
- `header` is a string with no `\n` or `\r`, at most 32 KiB of UTF-8, that parses to a plain object.
- `v === 1` and `kind === 'reply'`.
- `key` matches `KEY_PATTERN`, otherwise 400 `schedule-outbox-key`.
- `restoreGen`, `at` and `bodyBytes` are safe integers of at least 0.
- `blob` is a plain object.
- `needs` is absent, or an array of `KNOWN_NEEDS` tokens.
- `body64` decodes to exactly `bodyBytes` bytes, at most `bodyBytes`; otherwise 413 `schedule-outbox-too-large`.
- Anything else answers 400 `schedule-outbox-bad-request`.

**Append** (one synchronous turn, r6 D-2):
1. `holderReady('outbox')` and `lease.writeCheck() === 'own'`; otherwise 423, or 500 `schedule-lock-io`.
2. `statSync` the target `<key>.rec`.
   - Present and larger than `MAX_RECORD_BYTES`: 409 `schedule-outbox-conflict`, without reading it.
   - Otherwise read it, split it at the first two `\n`, and compare. Equal answers 200 `{exists:true}`. Different or unsplittable answers 409 `schedule-outbox-conflict`.
   - No temp, cap or doc step runs.
3. `outboxView()`:
   - `unreadable`: 409 `schedule-unreadable`;
   - `absent`: 409 `schedule-outbox-stale`;
   - header `restoreGen !== g`: 409 `schedule-outbox-stale`.
4. Caps: when `count + 1 > count cap` or `bytes + size > bytes cap`, answer 409 `schedule-outbox-full`.
5. If the directory is missing, `mkdirSync(dir, {mode: 0o700})` and sync `saveDir`. Then write the temp: `wx`, `0o600`, write all, `fsyncSync`, close.
6. `state.guardWrite('outbox', tmp)`. A refusal removes the temp: 409 `schedule-rev`, 423, 500 `schedule-io` or 500 `schedule-lock-io` (N2).
7. `renameSync`. The totals advance here. Sync the outbox directory: EISDIR, EPERM or EINVAL give `flushed:false`; any other error answers 500 `schedule-outbox-flush-failed` with `applied:true`. A rename error removes the temp and answers 500 `schedule-outbox-write-failed`.

**Append contract for S3a-2.**

| Answer | Meaning for the runner |
|---|---|
| 200 `stored` or 200 `exists` | Settle `done` |
| 409 `schedule-rev`, 423, 500 (`schedule-io`, `schedule-lock-io`, `-write-failed`, `-flush-failed`) | Retry the same bytes within D-11. After a guard reload, the retry re-checks `restoreGen` |
| 409 `-stale` | `failed: interrupted` |
| 409 `schedule-unreadable`, `-full`, `-conflict`; 413 | `not-delivered` |

**Classification** (`classifyRecord(head, {docMode, g, epoch}, fileKey)`, exported).

A record is `unreadable` when any of these holds:
- a line is not a JSON object;
- `v !== 1` on either line;
- `kind !== 'reply'`;
- `needs` is invalid or names an unknown token;
- no two `\n` appear within `headMax`;
- the header `key` is not the file name (designer addition);
- the file size is not the head length plus `bodyBytes` (designer addition).

Otherwise it is `deliver` when `docMode === 'ok'`, the epochs are equal and `restoreGenOf(header) === g`, and `dropped` in every other case (an absent doc drops all, L-k).

**Totals and `full()`.**
- Totals are `{count, bytes}` over entries matching `^<KEY>\.rec$`, from their stat sizes. Dropped and unreadable records are included.
- The holder recomputes them whenever `loadGeneration()` differs from its memo (any reload, r6 §5).
- Outbox temps are swept only when `acquisitionCount()` changes, as S1 does (`:197-198`); never on a regain or a guard reload (F7).
- `full()` is `count >= 256 || bytes >= 64 MiB` (Q-3). Off the holder, or with stale totals, it scans the disk. It never throws: an I/O error is logged once and answers `true` (fail-closed; see Open items E-1).

**List** (`?cursor&limit&class`).
- Parameters, each answering 400 when invalid:
  - `cursor` has the key shape and is exclusive;
  - `limit` is 1..256, default 64;
  - `class` is optional, one of `deliver|dropped|unreadable`.
- While the doc is unreadable: 409 `schedule-unreadable`.
- Otherwise the answer is `{restoreGen: g, items: [{key, class, header?}], next}`, sorted by key. `header` is present for `deliver` and `dropped` only.
- The head is read as 4 KiB first, then up to 40 KiB if the second newline has not appeared. Nothing is ever written.
- Served from disk on a non-holder.

**Body read.**
- Key first: 400 with no fs call.
- `offset` and `len` are decimal non-negative safe integers, with `1 <= len <= 65536` and `offset <= total`; otherwise 400.
- Absent: 404. `unreadable`: 409 `schedule-outbox-unreadable` (Q-4).
- Otherwise `{b64, total}` over the body. Dropped records stay readable.

**Consume** (one synchronous turn):
1. Validate the key and `as`: 400. `deliver` needs `restoreGen`; `dropped` takes none.
2. `holderReady`.
3. `guardWrite('outbox', null)` (N2).
4. A doc that is `unreadable` answers 409 `schedule-unreadable` (N3).
5. Per form:

| Case | `as=deliver` | `as=dropped` |
|---|---|---|
| `n !== g` (checked first) | 409 `schedule-outbox-dropped` | n/a |
| absent | `absent` | `absent` |
| `unreadable` | 409 `schedule-outbox-unreadable` | 409 `schedule-outbox-unreadable` |
| `dropped` | 409 `schedule-outbox-dropped` | unlink |
| `deliver` | unlink | 409 `schedule-outbox-deliverable` |

6. An unlink then lowers the totals, syncs the directory and answers `{result:'removed', flushed}`.

### 3. `scheduleRunnerBinding.cjs` (new, dispatch B)

**Factory and files.** `createRunnerBinding({fs, saveDir, lease, state, knownKeys, monoNow, wallNow, randomBytes, timers, pollMs = 10000, log})` (F8: `state` gives `holderReady` and `acquisitionCount`).

| File | Writer | Notes |
|---|---|---|
| `__schedule-runner-code.request` | supervisor | |
| `__schedule-runner-code` | holder | hex, 0600, atomic |
| `__schedule-runner.json` | enrol | v1 `{"v":1,"keyHash":"<64 lowercase hex>","pairedAt":ms}`; temp, fsync, rename, sync `saveDir` |

Temps match `^__schedule-runner(?:\.json|-code)\.tmp-[0-9a-f]{16}$`. The holder sweeps them, and a leftover code file, when `acquisitionCount()` changes. A code therefore never survives a restart. Known-keys temps are swept by nothing: they are harmless `__` names, not keys (F10).

**Mint.** A `pollMs` timer, unref'd, checks for the request file with `existsSync`. When it exists:
1. `lease.ensure()`; a non-holder stops here.
2. Clear the held code.
3. Unlink the request. If that fails, stop.
4. Generate `randomBytes(32)`.
5. Write the code file atomically.
6. After the rename only, keep `{hash: sha256(raw), expiresAt: monoNow() + 600000}`.

**Binding read.** `readBinding()` answers `{state: 'absent'|'ok'|'unreadable', keyHash?}` or throws `BindingIoError`.
- `unreadable` covers a parse failure, `v !== 1` or a bad `keyHash`.
- `BindingIoError` covers a stat or read error other than ENOENT, or a path that is not a file.
- The file is read per call. Reading never writes, and an unreadable file is kept and logged once (Q-2).

| Function | `ok` | `absent` | `unreadable` | I/O error |
|---|---|---|---|---|
| `scheduleRunnerPaired()` | true | false | false | false, logged; never throws into caps |
| `isRunnerKey(hash)` | the comparison | false | false | throws, so the route answers 500 `schedule-runner-io` (fail-closed) |

**Enrol, keys-first.** The route first awaits `hashJSON(publicKey)`, which gives `N`. Then, in one synchronous turn:
- **Checks:**
  - `publicKey` is a plain object;
  - `isLoopbackSocket(remoteAddress)` (exported; `127.0.0.0/8`, `::1`, `::ffff:127.x`; never `req.ip`);
  - the code matches `^[0-9a-f]{64}$`;
  - a code is held and not expired (monotonic);
  - `timingSafeEqual(sha256(code bytes), hash)`.
- **Consume:**
  1. Clear the held hash.
  2. Unlink the code file; ENOENT is fine.
  3. `holderReady` and `writeCheck() === 'own'`.
  4. `O = readBinding()`, read before any write. If the state is `unreadable`, O is unknown: log it, no key can be removed (Q-2).
  5. If O is known and `O !== N`, or N is absent: `knownKeys.replace(list.filter(h => h !== O || O === N) + [N if absent])`. This removes every occurrence of O (login appends duplicates, `:1805`) and adds N once.
  6. Write the binding `{keyHash: N}` atomically. This replaces an unreadable binding: enrol is the operator's explicit action, per the Q-2 option text.
  7. Reset the heartbeat and answer ok.
- **Refusals.** Every refusal, and every throw after step 1, answers the same `{status:400, body:{error:'Pairing refused', code:'schedule-enrol-refused'}}`. A wrong code does not consume the held one.
- **Deviation from r6 §2.** r6 orders the binding (3) before the known keys (4). r2 writes the keys first.
  - A crash or fault between steps 5 and 6 leaves N known but unbound and O already unknown.
  - A retry reads O from the binding again (O is no longer in the list, which is harmless), finds N present, and writes the binding: it converges (F1).
  - A fault on step 5 changes nothing, so a retry starts over.
  - Unpair uses the same keys-first order, so both operations converge.

**Heartbeat.** `beat(keyHash, zone)`.
- 204 only when `isRunnerKey(keyHash)` **and** `knownKeys.includes(keyHash)`. A binding left naming a removed key, after an unpair crash, gets no 204.
- Every other caller gets 403 `{error:'Runner replaced', code:'replaced'}`, the same bytes for a known unbound key and a never-known one.
- Memory only, so it also answers on a non-holder.
- `zone` is a string of at most 64 characters matching `^[A-Za-z0-9_+\-/]+$`; otherwise 400.
- `status(keyHash)` answers `{paired, isMe, heartbeatAgeMs|null, zone|null}`.

**Unpair.** `unpair()`; the route has already refused the runner key.
1. `holderReady` and `writeCheck` (423).
2. Read the binding.
   - `ok`: `knownKeys.replace` without every occurrence of the bound hash, then unlink the binding, sync `saveDir` and clear the heartbeat.
   - `unreadable`: unlink it and log (Q-2 option text: "removed by unpair").
   - `absent`: 200 `{result:'absent'}`.
3. A crash between the steps leaves a binding that names an unknown key: no access and no 204. A retry converges. Outbox records are untouched.

### 4. `knownKeys.cjs` (new, dispatch B) and the login fix

**Module.** `createKnownKeys({fs, saveDir, randomBytes, log})`:
- `load()` keeps `server.cjs:130-134` semantics, including a throw at startup on a bad file.
- `includes`, `list`.
- `replace(next)`: temp `__known_public_key_hashes.json.tmp-<16hex>` (`wx`, 0600), write, fsync, close, rename, and only then memory. On failure it throws, with memory unchanged (precedent: `set_password`, `:1831-1851`).

**Login** (`:1805-1806`) becomes `const hash = await hashJSON(...)` (kept async), then the synchronous `knownKeys.replace([...list, hash])`, then the answer.
- A write failure still throws after an await, into `asyncRoute` and the final handler's 500 `{"error":"Internal Server Error"}`. That keeps `nodeErrorAnswers.test.ts` S4a-T6 (`:107-124`) literally true (F5).
- After the failure the key is not registered: this is the defect fix (F4).

### 5. `scheduleLease.cjs` (dispatch B)

`__schedule-runner-code.request` joins `DEFAULT_TRIGGER_NAMES` (`:23`).

### 6. `server.cjs` (dispatch C)

**Auth split (F2).** `verifyJwt` (`:780-859`) becomes three functions over one parse:
- `parseAndVerifyToken(header, audience)`: every check today's function makes except the key list, in today's order:
  - `aud`, `exp`, the 3600 s lifetime cap;
  - `alg === 'ES256'`;
  - `importKey` and the ECDSA verify;
  - the same catch-all `Invalid Token`.
  - It answers `{ok:true, keyHash}` or today's refusal objects.
- `verifyJwt(header, audience)` keeps every caller's behaviour byte-identical. It runs the parse and the claim checks, then the key-list check at today's position, before `alg` and the signature (`:821-825` before `:828-853`), then the rest. Implemented as a shared internal `verifyToken(header, audience, {requireKnown})` whose key-list step runs only when `requireKnown` is true. `requireKnown: false` is used at exactly one call site.
- `checkAuth`, `isAuthorizedJwtHeader` and every other route keep `requireKnown: true`.

**Heartbeat chain.** `scheduleRouteLimiter`, then `authBeforeBody(checkHeartbeatKey)`.
- `checkHeartbeatKey` runs `verifyToken(..., {requireKnown:false})`. A failure gets today's 400 body.
- A valid token whose hash is not (bound and known) gets the 403 `replaced` body.
- Both answers are sent before the body is read. Then a 1 KiB JSON parser, then `beat`.
- **Cost.** An unauthenticated caller can trigger one `importKey` and one ECDSA verify per request, bounded by `scheduleRouteLimiter` (600/min). Accepted.

**Other helpers and routes.**
- `authKeyHash(req,res)`: `checkAuth` that also answers the hash.
- `checkRunnerKey`: 403 `schedule-runner-only`.
- `checkViewerKey`: 403 `schedule-runner-refused` for the bound key. On a `BindingIoError`, both answer 500 `{code:'schedule-runner-io'}` and nothing runs (fail-closed).
- `scheduleEnrolLimiter`: 30 s / 10, its own bucket.
- Every route below sends `Cache-Control: no-store`.

| Route | Chain |
|---|---|
| `GET /api/schedule/runner` | limiter, `authKeyHash`; `status` + `outbox.full()`; a binding I/O error answers 500 `schedule-runner-io` |
| `POST /api/schedule/runner/heartbeat` | as above (heartbeat chain) |
| `POST /api/schedule/runner/enrol` | `scheduleEnrolLimiter`, `publicJsonParser`; `enrol({remoteAddress: req.socket.remoteAddress, ...})` |
| `DELETE /api/schedule/runner` | limiter, `checkViewerKey`, `unpair` |
| `POST /api/schedule/outbox` | limiter, `authBeforeBody(checkRunnerKey)`, JSON 6 MiB; then in one synchronous turn `isRunnerKey(hash)` again (403 if it changed during the body read; adopted improvement) and `outbox.append` |
| `GET /api/schedule/outbox`, `GET …/:key/body`, `DELETE …/:key` | limiter, `checkViewerKey`; `list` / `readBody` / `consume` |

**Wiring and documentation.**
- The error handler (`:3342-3394`): an `entity.too.large` branch for `/api/schedule/outbox` answers 413 `schedule-outbox-too-large`.
- Caps (`:2305`): `scheduleRunner: runnerBinding.scheduleRunnerPaired()` (never throws) and `scheduleOutbox: 1`.
- Wiring after `:367-375`. `knownKeys` replaces `knownPublicKeysHashes` (`:103`, `:130-134`, `:823`). `RISU_SCHEDULE_RUNNER_POLL_MS` follows the lock env precedent (`:350-354`).
- `readme.md`: the pairing files; the operator unpair path (stop the server, delete `save/__schedule-runner.json`, Q1), which leaves the runner key in `__known_public_key_hashes.json` with viewer rights until its hash is removed from that file by hand with the server stopped (neither a later pairing nor a route unpair can name it; Gate 2 r1 F1).

## Expected files

**Dispatch A:**
- `server/node/scheduleState.cjs`
- `server/node/scheduleOutbox.cjs` (new)
- `src/ts/storage/tests/scheduleTestHarness.ts`:
  - labels `outbox-dir`, `rec`, `rec-tmp`, plus `binding`, `binding-tmp`, `code`, `code-tmp`, `code-request`, `keys` and `keys-tmp` for B;
  - fake directory open and fsync for `outbox-dir` (F9);
  - `mkdirSync`, `readSync` and `fstatSync` recorded.
- `src/ts/storage/tests/nodeScheduleOutbox.test.ts` (new)
- `src/ts/storage/tests/nodeScheduleStateFile.test.ts` (epoch and guard rows)
- `src/ts/storage/tests/nodeOutboxLimitTwin.test.ts` (new)

**Dispatch B (after A):**
- `server/node/scheduleRunnerBinding.cjs` (new)
- `server/node/knownKeys.cjs` (new)
- `server/node/scheduleLease.cjs`
- `src/ts/storage/tests/nodeScheduleRunnerBinding.test.ts` (new)
- `src/ts/storage/tests/nodeKnownKeys.test.ts` (new)
- `src/ts/storage/tests/nodeScheduleLease.test.ts` (trigger case)

**Dispatch C (after B):**
- `server/node/server.cjs`
- `server/node/readme.md`
- `src/ts/storage/tests/nodeScheduleKeys.ts` (new; a second P-256 key pair, token signing, login and enrol helpers)
- `src/ts/storage/tests/nodeLoginKeyWrite.test.ts` (new, R-LOGIN). Written and run red against the unmodified `server.cjs` **before** the login edit.
- `src/ts/storage/tests/nodeScheduleRunnerRoutes.test.ts` (new)
- `src/ts/storage/tests/nodeScheduleOutboxRoutes.test.ts` (new)
- `nodeGuardedRoutes.test.ts:152` and `nodeListPrefix.test.ts:139`: add `scheduleOutbox: 1`.
- `nodeScheduleRoutes.test.ts`: R-8 paired case.

**Order.** Strictly serial: A, then B, then C. One writer per checkout; B uses A's accessors and harness, and C wires both.

## Invariants and compatibility

- **I1 (format).** Record v1 is never rewritten. Unknown members survive. A newer `v`, `kind` or `needs` makes a record `unreadable`: kept, counted, never consumed or served (MC-350, r6 §8).
- **I2 (format).** `outboxEpoch` is a wrapper member that only the server writes. S1/S2 builds copy it, and their clears drop records through `restoreGen`. Binding v1: an unknown or newer one reads `paired:false` and is kept on read.
- **I3 (commit).** Memory advances only after its rename or unlink. This covers the epoch, totals, known keys, code hash and binding.
- **I4 (convergence).** Enrol and unpair write the known keys before the binding, and any retry reaches the same end state.
- **I5 (security).**
  - The code is held only as a hash, and only in memory.
  - The loopback check uses the socket.
  - Roles come from the verified hash.
  - The key list is optional at the heartbeat only.
  - Runner-only and viewer-only routes fail closed on a binding I/O error.
- **I6.** No byte-store key: `__` names are invisible to the key routes (`server.cjs:2341`). The outbox stays out of `.bin` and `.rtb` (MC-14213). No page change (MC-14540).

## Acceptance scenarios

- A1: pairing.
- A2: role.
- A3: heartbeat refusal.
- A4: unpair.
- A5: append durability.
- A6: gates and caps.
- A7: list, read and consume.
- A8: restore discard.
- A9: format skew.
- A10: binding errors.
- A11: login write failure.
- A12: compatibility.

## Required tests

**How the new-rule rows below are classed.**
- At `16462eb4e` the modules and routes are absent, so a pre-fix run fails only on import or 404. That does not qualify a test as a reproducer.
- These rows are proved by mutants instead, and stay DESIGNED, NOT DEMONSTRATED.
- Fixtures come from the real producers (MC-329): `encodeRecord` or `append`, `put` or `encodeStateFile`, and real login or enrol.

| Id | Scenario | Class | Pre-fix base / expected failure | Fixture |
|---|---|---|---|---|
| R-LOGIN | Directory in place of `__known_public_key_hashes.json`. Login with a new key pair answers 500. A token from that key then gets 400 `Unknown Public Key` on `GET /api/caps`. Restoring the file: the fixture's own key still works | **regression reproducer**, DESIGNED, NOT DEMONSTRATED until run red | At `16462eb4e` the key is pushed into memory before the write (`:1805`), so `/api/caps` answers 200 instead of 400: the assertion fails on the intended defect | fixture + `nodeScheduleKeys.ts` |
| T3-1u | Mint: hex file, request gone; the snapshot seam shows only `{hash, expiresAt}`. Expired, reused and wrong codes, a non-loopback `remoteAddress` beside an `ip` of `127.0.0.1`, a non-holder and a non-object `publicKey` all get a byte-identical 400. A fault after consume leaves the code unusable. Recording fs: code unlink, then keys rename, then binding rename. A different key removes every occurrence of O; the same key is kept. A new instance (restart) refuses the old code and removes the file | new rule (security) | n/a | unit, recording fs |
| T3-1c | **F1 convergence.** (i) A fault on the binding rename after the keys write gives 400; mint, re-enrol with N; the binding names N, the keys file and memory hold N once and no O. (ii) A fault on the keys rename gives 400 and nothing changes; the retry converges the same way. (iii) A crash between the two writes (new instance on the same directory) gives the same convergence | new rule (security) | n/a | unit, recording fs |
| T3-1r | Route: enrol over the real server with `RISU_SCHEDULE_RUNNER_POLL_MS`. A restart refuses the old code. An enrol burst gets 429 while login still answers | new rule (security) | n/a | fixture |
| T3-2 | `isMe` only for the paired key. A second key gets false. No binding gives `paired:false, isMe:false` | new rule (security) | n/a | fixture, two keys |
| T3-7s | **Q-1.** The bound and known key gets 204, also on a non-holder. A known unbound key and a never-known key with a valid signature get **byte-identical** 403 `replaced`, sent before the body is read. A never-known key with a bad signature gets 400 `Invalid Signature`; an expired never-known token gets 400 `Token Expired`. The same never-known valid token gets 400 `Unknown Public Key` on `GET /api/schedule/runner`, `GET /api/caps` and `GET /api/list` (no widening). A bound key removed from the keys (unpair crash state) gets 403 | new rule (security) | n/a | fixture, `nodeScheduleKeys.ts` |
| T3-13 | Unpair. The runner key gets 403; a viewer gets 200. Keys are removed before the binding is unlinked (unit, recording fs), and every occurrence goes. Caps report false. The heartbeat gets 403. Records still list and consume. A non-holder gets 423. A crash between the steps, then a retry, converges | new rule | n/a | fixture + unit |
| T3-B2 | **Q-2 and I/O.** Unparseable and `{"v":2,...}` binding files: `paired:false`, caps `scheduleRunner:false`, `isMe:false` for both keys, and the bytes unchanged after `GET runner`, caps and a mint tick. A directory in place of the binding: caps 200 with `false`; `GET runner`, the outbox POST, the list and unpair answer 500 `schedule-runner-io` and do nothing. An outbox path that is a file: caps 200, `GET runner` 200 with `outboxFull:true` | new rule | n/a | fixture + unit |
| T3-16 | Recording fs order: temp `wx` 0600, fsync, guard reads, rename, `outbox-dir` fsync (faked, F9). An equal re-append gives `exists` with no temp op. Different bytes give conflict. At the count cap and at the byte cap: `exists` and conflict, never `-full`. A target over `MAX_RECORD_BYTES` gives conflict and is not read | new rule | n/a | unit |
| T3-17 | **Refusals:** viewer 403; non-holder 423 (shared `workDir`); fenced 423; stale `restoreGen`, unreadable doc and absent doc. **Caps:** the count cap at the real 256 (seeded, which proves the recompute on acquisition); 413 oversize; a header of 32 KiB + 1 UTF-8 byte (multi-byte characters) gets 400; totals recomputed after a takeover. **Keys:** shape cases with zero fs ops; the file name equals the header key. **Epoch:** the server line carries the current epoch. **Race:** a runner key unbound during the body read gets 403 with no file | new rule | n/a | unit + fixture |
| T3-F3 | **Q-3 boundaries.** `full()`: false at 255 records, true at 256 (real limits). With injected limits: bytes at cap − 1 false, at cap true. Append: a record making `bytes` exactly the cap is stored; one byte more gets `-full`; count 255 to 256 is stored, the 257th gets `-full` | new rule | n/a | unit |
| T3-18 | **Refusals:** the runner key gets 403 on list, body and consume; non-holder 423. **Consume:** `removed` then `absent`. **Bounds:** `len` 0, 65537, -1 and 1.5, and `offset > total`, get 400; malformed `:key` gets 400 with no fs op. **Classification cases:** each consume form and classification per §2; an unreadable doc gives 409 (N3); a doc rewritten on disk by another writer gives 409 with nothing unlinked (N2); an epoch-only disk change gives 409 (F6). **Filter:** `class=dropped` | new rule (security) | n/a | unit + fixture |
| T3-21s | **After a committed clear:** every record is `dropped`, including one whose `restoreGen` equals the new doc's; a post-clear append is `deliver`. **Older builds and bodies:** an S2 clear (a `change` that raises `restoreGen`) still drops records; dropped bodies stay readable; a late append gets `-stale`. **Failed rename:** a failed clear rename keeps the epoch, and the next append lists `deliver` after `loadSync`. **Writes that renew the epoch:** an unchanged-doc clear still renames and renews; a hand-deleted doc recreated by a `change` put gets a new epoch, so old `''`-epoch records stay `dropped` | new rule | n/a | unit |
| T3-24 | Records edited as a newer producer would: header `v:2`, server `v:2`, `kind:'x'`, `needs:['tool-outcomes']`, an unparseable line, a key mismatch, a size mismatch. Each lists `unreadable`, both consume forms refuse it, the **body route answers 409 `schedule-outbox-unreadable`** (Q-4), and the bytes are unchanged. Unknown members on both lines: `deliver`, bytes unchanged | new rule | n/a | unit |
| KK | `replace` order: temp, fsync, rename. A rename fault leaves memory and the file unchanged | new rule | n/a | unit |
| TW | `bodyBytes` equals `HARD_TURN_BYTES` | compatibility guard (twin; passes before and after the constant exists) | n/a | unit |
| CG | Existing suites stay green: `nodeScheduleStateFile`, `nodeScheduleRoutes`, `nodeScheduleLease`, `nodeScheduleTakeover`, `nodeAuthRoutes` (login guards `:184-215`), `nodeAuthFailClosed`, `nodeTokenLifetime`, `nodeErrorAnswers` (incl. S4a-T6), `nodeRoutesUnchanged`. The two caps equality rows gain one member | compatibility guard (passes before and after; the verifyJwt split must keep every refusal byte-identical) | — | existing |

## Mutants to kill

| Mutant (one rule each) | Must fail |
|---|---|
| Login updates memory before the write | R-LOGIN |
| Code kept after consume; compared unhashed; `req.ip` used; old key kept; one occurrence of O removed instead of every one; same-key re-enrol removes the key; non-object `publicKey` accepted | T3-1u |
| Binding written before the keys; O read after the binding write; N added twice on retry | T3-1c |
| Code survives a restart; enrol on the login bucket | T3-1r |
| `isMe` true for every key; `isMe` from the token string | T3-2 |
| `requireKnown:false` made the default (widening: the no-widening case fails); unknown key answered 403 without verifying the signature (the bad-signature case fails); different 403 bodies for known and unknown keys; bound-but-unknown key answered 204; 403 sent after the body is read | T3-7s |
| Unpair leaves the key known, or one occurrence; binding unlinked before key removal; runner key allowed to unpair | T3-13 |
| Unreadable binding read as paired; unreadable binding rewritten on read; `scheduleRunnerPaired()` throws into caps (500); binding I/O error treated as "not the runner" on a runner-only route (fail-open); `full()` throws, or reads an I/O error as not full | T3-B2 |
| Directory fsync removed or moved before the rename; rename over an existing record; caps before the equal-record check; existence after the temp write; oversize target read | T3-16 |
| `restoreGen` check removed; caps unenforced; non-holder accepted; key shape unchecked; unreadable doc as g=0; totals not recomputed on `loadGeneration`; header limit in string length; route re-check of `isRunnerKey` removed | T3-17 |
| `>` for `>=` in `full()` (count, then bytes); `>=` for `>` in the append cap check | T3-F3 |
| Runner key accepted on list, read or consume; `len` bound removed; `as=deliver` ignores the classification; `as=dropped` removes a deliverable record; consume without `guardWrite`; stale-`n` check after absence; guard ignores the epoch | T3-18 |
| Epoch not renewed on a clear; `restoreGen` condition removed; epoch set before the rename; unchanged-doc branch taken by a clear; no epoch on a put from absent | T3-21s |
| `needs` ignored; unreadable consumed; record rewritten on list; key mismatch ignored; body read serves an unreadable record | T3-24 |
| Known-keys memory updated before the rename | KK |

Mutant runs happen in scratch only.

## Risks and trade-offs

- **L-p (new limitation; goes in the PR body, not in r6 §7).** An enrol fault or crash after the keys write and before the binding write leaves the new runner key N known but unbound until the supervisor retries. Until then:
  - N has viewer rights;
  - the old key O is already unknown;
  - `paired` still names O, so caps report true with no live runner.

  The retry converges (T3-1c). An unpair crash after its keys write leaves a binding that names an unknown key, with no access. Its retry also converges.
- **Two processes sharing `save/` (L-f).**
  - Known keys: the last writer wins. This exists today; enrol and unpair run on the holder only.
  - Outbox guard: the epoch compare closes the case where a same-`rev` collision changed the epoch. A same-`rev`, same-epoch doc collision stays S1's L-f.
- **Opt-in key list at the heartbeat.** It costs one ECDSA verify per unauthenticated request, limiter-bounded, and reveals nothing (identical 403 bodies).
- **Fail-closed on a binding I/O error.** It stops the runner's append and the viewers' outbox routes until the disk recovers. The runner retries within D-11, and the intake retries on its next pass.
- **Windows.** EPERM on unlink or rename while a reader holds a record answers a transient 500. Directory sync answers `flushed:false`.
- **Critical contracts for `opus-reviewer` at Gate 2.**
  - Security: enrol, the code lifecycle, the `verifyJwt` split and the heartbeat opt-in, runner and viewer refusals, fail-closed.
  - Format: record v1, `outboxEpoch`, binding v1, the known-keys writer.
  - Durability and commit order: append steps 1-7, consume, the epoch at the rename, the keys-first enrol and unpair.
  - Restore discard: the classification.

## Premises

- **REOPENED at `16462eb4e`:**
  - `scheduleState.cjs:1-511`.
  - `scheduleLease.cjs:1-534`.
  - `server.cjs:1-40,60-139,305-376,665-867,1445-1473,1776-1857,2296-2345`, plus the error-handler grep (`:3342-3394`).
  - `scheduleTestHarness.ts:100-130,240-452` (the fake directory sync is for the save root only, `:308-310,371-376`).
  - `nodeErrorAnswers.test.ts:95-124`.
  - `nodeServerFixture.ts:40-139`.
  - `conversationModel.ts:19-20`.
  - `scheduleIntake.ts:53`.
  - `scheduleStateNode.ts:155,401`.
- **From Gate 1 r1, the reviewer's VERIFIED reading:**
  - citation checks;
  - `nodeAuthRoutes.test.ts:175-215`;
  - the 0 non-test readers of `scheduleOutbox` and `caps.scheduleRunner`;
  - `nodeCommandsOpen` (`scheduleStateNode.ts:81`).
- **INHERITED FROM SIZING:**
  - P-1..P-6 (S3a-2 and S4a);
  - `__` names invisible to the key routes;
  - only `nodeClear` sends `restore-clear`.

## Open items

- **E-1 (error behaviour, orchestrator to confirm).** These follow the orchestrator's stated preference, not a maintainer ruling:
  - On a binding I/O error: runner-only and viewer-only routes fail closed with 500 `schedule-runner-io`; caps report `scheduleRunner:false`; `GET runner` answers 500.
  - On an outbox I/O error, `full()` answers `true`, so the runner skips rather than spends tokens on an append that would fail.
  - Alternative for viewer routes: fail-open (D-2 "hygiene"). Not recommended.
- **E-2 (Q-2 reading).** Enrol replaces an unreadable binding and unpair removes it. This applies the Q-2 option text ("replaced only by an operator-initiated enrol or removed by unpair"). The orchestrator's summary of the answer says only "kept and logged". If that is meant strictly, enrol must refuse while the binding is unreadable, and that is a maintainer question.
- **No new product questions.**
- **Artifacts:** this file only. No repository writes, git or index operations, and nothing executed.

## Orchestrator dispositions of E-1 and E-2
- E-2: the maintainer's Q-2 option read "the file is kept and logged, replaced only by a new operator-started pairing", so enrol may replace an unreadable binding and unpair removes it. No new question.
- E-1: accepted as planned (fail closed on binding I/O error; `full()` true on outbox I/O error). Error behaviour inside the proportionality of MC-350, not a product trade-off; Gate 1 may challenge it.
