[APPROVE]

# portC Gate 2 remediation re-review (opus-reviewer, fresh): F1 and F2 of Agents/stages/2473/gate2/opus-reviewer.md

## Summary

Both fixes close their findings, and the closure conditions the prior review set are met.

- F1: Cancel, Back, Escape or withdrawal on the address prompt now resolves to `ALERT_INPUT_CANCEL`. Setup then throws before `setItem` and before any instance field is assigned. A cleared field still means Google.
- F2: an address ending in a bare `?` or `#` is refused.

The new tests are regression reproducers. Each one fails against the pre-remediation code and against a revert of its own fix (executed, E2).

I tried to realise the brief's failure scenario: the key sent to an http or user-typed host after a cancel or a partial entry. No reachable path does this (traced, E4). No SUBSTANTIVE findings. Two non-blocking notes follow: one mutant survives harmlessly, and there is an optional hardening of the load path.

Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\portC`, HEAD `1e6eedce8e9904fddd1a7f1796741e880e11c531`, clean (`git status --short` empty before and after). Delta reviewed: `src/ts/process/mcp/googlesearchclient.ts` and `src/ts/process/mcp/googlesearchclient.test.ts` only, against the pre-remediation copy the prior reviewer kept. MC-14340 and MC-14341 are read from `Agents/mc/portC.md`. Following MC-14341, redirects are not re-raised.

## Findings

None SUBSTANTIVE. None EDITORIAL.

### Prior findings
- F1 (SUBSTANTIVE, defect): closed.
  - `initializeCredentials` passes `{ cancel: ALERT_INPUT_CANCEL }` on the address prompt and throws `'Custom Search API address was cancelled'` when the answer equals it. That check comes before `resolveGoogleSearchBaseUrl`, `setItem` and the three field assignments.
  - The closure test resolves the third prompt to the offered `options.cancel` (read from the call, not hard-coded) and asserts that the store is empty and `fetchNative` was not called. It fails on the pre-remediation code (E2 V1, V5).
- F2 (EDITORIAL): closed. `resolveGoogleSearchBaseUrl` also refuses when `parsed.href` contains `?` or `#`. The `v1?` and `v1#` cases fail when only this check is reverted (E2 V2).

### Rebuttals from the previous round
None were made. The prior review's Q1 (redirects) was answered by MC-14341, "Never / not wanted", and is not re-raised.

## Failure-scenario check (API key sent to an http or user-typed host after a cancel or partial entry)

Traced from source, with the executed checks named where they apply:

1. **Cancel at prompt 1 or 2.** Both use `{ cancel: '' }`, so the answer is empty. The function throws "... is required" before anything is stored or assigned. Unchanged and safe.
2. **Cancel at prompt 3.**
   - The answer is the cancel token, and the function throws before anything is stored (E2 V0; test "cancelling the address prompt ...").
   - Every way to cancel writes the caller's `cancelAnswer` for an `input` prompt:
     - the Cancel button (`AlertComp.svelte`, input branch, `offeredCancel(a)`);
     - Back (`alertBack.ts` `closeDialogForBack`, `input: CANCEL_IF_OFFERED`);
     - Escape (`hotkey.ts`, `offeredCancel(shown)` then `answerShownPrompt`);
     - withdrawal or abort (`alertPrompts.ts` `withdrawPrompt`, the `stillWanted` branch of `advance` and the pre-aborted signal in `askPrompt`, each resolving `cancelAnswer ?? ''`).
   - `alertClear` refuses to close while a prompt is showing, so no generic close can answer this prompt with `''`.
3. **A throw after the first two prompts** (http, invalid, login, query or fragment). `resolveGoogleSearchBaseUrl` throws before `setItem` and before any assignment. Covered by the test "first setup refuses an http address ...".
4. **A credential saved before a throw.** `setItem` is the last statement that can throw. Only plain field assignments follow it, so no state exists in which the credential is saved but setup failed.
5. **A second handshake after a failure.** `checkHandshake` leaves `initialized` false on a throw. For `internal:` URLs, `mcp.ts` `createMCPClient` has no try/catch around `client.checkHandshake()`, so the rejection propagates. `ensureMCP` never calls `registerMCP`, and its `finally` drops the creation. The next ensure builds a fresh instance and re-reads the store: an empty store means the prompts run again, and a refused stored address means another throw. No stale instance is reused.
6. **Instance state left half-set.**
   - In the load path, a stored address that is refused leaves `API_KEY` and `SEARCH_ENGINE_ID` set and `BASE_URL` at the Google default. The instance is discarded (item 5), so no tool call reaches it.
   - Even on a retained instance, `buildSearchUrl` re-validates `BASE_URL`, and the only value it could hold there is the https Google default. The worst case is therefore the stored key going to Google over https, never to http or a typed host. This is unchanged by the delta, and the prior review already reported it.
   - `destroy()` resets every field, including `BASE_URL`.

## Non-blocking improvements

- **Surviving mutant (V3): the guard `address === ALERT_INPUT_CANCEL` can be deleted with all 21 tests still passing.**
  - Cause: WHATWG `URL` strips leading C0 controls, so `'\u0000cancel'` parses as `cancel`, has no scheme and throws `ERR_INVALID_URL` (E3).
  - Effect: the cancel still ends setup with nothing saved. Only the error text changes, from "was cancelled" to "is not a valid address". The behaviour stays safe without the guard, so this is not a finding.
  - To pin the guard, the cancel test could assert the thrown message, for example `rejects.toThrow('cancelled')`. Benefit: low. Cost: one line.
- **Optional load-path hardening.** In `initializeCredentials`, resolve `storedCredentials.baseUrl` before assigning `API_KEY` and `SEARCH_ENGINE_ID`. A refused stored address would then leave the instance fully blank, rather than relying on `createMCPClient` discarding it. Not reachable today (item 6). Benefit: defence in depth. Cost: reordering two lines.

## Maintainer questions

None.

## Evidence

- E1 (executed): in the worktree, `node node_modules/vitest/vitest.mjs run src/ts/process/mcp/googlesearchclient.test.ts src/ts/process/mcp/tests/toolCapability.test.ts src/ts/process/mcp/tests/toolPermission.test.ts` gave 3 files and 72 tests, all passed. Node v24.19.0, vitest 4.1.12, through the shared `node_modules` junction.
- E2 (executed, scratch only): a harness at `C:\Users\yor42\AppData\Local\Temp\portC-rv2\h`.
  - It holds copies of HEAD's `googlesearchclient.ts` and its test, the real `alertCancel.ts` and `sideStoreConfig.ts`, and the stubs from the prior harness (alert, globalApi, internalmcp, mcplib and lang).
  - The script is `...\portC-rv2\run-variants.ps1`, with output in `...\portC-rv2\variants.out`. The test file is unchanged in every variant.

  | Variant | Change | Result |
  |---|---|---|
  | V0 | HEAD | 21/21 pass |
  | V1 | whole pre-remediation file | 3 fail: `v1?`, `v1#`, cancel |
  | V2 | F2 reverted (href `?`/`#` check removed) | 2 fail: `v1?`, `v1#` |
  | V3 | cancel guard removed, cancel option kept | 0 fail (survivor, see above) |
  | V4 | cancel option back to `''`, guard kept | 1 fail: cancel |
  | V5 | F1 fully reverted | 1 fail: cancel |

  The variants were applied to the scratch copy only, and the script restored HEAD text afterwards.
- E3 (executed): a `node -e` probe of `new URL(s.trim())`:
  - `"\u0000cancel"` throws `ERR_INVALID_URL`.
  - `https://h/v1?` gives href `https://h/v1?` with empty search and hash, and `https://h/v1#` likewise. This confirms the F2 mechanism and that the new check is needed.
- E4 (source read, reasoning): `googlesearchclient.ts` (`initializeCredentials`, `buildSearchUrl`, `destroy`), `alert.ts` (`alertInput`, `alertClear`), `alertPrompts.ts` (`onValue`, `advance`, `withdrawPrompt`, `askPrompt`), `alertBack.ts` (`offeredCancel`, `closeDialogForBack`), `hotkey.ts` (Escape branch), `AlertComp.svelte` (input branch) and `mcp.ts` (`createMCPClient`, `ensureMCP`, `importMCPModule`).
- E5 (executed): `svelte-check --tsconfig ./tsconfig.json --output machine` in the worktree, with `NODE_OPTIONS=--max-old-space-size=8192`, exited 0 with `COMPLETED 12098 FILES 0 ERRORS 9 WARNINGS`. No line names googlesearchclient. Output is in `...\portC-rv2\check.out`.
- The full suite was not run (MC-2014: PR CI is the full run).

## Artifacts (outside the repository, reviewer-created)

- `C:\Users\yor42\AppData\Local\Temp\portC-rv2\run-variants.ps1`, `variants.out` and `check.out`.
- `C:\Users\yor42\AppData\Local\Temp\portC-rv2\h\`, the scratch harness. Its `node_modules` is a junction to `C:\Projects\RisuAI\node_modules`: remove only the link, never recurse into it.
- No repository file was written. Worktree `git status --short` is empty at HEAD 1e6eedce8.
