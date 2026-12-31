# #3160: Stop ends the local model request (PR #3162)

Single-stage ticket, Tier 1. Code commit 000e9358c49f3fd54e4a208aef7a797cabf8cba0, base e1d9747aa.

## Decisions
- After the headers the stream job follows the caller's own signal, not the timeout signal: `fetchNative` detaches the timeout signal from Stop when it returns the response.
- Stop and a reader's cancel both send the DELETE. The server keeps a job running when only its WebSocket closes, and `server.cjs` is unchanged.
- The DELETE reads a fresh token, because a long reply can outlive the one that created the job.
- A Stop mid-reply errors the body with an AbortError, as an aborted fetch does. Before the headers it still answers 499.
- The request log uses `attachFetchLogResponse`; `pipeFetchLog` is removed.

## Changed files
- `src/ts/globalApi.svelte.ts`
- `src/ts/globalApi.proxyJobTicket.svelte.test.ts`
- `src/ts/tests/fetchLogStream.test.ts`

## Results
- The Stop and cancel tests fail on the base and pass with the fix. Six mutants of the fix were killed.
- Real `fetchNative` and `server.cjs` with an imitation model server of 60 words, Stop after word 3: base wrote all 60, the fix ended after 3, request log on and off. A normal end sent no DELETE.
- Gate 2: [APPROVE], no findings that need a change.

## Known limitations
- Stop was not clicked in the full app window.
- A Stop during the request that creates the job can leave that job running (unchanged).
- A trigger or Lua script that reads this route's stream gets a read error after a Stop, as on the direct route.

## Next
Nothing is left to build. Lane A merges and removes the worktree. No MC entry was needed (17700 to 17709 are unused).
