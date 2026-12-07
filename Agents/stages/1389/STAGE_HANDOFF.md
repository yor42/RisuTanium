# #1389 stage handoff: Lore Plus hosted embedding flip (2026-12-07)

## Completed

Branch `claude/1389-lore-s2-remote` (PR closes #1389, refs #1383). S2 itself merged earlier as PR #1410; S3 as PR #1428. This PR is the piece MC-8280 split out of S3. Decisions MC-8770..MC-8778 in `Agents/mc/1389.md`.

- Floors for hosted models in `LORE_DENSE_FLOORS` (`loreDense.ts`): ada 0.87, openai3small 0.40, openai3large 0.38, voyageContext3 0.39, measured 2026-12-07 through the providers' APIs on the S2 synthetic EN/KO set (MC-8771, MC-8772). `custom` has no row and stays keywords only (MC-8773).
- `LORE_REMOTE_DENSE` is true and lives in the pure `loreDense.ts`; the settings mirror `LORE_STATUS_REMOTE_DENSE` is gone.
- Hosted models embed only the first `LORE_REMOTE_DOC_CHARS` (2,000) code points of each lore entry (MC-8775). The constant is not part of the lore model key: changing it needs a new key tag.
- No key, no request (MC-8776): `loreSettingsGate.ts` (sync, value-free) gives the settings line `loreStatusNoKey`; the lore embedder wrapper in `denseEmbedder.ts` also re-reads the key before each hosted call and throws `LoreKeyMissingError` without a fetch, failing closed for a non-local model with no key slot. ChroMemory chat dense and other embedding callers are unchanged.
- Settings (classic `LoreBookSetting.svelte`, Studio `StudioLoreSettings.svelte`): `loreStatusCustomModel`, `loreStatusNoKey`, and the privacy line `lorePrivacyProvider` naming OpenAI or Voyage AI while the settings allow hosted dense (MC-8774). 8 locales; Korean is a proposal for maintainer review.
- The background fill re-checks per batch that the owner still has Lore Plus and experimental features on (MC-8777; `loreVectorFill.ts` resolver takes the owner key, `index.svelte.ts` wiring).

## Gates

Plan by `designer` (plan, r1 with rulings, r2 after Gate 1). Gate 1 by `opus-reviewer`: round 1 [REJECT] (a whitespace-only key wrapped by the Android vault read as present to the settings check while the request trimmed it to empty and still called OpenAI), round 2 [EDITORIAL] with binding amendments E1..E7, applied. Gate 2 by a fresh `opus-reviewer`: [EDITORIAL], four findings: F1/F2 test names fixed, F4 record fixed (MC-8773 narrows MC-8072), F3 accepted as a known limitation below. After the rebase, the pre-push sweep found an unhandled error in `LoreBookSetting.test.ts`: the settings gate imported `slotHasKey` from the request module, which pulled the database and parser chain into the settings components. The gate now reads `slotConnection` and `connectionHasKey` directly; a fresh `opus-reviewer` re-check gave [APPROVE].

## Tests

- New: `loreSettingsGate.test.ts`, `loreRemoteGate.test.ts`, `loreKeyVault.test.ts` (real `wrapPlainKeysAfterLoad`). Changed: `denseEmbedder`, `loreDense`, `loreStatus`, `loreVectors`, `loreVectorFill` tests, both settings component tests, `sendChatLoreRecall.svelte.test.ts`.
- T26a (vault-wrapped blank key, query and fill) is the regression reproducer of the Gate 1 S1 defect; the changed tests fail on `b45141ca1` (35 failed tests in 10 files on the base in scratch). 33 mutants run in scratch, all killed; Gate 2 re-ran a sample.
- Pre-commit: 90 files, 1296 passed plus localeParity after the translator; svelte-check 0 errors.

## Known limitations (accepted)

- An imported whitespace-only key on the Android vault: nothing is sent, but the settings line reads ready and each send pauses dense 10 minutes (MC-8778).
- ada finds about a third of paraphrases or fewer at 0.87; openai3small finds under a third of Korean paraphrases at 0.40 (MC-8772). Floors rest on a small synthetic set.
- Some key fixtures in `denseEmbedder.test.ts` and `sendChatLoreRecall.svelte.test.ts` are hand-written connection objects rather than `setServiceKey` output (Gate 2 F3); they resolve through the real slot readers today and could drift if the connection shape changes.
- Hosted fills cost provider calls for every eligible entry; the 64 MiB cap holds about 5,000 3,072-dim vectors.

## Leftovers

- Follow-up candidate (not filed): one shared empty-key guard at the request seam of both embedding classes, closing empty-bearer requests for every caller; needs its own ruling because it changes upstream features' error text and an existing compatibility guard.
- Follow-up (Gate 2 re-check, editorial): no test pins that `loreSettingsGate.ts` stays off the request/database import chain; a settings component pulling it in again would surface only as an unhandled error in `LoreBookSetting.test.ts`.
- Follow-up (Gate 2 re-check, editorial): a mutant that makes the settings predicate ignore vault-wrapped keys survives; it fails closed (shows the no-key line), so it is a coverage gap, not a leak.
- L-S1-1 still open: `docs/design/chromemory-spec.md` describes the old `searchLore` gate.

## Device rows owed

- Note 9, hosted model with a key (synthetic lore): meaning-based picks appear, embedding requests go only to the provider, send latency stays bounded, memory with 3,072-dim vectors acceptable (MC-8125 cap).
- Note 9 or PC, custom URL model: keywords only with the custom line, no embedding request from lore.
- Note 9 or PC, hosted model with no key: no-key line, no request.
- PC, Lore Plus turned off during a fill: no further provider requests.
