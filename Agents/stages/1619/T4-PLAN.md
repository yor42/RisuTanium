# #1628 (T4 of #1619): Argon2id worker through the Kdf seam, plan v1

Tier 2, security enforcement (contract `security-boundary`). Authority: `Agents/stages/1619/PLAN.md` (rank 3, T4 row, I-2, I-5, I-6, A6, A7, M5, M6), MC-9720, MC-7895 (perf bars soft), MC-3074/3076 (key handling), maintainer ruling MC-9820 (below). Designer: the ticket session.

## Problem and scope

`deriveKek` (`src/ts/drive/rtb/sealed/kdf.ts`) runs hash-wasm Argon2id on the main thread. At the writer default (128 MiB, t=3, `policy.ts` P-1/P-2) it blocks the main thread 799-1016 ms on the Note 9 during a password `.rtb` export or restore; in a module worker the main-thread gaps stay 10-28 ms with the same wall time (`Agents/Findings-2026-11-28-async-measurements.md` row 4). The same finding: at 1 GiB t=1 the worker was slower (3903 vs 2708 ms) and still left a 2.77 s main gap, at 512 MiB t=1 the worker kept the gap at 43 ms.

Scope: a module worker and its page client behind the existing `Kdf` type, made the default at the two call sites (`sealWriter.ts`, `decryptingSource.ts`). No change to `Kdf`, `KdfParams`, `policy.ts`, the header format, the slot table, `.rtb`/`.bin` reading or writing, or any export/restore caller outside `src/ts/drive/rtb/sealed/`.

## Product decisions

- MC-9820 (maintainer, 2026-12-09, asked with AskUserQuestion): a Cancel tapped during the derivation lets the derivation finish (about 1 s at the default); the worker is then ended and the export stops as it does today. No cancel signal is threaded through the export code.
- No other product or error behaviour changes: a derivation that fails on both paths surfaces exactly as today (`unlock-failed` on restore, `failed` on export).

## Design

New `src/ts/drive/rtb/sealed/kdfWorker.ts` (worker side):
- Exports `handleKdfMessage(data: unknown): Promise<KdfReply>`. A request is `{ id: integer, password: Uint8Array, salt: Uint8Array, m, t, p: safe integers }`; anything else replies `{ id, error }`. It calls `deriveKek` from `./kdf` with `{ m, t, p }` exactly as received, zeroes its password copy in a `finally`, and replies `{ id, kek }` or `{ id, error: message }`. The error text is hash-wasm's message or a fixed string, never password, salt or key bytes.
- Wiring guarded as in `stubPackWorker.ts` (only when `document` is undefined and `self.postMessage` exists): `onmessage` posts the reply, transferring `kek.buffer` so no key copy stays in the worker heap. No console call anywhere in the worker.

New `src/ts/drive/rtb/sealed/kdfClient.ts` (page side):
- `createWorkerKdf(options?: { spawn?: () => Worker | null, fallback?: Kdf }): Kdf` and the module singleton `workerKdf = createWorkerKdf()`. Default `spawn`: `null` when `typeof Worker === 'undefined'`, else `new Worker(new URL('./kdfWorker.ts', import.meta.url), { type: 'module' })`. Default `fallback`: `deriveKek` imported from `./kdf` (looked up at call time, so a test that mocks the module still counts calls).
- Serialization: each call of one `createWorkerKdf` instance chains on the previous call's settlement (success or failure), so at most one derivation (worker or fallback) runs at a time per instance; production uses the single `workerKdf`.
- Routing: `params.m > WORKER_M_MAX_KIB` (524,288 KiB = 512 MiB, constant in `kdfClient.ts`, not in `policy.ts`) runs the fallback on the main thread directly (measured basis above). Otherwise one fresh worker per derivation.
- Worker path: spawn (a throw is a worker failure). Post `{ id, password: copy, salt: copy, m, t, p }` where the copies are `slice()`s, so the structured clone carries exactly the bytes and never a larger backing buffer; the page's password copy is zeroed right after `postMessage` returns. The reply is accepted only if it carries the posted id and `kek instanceof Uint8Array && kek.length === 32`. Every outcome (accepted reply, error reply, malformed or foreign reply, `onerror`, `onmessageerror`, `postMessage` throwing) first terminates the worker (try/catch) and detaches the handlers; then an accepted reply resolves with the kek, and every other outcome runs the fallback with the caller's original password and salt (which the client never mutates) and returns its result or rejection. A malformed reply's array, if any, is zeroed.
- No timeout: a timed-out worker that is still deriving plus a fallback would hold two allocations of `m` at once. Instead the worker reply path is built so that every outcome either replies or raises an uncaught error (Gate 1 B1).
- Not sticky: each derivation tries a worker again; a derivation is rare and a failed spawn is cheap.
- Call sites: `sealWriter.ts` and `decryptingSource.ts` change `deps.kdf ?? deriveKek` to `deps.kdf ?? workerKdf`; the `beforeDerive` doc comment is updated (the derivation no longer always holds the thread; the hook still paints the wait text first). Injected `deps.kdf` keeps working unchanged.

## Memory ceiling (OOM risk not raised over today)

- Per page, at most one derivation runs at a time through `workerKdf`: Argon2id blocks of `m` KiB (writer default 128 MiB; worker path at most 512 MiB; reader cap 1 GiB on the main-thread path) plus one hash-wasm instance and, on the worker path, one worker isolate (INFERENCE: a few MiB; the device row measures it).
- Today: one hash-wasm instance per call on the main thread, released by GC at an unspecified time (hash-wasm 4.12.0 `argon2Internal` builds a fresh `WASMInterface` per call). With the worker, `terminate()` after every derivation requests teardown of the isolate and its memory without depending on main-thread GC; the release itself is asynchronous (INFERENCE: short), so residency after a derivation is no higher than today. The device row's PSS at peak and 5 s after checks this.
- Fallback after a worker failure starts only after `terminate()`. A worker whose allocation failed holds no block memory, so the fallback is today's single allocation. Residual risk R-1: a worker that fails after allocating (an `onerror` mid-derivation) is torn down asynchronously; for a short window the fallback's allocation may overlap the dying worker's. hash-wasm errors are caught in the worker and replied, so this path needs an uncaught worker fault; stated, not mitigated.
- Two concurrent derivations (two exports, or an export and a restore): serialized, so the computing peak is one `m`. INFERENCE: because teardown is asynchronous, a derivation that starts right after another may briefly overlap the previous worker's memory; today a finished main-thread call's WASM memory likewise lingers until GC, so the risk is not raised over today. In practice consecutive derivations are separated by human input or busy guards.

## Key handling

- Password and salt cross to the worker as a structured clone of exact-length copies; the page zeroes its posted password copy at once; the worker zeroes its received copy after deriving; the kek comes back transferred (detached in the worker); the worker is terminated after every derivation, so its heap (including hash-wasm's linear memory with the Argon2 blocks) is discarded. The caller still zeroes its own password and kek as today (`unwrapMaster`, `prepareSeal`).
- The serialized message exists briefly in browser-internal message buffers that no page code can zero; this is inherent to any worker design and "no key material is kept" covers page and worker heaps, not engine internals.
- No logging of any kind in the worker or the client; the client's `onerror` cancels the event so a worker fault does not reach the window error guard (Gate 1 B5).
- Cancel (MC-9820 and its restore extension): a Cancel during the derivation, on export or restore, lets it finish; the flow then stops at its existing check. Comments in `rtbExport.ts`/`rtbSettingsExport.ts` saying the derivation holds the thread stay true on the fallback path and are left unchanged.
- MC-3074/3076 (Keystore-undecryptable connection keys written empty) is not touched: that path is the `.bin`/`.rtb` content, not the KDF.

## Invariants

- I-2: KDF output bit-identical for every accepted `{m,t,p}` on both paths; `policy.ts` caps unchanged (file not edited).
- I-5: worker path keeps a main-thread fallback with the same output.
- I-6: no `.rtb`/`.bin` read or write change; no format change; golden `v1-sealed-small.rtb` opens to the same plaintext.
- K-1 (new): at most one derivation in flight per `createWorkerKdf` instance; a failing call does not block later ones.
- K-2 (new): every worker is terminated before its derivation's promise settles and before any fallback starts.
- K-3 (new): no key material is kept: page copy zeroed after post, worker copy zeroed after use, kek transferred, worker terminated; no console output.

## Acceptance scenarios and required tests

New test file `src/ts/drive/tests/rtb/sealed/kdfClient.test.ts` (`// @vitest-environment node`), with a fake `Worker` that structured-clones each posted message and runs the real `handleKdfMessage` on a later task (so the protocol, the copy semantics and the real derivation are exercised; the browser `Worker` plumbing itself is the device row).

| ID | Scenario | Kind | Mutants killed |
|---|---|---|---|
| A6a | `handleKdfMessage` over the grid `[8,1,1] [16,2,2] [256,2,1] [1024,3,1] [1000,1,1] [4096,1,4] [64,5,8]` returns the same 32 bytes as `deriveKek` and `referenceKek` (`sealedReference.ts`) | compatibility guard | M5 (t passed as p, m dropped) |
| A6b | `createWorkerKdf` with the fake worker opens `rtbGoldens/v1-sealed-small.rtb` through `openSealedRtb` to the plaintext `referenceOpen` gives; `prepareSeal` with `vectorRandom()` and the worker kdf gives the header the vector seal gives with `deriveKek` | compatibility guard (real export golden) | M5 |
| A7a | no `Worker` (spawn returns null), spawn throws, `onerror`, `onmessageerror`, error reply, `postMessage` throws, reply with a wrong id, a non-Uint8Array kek, a kek of 31 bytes: each returns the `deriveKek` key, terminate happens before the fallback starts (order log), and the fallback receives the caller's unmodified password | compatibility guard | M6 (fallback returns an empty key), M-a (fallback before terminate), M-f (wrong-length kek accepted) |
| A7b | a fallback that rejects makes the call reject with that error (no swallowing, no second retry) | compatibility guard | M-g (failure resolved as an empty key) |
| K1 | two concurrent calls: the second worker is spawned only after the first is terminated; a first call that fails still lets the second run | guard of the new rule | M-b (no serialization) |
| K2 | after a successful derivation the worker is terminated before the promise resolves; a late second message from a terminated worker changes nothing | guard | M-c (no terminate on success) |
| K3 | the posted password copy is all zero after `postMessage` returns while the worker saw the real bytes; `handleKdfMessage` leaves its request's password all zero; the caller's password is unchanged by the client; no `console.*` call during any test | guard | M-d (page copy not zeroed), M-e (worker copy not zeroed) |
| K4 | `m` above 512 MiB (`WORKER_M_MAX_KIB + 1`, checked with a stubbed fallback so no large allocation runs) never spawns a worker | guard | M-h (threshold dropped) |
| K5 | `sealWriter`/`decryptingSource` default to `workerKdf`: in node (no `Worker`) the existing suites still pass, and a source-free check that `prepareSeal` without `deps.kdf` calls the module's `deriveKek` (spy via `vi.mock` as `rtbSealedRestore.test.ts` does) | compatibility guard | M-i (default left as an unreachable worker that never falls back) |

Added at Gate 1/Gate 2: K6 (a stubbed `Worker` proves both call sites construct one module worker `kdfWorker.ts`), K7 (the module-level wiring guard wires a worker scope and not a page), A7c (a `Buffer` password is never altered by the worker path; copies are `new Uint8Array(...)`, not `slice()`, which is a view for `Buffer`).

Existing suites that must stay green: `src/ts/drive/tests/rtb/sealed/*.test.ts`, `rtbGoldens.test.ts`, `rtbSealedExport.test.ts`, `rtbSealedRestore.test.ts`, `rtbSettingsRoundTrip.test.ts`, `rtbExport.test.ts`, `vectorsEquality.test.ts`, plus the repo-wide source scans named in the session brief and `pnpm check`.

There is no pre-fix regression reproducer: the change adds a path and must not change output; every test above is a compatibility guard or a guard of a new rule, proven by the mutants.

## Device row (owed if no phone is free)

Note 9 (phone 1 or 2, never Fold 7 or Tab S9), MEASURE release APK of this branch, synthetic data: a password `.rtb` export and its restore at the 128 MiB t=3 default, n=3 each, with the phone gap probe of async Row 1 item 4: main-thread longest gap during the derivation (soft target: comparable to the measured 10-28 ms worker gaps, MC-7895), wall time, renderer PSS before, at peak and 5 s after the derivation (ceiling check: peak rise about 128 MiB plus one isolate, back down after terminate), and the restored data equal to the exported data.

## Risks

- R-1: asynchronous worker teardown overlapping a fallback allocation (above).
- R-2: a WebView that blocks WebAssembly in module workers: every derivation pays a failed worker spawn and then runs on the main thread as today (A7). The Note 9 probe showed WebAssembly in a module worker works (finding row 5).
- R-3: Vite worker bundling: the worker imports `./kdf` and hash-wasm only; `pnpm build` in CI covers bundling, the device row covers runtime.

## Expected files

`src/ts/drive/rtb/sealed/kdfWorker.ts` (new), `src/ts/drive/rtb/sealed/kdfClient.ts` (new), `src/ts/drive/rtb/sealed/sealWriter.ts`, `src/ts/drive/rtb/sealed/decryptingSource.ts` (default and doc comment only), `src/ts/drive/rtb/sealed/kdf.ts` (doc comment only, if needed), `src/ts/drive/tests/rtb/sealed/kdfClient.test.ts` (new), `Agents/mc/1619-t4.md`, this plan.

## Upstream compatibility

None affected: no stored data, format or upstream-visible behaviour changes. Upstream has no sealed `.rtb`.
