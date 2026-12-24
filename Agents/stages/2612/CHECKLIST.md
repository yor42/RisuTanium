# #2612 implementation checklist (MC-329)

Binding beside `PLAN.md` (r2). From Gate 1 round 2 (`g1-r2.md`, [EDITORIAL]) and session dispositions. Where an item and the plan differ, the item wins. The hand-back answers each item: met / not met / amendment requested.

## Stage A
1. (E1) The run's own `MCPClient` is built with `oauth: 'off'`. T19's 401 cases also assert that no dialog opens. Extra mutant X39: client built without it.
2. (E1) The `fetch` wrapper passes address, headers and policy unchanged to `libraryNativeFetch`, which holds the `${NAME}` check and the route to `/proxy-library`. It keeps only the byte count, the status and whether it threw; never a header, address or body.
3. (E1) `capResult` still applies to a result that comes through the port. `gateServices` gets an oversized-result case. Extra mutant X40: cap skipped on the port path.
4. (E2) When `call` has to run a real handshake again (lost session), the arm is read fresh after it and the gate and `ready` are judged again before `tools/call` is sent. The 120 s limit covers that handshake. New test T39 in `gateServices`: 404 on one call, then the pick is removed while the next call's handshake is held: no `tools/call` is sent. Extra mutant X41: that read removed.
5. (E3) The listing sees a JSON-RPC error on `tools/list` and gives `server-error`, not `no-tools`. Case added to T19. Extra mutant X42: error read as an empty list. Paging of `tools/list` stays as in `getToolList`.
6. (E4) Table correction, no new behaviour: a cut JSON body is `error` and keeps the server; an event stream that ends before the result runs into the 120 s limit and goes out as `timed-out`.
7. (E5) `Sch/scheduleArmHash.ts` is an expected file: `makeArm` must carry `services`.

## Stage B
8. (E6) Known limitation, named in the PR body and not built: if a failed run's report cannot be stored but the claim settles with a reason other than `interrupted` or `not-delivered`, the page shows no server information; the approval log has the calls.

## Stage C
9. The text for `key-rejected` must not claim that the key is wrong: after a 403 it may only lack a right.

## Not adopted
- B7 for every failed outcome without a held summary: it would show a short notice before the full one on ordinary failures. Covered by item 8.
- The 2 s poll handing its read to `sync`: the revoke latency is within MC-14243.

## Session dispositions after stage A
10. Amendment approved (stage A hand-back): `M/tests/gateBypassInventory.test.ts` T33b lists `ts/process/utility/schedules/runServices.ts` in both expected lists, because the accepted plan (A4) hands `libraryNativeFetch` to the library transport there. Condition: the test also pins, as it does for the speech transport, that the file names none of the unpoliced natives, never calls `libraryNativeFetch` itself except as the inner function of the noting wrapper, and never calls `.callTool(`.
11. `runCopy` fails for `services-off` until stage C adds the text. Expected inside the branch, not in the PR.
12. Item 6's event-stream case gets a small test (an event stream that ends before the result goes out as `timed-out` at the limit).
