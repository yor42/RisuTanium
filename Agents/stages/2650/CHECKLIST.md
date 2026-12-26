# #2650 implementation checklist

Plan: PLAN.md (design 2). Gate 1 round 1: [EDITORIAL] (`g1-r1.md`). These items correct or add to the plan and win where they differ. No advisor challenge: the new file is small, device-local and versioned, and nothing existing is migrated.

1. E1: test R1 removes the entry twice in the run that gave `always`: once with `removeReadGrant`, once by a write of the file as another page makes it. M7 must fail the second half. The reason for not calling `grantOnce` is a removal on ANOTHER page.
2. E2: a preset change alone does not make the page wait for an assistant's reply; a rename of the running conversation does. No comment or live check may claim otherwise.
3. E3: F4 stays. New reproducer F4b: one peer commit with X's off and a plugin change, outcome `{ kind: 'park', reason: 'prepare' }`, permission ended. M22 must fail F4b.
4. E4: a new `manager-*` part goes into `themePack/areaParts.ts` and `themePack/registries/manager.ts`; run `managerParts.test.ts`.
5. E5: `seedBaseline` also runs right after a taken fast-forward, so after "mine" `settled()` comes just before this page's own commit. Comments must say it so.
6. E6: the store imports `appDataSessionGrants.ts` statically; all else on demand.
7. E7: also check `binImportConsentPage.test.ts`, `binImportConsentBoot.test.ts`, `restoreScriptClearOrder.test.ts`.
8. F8 builds its new run with a check that asks `readsEndedByPeer`, else M20 survives.
9. A1 taken: `noticeReads` reads the peer's manifest and only the config unit, and only when its key differs from the base's. It does not touch the pass's cached tree.
10. A2 taken: the new key joins `grantsNotExported.test.ts`.
11. PR body, more limitations: two first-ever taps on two pages at the same moment can lose one (asked again); with two parallel reads of one character sharing a card, a call that found the file unreadable treats "Always allow" as a no.

## Work order (one writer at a time)
- Part A: store, clears, run, asker, peer check, save loop, English strings, their tests.
- Part B: dialog button, list, help text, their tests.
- Translator: 7 locales. Then draft PR for CI, mutants, live check, Gate 2.
