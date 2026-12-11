# #1634 stage handoff: S-E (noble AES-GCM in a worker)

Date 2026-12-11. Base origin/main 09c0e6e0f, rebased before the push. Branch `claude/1634-se`. The PR says "Refs #1634": the issue stays open for S-A and S-D (MC-10233).

## Completed in this stage
- On a page without `crypto.subtle` (a plain-HTTP LAN page), the noble AES-GCM seal and open used by sealed `.rtb` export and restore run in a stateless module Web Worker. Covered paths: EncryptingSink chunks, and DecryptingRangeSource chunk reads including the probe at open. The WebCrypto path does not change, and neither does the legacy `util.ts` cipher, which keeps `selectAead()`.
- Each job posts fresh exact-length copies of the key, nonce, data and aad, and transfers them. The worker zeroes its key and data copies on every exit it runs and keeps nothing between jobs. The page zeroes whatever copies it still holds. The caller's arrays are never posted, cloned whole or detached. Jobs under 64 KiB, and any key that is not 32 bytes, run on the page. That includes the 48-byte key unwrap.
- `open` returns `null` only from the page's own noble check. A worker `auth` reply is confirmed inline. If the confirm disproves it, the client latches.
- Any worker failure goes the same way: spawn, error, messageerror, an error or malformed reply, a timeout or a failed post. The client terminates the worker, latches for the page's lifetime, then redoes the job inline with identical bytes (MC-10251, silent).
- The worker ends after 15 s idle. EncryptingSink, DecryptingRangeSource and `PreparedSeal.abandon` gain no hooks, and abandon stays one synchronous run.
- Decisions: MC-10404 to MC-10406 in `Agents/mc/1634-se.md`.

## Architectural decisions
- `src/ts/drive/rtb/sealed/aeadWorker.ts`: imports only `./aead`, which is a leaf module importing `@noble/ciphers/aes.js` and must never import the client. Error texts are fixed and carry no secret.
- `src/ts/drive/rtb/sealed/aeadClient.ts` contains:
  - `createAeadWorkerClient(options)`, with `close()` and seams `minBytes`, `timeoutMs`, `idleMs` and `inline`;
  - `nobleWorkerAead(client?)`, named `'noble'`;
  - `selectSealedAead(env?)`;
  - one shared client per page;
  - a MEASURE note `aead worker=N main=M[ reason=R]`, written only in `VITE_RISU_MEASURE` builds.
- `sealWriter.ts` and `decryptingSource.ts` change only their default, which becomes `deps.aead ?? selectSealedAead()`.

## Changed files
- New source: `src/ts/drive/rtb/sealed/aeadWorker.ts`, `src/ts/drive/rtb/sealed/aeadClient.ts`.
- New tests:
  - `src/ts/drive/tests/fakeAeadWorker.ts`
  - `src/ts/drive/tests/rtb/sealed/aeadOffMain.test.ts` (R1, red on 09c0e6e0f)
  - `aeadWorker.test.ts`
  - `aeadClient.test.ts`
  - `sealedWorker.test.ts`
- Edited: `src/ts/drive/rtb/sealed/sealWriter.ts`, `src/ts/drive/rtb/sealed/decryptingSource.ts`.
- Records: `Agents/mc/1634-se.md` and this file.

## Test results
The PR body has the final counts: the targeted sealed and drive directories, the repo-wide source-scan set, svelte-check, the R1 reproducer and the mutants.

Ship check (PC Chrome 158, production build with MEASURE, served over `http://<LAN-IP>`, where `isSecureContext` is false and `crypto.subtle` is undefined):
- The bundled worker loads and runs. Seal, open and tamper rejection all work, and its output is byte-identical to node:crypto AES-256-GCM.
- With a `randomUUID` shim, a sealed export recorded `aead worker=4 main=1`.

## Unresolved
- The app does not boot on a plain-HTTP page today, because `crypto.randomUUID` is called at module load. That is #1798 (MC-10406). Until #1798 is fixed, S-E brings no gain there. The Note 9 plain-HTTP row (sealed export and restore, `aead worker=` note) moves to #1798.
- The owned SHA-256 off the main thread is #1795 (MC-10404).
- Known limitations:
  - A terminated worker releases its copies with its heap without zeroing them, as kdfClient does.
  - One transient failure keeps the rest of the page session inline.
  - The one worker serializes concurrent export and restore jobs.
  - Throughput is unchanged, because the sink still awaits each seal. Only the main thread is freed.
- Not wired: the legacy `util.ts` `encryptBuffer`/`decryptBuffer` (.risup/rcc). Switching them later is one line.

## Next stage
S-A (CRC-32 slicing-by-8) and S-D (.bin import gunzip worker) remain. The next session asks the maintainer which comes first. The newest worker/client/fake models are `aeadClient.ts`/`fakeAeadWorker.ts` (stateless, per-test client seam) and `rtbBlockClient.ts`/`fakeBlockWorker.ts` (per-call lifecycle).
