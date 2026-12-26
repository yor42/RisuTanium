# #2824 Gate 1 dispositions (r1, [EDITORIAL])

Binding for the coders and Gate 2. Where this file and PLAN.md differ, this file wins. All closures are the reviewer's (`g1-r1.md`), accepted by the orchestrator.

| Finding | Accepted change |
|---|---|
| E1 | The guard "an outcome after the signal aborted is not noted" and its mutant are dropped. R6 stays as a behaviour test. |
| E2 | A provider that hangs longer than the 20 s listing budget gives `timed-out`; one that fails in time gives `unreachable`. A4 reads so. |
| E3 | The server's form body has exactly the fields of `refreshForm`: `grant_type=refresh_token`, `refresh_token`, `client_id`, `client_secret` only when there is one, `resource` = the sign-in's `url`. New test S17: the server's form equals `refreshForm`'s for a public client and for one with a secret. New mutant: drop `resource`, killed by S17. |
| E4 | New rows: `nodeCaps.test.ts` reads `mcpTokens` as true only for its exact value; one check that the boot path calls `copyNodeTokens`; one that `liveRtbEntryDeps()` carries a `newestTokens` that uses it. |
| E5 | C1 is also run against the base first. |
| E6 | Version skew: an old tab left open across the update needs only a rotating provider, not a strict one, to clear the slot. A rollback to 0.1.5 needs a new sign-in when a run renewed after the last page copy. |
| E7 | The hook also fires for a replaced key, changed header slots and edits of a local program; `keepAt` handles them. P7 adds a key edit of a signed-in server, which sends `keepAt`. |

Accepted simplifications and improvements:
1. `forget` runs on the same per-id queue as `token`. The counter, the answer `mcp-oauth-changed` and the counter mutant are dropped. S5 becomes: a `forget` sent during a renewal leaves no entry and no cached token once both calls have ended; its mutant is "forget does not wait for the queue".
2. `sweep` is asked for only by the copy at page load, never by the one before an export, and never when any record was skipped, a shared id included.
3. `sync` answers a live token for an item with an empty `refresh` when all five fields match. This repairs a slot that an old tab cleared. A dead entry never does. S14 and P8 cover it; `adoptSlot` then compares with `''`.
4. When a new sign-in replaces an unreadable file, the old file is renamed aside first (`__mcp-tokens.json.unreadable`, one kept).
5. New mutant: ignore `stale`, killed by S9.
