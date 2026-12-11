# #1724 stage handoff: V0 compat export gzip moves to a worker

Branch `claude/1724`. Tier 1. No maintainer decision was needed: the worker-unavailable and mid-write error behaviour follows MC-10250 and MC-10251 (the main thread re-gzips the kept raw blocks; silent to the user), so there is no `Agents/mc/1724.md` entry.

## Change
- `src/ts/storage/risuSaveV0.ts`: `writeRisuSaveV0` is now `planRisuSaveV0` (the only step that reads the tree: block order, JSON, names) + `gzipV0Block` (`gzipSync(raw, { mtime: 0 })`, the one gzip call every route uses) + `assembleRisuSaveV0` (framing). `writeRisuSaveV0` composes them on the calling thread.
- `src/ts/drive/exportV0GzipWorker.ts` / `exportV0GzipClient.ts`: one job per entry; raw block copies travel to the worker, the page keeps the originals and re-gzips on any failure (no Worker, constructor/post throw, error/malformed reply, timeout, hidden page). Same options and timeout formula as the streamed route.
- `backuplocal.ts`: the V0 branch starts the job and awaits it after the late collection, like the streamed branch; the cancel token aborts either job.

## Evidence
- Output bytes: sha256 `0639346820...a6687` of a fixture, taken from the origin/main writer before the change, equals the new writer's, the worker route's and every fallback route's output (`src/ts/drive/tests/exportV0GzipClient.test.ts`).
- Mutants: gzip `level: 1` fails 9 of 13 tests; moving the modules block ahead of preset fails 12 of 13.
- Existing export suites (exportModules, exportStreamedEntry, exportForeignStubs, exportGzipClient, binEncoderRefusesStub, groupMembersBinRoundTrip): 157 pass. svelte-check: 0 errors.

## Leftovers / device
None. Device row owed: none (Note 9 timing of the V0 export is optional, not needed for acceptance).
