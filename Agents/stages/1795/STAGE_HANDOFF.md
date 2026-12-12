# #1795 stage handoff: owned SHA-256 (sha256Hex) in a worker on pages without WebCrypto

Date 2026-12-12. Base origin/main 75e1f90ff. Branch `claude/1795`, one PR, "Closes #1795". This is the only stage.

## Completed
- On a page without `crypto.subtle`, `sha256Hex` (src/ts/assetHash.ts) sends buffers from 64 KiB to 64 MiB to a stateless module worker (MC-11211, MC-11212). Smaller or larger buffers, a page without `Worker`, a latched client and every failed job use today's owned-core loop on the page, which yields between 4 MiB pieces. WebCrypto pages are unchanged, and the WebCrypto check still runs first.
- The client copies the job synchronously before it awaits anything and transfers only that copy, so the caller's bytes are never detached or changed. Any worker failure (spawn, error, messageerror, malformed or error reply, failed post, timeout) latches the client for the page's lifetime. The client ends the worker and silently redoes every pending job on the page from the caller's bytes (MC-10251). The worker ends after 15 s idle.
- The owned core moved verbatim to the leaf `src/ts/sha256Core.ts`. `assetHash.ts` re-exports `Sha256` and `HASH_PIECE_BYTES`, so no importer changes. The Studio hash worker now imports the core directly.
- Out of scope: the 4 MiB asset piece path (`saveAssetFromPieces`) and the store2 `unitDigest`, which is #1928 (measure first).

## Changed files
- New: `src/ts/sha256Core.ts`, `src/ts/sha256Worker.ts`, `src/ts/sha256Client.ts`, `src/ts/sha256WorkerFake.ts`, `src/ts/sha256Worker.test.ts`, `src/ts/sha256Client.test.ts`, `src/ts/sha256OffMain.test.ts`.
- Edited: `src/ts/assetHash.ts`, `src/ts/studio/assets/assetHash.worker.ts` (one import line).
- Records: `Agents/mc/1795.md` (MC-11211, MC-11212), this file.

## Gates and tests
- Gate 1: opus-reviewer. Round 1 [REJECT] for three test-design gaps, resolved by the rev2 plan; round 2 [EDITORIAL].
- Gate 2: opus-reviewer, [EDITORIAL]. Of its five items, the session pinned the window constants with a test (E1) and fixed the header wording (E4). E2, E3 and E5 are known limitations listed in the PR.
- Targeted tests: the three new files, `assetHash.test.ts` and `storage/tests/sha256Vectors.test.ts` pass. The reproducer R1 is red on base. Mutants m1 to m22 are killed. svelte-check reports 0 errors (implementer's run). The PR body has the counts.
- D2 bundle check (production build of this tree): passed. There is one `sha256Worker` asset of 3 KB with no imports, holding only the core, and the Studio worker does not reference it.

## Owed rows
- D1: PC Chrome LAN ship check, as S-E ran it. This needs a production build with MEASURE, served over `http://<LAN-IP>` with a `randomUUID` shim until #1798. Check that the worker loads, that an asset of 64 KiB or more saved on the Node store gets a key equal to node:crypto's SHA-256, and that the `sha256 worker=N main=M` note appears.
- D3: Note 9 plain-HTTP row (import with assets; the page stays responsive; keys match). It moves to #1798, as S-E's row did.

## Next stage
None. #1928 (unitDigest measurement) is a separate ticket.
