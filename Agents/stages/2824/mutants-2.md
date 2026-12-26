STATUS: COMPLETE. 43 of 43 planned mutants killed, 0 survivors, at commit ae3427077. All 6 unmutated baselines pass.

# Stage 2 mutants, #2824

## Summary
- Sources: `git archive ae3427077` into S/cur. The live worktree was never read for code.
- The stage 2 tests catch every planned mutant. No survivor, so there is nothing to classify as weak test or unnoticeable change.
- The count is for the 43 mutants in S/mutants2.mjs only. It does not say every possible change in the stage 2 code is caught.

## Cause of the INVALID runs
S/cur lacked the repository-root file `version.json`. `src/ts/update.ts` imports `../../version.json`, so `mcpOAuthStore.ts` failed to load, and Vitest reported that as "There was an error when mocking a module". The "Caused by" line names it. With only `version.json` added, the unmutated page test passed (41 of 41). The junction, aliases and path case were not the cause. Stage 1's mutants.mjs ran a server test that does not import that chain, which is why it worked without the file.

A second, separate load error came from my own combined-run layout: Vite refused `wasmoon/dist/glue.wasm?url` ("Denied ID"), outside the per-mutant project root. `server.fs.strict: false` in the scratch project configs fixed it. That first combined run was wholly INVALID, baseline included, and none of its results are counted.

## Baselines (unmutated)
Single copy S/cur, 6 files, 119 of 119 passed (exit 0). Repeated inside the combined runs that gave the table:

| Test file | Passed |
|---|---|
| mcpOAuthNode.svelte.test.ts | 41/41 |
| mcpOAuthNodeBoot.test.ts | 3/3 |
| nodeCaps.test.ts | 24/24 |
| rtbExportEntry.test.ts | 28/28 |
| gateBypassInventory.test.ts | 22/22 |
| nodeOAuthScheduled.test.ts | 1/1 |

The sealed-value test that s2-progress listed as never run is among the 41 and passes.

## Mutant table
Every kill is a failed test in the listed file. "K" is the test or tests that failed.

### mcpOAuthNode.svelte.test.ts (27)
| Mutant | Killing test (K) | Failure |
|---|---|---|
| no runner check in adoptSlot | P2 leaves the database byte-equal (+ dead answer) | database JSON differs |
| no compare in adoptSlot | P3 newer token (+ dead answer, copy) | 'REFRESH-2' to be 'ELSEWHERE' |
| fromRefresh always true | P5 cached server token renewed once | auth-required, expected AT-2 |
| renew does not pass stale | same P5 test | stale undefined, expected AT-1 |
| no forget in the invalidation listener | P7 sign-out (+ removal, address, replaced key) | no forget sent |
| listener forgets without keepAt | P7 replaced key keeps the live sign-in | body lacks keepAt |
| no forget after a sign-in | P7 completed sign-in sends keepAt and signIn | no forget sent |
| sign-in forget without signIn | same test | body lacks signIn |
| runner falls back to the direct path | P2 without the route sends nothing | retry flag missing |
| failed attempt not marked retry | P4 502 (+ 404, 500, network, no token) | retry flag missing |
| dead does not clear the slot | P4 dead answer clears the value | 'REFRESH-1' to be '' |
| refused treated as dead | P4 refused client keeps the slot | '' to be 'REFRESH-1' |
| any 409 is dead | P4 refused client (+ 502, 500) | slot cleared / retry missing |
| newer token not copied | P1 slot takes the newer token | 'REFRESH-1' to be 'REFRESH-2' |
| sweep despite a skipped record | P8 unreadable record (+ 3 more) | sweep true, expected false |
| sweep always false | P8 sends every sign-in (+ no record) | sweep false, expected true |
| copy runs on the runner page | P8 runner page sends nothing | a sync was sent |
| copy runs during a restore | P8 restore sends nothing | a sync was sent |
| copy runs on a read-only page | P8 read-only page sends nothing | a sync was sent |
| empty slot not sent | P8 empty slot is sent as empty | TypeError reading `entries[0].refresh`: no entry was sent |
| sealed value sent as empty | P8 sealed value is not sent | entry sent, sweep true |
| unreadable entry not counted as skipped | P8 unreadable record (+ shared id) | sweep true |
| bound shape not required for a copy | P8 user header slot is not named | entry sent |
| copy rejects | P8 failing or hanging request resolves (+ 15) | promise rejected instead of resolving |
| forget sent on the runner page | P7 runner page sends none | a forget was sent |
| tauri treated as a node page | P7 and P8 Tauri rows | a request was sent |
| route flag ignored | P2 without the route (+ P7, P8 rows) | requests sent, token returned |

### Other files (16)
| Mutant | Killing test (K) | Failure |
|---|---|---|
| P9 module names a slot writer | gate P9 | source matches the slot-writer pattern |
| P9 module asks another route | gate P9 (+ M2-T12) | `/proxy-library/` named |
| cap true for any truthy value | nodeCaps mcpTokens only for 1 | true to be false |
| cap not parsed | same test | undefined to be false |
| boot does not copy | boot: writable Node page copies once (+ hang) | copy not called |
| boot copy without sweep | boot: writable Node page copies once | [10000,false], expected [10000,true] |
| boot copy on the runner page | boot: runner page does not copy | copy called |
| boot awaits the copy | boot: a copy that never settles does not hold the boot | test timed out, 20 s (rerun with default reporter) |
| boot copy before saveDb | boot: copies once, after the boot save started | order: expected 1 to be less than 0 |
| export does not wait for the copy | rtb: copied before the confirm and the run | confirm and run already happened |
| export copy rejection stops the export | rtb: a copy that rejects does not stop the export | the error escapes |
| export copy has no limit | rtb: a copy that never ends does not stop the export | test timed out, 20 s (rerun); 3 later tests then fail because the export stays in flight |
| live deps lack newestTokens | rtb: live deps copy on a Node page only | newestTokens undefined |
| export copy sweeps | same test | [3000,true], expected [3000,false] |
| export copy off a Node page | same test | copy called off a Node page |
| E2: no server path | nodeOAuthScheduled E2 | auth-required, expected ACCESS-2 |

## How it was run
- S/mutants4.mjs (from mutants2.mjs, same 43 edits): one project per mutant plus one unmutated baseline per test file, each with its own hard-linked tree; a mutated file is unlinked before writing. Batch A: 28 projects (27 mutants + 1 baseline). Batch B: 21 projects (16 + 5). Each batch was one `vitest run` through lightrun with `--maxWorkers=2`.
- The script throws if an edit's pattern is missing, not unique or changes nothing; all 43 applied.
- One adjustment to a test copy: gateBypassInventory reads `process.cwd()/src`, so in each gate project (baseline too) that line points at the project's own `src`.
- `vitest exit 1` in both batches is the expected result of failing mutants. No "Unhandled" in either output.
- Logs in S: m2-A.log, m2-B.log, m2-detail-A.log (batch A failures), m2-detail.log (batch B failures), m2-B-timeouts.log, m2-A.json, m2-B.json.

## Not run
No full suite, `pnpm check` or build. No mutant beyond the 43. No real provider or browser.

## Incidents and cleanup
- I started mutants2.mjs sequentially, then stopped it (my PIDs 6592 and 4612) while it waited in the shared queue; no result came from it. The kill left its first mutant in S/cur/src. I restored src, server, patches and util from the commit and verified them with `diff -rq` against a fresh extract before any counted run.
- Removed: S/cur/A, S/cur/B, and the S/cur/node_modules junction (link only; main node_modules still present). S/cur sources are kept.
- Still present, not mine: the S/base/node_modules junction (stage 2 coder). Remove it as a link only.
- A stage 3 process (S/s3/mutants.mjs) was running at cleanup; not touched.
- Repository: nothing written, no git writes. The worktree's modified files belong to the other agent.
