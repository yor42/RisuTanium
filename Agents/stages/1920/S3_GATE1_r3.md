[EDITORIAL]

# Gate 1 r3: #2591 (#1920 S3) + #2592 (S4) plan r4, SAF folder writes and undo

Reviewer: opus-reviewer, [workflow-dispatch:saf3-g1-3]. Fresh instance. Not the r1 or r2 reviewer, not the designer.

- **Plan:** `.claude/worktrees/saf3/Agents/stages/1920/S3_PLAN.md` (designer r4).
- **Snapshot:** worktree `saf3` at 7b9454ab6. The worktree's only changes are the untracked `Agents/mc/saf3.md` and the four stage files (`S3_PLAN.md`, `S3_GATE1.md`, `S3_GATE1_r2.md`, `S3_ADVISOR.md`), so the source I read is exactly 7b9454ab6.
- **Changed critical contracts:**
  - durability/commit order: Rule W S3-I1, outcome table S3a.3, S3-I12;
  - the input decode in front of `WRITE_RECORD`: S3-I13;
  - persisted GC of the journal: S3-I9.
- **Round context:** third round after two SUBSTANTIVE rejects. Per the brief, SUBSTANTIVE is raised only for a real defect or verification gap with a concrete failure scenario.

## Summary

- **G2-F1 (body transport): CLOSED.** Closure (b) is sound against source, from the page all the way to `prepare_write`.
  - On Android the Tauri 2.12.7 IPC script always uses `postMessage`.
  - The script JSON-stringifies the whole message. A string field inside an object payload stays a string.
  - The payload reaches the command as `InvokeBody::Json(Value::Object)`, and the headers travel separately as a `HashMap<String, String>`.
  - `decode_chunk` is a canonical standard-base64 decoder; I ran it on base64 0.21.7. It runs before the size check and the fingerprint.
  - The fingerprint, the token, `WRITE_RECORD` replay and the desktop raw body are all unchanged.
  - A dated on-device measurement in the repository supports base64 over the number-array path, at about 4.5x per MiB.
- **G2-F2 (process-wide counter): CLOSED.**
  - Each `Outstanding` instance is injectable. `Link::new` keeps its signature and uses the production instance.
  - `Link::with_outstanding` and `Held` passed by value give T-S3-R10/R12 exact values on their own instances.
  - M121, M126 and M127 are killed as described.
- **E1-E4 (r2): CLOSED.**
- **Nothing the r4 changes add breaks the r3 design.** I checked:
  - every definite code the new decode can produce is in the pre phase (row P0);
  - an Undo restore that gets a definite code removes only the new undo entry, never the copy it restores.
- **Findings:** four EDITORIAL (N1-N4), no SUBSTANTIVE.
  - N1: D-18 (e)/(f) name an invoke hook that cannot be installed under the pin.
  - N2: the M125 URL-safe leg is not killed as claimed.
  - N3: a premise count is off by one.
  - N4: the fake's base64 strictness is unstated.
- **Maintainer questions:** none.

## Findings

### N1 EDITORIAL. The D-18 (e)/(f) argument-shape record names a hook that cannot be installed

- **What the plan says:** D-18 (e)/(f) record "that the `folder_write` argument was an object with the single key `bodyBase64` (a CDP `Runtime.evaluate` hook on `__TAURI_INTERNALS__.invoke` ...)".
- **Why that hook cannot work:**
  - tauri 2.12.7 `scripts/core.js:81-113` defines `invoke` with `Object.defineProperty(window.__TAURI_INTERNALS__, 'invoke', { value: ... })`. A value-only descriptor makes the property non-writable and non-configurable.
  - **Executed (Node/V8, same language semantics as the WebView):** after such a define, an assignment does not take (`assigned-took false`, descriptor `{"writable":false,"enumerable":false,"configurable":false}`), and a redefine throws `TypeError`.
  - The repository's own capture script already treats this wrap as possibly failing (`Agents/stages/devbatch-1212/evidence-r2/B1/scripts/cdp-fcap.mjs:6,86-88`, `wrapped.invoke`).
- **Why this is not blocking:**
  - The binding pass criteria of (e)/(f) are sha256 equality and no renderer loss, and they do not depend on the hook.
  - The page shape is pinned by the RR T-S3-P14, which runs the real `@tauri-apps/api` over `installTauriWire({ os: 'android' })`.
- **Fix:** name a feasible observation, or state that T-S3-P14 is the shape evidence and the device rows record only times, heap and sha256. Feasible observations:
  - a `measure`-feature Rust record of which `InvokeBody` variant `prepare_write` decoded (`base64`/`raw`/`array`), read by an existing measure command; or
  - a session-scoped wrap of the writable `JSON.stringify` that logs the payload key names when the message's `cmd` is `folder_write`.

  Either way, follow the `wrapped.invoke` pattern: when the wrap did not install, record "not observed", never a pass.

### N2 EDITORIAL. M125's URL-safe arm is not killed by T-S3-R13 (iv) as written

- **What the plan claims:** M125 ("accepts ... a non-standard (unpadded/URL-safe) string") is killed by (iv).
- **What (iv) actually covers:**
  - (iv) uses `"YWJ"` and `"!!"`. That kills an unpadded decoder.
  - A URL-safe padded decoder (`URL_SAFE`) also refuses both strings.
  - The fixtures in (i) and (ii) (`"abc"` -> `YWJj`, plus 0-3 byte bodies of unnamed content) need not contain `+` or `/`.
  - So a URL-safe mutant passes every listed leg.
- **Concrete consequence if such a decoder were written:** every Android write or Undo restore whose base64 contains `+` or `/` (most binary bodies) answers `invalid`. That is a definite code in the pre phase, so nothing is touched and only the new entry is removed (no data loss). D-18 (e) would catch it on the device.
- **Likelihood:** low, because the plan reuses `decode_chunk` unedited.
- **Fix:** add two legs:
  - `"-_-_"` -> `invalid`;
  - a body whose standard encoding contains `+` and `/`, for example bytes `[0xfb, 0xef, 0xff]` -> `"++//"`, decoded exactly.

### N3 EDITORIAL. S3P33 count

- **What the plan claims:** S3P33 says 8 `Link::new` sites.
- **What grep finds:** `Link::new\(` over `src-tauri/src` gives 9:
  - `plugin.rs:474,608`;
  - `selftest.rs:126`;
  - `fake_provider.rs:491`;
  - `tests_plugin.rs:802,827,836,853,894`.
- **Effect:** none, because the signature is unchanged. Correct the number.
- **Confirmed in the same premise:** the 6 direct `bounded(` test calls in `tests_plugin.rs:375-425`. The `bounded(` matches in `tests_authority.rs` are a different local helper.

### N4 EDITORIAL. The fake's base64 strictness is unstated

- **What the plan says:** `FolderWriteFake.decide` "decode[s] standard base64, `invalid` on a malformed string".
- **The gap:** Node's `Buffer.from(s, 'base64')` is lenient. It accepts missing padding, URL-safe characters and whitespace.
- **Executed contrast:** Rust's `decode_chunk` engine refuses all three, and also non-canonical trailing bits: `"YR=="` -> `InvalidLastSymbol`.
- **Fix:** state that the fake validates the canonical form before decoding, for example by re-encoding and comparing. Otherwise T-S3-P15's malformed leg could pass for a string the native side would refuse, or the reverse.

## Closure of r2 findings (checked against source, not the plan's claim)

| Item | Status | Evidence |
|---|---|---|
| G2-F1 | CLOSED | **Page:** `folderBackend.ts:358-365` today passes `bytes` as the argument. r4 swaps in `{ bodyBase64: bytesToBase64(bytes) }` under `isAndroidTransport()` (`tauriByteTransport.ts:125-127`, evaluated per call `:104-122`). `bytesToBase64` is standard with `=` padding and encodes only a view's range (`:172-212`); the header `size` is `byteLength`, so they agree.<br><br>**IPC (tauri 2.12.7):** `scripts/ipc-protocol.js` has `canUseCustomProtocol = osName !== 'android'`, so Android always takes the `postMessage` branch. `processIpcMessage` is applied to the whole message object, which is not an ArrayBuffer, so it goes through `JSON.stringify`. The replacer converts only `Map`/`Uint8Array`/`ArrayBuffer`/IPC-key objects; strings stay strings (`process-ipc-message-fn.js`).<br><br>**Rust receive:** `src/ipc/protocol.rs:185` `handle_ipc_message` deserializes `Message { payload: serde_json::Value, options: Option<RequestOptions{ headers: HashMap<String,String> -> HeaderMap }> }` (`:201-245`). `body: message.payload.into()` (`:306`) is `InvokeBody::Json` (`ipc/mod.rs:72-76`). Headers are `options.headers.0` (`:307`). There is no isolation pattern (no `pattern`/`isolation` in `src-tauri/*.json`). `fs_guard::Guarded` wraps only the fs plugin (`lib.rs:923`), not app commands. `folder_write` is registered without a cfg gate (`lib.rs:1143`). The page's headers are a plain object (`folderBackend.ts:363`), which survives `JSON.stringify`.<br><br>**Decode:** `decode_chunk` is `pub(crate)` (`chunked_io.rs:49-60`) in an ungated module (`lib.rs:13`). Its length cap is `11184812`, which equals the encoded length of exactly 8 MiB (executed). `prepare_write` order: gate, header, body decode, `size == len`, addr, tmp token, `fingerprint(.., &bytes)` (`commands.rs:678-696`). r4 replaces only the decode step, so the fingerprint and token are over the decoded bytes. Replay through `WriteRecord::settle` (`write_record.rs:112-146`) compares fingerprints only, so a base64 call and a raw call of the same bytes are one call.<br><br>**Existing test:** the `folder_rw3` legs (`write_tests.rs:1095-1120`: `Json("abc")`, `[1,300]`, raw, array) stay as they are under the new decode, because a non-object body falls through to `decode_body`. The desktop raw body is unchanged.<br><br>**Size envelope:** 5 MiB = 5,242,880 bytes is within the copy cap (`folderGate.ts:271` `<= copyMax`; `folderUndoPlan.ts:13`), `WRITE_MAX` (`write.rs:402`, `>`), and the decode cap.<br><br>**Undo path:** an Undo of a move or delete writes the copy with `backend.write` (`folderUndoPlan.ts:471-481`; `folderUndo.ts:1155-1159`), so D-18 (e)/(f) do exercise the new transport. |
| G2-F2 | CLOSED | `bounded` (`plugin.rs:82-104`) runs the call in `spawn_blocking`. The plan's `bounded_with(.., Some(hold))` moves the hold into that closure, after `transport.call`, `decode` and `send`. `Link` (`:107-124`) is `#[derive(Clone)]`, so an `Arc` field keeps it Clone. All six mutating verbs go through `self.link.call` today (`tree_write.rs:152,158,162,170,312`, plus the new `createDir`), so M126 has a target. T-S3-R10's per-verb legs (read verbs at 0) and its "count == 1 after the reply" assertion kill M121 in both described forms. T-S3-R12 (body observes exactly 1 on its own instance) kills M127. Every count assertion is on a per-test instance. S1b tests keep `Link::new` -> the production instance, with no exact assertion on it, so the r2 race is gone. |
| E1 | CLOSED | S3P21 is INFERRED, UNOBSERVED; D-19 (d) is stated as a guard-(a) demonstration; Risks are reworded. |
| E2 | CLOSED | Acceptance 15 and the D-19 (d) pass text say "pending and unlisted until the next write in that root or the next launch". |
| E3 | CLOSED | S3-I9 says "no cap removes one". |
| E4 | CLOSED | The hold is built in `call_mut` before `bounded_with`, which takes a `Held` and never the counter. |
| r2 non-blocking items | Disposition accepted | `writesOutstanding` is required (taken). Resolve-only-where-pending and retry-at-panel-open are not taken, which is fine: both were advisory, correctness is unaffected, and they are listed in Open items 5. |

**Rebuttals:** none were raised against r2 (every finding was addressed by a change), so ACCEPTED/NOT ACCEPTED does not apply.

## What r4 could newly break (checked)

| Question | Result | Evidence |
|---|---|---|
| Can the new decode produce a definite code after bytes may have changed? | No | The decode is inside `prepare_write`, before `settle_write_with` and before any tree call. Its refusals are `invalid` (row P0). |
| Can a definite decode refusal during an Undo restore delete the only good copy? | No | `runAction` appends a new entry for the restore (its copy is of the current state) and, on a definite code, calls `removeLink(id)` on that new id only (`folderUndo.ts:1137-1170`). The restored entry and its blob stay. |
| Can the same bytes in two encodings split replay or the fingerprint? | No | The fingerprint is over the decoded bytes. Base64 0.21.7 `STANDARD` accepts exactly one encoding per byte string (executed: `YR==` -> `InvalidLastSymbol`). |
| Desktop behavior | Unchanged | `isAndroidTransport()` is false, so the `Uint8Array` goes over the custom protocol raw. The extra object form is accepted but never sent (additive). WB1 (`folderBackend.test.ts:298-309`) stays as a CG. |
| Hold placement in the command path | Sound | `WriteRecord::settle` runs the body inside the `spawn_blocking` closure. A `Held` moved into that closure drops when the body returns or unwinds (`UnwindGuard`, `write_record.rs:59-74,141-145`), before the `JoinHandle` resolves. So "0 after the await" in R10/R12 is deterministic. |
| Is T-S3-P14 a valid RR on base? | Yes, by trace | On 7b9454ab6 the argument is the `Uint8Array` on every platform (`folderBackend.ts:364`). `installTauriWire({ os: 'android' })` exists (`tauriWireFake.ts`, `WireOs`), and `transportKind` is read per call. So the failure is an assertion, not a setup failure. |
| Fixture claims for the existing Android rig suite | Confirmed | `FolderWriteFake.decide` refuses a non-`Uint8Array` body (`folderWriteFake.ts:337-339`). The only Android-wire rig suite in `mcp/` is `folderUndoHooks.test.ts:87`, a boot trim with no write, so the fake change is required only for the new P15 rows and for any later Android write rows. |

## Non-blocking improvements

- **origin/main has moved since the plan base.**
  - `git diff --stat 7b9454ab6 origin/main` now touches plan-edited files: `advertisedFor.ts` (+37/-?, grant tools), `folderGate.ts` (a `grant-ended` check), `folderApproval.ts`, `toolAuthorize.ts`, and all 8 locale files.
  - The `saf:` read-only branch in `advertisedFor.ts` is still present at origin/main, and grants stay out of scope on Android (MC-12800), so I see no semantic conflict.
  - Benefit of acting: the plan's line citations, and the S3b 1/5/8 edits, would be checked against the current text.
  - Cost: rebase the worktree before implementing and re-read those four files.
- **Cite the existing on-device transport measurement.** `Agents/Findings-2026-12-01-android-byte-transport.md:47-50` has the figures. They are a dated report (MEASURED by its author, one phone, WebView 155/156; not re-run here):
  - base64 `write_chunk`: 147 ms per MiB, 356 ms per 4 MiB;
  - number-array `write_file`: 666 ms per MiB, 1834 ms per 4 MiB.

  Benefit: it gives the D-18 (e)/(f) soft time bar an expected magnitude, about 0.5-1 s of bridge time for 5 MiB. Cost: one line in Risks.
- **T-S3-R13 (v) "without decoding" cannot be observed from outside.** Either drop the phrase, or use an over-cap string made of valid base64 characters, so that only the length check can be what refuses it.

## Simpler path (advisory, MC-777)

- **G2-F1:** r4 already took the simpler mechanism, the existing base64 encoder and decoder.
  - The repository also has a faster Android binary bridge (`stageWriter`/`__risuTaniumHost`, imported by `tauriByteTransport.ts:7-29`).
  - Routing `folder_write` through it would add a staging protocol to the SAF path for a body of at most 5 MiB. Not simpler.
- **G2-F2:** an injected instance is the minimal fix.
- **The rest of the complexity is structural:** SAF has no atomic replace, and a Kotlin call can outlive Rust's wait.
- Otherwise none found.

## Maintainer questions

None.

## Evidence and method

- **Reads (source at 7b9454ab6, Read/Grep):**
  - Plan and records: `S3_PLAN.md` r4 in full; `S3_GATE1_r2.md` in full.
  - Rust: `commands.rs:660-876`; `durable_write.rs:465-489`; `chunked_io.rs:1-80`; `write_record.rs:50-148`; `plugin.rs:40-140`; grep of `link.call(`/`VERB_` in `plugin.rs`/`tree_write.rs`; grep of `Link::new(`/`bounded(` over `src-tauri/src`; `fs_guard.rs:100-219`; `lib.rs:13,18,38,923,1120-1159`; `write_tests.rs:1088-1127`; grep of `WRITE_MAX`.
  - TS: `folderBackend.ts:294-395` (plus grep); `tauriByteTransport.ts:1-212`; `folderWriteFake.ts:300-369`; `folderUndoRig.ts:120-179`; `folderUndoHooks.test.ts:75-134`; grep of `folderBackend.test.ts`; `tauriWireFake.ts:1-90`; `folderGate.ts:215-300`; `folderUndoPlan.ts:405-494`; `folderUndo.ts:1130-1171`.
  - Evidence files: `Agents/Findings-2026-12-01-android-byte-transport.md` (grep); `cdp-fcap.mjs:1-100`.
- **Resolved dependency source:** `Cargo.lock` pins tauri 2.12.7 and base64 0.21.7 (the `Cargo.toml` range is `base64 = "0.21.0"`; 0.22.1 and 0.23.1 are also in the lock). I read from `~/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/tauri-2.12.7/`:
  - `scripts/ipc-protocol.js` (full), `scripts/process-ipc-message-fn.js` (full), `scripts/core.js:75-114`, `scripts/init.js`;
  - `src/ipc/protocol.rs:185-330`, `src/ipc/mod.rs:66-82`, `src/manager/webview.rs:398-440`.
- **Executed:**
  1. **base64 probe.** A scratch crate `%TEMP%\risu-b715\saf3\b64probe` pins `base64 = "=0.21.7"`; I ran `cargo run --offline -q`.
     - Accepted: `""` -> `Ok([])`; `YQ==`, `YWI=`, `YWJj`, `YWJjZA==` -> exact bytes.
     - Refused: `YWJ`/`YQ` -> `InvalidPadding`; `!!` -> `InvalidByte`; `-_-_` -> `InvalidByte(0,45)`; `"YWJj\n"` -> `InvalidByte`; `"YW Jj"` -> `InvalidLength`; `YR==` -> `InvalidLastSymbol`.
     - The cap `8 MiB/3*4+4 = 11184812` equals `encode(8 MiB).len()`.
  2. **Node one-liner** (property semantics, N1): a value-only `defineProperty` gives a non-writable, non-configurable property; assignment does not take; redefine throws `TypeError`; `JSON.stringify` is replaceable.
  3. **Drift check:** `git -C C:\Projects\RisuAI diff --stat 7b9454ab6 origin/main`, read-only (72 files).
- **Not run:** vitest, `cargo test`, `pnpm check`, mutants. Gate 1 has no code. Every claim not listed under "Executed" is source reading.
- **Not checked:**
  - Kotlin `SafTreeOps.kt`/`SafTreePlugin.kt` (r2 checked them; no r4 change);
  - wry's Android `JavascriptInterface` string limits (the existing 8 MiB-chunk use is INHERITED via S3P31, and D-18 (e)/(f) observe it on the device);
  - the `stageWriter` binary bridge.

## Artifacts

- This file: `C:\Users\yor42\AppData\Local\Temp\risu-b715\saf3\S3_GATE1_r3.md`.
- Scratch crate `C:\Users\yor42\AppData\Local\Temp\risu-b715\saf3\b64probe\` (`Cargo.toml`, `src/main.rs`, plus its `target/` and `Cargo.lock` build output). It is outside every repository and safe to delete.
- No repository writes, no git or index operations.
