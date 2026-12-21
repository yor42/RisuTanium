# Upstream triage #2448: `f7c9b759a..95b12369d` (241 commits)

Findings only. No application code, no ports. Refs #2150. Closes #2448 when this PR merges.

**Rule (MC-2341, MC-2976, MC-4470, MC-11050; docs/workflow/gates.md "Upstream triage and merge"):** this triage first, then port PRs (one ticket each, hand-ported, merged first), then a `git merge -s ours` PR merged with a merge commit and recorded in `Agents/Upstream-Merges.md`, so `git rev-list --count HEAD..upstream/main` stays 0. Skipped upstream changes cannot be re-merged; they are ported by hand or tracked as tickets. Nothing here is filed as a ticket until the maintainer decides.

## Snapshot (evidence identity)

- Fork: `origin/main` `88847bcdc` (worktree `claude/triage2448`, clean). Upstream: `upstream/main` `95b12369d` (fetched 2026-12-21; read-only). Merge base `f7c9b759a`. `git rev-list --count HEAD..upstream/main` = 241: 143 non-merge commits and 98 merge commits (15 on the first-parent line, 2026-12-15 to 2026-12-20).
- Most commits sit inside PR branches that upstream merged during 2026-12-15..20 (authored as early as 2026-03), not only the `sionyw-client` branch. Merge commits carry no content; they follow the feature they merge (see the table).
- Method: per-group investigators (read-only, `git show`, fork source reads, `git apply --check` dry runs; reports in `%TEMP%\tri2448\rep-A..E.md`, summarized here), then an independent doc-verifier check (Verification section below). Nothing was executed besides `git apply --check`; no tests, no builds, no network.
- Fork diverges heavily: `git apply --check` fails for nearly every code hunk, so every PORT below is a hand port against the fork's code, never a cherry-pick. A failed apply is not itself evidence of a disposition; each row rests on reading both sides.

## Result in numbers

241 hashes: PORT 102, SKIP 59, NOT APPLICABLE 41, ALREADY COVERED 39 (rows counted per hash, including merge commits that follow a feature; see the table, which is the authority).

## Maintainer rulings given in this session (AskUserQuestion, 2026-12-21)

| MC | Ruling | Kind |
|---|---|---|
| MC-14270 | sionyw account stack: skip for good | product ruling |
| MC-14271 | plugin getDatabase filters + patchDatabase, and plugin embedding API: port both | product ruling |
| MC-14272 | port truncated-generation badge, token breakdown, shared model picker, bookmark sort; others skipped, not rejected | scope cut |
| MC-14273 | Hide All Images leak fix with themed placeholder: port; inlay options deferred | scope cut |
| MC-14274 | Google search custom address: port, https only | product ruling |
| MC-14275 | CBS re-parse skip (4b004f54e, ae6e35a19): port, accept the behaviour change | product ruling |
| MC-14276 | Gemma vocab: keep the fork sentencepiece model, delete the unreferenced 18 MB `public/token/gemma/tokenizer.json` | product ruling |

## sionyw account stack: why SKIP, and what it means for the fork

- The fork removed RisuAccount, Kei, the hub sign-in and Drive on purpose (commit `87b974e5c`; MC-080, MC-087 item 6 (dead code including `RealmUpload.svelte` and the server-side Sionyw OAuth), MC-092; `Upstream-Merges.md` records "account sync SKIPPED" and the deleted `drive.ts`, `accounter.ts`, `accountStorage.ts`). 13 of the 18 group A hashes touch only files the fork does not have (`sionyw.ts`, `accountStorage.ts`, `accounter.ts`, `drive.ts`, `RealmUpload.svelte`).
- Network rule: the stack registers a dynamic OAuth client ("Risuai Client") against `account.sionyw.com`, calls its userinfo, revoke and Drive endpoints, and sets a `risuailocal://sionyw/callback` redirect. That is an upstream-operated service on every login, against the network rule, and it sits next to MC-477 (never trick the domain). Not adopted.
- Persisted shape: the only stored change is the optional `Database.account.sionyw` / `.name`. The fork has no `account` field, strips it on load (`database.svelte.ts` 97-100) and exports `account: undefined` (`backuplocal.ts` 338), so `.bin` upstream->fork and fork->upstream stay lossless (MC-175, MC-223). No sionyw commit touches character, preset or module shapes. `dabbd1029` (DPoPDB v2) is not needed: the fork uses only the `node` key in v1.
- Refuted premises (found while reading): the fork still has `account.sionyw.com` strings in the MCP OAuth helper (`mcplib.ts:97`), ToS/Privacy links and the plugin fetch blocklist; it registers `risutaniumlocal` and `risuailocal` schemes (`tauri.conf.json:57`, `launch_inputs.rs:15`) for Realm card links only. A sionyw callback would collide with that handler, another reason not to adopt.
- Independent of the stack and portable: MCP OAuth state check, SSE CRLF parse, Svelte 5.61.0.

## Proposed port tickets (NOT filed; the maintainer decides)

Dependency order: independent small tickets first; T16 and T3, T17 all edit `v3.svelte.ts`, so serialize T3 -> T16 -> T17. T1 and the MCP files are one ticket. Locale rule: any ticket adding `en.ts` keys carries all 7 non-English locales and localeParity (translator role).

| # | Title | Tier | Files | Depends on | Notes |
|---|---|---|---|---|---|
| T1 | MCP: helper OAuth state check and SSE CRLF/space-less parse (82252f19e, 8511c40e7) | 1 | `src/ts/process/mcp/mcplib.ts`, three mcplib tests that mock the helper payload without `state` | open Q1 | Security. Without the check a helper response for another request is accepted. Whether the live helper returns `state` cannot be probed (network rule); a maintainer observation or helper source is needed first. |
| T2 | Update svelte to 5.61.0 (d416a3cf7) | 1 | `package.json`, `pnpm-lock.yaml` (run `pnpm install`; never take the upstream lock hunk) | none | Fixes effects stopping after an unrelated throw (save tracking). Needs full CI. |
| T3 | Plugin V3 small fixes: mutation batches on text-node targets, abortSignal in runLLMModel, noRetry (4f20ff207, 7b2169ce1, 0bfd0fb19) | 1 | `v3.svelte.ts`, `plugins.svelte.ts`, `request.ts`, `risuai.d.ts`, `plugins.md`, tests | none | 4f20ff207 applies cleanly; others hand ports. |
| T4 | CharConfigPanel: edit-protected characters can be removed; no state mutation in template (3a4cc4aee, 6f79d6c29) | 1 | `src/lib/SideBars/CharConfigPanel.svelte`, `CharConfig.removeCharacter` and `tabNames` tests | none | Defect confirmed in the fork (remove unreachable for private license; template mutation at 484-488). Keep fork `aria-label`/`aria-current`. |
| T5 | Dynamic assets run for characters with no regex scripts (40a682e95) | 0-1 | `src/ts/process/scripts.ts` (:538 early return), `scripts.test.ts` | none | |
| T6 | Combine translation: render inline for text nodes (582adb645) | 0 | `src/ts/parser/parser.svelte.ts`, jsdom test | none | Settle whether `mdLiteral` loses a rule under `renderInline`. |
| T7 | Firefox translation: new registry source and error recovery (b6be8e413) | 1 | `src/ts/translator/bergamotTranslator.ts` | none | Patch applies cleanly; old URLs being dead is inferred from the upstream title. |
| T8 | Route custom/plugin llama3 tokenizer to the Llama 3 vocab (97b9c8816, llama3 half) | 0 | `src/ts/tokenizer.ts` 118, 147, test | none | Gemma vocab half is open Q5. |
| T9 | DeepSeek reasoning effort: add Low (5127cfccc) | 0 | `database.svelte.ts` unions, `separateParamBlocks.ts`, `botSettingsParamsData.ts`, `studio/edit/presetFields.ts`, tests | none | Top-level field already in the fork; only `low` is missing. |
| T10 | Default `seperateModels` on load (224492b03) | 0 | `database.svelte.ts` `prepareDatabase`, load test | none | |
| T11 | Node password setup: handle "already set" by asking for the password (18fbc1be0) | 0 | `src/ts/storage/nodeStorage.ts` `runAuthCheck`, test | none | Port only that branch; no auth rule changes. |
| T12 | Nested `<Thoughts>` handling at the prompt-side sites (6f7eb01ac, 67e870d69, 8f4c69dce) | 1 | `parser/thoughts.ts`, `chatML.ts`, `process/index.svelte.ts`, `openAI/requests.ts`, `util.ts`, `stableDiff.ts`, `memory/hypav3.ts` | none | Extend the fork's `replaceThoughtsBlocks`; do not add a second near-duplicate helper. |
| T13 | GPT-5.6 explicit prompt cache breakpoints (0d3a29763) | 1 | new `openAI/promptCache.ts`, `requests.ts`, `responses.ts`, `types.ts` | none | `prompt_cache_breakpoint` semantics not doc-checked (network rule); must strip `cachePoint` on every other path. |
| T14 | Voyage Context 4 embedding model, plus token-budget batching (5d076d986, 49217f05b) | 1-2 | `embeddingModels.ts`, `contextualEmbedding.ts`, `hypamemory.ts`, `OtherBotSettings.svelte`, `chroMemory/loreSettingsGate.ts`, `loreStatus.ts`, existing `embeddingBatch.ts` | open Q6 | Persisted `hypaModel` key `voyageContext4` goes in `UPSTREAM_HYPA_MODELS` so `.bin` export keeps it. Batching merges into the fork's different `embeddingBatch.ts`; adds a 4.7 MB tokenizer. |
| T15 | Hide All Images: close CSS/srcset/poster/SVG/source leaks, themed placeholder (cf6aa9528, de37c3716, 99daebe47, 5b00e98a3, bc5ea34b0) | 2 | new `parser/hideImages.ts` (final upstream version), `public/hidden-image.svg`, `styles.css`, `parser.svelte.ts`, jsdom tests with identity-sanitizer falsification (MC-239), three ChatBody tests asserting `/none.webp` | MC-14273 | Port the final state, not five cherry-picks. `@adobe/css-tools` must stay off the eager graph (lazy `parserRender.ts` path). No persisted change, no en keys. |
| T16 | Plugin getDatabase field filters + patchDatabase (347323243, 8a362f91f, a732db92c, bbe3ad701, 8916c3c72, 59a3e90f4, 3830d10e4, 31a581245, 807719ebf) | 2 | new `databaseFieldAccess.ts`, `v3.svelte.ts`, `plugins.svelte.ts`, `risuai.d.ts`, `plugins.md`, tests | MC-14271; T3 | Critical contracts: dirty tracking (every patched character via `markCharacterForSave`, plus modules/plugins/pluginCustomStorage flags), persisted read/write, permission order. `setDatabase` must refuse `__partialKeys` or a partial read would overwrite full data. Skip cold chats, archived placeholders, stub modules. Designer plan, `opus-reviewer`. The upstream queued-save commits (61c181a3d, c17c38359, 30a53b482) are NOT APPLICABLE. |
| T17 | Plugin embedding API (a00d3eeab, bb3a697f6, 7eaeb1ee8, 4909a6cc5, 21afbbd20) | 1-2 | `v3.svelte.ts`, `pluginPermissionCache.ts`, `risuai.d.ts`, `plugins.md`, `en.ts` + 7 locales, tests | MC-14271; T16 (same file) | Security: new `embedding` permission, consent text, per-call recheck; `customEmbeddingUrl` stays dropped. Trace stored-grant persistence before the port. |
| T18 | Truncated-generation badge from finish_reason (95217f9eb) | 2 | `request.ts`, `openAI/chatStreamTransform.ts`, `requests.ts`, `process/index.svelte.ts` (do not leak `__finish_reason` into rerolls), `nativeReply/streamReplay.ts`, `Chat.svelte`, `MessageGenerationInfo`, `en.ts` + 7 locales | MC-14272 | Two optional fields on `generationInfo`; same names upstream, so `.bin` is compatible both ways. |
| T19 | Input token breakdown by prompt source (4025d59f8) | 2 | new `tokenBreakdown.ts` (+test), `process/index.svelte.ts`, `AlertComp.svelte`, `database.svelte.ts` types, `en.ts` + 7 locales | MC-14272 | Persisted per-message shape and request pipeline: critical-contract adjacent, `opus-reviewer`. The fork's `generationInfo` writer site was not located; the designer finds it. |
| T20 | Shared model picker for OpenRouter-like providers (406b2e572, 1d54e23ab, 3afabe771, 09906a56d) | 2 | new `ModelGridPicker.svelte`, `modelGrid.ts`, `modelGridSources.ts`, `openrouter.ts`, `nanogpt.ts`, `ollama.ts`, `BotSettings.svelte`, `database.svelte.ts` (3 db fields + preset field), `drive/rtb/settingsFields.ts`, `presetKeep/fieldClass.ts`, `connectionEditor.ts`, `studio/edit/presetFields.ts`, key renames in 8 locale files | MC-14272 | Persisted-format change: forward migration for the `nanogptInputMode` heuristic (MC-350); keys come from the fork's `currentKey`/`resolveSecret`, not `db.xxxKey`. |
| T21 | Bookmark list: message-order sort and compact rows (43f3a7b9c, e00663524) | 1 | `src/lib/Others/BookmarkList.svelte`, `en.ts` + 7 locales | MC-14272 | Default order changes from added-order to message order. |

### Filed tickets (lane A, 2026-12-21)

T1..T21 are filed as #2470..#2490 in order (T1 #2470, T2 #2471, T3 #2472, T4 #2473, T5 #2474, T6 #2475, T7 #2476, T8 #2477, T9 #2478, T10 #2479, T11 #2480, T12 #2481, T13 #2482, T14 #2483, T15 #2484, T16 #2485, T17 #2486, T18 #2487, T19 #2488, T20 #2489, T21 #2490). Three more follow from later rulings:

| # | Title | Tier | Ruling |
|---|---|---|---|
| T22 #2491 | Google search MCP: custom Custom Search address, https only (4bed0d384) | 1 | MC-14274 |
| T23 #2492 | Skip CBS re-parse when a regex script does not change the text (4b004f54e, ae6e35a19) | 1 | MC-14275 |
| T24 #2493 | Delete the unreferenced `public/token/gemma/tokenizer.json`; keep the fork sentencepiece model (97b9c8816 Gemma half) | 0 | MC-14276 |

### Open questions remaining (no ticket until decided)

1. T1 (#2470): whether the live MCP helper returns `state`; ship the check even if it does not?
2. Auto-suggest: layout/quote styling (899a8aef0, 081431381, 29d224428) and the language-following prompt with migration of stored defaults (9cf1f931a, 6696a0e5f, 38ca749c7).
3. T14 (#2483): ship Voyage Context 4 without a dense-recall floor in `LORE_DENSE_FLOORS` until measured? Accept the 4.7 MB vendored tokenizer for batching?
4. Small optional ports: plugin load-order drag, media drop on the classic chat screen, Lua `getCharacterFirstMessage` alternates (4c6a8209e), HypaV3 close button (4a80e7be5), fetch-log response logging (a035cef81 second half), SSE multi-line `data:` (04fe15a89), non-service-worker `getFileSrc` empty-file caching check, Pyodide removal (parked, MC-12761).

## Compatibility and policy findings

- `.bin`/`.rtb`: no commit changes how the fork writes `.bin`. Upstream->fork keeps unknown config fields (store2 split keeps "unknown fields included"; read from the codec comment, not executed). New persisted fields in ports must be registered in `drive/rtb/settingsFields.ts` (strict whitelist) or a settings-only `.rtb` drops them: T20 (3 fields). Config of preset fields: `presetKeep/fieldClass.ts`.
- MC-477 / MC-3074/3076: `1d7768a28` (stop encrypted-backup restore on key failure) is NOT APPLICABLE and must not be ported: the fork refuses `encryption.risudat` backups up front (`backupContainer.ts` 35-36) and has no `cryptokey` fetch; porting would add a request to a RisuAI service.
- Network rule: no port in the list requires a request to a RisuAI/Realm service. T1's live-helper check and T13's API doc check were not done (no network) and are flagged in the tickets.
- Android/Tauri: no commit changes `src-tauri` for Android. macOS-only commits (53bc2eaf8, 6e82440a7) are NOT APPLICABLE (no macOS target). `34de63fae` bodyless proxy replies cannot occur in the fork (Node http stream, not fetch). The service worker was removed (`96a0e0cb3`), so the two service-worker commits do not apply.
- Locale keys per upstream `en.ts` addition that a port needs: T14 none; T17 `embeddingConsent`; T18 two keys; T19 `tokenBreakdownOther`; T21 `sortByMessageOrder`, `sortByAddedOrder`; open Q2 one key; inlay options (deferred) nine keys.

## What the later `-s ours` PR will list

Target: `git merge -s ours upstream/main` at the sha triaged (not the moving ref; re-check `git log <sha>..upstream/main` is empty at merge time), tree unchanged, docs commit adding a dated section to `Agents/Upstream-Merges.md` with this table's dispositions mapped as PORTED (ticket and PR number) / SKIPPED / ALREADY COVERED / NOT APPLICABLE, persistence notes (above), follow-ups and the next-merge recipe. The version suffix (`appSubVer`, `version.json`) did not move in this range (verify at merge time; run `node util/checkVersionAgreement.mjs` if it does). The first-parent summary for the record: the sionyw hashes (10 account commits plus 3 branch-sync merges) SKIPPED (MC-14270); Svelte 5.61.0, MCP state check and SSE parse, the plugin work, hide-images and the selected UI features PORTED once their tickets merge; open questions that end in "no" become SKIPPED with the reason recorded.

## Verification

An independent doc-verifier (fresh, not the author) checked ten consequential claims against source: range and per-hash coverage by script (241 rows, no missing or extra hash), the deleted account files and `account` stripping, MC-080/087/092, the MCP helper state gap, the MC-477 non-applicability of `1d7768a28`, the CharConfigPanel defect, the plugin save-path claims, the tokenizer routing, the service-worker and CI claims, and ticket/table/MC consistency. Result: 8 confirmed, 2 confirmed with wording corrections (MC-087 item cited as 6 only; per-commit reasons on 13 NOT APPLICABLE rows), applied in this version. No disposition contradicted a ticket or ruling. Not verifiable without network: whether the live MCP helper returns `state`; `prompt_cache_breakpoint` semantics; that the old bergamot URLs are dead.

## Per-commit disposition (all 241 hashes)

Disposition meanings: PORT = hand-port by a ticket (or open question, "Q-open"); SKIP = recorded as skipped; ALREADY COVERED = the fork already has the equivalent; NOT APPLICABLE = the target code does not exist in the fork. Merge commits show the disposition of the feature they merge. Ticket numbers are the filed issues.

| Upstream commit | Subject | Disposition | Ticket / ruling | Reason |
|---|---|---|---|---|
| `95b12369d` | Merge branch 'main' into sionyw-client (merge) | SKIP | MC-14270 | branch sync of the sionyw-client branch; no own content |
| `c5e8edd20` | fix: resolve post-merge typecheck and test issues | NOT APPLICABLE | - | repairs upstream merge damage the fork does not have |
| `94e884673` | Merge pull request #1523 from SameDesu123/fix-stream-parser-buffering (merge) | ALREADY COVERED | - | merge of PR #1523; follows 095ac1348 |
| `69999cd88` | Merge pull request #1700 from deveworld/feat-lua-first-message-alt-greetings (merge) | PORT | Q-open | merge of PR #1700; follows 4c6a8209e |
| `7ac4704b1` | Merge pull request #1710 from Suixinlei/feat/surface-truncated-generations (merge) | PORT | T18 #2487 | merge of PR #1710; follows 95217f9eb |
| `29d4569ad` | Merge pull request #1603 from SameDesu123/i18n-extract-hardcoded-strings (merge) | ALREADY COVERED | - | merge of PR #1603; follows 36fdc0249 |
| `fe1630a49` | Merge pull request #1693 from SameDesu123/fix-dynamic-assets-no-regex (merge) | PORT | T5 #2474 | merge of PR #1693; follows 40a682e95 |
| `fd46fb081` | Merge pull request #1600 from cubicj/fix-macos-hotkey-modifiers (merge) | NOT APPLICABLE | - | merge of PR #1600; follows 53bc2eaf8 |
| `89512dc4c` | feat: add inlay image format, quality, and metadata preservation options (#1758) (merge) | SKIP | MC-14273 | merge of PR #1758; follows e496e3c30 |
| `09c84adad` | feat: add a corner roundness setting via --risu-radius-scale (#1746) (merge) | SKIP | - | merge of PR #1746; follows 7e911a989 |
| `387b53df1` | fix: split HypaV3 embedding requests by token budget (#1744) (merge) | PORT | T14 #2483 | merge of PR #1744; follows 49217f05b |
| `1507019cc` | fix: stop large module imports from loading the whole file into memory (#1736) (merge) | ALREADY COVERED | - | merge of PR #1736; follows bed1de97e |
| `3047201cd` | feat: add message button layout settings (#1708) (merge) | SKIP | - | merge of PR #1708; follows 127ba78c1 |
| `ed32466a7` | feat: add a window to reorder plugin load order (#1704) (merge) | ALREADY COVERED | - | merge of PR #1704; follows c9f1f7967 |
| `610521409` | fix: stop broken service worker cache entries from sticking (#1701) (merge) | NOT APPLICABLE | - | merge of PR #1701; follows a072f4e88 |
| `907233c52` | feat: show input token breakdown by prompt source (#1683) (merge) | PORT | T19 #2488 | merge of PR #1683; follows 4025d59f8 |
| `e27dc44bd` | refactor: share one model picker across OpenRouter-like providers (#1666) (merge) | PORT | T20 #2489 | merge of PR #1666; follows 3afabe771 |
| `50dd0d7d2` | fix: parse <Thoughts> blocks with balanced matching (#1664) (merge) | PORT | T12 #2481 | merge of PR #1664; follows 6f7eb01ac |
| `6e6229403` | fix: catch chat images that slip past "Hide All Images" and show a themed placeholder (#1635) (merge) | PORT | T15 #2484 | merge of PR #1635; follows cf6aa9528 |
| `ee470ff97` | feat: add sidebar folder appearance settings (#1622) (merge) | SKIP | - | merge of PR #1622; follows ce853daea |
| `2398f45de` | fix(ui): improve sidebar transition and mobile overlay behavior (#1584) (merge) | NOT APPLICABLE | - | merge of PR #1584; follows c3208c04c |
| `04862b207` | feat: add Voyage Context 4 embedding model (#1483) (merge) | PORT | T14 #2483 | merge of PR #1483; follows 5d076d986 |
| `c3377a598` | fix: keep the HypaV3 close button visible on narrow screens (#1782) (merge) | PORT | Q-open | merge of PR #1782; follows 4a80e7be5 |
| `f9ca88ac1` | fix: parse CRLF-terminated and space-less fields in MCP SSE streams (#1781) (merge) | PORT | T1 #2470 | merge of PR #1781; follows 8511c40e7 |
| `c916d6943` | fix(fetch): fix pipeFetchLog index shift and log fetchNative web/node responses (#1769) (merge) | PORT | Q-open | merge of PR #1769; follows a035cef81 |
| `bf5bae3d0` | fix: fix broken Firefox translation (#1767) (merge) | PORT | T7 #2476 | merge of PR #1767; follows b6be8e413 |
| `c42e38ae0` | feat: option to confirm before leaving the page (#1765) (merge) | SKIP | - | merge of PR #1765; follows 6328e28f9 |
| `e744e9534` | fix: keep the document resting 1px down on iOS Safari so its stuck top layer clears (#1763) (merge) | SKIP | - | merge of PR #1763; follows 764a9ca80 |
| `c14f0ddb8` | fix: pass bodyless upstream replies (204) through /proxy and /proxy2 (#1761) (merge) | NOT APPLICABLE | - | merge of PR #1761; follows 34de63fae |
| `6d0f795f5` | fix: send DeepSeek reasoning effort as a top-level field and add Low (#1759) (merge) | PORT | T9 #2478 | merge of PR #1759; follows 5127cfccc |
| `e03404e0f` | fix: name file association types on macOS (#1748) (merge) | NOT APPLICABLE | - | merge of PR #1748; follows 6e82440a7 |
| `e4a5fb94f` | feat: let the Google search MCP use another Custom Search address (#1740) (merge) | PORT | T22 #2491 MC-14274 | merge of PR #1740; follows 4bed0d384 |
| `73eeb9bbb` | ci: move pr-check and nightly-deploy to Node 24 actions (#1731) (merge) | NOT APPLICABLE | - | merge of PR #1731; follows 42895c69f |
| `f63f5d505` | fix: stop combine translation from adding empty paragraphs (#1720) (merge) | PORT | T6 #2475 | merge of PR #1720; follows 582adb645 |
| `22041d07e` | fix: keep V3 mutation batches when a record targets a text node (#1719) (merge) | PORT | T3 #2472 | merge of PR #1719; follows 4f20ff207 |
| `fdb8bfdb7` | fix: stop encrypted backup restore when key retrieval or decryption fails (#1718) (merge) | NOT APPLICABLE | - | merge of PR #1718; follows 1d7768a28 |
| `822a981f3` | fix: make Node server batch file removal work (#1712) (merge) | ALREADY COVERED | - | merge of PR #1712; follows a804c7097 |
| `327622958` | fix: improve auto suggestion layout and clarify the input action (#1709) (merge) | PORT | Q-open | merge of PR #1709; follows 899a8aef0 |
| `e8e8c72b3` | fix(tts): use router.huggingface.co/hf-inference for Hugging Face TTS (#1703) (merge) | ALREADY COVERED | - | merge of PR #1703; follows 319552990 |
| `e4f918d5c` | fix: skip already resolved /sw/img/ images in new image handling (#1702) (merge) | NOT APPLICABLE | - | merge of PR #1702; follows 5919e9cee |
| `443c90c0c` | fix: explain the secure context requirement for node server auth (#1699) (merge) | NOT APPLICABLE | - | merge of PR #1699; follows a0b599509 |
| `8ea35e2bd` | fix: route Gemini and custom llama3 tokenizers to the correct vocab (#1698) (merge) | PORT | T8 #2477 | merge of PR #1698; follows 97b9c8816 |
| `b03b8c7e7` | fix: make auto suggestions follow the conversation's language (#1697) (merge) | PORT | Q-open | merge of PR #1697; follows 38ca749c7 |
| `f24d064fb` | fix: allow removing edit-protected characters (#1688) (merge) | PORT | T4 #2473 | merge of PR #1688; follows 3a4cc4aee |
| `ff139609b` | feat: improve bookmark list readability (#1687) (merge) | PORT | T21 #2490 | merge of PR #1687; follows e00663524 |
| `b5e83a47e` | fix: prevent full chat re-summarization and duplicate summary spam on chat deletion (#1684) (merge) | ALREADY COVERED | - | merge of PR #1684; follows 0ff062f45 |
| `28f02b191` | feat: let plugin providers skip request retries with noRetry (#1682) (merge) | PORT | T3 #2472 | merge of PR #1682; follows 0bfd0fb19 |
| `a4fb17cc9` | fix: register device public key after setting node password (#1680) (merge) | ALREADY COVERED | - | merge of PR #1680; follows 23b95d0b6 |
| `154a55440` | fix: stop writing lowLevelAccess into the character's saved triggers (#1678) (merge) | ALREADY COVERED | - | merge of PR #1678; follows c2ee3cfd8 |
| `1c8c0383b` | feat(plugin-v3): accept abortSignal in runLLMModel (#1677) (merge) | PORT | T3 #2472 | merge of PR #1677; follows 7b2169ce1 |
| `776129039` | feat: Show browser storage usage in account settings (#1672) (merge) | NOT APPLICABLE | - | merge of PR #1672; follows fce1cfc7f |
| `e6d786234` | fix: persist nested lorebook folder deletion (#1667) (merge) | ALREADY COVERED | - | merge of PR #1667; follows 1379480f3 |
| `4b1cdcda5` | fix: default request location and segmented indicator entry animation (#1657) (merge) | SKIP | - | merge of PR #1657; follows 8a2f8f693 |
| `dd5257913` | chore: Remove Pyodide (#1627) (merge) | SKIP | - | merge of PR #1627; follows 0762cc51b |
| `08f329c2e` | feat: attach media files by dropping them on the chat input (#1619) (merge) | PORT | Q-open | merge of PR #1619; follows 3909cac65 |
| `3fd01e4b7` | feat: accurate HypaV3 max memory tokens ratio estimate with breakdown and measured recent chats (#1595) (merge) | SKIP | - | merge of PR #1595; follows a32ab576d |
| `bc892fedc` | fix(backup): include non-png assets in local backup and drive sync (#1582) (merge) | ALREADY COVERED | - | merge of PR #1582; follows ee87384de |
| `a2d3c8243` | fix: initialize seperateModels in database migration (#1568) (merge) | PORT | T10 #2479 | merge of PR #1568; follows 224492b03 |
| `ae6e35a19` | perf: skip CBS re-parse when a regex script does not change the text (#1562) (merge) | PORT | T23 #2492 MC-14275 | merge of PR #1562; follows 4b004f54e |
| `fccc4cbc1` | feat: String Embedding Comparison API to Plugin V3 (#1546) (merge) | PORT | T17 #2486 | merge of PR #1546; follows a00d3eeab |
| `541a34b42` | fix: support explicit cache points for OpenAI GPT-5.6 (#1545) (merge) | PORT | T13 #2482 | merge of PR #1545; follows 0d3a29763 |
| `37d4fa90d` | test: replace module handler snapshots with explicit assertions (#1499) (merge) | SKIP | - | merge of PR #1499; follows 27977dfd8 |
| `4e0b97b3f` | fix: improve hotkey settings layout (#1498) (merge) | ALREADY COVERED | - | merge of PR #1498; follows ba8f30cae |
| `298206d12` | fix: skip auto-translation while response is streaming (#1495) (merge) | ALREADY COVERED | - | merge of PR #1495; follows b768356b4 |
| `e71ee6142` | fix: align spacing in advanced settings and request info (#1489) (merge) | NOT APPLICABLE | - | merge of PR #1489; follows 67225a14e |
| `121de9f37` | fix: add popup editor accessibility labels (#1487) (merge) | ALREADY COVERED | - | merge of PR #1487; follows 142ac67e5 |
| `d88c827ad` | Merge branch 'main' into sionyw-client (merge) | SKIP | MC-14270 | branch sync of the sionyw-client branch; no own content |
| `18551a3c0` | fix(ui): fit the Aurora sidebar cards into the slide slot | NOT APPLICABLE | - | Aurora sidebar cards: Aurora-only CSS and upstream Sidebar sizing var |
| `acbc6ade6` | fix(ui): drop resting sidebar transforms that trap fixed overlays | ALREADY COVERED | - | fork already has the equivalent fix or its own code (see group C report) |
| `c3208c04c` | fix(ui): improve sidebar transition and mobile overlay behavior | NOT APPLICABLE | - | upstream sidebar rewrite; the fork has its own Sidebar and SidebarRail |
| `7875dad22` | fix: embed dynamic asset names only when a tag needs a new match | ALREADY COVERED | - | fork builds the processer lazily |
| `bc5ea34b0` | fix: read escaped CSS function names when hiding image urls | PORT | T15 #2484 | Hide All Images leak fix and themed placeholder (MC-14273) |
| `318163b80` | feat: getDatabase field filtering and patchDatabase for partial writes (#1309) (merge) | PORT | T16 #2485 | merge of PR #1309; follows 8a362f91f |
| `4a80e7be5` | fix: keep the HypaV3 close button visible on narrow screens | PORT | Q-open | HypaV3 close button on narrow screens; re-do against fork modal-header markup, low priority |
| `8511c40e7` | fix: parse CRLF-terminated and space-less fields in MCP SSE streams | PORT | T1 #2470 | MCP SSE CRLF / space-less fields; hunk context matches fork mcplib.ts |
| `729f192b5` | chore: update Svelte to 5.61.0 (#1774) (merge) | PORT | T2 #2471 | merge of PR #1774; follows d416a3cf7 |
| `7d6f99fd1` | chore: update pnpm-lock.yaml | SKIP | - | upstream lock bump (vite 8.4.2); fork holds vite ~8.3.7 (MC-13161) |
| `7866b2910` | Merge branch 'main' into chore/update-svelte-5.61.0 (merge) | PORT | T2 #2471 | branch sync; follows d416a3cf7 |
| `2655fb945` | feat: revoke sionyw refresh token on logout | SKIP | MC-14270 | sionyw account stack: files deleted by the fork (MC-080/087/092); maintainer: skip for good |
| `d7ecbfe7b` | fix: move sionyw login button to logged-out account UI | SKIP | MC-14270 | sionyw account stack: files deleted by the fork (MC-080/087/092); maintainer: skip for good |
| `d416a3cf7` | chore: update Svelte to 5.61.0 | PORT | T2 #2471 | svelte 5.61.0 (save-tracking effect fix); run pnpm install, no lock hunk |
| `82d963f21` | Merge branch 'main' into sionyw-client (merge) | SKIP | MC-14270 | branch sync of the sionyw-client branch; no own content |
| `75eeefe26` | feat: show the sionyw username | SKIP | MC-14270 | sionyw account stack: files deleted by the fork (MC-080/087/092); maintainer: skip for good |
| `46ade5743` | feat: Drive save, Realm removal and device login for sionyw accounts | SKIP | MC-14270 | sionyw account stack: files deleted by the fork (MC-080/087/092); maintainer: skip for good |
| `e2a3f6daa` | fix: lots of issues | SKIP | MC-14270 | sionyw account stack: files deleted by the fork (MC-080/087/092); maintainer: skip for good |
| `3de07f954` | feat: log in from Tauri through the risuailocal deep link | SKIP | MC-14270 | sionyw account stack: files deleted by the fork (MC-080/087/092); maintainer: skip for good |
| `bdc9a8584` | feat: let the sionyw page hand over to the legacy login | SKIP | MC-14270 | sionyw account stack: files deleted by the fork (MC-080/087/092); maintainer: skip for good |
| `1e76994a8` | feat: send moved accounts to the sionyw login | SKIP | MC-14270 | sionyw account stack: files deleted by the fork (MC-080/087/092); maintainer: skip for good |
| `82252f19e` | mcp: check oauth state in the helper flow | PORT | T1 #2470 | MCP helper OAuth state check; fork helper discards state (mcplib.ts); live-helper observation needed first |
| `73346c8ca` | feat: use the sionyw login for account storage (dev only) | SKIP | MC-14270 | sionyw account stack: files deleted by the fork (MC-080/087/092); maintainer: skip for good |
| `3b64a7fea` | feat: single-flight token refresh and sturdier login popup | SKIP | MC-14270 | sionyw account stack: files deleted by the fork (MC-080/087/092); maintainer: skip for good |
| `dabbd1029` | fix: keep sionyw and node keys in one keypair DB | NOT APPLICABLE | - | keypair DB v2 only fixes a collision with the sionyw store; fork uses only the node key |
| `09906a56d` | fix: clear model list cache timers and keep preset display names | PORT | T20 #2489 | shared model picker (MC-14272); includes persisted fields and key renames |
| `3afabe771` | refactor: share one model picker across OpenRouter-like providers | PORT | T20 #2489 | shared model picker (MC-14272); includes persisted fields and key renames |
| `1d54e23ab` | i18n: rename ModelGrid keys to provider-neutral names | PORT | T20 #2489 | shared model picker (MC-14272); includes persisted fields and key renames |
| `406b2e572` | refactor: add ModelGridSource, price helpers and model list cache | PORT | T20 #2489 | shared model picker (MC-14272); includes persisted fields and key renames |
| `0bfd0fb19` | feat: let plugin providers skip request retries with noRetry | PORT | T3 #2472 | plugin V3 small fixes |
| `42a055ca6` | feat: scale the Aurora theme's corner radii with the radius setting | NOT APPLICABLE | - | Aurora radii: the fork has no html.risu-aurora CSS |
| `36fdc0249` | i18n: extract hardcoded English strings to language keys across all locales | ALREADY COVERED | - | fork already has the equivalent fix or its own code (see group C report) |
| `1c43ff1d9` | fix(ui): let slider tracks follow the corner roundness setting | SKIP | - | corner roundness slider and radius tokens: not selected, fork has pack radius tokens (MC-3128) |
| `7e911a989` | feat(settings): add corner roundness slider | SKIP | - | corner roundness slider and radius tokens: not selected, fork has pack radius tokens (MC-3128) |
| `4e184467b` | fix(ui): make SegmentedControl inner corners concentric | SKIP | - | corner roundness slider and radius tokens: not selected, fork has pack radius tokens (MC-3128) |
| `3af8e2b41` | refactor(style): route hardcoded radii through radius tokens | SKIP | - | corner roundness slider and radius tokens: not selected, fork has pack radius tokens (MC-3128) |
| `f8a3394a4` | feat(style): add --risu-radius-scale for corner radius | SKIP | - | corner roundness slider and radius tokens: not selected, fork has pack radius tokens (MC-3128) |
| `6f79d6c29` | fix: stop mutating submenu state inside CharConfig template | PORT | T4 #2473 | CharConfigPanel: edit-protected remove and template mutation; defect confirmed in fork |
| `3a4cc4aee` | fix: allow removing edit-protected characters | PORT | T4 #2473 | CharConfigPanel: edit-protected remove and template mutation; defect confirmed in fork |
| `18fbc1be0` | fix: fall back to password login when node password is already set | PORT | T11 #2480 | node password: handle already set |
| `23b95d0b6` | fix: register device public key after setting node password | ALREADY COVERED | - | fork has its own equivalent |
| `c2ee3cfd8` | fix: stop writing lowLevelAccess into the character's saved triggers | ALREADY COVERED | - | fork already has the equivalent fix or its own code (see group C report) |
| `5b00e98a3` | fix: skip CSS strings and comments when hiding and theming image urls | PORT | T15 #2484 | Hide All Images leak fix and themed placeholder (MC-14273) |
| `c17c38359` | fix: save queued characters by a due time instead of a timer | NOT APPLICABLE | - | upstream-only queued save; fork uses markCharacterForSave and store2 loop |
| `31a581245` | fix: reject getDatabase filters that are a Map, Date or other non-plain object | PORT | T16 #2485 | getDatabase filters + patchDatabase, ported as one Tier 2 feature (MC-14271) |
| `3830d10e4` | fix: check getDatabase filters before asking for the db permission | PORT | T16 #2485 | getDatabase filters + patchDatabase, ported as one Tier 2 feature (MC-14271) |
| `59a3e90f4` | docs: test coldstorage in the patchDatabase example in risuai.d.ts too | PORT | T16 #2485 | getDatabase filters + patchDatabase, ported as one Tier 2 feature (MC-14271) |
| `8916c3c72` | docs: test coldstorage in the patchDatabase example | PORT | T16 #2485 | getDatabase filters + patchDatabase, ported as one Tier 2 feature (MC-14271) |
| `bbe3ad701` | fix: reject getDatabase filters for unknown keys and unknown options | PORT | T16 #2485 | getDatabase filters + patchDatabase, ported as one Tier 2 feature (MC-14271) |
| `61c181a3d` | fix: wait for a quiet period before saving characters queued by patchDatabase | NOT APPLICABLE | - | upstream-only queued save; fork uses markCharacterForSave and store2 loop |
| `807719ebf` | docs: say that patchDatabase cannot write pluginCustomStorage as a whole | PORT | T16 #2485 | getDatabase filters + patchDatabase, ported as one Tier 2 feature (MC-14271) |
| `30a53b482` | fix: re-encode every chat of a patched character when chats are saved as separate blocks | NOT APPLICABLE | - | upstream-only queued save; fork uses markCharacterForSave and store2 loop |
| `af68d9c80` | Merge upstream/main into feat/getDatabase-field-filtering (merge) | PORT | T16 #2485 | branch sync (getDatabase field filtering); no own content |
| `cb530e9a7` | fix: don't read the TTS setting of a character that is no longer selected | ALREADY COVERED | - | fork code already null-safe / case-insensitive / streaming module import |
| `a035cef81` | fix(fetch): fix pipeFetchLog index shift and log fetchNative web/node responses | PORT | Q-open | fetch log: index shift already fixed; response logging for web/node needs redaction design |
| `bca61f083` | Merge main into fix/1641-encrypted-backup-restore-errors (merge) | NOT APPLICABLE | - | branch sync; follows 1d7768a28 (MC-477) |
| `b6be8e413` | fix: fix broken Firefox translation | PORT | T7 #2476 | Firefox translation registry source; applies cleanly |
| `637f3d63f` | fix: match chat file extensions case-insensitively | ALREADY COVERED | - | fork code already null-safe / case-insensitive / streaming module import |
| `3909cac65` | feat: attach media files by dropping them on the chat input | PORT | Q-open | drop media: covered in shell composer, gap in classic chat screen; optional |
| `6328e28f9` | feat: option to confirm before leaving the page | SKIP | - | folder dialog, message button layout, iOS 1px, confirm-on-leave, cosmetic, snapshot hygiene: not selected |
| `764a9ca80` | fix: keep the document resting 1px down on iOS Safari so its stuck top layer clears | SKIP | - | folder dialog, message button layout, iOS 1px, confirm-on-leave, cosmetic, snapshot hygiene: not selected |
| `34de63fae` | fix(server): pass bodyless upstream replies through the proxy | NOT APPLICABLE | - | defect cannot occur: fork proxies a Node http stream, not a fetch Response |
| `5127cfccc` | fix: send DeepSeek reasoning effort as a top-level field and add Low | PORT | T9 #2478 | DeepSeek reasoning effort Low option |
| `e496e3c30` | feat: add inlay image format, quality, and metadata preservation options | SKIP | MC-14273 | inlay format/quality/metadata options: not selected |
| `8af95da55` | Merge remote-tracking branch 'upstream/main' into fix/module-import-file-stream (merge) | ALREADY COVERED | - | branch sync; follows bed1de97e |
| `282c5b932` | Merge remote-tracking branch 'upstream/main' into feat/plugin-load-order (merge) | ALREADY COVERED | - | branch sync; follows c9f1f7967 |
| `d8e508f62` | Merge branch 'main' into feat/storage-management (merge) | NOT APPLICABLE | - | branch sync (feat/storage-management); follows fce1cfc7f |
| `be74630a1` | Merge branch 'main' into chore/remove-pyodide (merge) | SKIP | - | branch sync (chore/remove-pyodide); follows 0762cc51b |
| `30c7117c7` | fix: guard query chat count and strip thoughts and asset prompts in HypaV3 overhead estimate | SKIP | - | HypaV3 max-memory breakdown: copy of prompt assembly, not selected |
| `ba591fabc` | fix: untrack recent chat reads in HypaV3 overhead estimate | SKIP | - | HypaV3 max-memory breakdown: copy of prompt assembly, not selected |
| `193ccdc5a` | feat: measure recent chats for HypaV3 max memory tokens ratio estimate | SKIP | - | HypaV3 max-memory breakdown: copy of prompt assembly, not selected |
| `a32ab576d` | feat: accurate HypaV3 max memory tokens ratio estimate with overhead breakdown | SKIP | - | HypaV3 max-memory breakdown: copy of prompt assembly, not selected |
| `5de1c8563` | Merge branch 'main' into feat/storage-management (merge) | NOT APPLICABLE | - | branch sync (feat/storage-management); follows fce1cfc7f |
| `fd5112632` | Merge branch 'main' into chore/remove-pyodide (merge) | SKIP | - | branch sync (chore/remove-pyodide); follows 0762cc51b |
| `a5b7503c0` | Merge branch 'main' into feat/storage-management (merge) | NOT APPLICABLE | - | branch sync (feat/storage-management); follows fce1cfc7f |
| `6e82440a7` | fix: name file association types on macOS | NOT APPLICABLE | - | macOS file association names: no tauri.macos.conf.json in the fork |
| `49217f05b` | fix: split HypaV3 embedding requests by token budget | PORT | T14 #2483 | Voyage Context 4 (+ token-budget batching, merge into fork embeddingBatch.ts) |
| `a732db92c` | fix: require read permission for patch tests, speed up large patches | PORT | T16 #2485 | getDatabase filters + patchDatabase, ported as one Tier 2 feature (MC-14271) |
| `347323243` | refactor: make patchDatabase path-based | PORT | T16 #2485 | getDatabase filters + patchDatabase, ported as one Tier 2 feature (MC-14271) |
| `8a362f91f` | feat: add field filtering to getDatabase and patchDatabase for partial writes | PORT | T16 #2485 | getDatabase filters + patchDatabase, ported as one Tier 2 feature (MC-14271) |
| `1814c0709` | refactor: read JSON modules with File.text() | SKIP | - | cosmetic against a different import pipeline |
| `bed1de97e` | fix: keep memory flat when importing large modules | ALREADY COVERED | - | fork code already null-safe / case-insensitive / streaming module import |
| `baf663036` | Merge remote-tracking branch 'upstream/main' into feat/getDatabase-field-filtering (merge) | PORT | T16 #2485 | branch sync (getDatabase field filtering); no own content |
| `4bed0d384` | feat: let the Google search MCP use another Custom Search address | PORT | T22 #2491 MC-14274 | Google search custom address, https-only; hand port |
| `42895c69f` | ci: move pr-check and nightly-deploy to Node 24 actions | NOT APPLICABLE | - | service worker removed; fork CI already on node 24 actions |
| `99daebe47` | fix: theme hidden image placeholders on the DOM instead of the string | PORT | T15 #2484 | Hide All Images leak fix and themed placeholder (MC-14273) |
| `de37c3716` | feat: draw the hidden image placeholder in the current color scheme | PORT | T15 #2484 | Hide All Images leak fix and themed placeholder (MC-14273) |
| `cf6aa9528` | fix: catch chat images that slip past "Hide All Images" | PORT | T15 #2484 | Hide All Images leak fix and themed placeholder (MC-14273) |
| `d24e12495` | Merge branch 'main' into feat/storage-management (merge) | NOT APPLICABLE | - | branch sync (feat/storage-management); follows fce1cfc7f |
| `fa155bed4` | Merge branch 'main' into chore/remove-pyodide (merge) | SKIP | - | branch sync (chore/remove-pyodide); follows 0762cc51b |
| `21afbbd20` | chore: validate embedding API inputs and fix its docs | PORT | T17 #2486 | plugin embedding API with new permission (MC-14271) |
| `bb3a697f6` | fix: use the user's embedding model for plugin similarity search | PORT | T17 #2486 | plugin embedding API with new permission (MC-14271) |
| `582adb645` | fix: stop combine translation from adding empty paragraphs | PORT | T6 #2475 | combine translation: renderInline for text nodes |
| `4f20ff207` | fix: keep V3 mutation batches when a record targets a text node | PORT | T3 #2472 | plugin V3 small fixes |
| `1d7768a28` | fix: stop encrypted backup restore when key retrieval or decryption fails | NOT APPLICABLE | - | MC-477: the fork refuses encrypted backups up front and has no key fetch; must not be ported |
| `4909a6cc5` | fix: dedupe embedding index texts and recheck permission per call | PORT | T17 #2486 | plugin embedding API with new permission (MC-14271) |
| `7eaeb1ee8` | fix: drop customEmbeddingUrl option from plugin embedding API | PORT | T17 #2486 | plugin embedding API with new permission (MC-14271) |
| `ceab09c1e` | Merge remote-tracking branch 'upstream/main' into pluginHypaprocessor (merge) | PORT | T17 #2486 | branch sync (pluginHypaprocessor); no own content |
| `36c7767b8` | Merge branch 'main' into chore/remove-pyodide (merge) | SKIP | - | branch sync (chore/remove-pyodide); follows 0762cc51b |
| `98885b7fd` | fix: encode Node batch remove keys individually, chunk large batches, and await cold storage removal | ALREADY COVERED | - | fork has its own equivalent |
| `a804c7097` | fix: validate all paths before removing and respond once in /api/remove | ALREADY COVERED | - | fork has its own equivalent |
| `95217f9eb` | feat: surface truncated generations (finish_reason) on the message | PORT | T18 #2487 | truncated generation badge (MC-14272) |
| `28180ba30` | fix: localize auto suggestion input tooltip in all supported languages | NOT APPLICABLE | - | upstream tooltip key; the fork reuses suggestionToInput (follows open Q3 auto-suggest) |
| `081431381` | fix: add tooltip to auto suggestion input action | PORT | Q-open | auto suggestion layout, optional cosmetic |
| `29d224428` | fix: clarify auto suggestion input action icon | PORT | Q-open | auto suggestion layout, optional cosmetic |
| `59ae78329` | fix: keep the last row before the list anchor when a drag ends | NOT APPLICABLE | - | PluginOrderModal absent in fork |
| `127ba78c1` | feat: add message button layout settings | SKIP | - | folder dialog, message button layout, iOS 1px, confirm-on-leave, cosmetic, snapshot hygiene: not selected |
| `899a8aef0` | fix: improve auto suggestion layout and quote styling | PORT | Q-open | auto suggestion layout, optional cosmetic |
| `57f05097f` | Merge branch 'main' into chore/remove-pyodide (merge) | SKIP | - | branch sync (chore/remove-pyodide); follows 0762cc51b |
| `1b3b262c6` | fix: Clarify browser storage usage results | NOT APPLICABLE | - | browser storage meter over OPFS/IndexedDB stores the fork removed |
| `fce1cfc7f` | feat: Show browser storage usage in account settings | NOT APPLICABLE | - | browser storage meter over OPFS/IndexedDB stores the fork removed |
| `f9309eba1` | fix: dim the end arrows by row position while dragging | NOT APPLICABLE | - | PluginOrderModal absent in fork |
| `c9f1f7967` | feat: add a window to reorder plugin load order | ALREADY COVERED | - | fork has arrow reorder (PluginsShellPage); drag is an open product question |
| `319552990` | fix(tts): use router.huggingface.co/hf-inference for Hugging Face TTS | ALREADY COVERED | - | fork has its own equivalent |
| `5919e9cee` | fix: skip already resolved /sw/img/ images in new image handling | NOT APPLICABLE | - | service worker removed; fork CI already on node 24 actions |
| `a072f4e88` | fix: stop broken service worker cache entries from sticking | NOT APPLICABLE | - | service worker removed; fork CI already on node 24 actions |
| `9cf1f931a` | fix: migrate legacy auto suggest prompt stored in presets | PORT | Q-open | auto-suggest prompt migration |
| `6696a0e5f` | fix: migrate existing users off the legacy English-only auto suggest prompt | PORT | Q-open | auto-suggest prompt follows language plus migration; product question |
| `38ca749c7` | fix: make auto suggestions follow the conversation's language | PORT | Q-open | auto-suggest prompt follows language plus migration; product question |
| `4c6a8209e` | feat: let Lua getCharacterFirstMessage return alternate greetings | PORT | Q-open | Lua getCharacterFirstMessage alternates; origin-aware hand port; optional |
| `a0b599509` | fix: explain the secure context requirement for node server auth | NOT APPLICABLE | - | fork has a software-key fallback for plain HTTP; the upstream throw would be wrong |
| `97b9c8816` | fix: route Gemini and custom llama3 tokenizers to the correct vocab | PORT | T8 #2477 | llama3 tokenizer routing half; Gemma vocab half: keep the fork sentencepiece model, delete the unused tokenizer.json (T24 #2493, MC-14276) |
| `84881b7c0` | Merge branch 'main' into chore/remove-pyodide (merge) | SKIP | - | branch sync (chore/remove-pyodide); follows 0762cc51b |
| `40a682e95` | fix: run dynamic assets matching when no regex scripts exist | PORT | T5 #2474 | dynamic assets run with no regex scripts |
| `2d18fde27` | chore: move embeddingConsent next to plugin security strings in ko.ts | SKIP | - | ko.ts line move; key absent in fork |
| `52d7249d1` | Merge branch 'kwaroran:main' into pluginHypaprocessor (merge) | PORT | T17 #2486 | branch sync (pluginHypaprocessor); no own content |
| `43f3a7b9c` | feat: sort bookmark list by message order | PORT | T21 #2490 | bookmark list sort and layout (MC-14272) |
| `e00663524` | feat: improve bookmark list readability | PORT | T21 #2490 | bookmark list sort and layout (MC-14272) |
| `0ff062f45` | fix: avoid full re-summarization when last summarized chat is deleted in HypaV3 | ALREADY COVERED | - | fork has its own equivalent |
| `4025d59f8` | feat: show input token breakdown by prompt source | PORT | T19 #2488 | input token breakdown by prompt source (MC-14272) |
| `71c628d27` | test: exercise lorebook deletion through database autosave | NOT APPLICABLE | - | tests upstream saveDb autosave; fork persistence is store2 and has its own lorebook tests |
| `7b2169ce1` | feat(plugin-v3): accept abortSignal in runLLMModel | PORT | T3 #2472 | plugin V3 small fixes |
| `394676065` | Merge branch 'main' into chore/remove-pyodide (merge) | SKIP | - | branch sync (chore/remove-pyodide); follows 0762cc51b |
| `8b2b19c0c` | Merge remote-tracking branch 'upstream/main' into feat/getDatabase-field-filtering (merge) | PORT | T16 #2485 | branch sync (getDatabase field filtering); no own content |
| `66be2b0f7` | Merge branch 'main' into chore/remove-pyodide (merge) | SKIP | - | branch sync (chore/remove-pyodide); follows 0762cc51b |
| `53bc2eaf8` | Support macOS hotkey modifiers | NOT APPLICABLE | - | macOS hotkey modifiers: the fork has no macOS build target |
| `1379480f3` | fix: persist nested lorebook folder deletion | ALREADY COVERED | - | fork already has the equivalent fix or its own code (see group C report) |
| `8443f15c1` | docs: clarify replaceThoughtBlocks complexity and newline stripping | NOT APPLICABLE | - | comment-only change on upstream replaceThoughtBlocks; follows T12 (fork helper is replaceThoughtsBlocks) |
| `00304f8f0` | Merge branch 'kwaroran:main' into thoughtsTagFix (merge) | PORT | T12 #2481 | branch sync; follows 6f7eb01ac |
| `36d36dc5b` | Merge branch 'main' into chore/remove-pyodide (merge) | SKIP | - | branch sync (chore/remove-pyodide); follows 0762cc51b |
| `8a2f8f693` | fix: default request location and segmented indicator entry animation | SKIP | - | folder dialog, message button layout, iOS 1px, confirm-on-leave, cosmetic, snapshot hygiene: not selected |
| `b4b312515` | Merge branch 'main' into chore/remove-pyodide (merge) | SKIP | - | branch sync (chore/remove-pyodide); follows 0762cc51b |
| `7f1943bd7` | test: cover OpenAI stream state accumulation | NOT APPLICABLE | - | tests upstream getTranStream export shape; the fork has its own stream transforms |
| `04fe15a89` | fix: parse complete SSE events | SKIP | - | SSE multi-line data fields; optional follow-up, rare |
| `b8985a69f` | fix: optimize Gemini stream parsing | ALREADY COVERED | - | fork has its own equivalent |
| `095ac1348` | fix: optimize OpenAI stream parsing | ALREADY COVERED | - | fork has its own equivalent |
| `ce853daea` | feat: edit sidebar folders in a single settings dialog | SKIP | - | folder dialog, message button layout, iOS 1px, confirm-on-leave, cosmetic, snapshot hygiene: not selected |
| `0762cc51b` | chore: Remove Pyodide | SKIP | - | Pyodide removal parked (MC-12761) |
| `5d076d986` | feat: add Voyage Context 4 embedding model | PORT | T14 #2483 | Voyage Context 4 (+ token-budget batching, merge into fork embeddingBatch.ts) |
| `224492b03` | fix: initialize seperateModels in database migration | PORT | T10 #2479 | default seperateModels on load |
| `27977dfd8` | test: replace module handler snapshots with explicit assertions | SKIP | - | folder dialog, message button layout, iOS 1px, confirm-on-leave, cosmetic, snapshot hygiene: not selected |
| `ba8f30cae` | fix: improve hotkey settings layout | ALREADY COVERED | - | fork already has the equivalent fix or its own code (see group C report) |
| `b768356b4` | Fix auto-translation during streaming | ALREADY COVERED | - | fork has its own equivalent |
| `67225a14e` | fix: align spacing in advanced settings and request info | NOT APPLICABLE | - | spacing in UI blocks the fork removed (enableRemoteSaving, old request-data block) |
| `142ac67e5` | fix: add popup editor accessibility labels | ALREADY COVERED | - | fork already has the equivalent fix or its own code (see group C report) |
| `bd14d5cfa` | Merge branch 'main' into pluginHypaprocessor (merge) | PORT | T17 #2486 | branch sync (pluginHypaprocessor); no own content |
| `1b8fc9975` | Merge branch 'main' into backupNonpng (merge) | ALREADY COVERED | - | branch sync; follows ee87384de |
| `2a3aa632c` | fix(backup): skip non-storage keys in SavePartialLocalBackup | ALREADY COVERED | - | fork has its own equivalent |
| `8f4c69dce` | fix: use replaceThoughtBlocks in hypav3, stableDiff, jsonOutputTrimmer | PORT | T12 #2481 | nested Thoughts handling at prompt-side sites; extend fork helper |
| `67e870d69` | fix: add stripTrailingNewlines option for prompt builders | PORT | T12 #2481 | nested Thoughts handling at prompt-side sites; extend fork helper |
| `6f7eb01ac` | fix: handle nested <Thoughts> tags with balanced block matching | PORT | T12 #2481 | nested Thoughts handling at prompt-side sites; extend fork helper |
| `ee87384de` | fix(backup): include non-png assets in local backup and drive sync | ALREADY COVERED | - | fork has its own equivalent |
| `4b004f54e` | perf: skip CBS re-parse when a regex script does not change the text | PORT | T23 #2492 MC-14275 | CBS re-parse skip; behaviour change accepted |
| `0d3a29763` | fix: support explicit cache points for OpenAI GPT-5.6 | PORT | T13 #2482 | GPT-5.6 explicit cache points |
| `a00d3eeab` | add: HypaProcesser api to plugin v3 | PORT | T17 #2486 | plugin embedding API with new permission (MC-14271) |
| `f4d463e64` | fix: desc sort comparison method | ALREADY COVERED | - | fork has its own equivalent |
| `c8e041566` | style: formatting wrong indent | SKIP | - | whitespace |
| `9946d25ad` | docs: clarify partial write-back merge semantics and reconstruction caveat | SKIP | - | superseded early getDatabase write-back approach (replaced by patchDatabase) or empty commit |
| `fd1a6eb7b` | Merge remote-tracking branch 'upstream/main' into feat/getDatabase-field-filtering (merge) | PORT | T16 #2485 | branch sync (getDatabase field filtering); no own content |
| `325ceaca4` | fix: merge field-filtered getDatabase results on write-back to prevent data loss | SKIP | - | superseded early getDatabase write-back approach (replaced by patchDatabase) or empty commit |
| `967e56f3a` | Merge remote-tracking branch 'upstream/main' into feat/getDatabase-field-filtering (merge) | PORT | T16 #2485 | branch sync (getDatabase field filtering); no own content |
| `2d14c31fc` | Merge remote-tracking branch 'upstream/main' into feat/getDatabase-field-filtering (merge) | PORT | T16 #2485 | branch sync (getDatabase field filtering); no own content |
| `b648d29a6` | trigger PR banner | SKIP | - | superseded early getDatabase write-back approach (replaced by patchDatabase) or empty commit |
| `4be45230a` | feat: add nested field filtering to getDatabase and write-back control to setDatabase | SKIP | - | superseded early getDatabase write-back approach (replaced by patchDatabase) or empty commit |
