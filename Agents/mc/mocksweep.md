### MC-13630 — The #2333 sweep: a registration left pending by an afterEach or a helper is the earlier half of the race

Issue #2333. A probe (a scratch setup file wrapping the mocker's `queueMock`, outside the repository) logged every `vi.doMock` or `vi.mock` of a path that already had a pending registration. Over the full suite (4564 files) it flagged 19 test files besides `launchTarget.resume.test.ts` (fixed by #2332). 15 of them register the same site twice, a `beforeEach` or `afterEach` that ran in two consecutive cases with no import between, and both registrations are one factory over module-level state, so whichever wins builds the same module: discarded as benign. Four files register two different sites for one path, so the earlier can overwrite the later and a case then runs against another case's stand-in:

| file | path | earlier (pending) | later |
|---|---|---|---|
| `storage/tests/stage4Reproducers.test.ts` | `src/ts/platform` | afterEach default | Node snapshot case, `isNodeServer: true` |
| `drive/tests/restorePointCard.svelte.test.ts` | `src/ts/platform` | afterEach default | SP-C2b case, `isTauri: true` |
| `storage/tests/globalApi.saveStore2.viewState.svelte.test.ts` | `src/ts/parser/parser.svelte` | afterEach stand-in | TK-P case, the full-proxy stand-in |
| `studio/history/tests/studioHistoryService.svelte.test.ts` | `studioStoreProxy`, `studioClaimLocks`, `studioStoreIdb` | afterEach adapter stand-ins | `failToLoad` throwing factory |

A scratch loop (200 iterations per path, two `doMock` of one path then one import, run twice) returned the earlier factory 11 to 27 of 200 times for `src/ts/platform`, `parser.svelte`, `studioStoreProxy` and `studioClaimLocks`; the same loop with a `vi.doUnmock` between the two registrations returned the earlier factory 0 of 1600, because vitest resolves consecutive same-action registrations in parallel but the groups in order.

The fix: a file that needs another stand-in for one case sets a field of a `vi.hoisted` holder that its single registration reads (platform in the first two files, the parser in the third), as #2332 did; where the case needs the module to throw on load, so a factory result cached by one registration cannot stand in, a `vi.doUnmock` of the path goes before the second `vi.doMock` (the fourth). Not added: a guard test. The pending-duplicate check cannot tell the benign same-site case from the real one without the factory's source, which vitest wraps, so any check would be neither exact nor cheap.
