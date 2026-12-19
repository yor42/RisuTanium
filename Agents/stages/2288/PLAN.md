STATUS: PLAN READY

# PLAN: #2288 Manager M2, preset connection pin and per-preset samplers (designer, delta on #2274)

Intended path `Agents/stages/2288/PLAN.md` (the Orchestrator places this scratch copy). Base origin/main 5b6ca3dbd, worktree `claude/m2`.

## Revision log

**r2 (2026-12-19).** Inputs: Gate 1 r1 `[EDITORIAL]` E1-E10, the senior-advisor challenge, and MC-13480. Changes:
- **No pin = `undefined`.** "No pin" is now `connectionId === undefined` (advisor target 1).
- **Host projection.** A key-free `pinnedTargetIdentity` (target 5, E5).
- **Header filter.** New §4 for MC-13480, with T2.30-T2.30c and mutants MH1-MH4 (NEXT 2).
- **`request.ts` edit.** Limited to two condition lines (NEXT 4).
- **Tests.** E1-E4 and E9 fixed. T2.27 now counts identifiers. The existing `utilityOverrides.test.ts` is extended (DO NOT list).
- **Wording.** E6-E8 and E10.

**r1.** The first delta.

**Authority.** Everything in 2274 M2 stands unless amended here:
- `Agents/stages/2274/PLAN.md` M2, with its A/T2 rows, mutants, invariants 1-8 and dispositions
- `Agents/mc/mgr.md`: MC-13375, MGR-R1, R2, R7, R8, R10, R12
- `Agents/mc/m2.md`: MC-13480

**Tier 2, two critical contracts:**
- Save format: the `TaskPreset` keys, `''`, the cascade and the import.
- Security: the endpoint, key and stored headers a request carries.

## Summary

- **Request files.** Byte-unchanged since b832fc921. `toolLoop.ts` changed but has no M2 site. The `utilityConversation` sites are re-cited in §1.
- **N1.** Under a pin, memory-recall counts (`:1861, :1866`) reach the global tokenizer. Fix: all 6 `estimatePrompt` calls take the copy's local flag.
- **N2.** The `delegate_task` sub-run calls `requestChatDataMain` itself. Fix: a `DelegateSink.request` closure on `requestWithPreset`.
- **No pin.** It means `connectionId === undefined`, because the codec drops `undefined`.
- **Hosts.** They get `pinnedTargetIdentity`: no `Connection`, no key.
- **MC-13480.** A pinned request drops every `header::` line, global or the custom model's own, and keeps body lines. One helper at the three pinnable builders.
- **Size.** No open product question. About 33 files, 1,700-1,950 lines.

## Requirements and scope

**In scope:** 2274 M2.1-M2.8, N1, N2 and MC-13480.

**Out of scope:**
- M3, M4 and MT
- per-preset Ooba mode and URL autofill (class (d))
- Vertex pins (MGR-R2)
- downgrade

## Approach and stages

### §1 Re-cited lines (base 5b6ca3dbd, old b832fc921; REOPENED r1, confirmed by Gate 1 r1)

**`utilityConversation.svelte.ts`.** Current lines; the old ones are the 2274 cites.

| site | current lines |
|---|---|
| `UTILITY_FORMATS` | :477-482 |
| `utilityRefusal` | :496-512 (proxy :504) |
| `estimatePrompt` | :869-882 |
| `runCompaction` request | :909-922 |
| `PresetCopy` | :1073-1082 (`memoryScope` :1091) |
| Hybrid `assistantId` | :1171 |
| bound swap | :1185-1187 |
| lookup | :1204 |
| copy comment | :1208 |
| literal 1 | :1209-1217 |
| refusal in `prepareSend` | :1219 |
| `runSendWith` re-check | :1547 |
| sink literal (new) | :1647-1663 |
| auto-compaction | :1798-1848 |
| recount | :1835 |
| recall (new) | :1861, :1866 |
| main request | :1895-1914 |
| `stale` | :2015-2017 |
| `CompactNowReason` | :2039 |
| `compactionPresetId` | :2065 |
| `getUtilityCompaction` | :2074-2109 (lookup :2077, refusal :2097) |
| `compactUtilityNow` | :2116 (lookup and refusal :2127-2128, literal 2 :2145) |

**Other moves.**
- `UtilityScreen.svelte`: every 2274 cite is 6 lines earlier, except :547-554, which is 11 earlier (:536-543).
- `backuplocal.ts`: :358-359, :415-418.
- `settingsFields.ts`: :199, :214, :226.

**Unchanged** (`git diff --stat` empty):
- `request.ts`, `shared.ts`, `anthropic.ts`, `google.ts`, `openAI/requests.ts`, `secretKey.ts`
- `taskPreset.ts`, `usageCapture.ts`, `tokenizer.ts`, `modellist.ts`, `tokenizerEngines.ts`
- `src/ts/connections`
- `src/lib/SettingsShell/connections/ConnectionCard.svelte`, `src/lib/SettingsShell/ConnectionsShellPage.svelte`

`request/toolLoop.ts` changed (+124/-14) but has no key, URL, model or fetch read (E6).

**Type additions.**
- `SendRefusal` (:582-585) gains `preset-damaged`, `pin-missing` and `pin-mismatch`.
- The refused `SendResult` (:592-594) gains optional `fixPresetId`.

### §2 Enumeration and Gate 2 targets (non-test)

**`requestChatDataMain` today.** Scope: `src/ts/process/utility`, `src/lib/Utility`, `src/lib/QuickChat`, `src/lib/UI/Home`. Raw 10, COMPLETE:
- `utilityConversation.svelte.ts`: :8, :109-110, :909, :1895
- `subRun.ts`: :2, :10, :14 (type), and :64, an alias called at :65 that a call-syntax scan misses

Also counted today: 2 `PresetCopy` literals and 3 `staticModel:`.

**Targets (T2.27).**

| item | allowed after M2 |
|---|---|
| `requestChatDataMain` | the import, one reference in `requestWithPreset`, comments. 0 in `subRun.ts`, code or types. |
| `requestChatData` | 0 |
| `PresetCopy` literal | 1, in `resolvePresetCopy` |
| `staticModel:` | 1, in `requestWithPreset` |
| `registerDelegateSink` | 1 call, with `request` and no `model` |

### §3 Host-neutral pin resolution (amends 2274 M2.3, M2.7)

**`src/ts/process/utility/presetConnection.ts` is pure.**
- It never reads `DBState`, `getDatabase` or `getModelInfo`. No await, no writes.
- It imports only `LLMFormat` (`model/types.ts`), `storedConnections` and `connectionById` (`connections.ts`), and types. It imports nothing from `stores.svelte`, `modellist.ts` or `src/lang`. The resolver builds the refusal text.

**No pin by value (advisor target 1).**
- `pinOf(preset)` is null exactly when `preset.connectionId === undefined`. Otherwise it copies `id` raw, and `proxyRequestModel` and `proxyFormat` when each `!== undefined`.
- `resolvePresetCopy` uses `pinOf`. This replaces 2274's `Object.hasOwn` wording in M2.3 and M2.7.
- Rule 1 of `pinnedEntry` treats an `undefined` proxy field as absent. `null` survives the codec and stays malformed.
- `presetConnectionState` is `'global'` exactly when `pinOf` is null.
- The `TaskPreset` doc comment:
  - `undefined`: global
  - `''`: refuse
  - other: pin (a non-string value refuses as malformed)

**`pinnedEntry(db: PinDb, arg)`.**
- It returns `{ ok: true, conn, field, target }` or `{ ok: false, reason }`.
- `PinnedTarget = { url, requestModel, format }` is exactly what the gate applies.
- `conn` is only for the gate's key read. Its doc comment says it is never serialised, hashed or given to a host.
- Connections come from `connectionById(storedConnections(db), id, provider)`, as in `presetProxyConnection` (`connections.ts:287-293`; E8). `connections.ts` is not edited.

**`pinnedTargetIdentity(db, aiModel, preset)`** is exported for hosts (E5). It returns one of:
- `{ kind: 'global' }`, when `pinOf` is null; the host uses its unpinned identity, for example #2193's
- `{ kind: 'refused', reason }`
- `{ kind: 'pinned', connectionId, target }`

It never returns `conn`, a key or `field`.

**Entry gate.**
- One new block after model resolution (`request.ts:685-693`) calls a module-private `applyConnectionPin(targ, db)`. It refuses, or applies `target` to `customURL`, `modelInfo.internalID` and `modelInfo.format`, then sets the key as in 2274.
- **NEXT 4.** The unpinned blocks (`:715-720`, `:721-727`) keep byte-identical bodies. Each `if` gains a leading `targ.connectionPin === undefined &&`.
  - An `else` wrap would re-indent 13 lines and make the #2193 rebase harder.
  - Gate 2 checks that only those two lines change inside `:715-727`.

### §4 Pinned `header::` filter (MC-13480; advisor NEXT 2)

**Sites (REOPENED).** The dispatch (`request.ts:740-781`) sends the pinnable formats to these builders:

| format | builder | additional-parameter site |
|---|---|---|
| OpenAICompatible | `requestOpenAI` | `openAI/requests.ts:623` (`aiModel = arg.aiModel`, :61) |
| Anthropic | `requestClaude` | `anthropic.ts:439`, one list that feeds `hasCustomAnthropicBeta` (:440-442), Bedrock (:501) and the apply (:640) |
| GoogleCloud | `requestGoogleCloudVertex` | `google.ts:521` |

All three apply headers through `applyAdditionalParameters` (`shared.ts:98-109`), so one helper serves all three.

**Helper.** `requestAdditionalParameters(arg: { aiModel, connectionPin?: unknown })`, in `shared.ts`.
- It returns `getAdditionalParameters(arg.aiModel)`.
- When `arg.connectionPin !== undefined`, it first removes every pair whose key `startsWith('header::')`. This is the applier's own predicate.
- **Coverage.** It covers both the global lines (`shared.ts:59-64`) and a custom model's own lines (`:67-81`).
- **What drops.** `header::X={{none}}` deletions drop too. Body lines, including `{{none}}` body deletions, stay.
- **Anthropic.** The filtered list makes `hasCustomAnthropicBeta` false, so the builder's own beta header stays.
- **Call sites.** The three sites call the helper; `:501` and `:640` follow `:439`.
- **Unchanged.** `getAdditionalParameters` itself. Unpinned requests are unfiltered, because the wrapper passes `connectionPin: preset.connectionPin ?? undefined`.

**Site table.**
- Class (a) gains the three sites.
- Class (b) gains the other callers:
  - `anthropic.ts:501` (Bedrock, not pinnable; already filtered)
  - `openAI/requests.ts:1005` (LegacyInstruct)
  - `openAI/responses.ts:632` (ResponseAPI, NanoGPTResponses)
  - `request.ts:885, 955, 1090, 1272, 1351, 1468, 1631, 1729, 1811`
- **Class (d) loses the header case.**

**Known limitation (2274 :127) amended.** Global body lines still win over preset values. `header::` lines are not sent on a pinned request.

### §5 MC-350 (unchanged)

- No migration: the keys are optional and unknown keys survive (`taskPreset.ts:5-9`; MC-13375).
- Writers assign in place. `validateTaskPreset` never rewrites. `connectionEditor.ts:192-194` names the `''` exception.
- MC-13480 changes no stored format.

### Stages (one Opus coder)

1. **Format.** `taskPreset.ts`: keys, by-value doc comment, ranges. Tests: T2.13, T2.28.
2. **Samplers (M2.2).** Tests: T2.1-T2.1d, T2.3, T2.8, as new `describe` blocks in the existing `src/ts/process/request/tests/utilityOverrides.test.ts`.
3. **Pin core.** `presetConnection.ts` and the gate (§3); `sendPinnedOr`, the lease belt, the builder request model, `usageLocalOnly`/`usageModelKey`; the §4 helper; the site table. Tests: T2.4-T2.6, T2.15, T2.20b, T2.21-T2.24, T2.26-T2.26c, T2.29, T2.30-T2.30c.
4. **Lifecycle (M2.4).** Tests: T2.9-T2.11b.
5. **Callers (M2.5-M2.7, N1, N2).**
   - The resolver as in r1, with the by-value copy.
   - **N1.** `estimatePrompt(messages, localOnly)`. `runSendWith` defines `const estimate = (m) => estimatePrompt(m, preset.connectionPin !== null)` once and uses it at all 6 calls.
   - **N2.** `src/ts/process/mcp/delegateSink.ts` drops `model` and gains `request(rest: PresetRequestRest, signal)`. It keeps `maxTokens` and `temperature`, which `subRun` passes in `rest`.
     - `runSendWith` registers `request: (rest, signal) => requestWithPreset(preset, rest, signal)`. The wrapper writes its four keys after the spread.
     - `subRun.ts` calls `(deps.request ?? sink.request)(rest, root.signal)` with no `staticModel`. `SubRunDeps.request` takes the sink's type, and the import goes.
   - Tests: T2.2, T2.7, T2.7b, T2.12-T2.12e, T2.14, T2.16, T2.18-T2.20, T2.20c, T2.20c-i, T2.25, T2.27.
6. **UI.**
   - `UtilityScreen.svelte`: refusal text, `utility-compact-manage`, and a "Fix in manager" button when `fixPresetId` is set.
   - `ManagerPresetConnection.svelte` and `ManagerPresetSamplers.svelte`, mounted with one line each in `ManagerPresetEditor.svelte`.
   - **The select is not bound to `preset.connectionId`** (DO NOT list). A pick writes `connectionId` and `connectionLabel`. "Use global setting" deletes the four pin keys; it never assigns `''` or `undefined`.
   - Quick Chat uses `notice`.
   - Locales.
   - Tests: T2.17, T2.18b, T1.12.
7. **Handoff.** `STAGE_HANDOFF.md` with the site table (including §4), the §2 enumeration and the mutant results.

## Expected files

**New:**
- `src/ts/process/utility/presetConnection.ts`
- `src/lib/Manager/ManagerPresetConnection.svelte`, `ManagerPresetSamplers.svelte`
- tests: `presetConnection.test.ts`, `presetPin.svelte.test.ts`, `presetPinCompact.svelte.test.ts`, `ManagerPresetConnection.svelte.test.ts`, `ManagerPresetSamplers.svelte.test.ts`, `utilityCallerScan.test.ts`

**Changed:**
- `request.ts`, `secretKey.ts`, `shared.ts`, `anthropic.ts`, `google.ts`, `openAI/requests.ts`, `usageCapture.ts`
- `taskPreset.ts`
- `connectionUsers.ts`, `connectionEditor.ts`, `connectionUndo.ts`, `ConnectionCard.svelte`, `ConnectionsShellPage.svelte`
- `utilityConversation.svelte.ts`, `subRun.ts`, `mcp/delegateSink.ts`
- `UtilityScreen.svelte`, `ManagerPresetEditor.svelte` (2 lines)
- `en.ts` plus 7 locales
- extended tests: `request/tests/utilityOverrides.test.ts`, `utility/tests/hybridMemorySend.svelte.test.ts` or its harness, `subRun.svelte.test.ts` (sink fixtures at :374, :636, :638, :652, :662, :702)

`connections.ts` is not edited (E8).

## Invariants and compatibility

- **Invariants 1-8** carry over. Invariant 7 now also covers:
  - the `delegate_task` sub-request
  - every token count of a pinned send, the recall included
  - no stored `header::` line on a pinned request (MC-13480)
- **Invariant 9.** "No pin" is `connectionId === undefined` in `pinOf`, the resolver, `presetConnectionState`, `validateTaskPreset` and the editor, so memory and the saved form agree.
- **Invariant 10.** No host-facing export carries a `Connection` or key material.
- **Upstream: no visible change.**
  - The keys are fork-only and left out of `.bin` with the named warning (`backuplocal.ts:358-359`; MC-774).
  - There is no upstream port, so the MC-2341, MC-2976 and MC-4470 triage rule does not apply.

## Acceptance scenarios

A9, A10, A10b, A10c, A11, A12, A12b-d, A13 and A25 carry over.
- **A25 (amended).** Also covers the memory recall of a bound Hybrid send, including a mid-send connection delete.
- **A10d.** The sub-request carries the preset's sampler and thinking overrides.
  - The pin half holds only by construction (one wrapper), and is unreachable: `pureToolsAllowed` is false for `reverse_proxy` and `xcustom` (`utilityConversation.svelte.ts:1635-1640`, `pureToolsGate.ts:20-21`).
  - There is no pin test (E9).
- **A12e (MC-13480).** In each pinnable format:
  - A pinned request sends no `header::` line, whether global or the model's own.
  - Body lines still apply.
  - Unpinned requests are unchanged.
- **A12f.** `connectionId: undefined` behaves as global before and after a save round trip.

## Required tests

**Base and status.**
- The pre-fix base is 5b6ca3dbd. The 2274 rows still fail there and map as in §1.
- Every reproducer is DESIGNED, NOT DEMONSTRATED.

**Fixtures (MC-329).**
- connections from `addConnection`
- in-place preset writes
- the real `deleteConnection`, `connectionUndoAction` and `importableTaskPresets`
- global additional parameters as the settings editor stores them (`[key, value]` pairs)
- custom-model lines as its editor stores them (one newline-separated `key=value` string)

**Carried.**
- Reproducers: T2.1, T2.1b-d, T2.2, T2.4-T2.7b, T2.8-T2.12d, T2.14, T2.16, T2.18-T2.22, T2.24, T2.25, T2.26c.
- Guards: T2.3, T2.13, T2.26, T2.26b.
- Diagnostic: T2.18b, T2.23, T2.28.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T2.15 (amended) | A12b, A12f, §3 | diagnostic | Rows (1)-(5b), listed after the table. | plain db; `addConnection` key `sk-T215` |
| T2.20c | A25 (N1) | regression reproducer | Gemini global with `googleClaudeTokenizing` on; a bound Hybrid assistant (`createAssistant`, `setAssistantMemory(id, true)`) whose `reverse_proxy` preset is pinned to conn-2; memory from an earlier real send; the new message shares a rare term with it, so the ranker scores a unit (E3, `memoryRecall.ts:133-161`). Assert 0 `tokenizeNum` calls and 0 `generativelanguage.googleapis.com` fetches. Control: unpinned, at least 1 recall `tokenizeNum` call, before and after. **Base:** the recall counts globally (`:1861`) and posts `:countTokens`. | `hybridMemorySend` harness |
| T2.20c-i (E1) | A25 interleave | regression reproducer | As T2.20c, with `getModelContextLimit` mocked (as T2.7b) so the auto compaction runs; its fetch mock runs the real `deleteConnection(conn-2)`. Assert, across the send, 0 `tokenizeNum`, 0 Google fetches, and the main request refusing `pin-missing`. **Base:** global counts. | as T2.20c |
| T2.12e (E2) | A10d, overrides only | regression reproducer | Preset model `claude-3-7-sonnet-latest`, with `thinking_tokens` and no `claudeThinkingOnByDefault` (`providers/anthropic.ts:286-297`; the coder confirms `pureToolsAllowed`). Global `thinkingType: 'budget'`, `thinking_tokens` > 0, `top_p` 0.9. Preset `topP: 0.5`, thinking off. The reply calls `delegate_task`. Assert sub-request `top_p` is 0.5 and `thinking?.type !== 'enabled'`. **Base:** 0.9 and `'enabled'`. | `subRun` harness, real request, fetch stub |
| subRun guards | N2 | compatibility guard (passes before and after the fixture change) | Sinks use `request:`. The `:662` check reads the `rest` that `deps.request` receives: `useStreaming: false`, `blockPlugins`, `usagePurpose`, `maxTokens`, `temperatureOverride`, and no `staticModel` (E9). | existing |
| T2.27 (amended) | §2 | diagnostic (source scan) | §2 targets, counting identifier references. **Base:** `subRun` references, 2 literals, 3 `staticModel:`. | source |
| T2.29 (E4) | §3 | diagnostic; equal by construction, no reproducer claim | A pass-through `vi.mock` spy at the builder captures `customURL`, `modelInfo.internalID` and `modelInfo.format`. They equal `pinnedTargetIdentity(getDatabase(), aiModel, preset).target` for each allowed T2.15 row. | `addConnection` |
| T2.30 | A12e | regression reproducer, one row per format F (OpenAICompatible, Anthropic, GoogleCloud) | A `reverse_proxy` preset pinned to conn-2 with `proxyFormat: F`; global `customAPIFormat: F`. `additionalParams`: `header::X-Proxy-Token`, `header::Cookie`, `metadata.tier=gold`, and for Anthropic also `header::anthropic-beta=custom-beta`. Sent with the real `requestChatDataMain` in the wrapper's shape, with a fetch stub. Assert: no `X-Proxy-Token` or `Cookie` header (case-insensitive); `anthropic-beta` lacks `custom-beta`; the body has `metadata.tier`. **Base:** the pin is ignored and builder F sends the headers to conn-1, so the header assertion fails in each builder. | `utilityOverrides` harness; `addConnection` conn-1, conn-2 |
| T2.30b | A12e, model lines | regression reproducer | A pinned `xcustom:::m` (OpenAICompatible) with lines `header::X-Model-Token=m1` and `foo=bar`. Assert no `X-Model-Token` header and a body `foo`. **Base:** the header is sent. | as T2.30, plus a custom model |
| T2.30c | A12e, unpinned | compatibility guard (passes before and after) | The T2.30 parameters with no pin, each format: all headers and the body line are present. | as T2.30 |
| T2.17 (amended) | A12, invariant 9 | diagnostic | Adds: after "Use global setting", `Object.hasOwn` is false for all four keys; a `''` pin shows "Missing". | editor |
| T2.11b | A12d, invariant 9 | compatibility guard (passes before and after: base counts no presets) | A preset blanked to `''` by the real `deleteConnection` is listed under no connection, including a later one that reuses the id. | `addConnection`, `deleteConnection` |

**T2.15 rows.**
1. A custom model missing from `db.customModels` gives `mismatch`.
2. A `db` argument other than `getDatabase()` is the one read.
3. `pinOf` is null for a missing key and for `undefined`, and non-null for `''`, `null` and `5`.
   - (3b) `{ id: 'conn-2', proxyRequestModel: undefined }` resolves `ok` with the global request model.
4. `{ connectionId: undefined }` round-tripped through the codec's `toPlainJson` (`normalize.ts:35`) reads `'global'` both times. `validateTaskPreset` flags it neither time.
5. No `pinnedTargetIdentity` result has a `conn`, `key`, `keyWrapped` or `field` property at any depth, and its JSON lacks `sk-T215`.
   - (5b) An unpinned preset gives `{ kind: 'global' }`.

## Mutants to kill

All 2274 and r1 mutants carry over, except as changed below.

| mutant | killed by |
|---|---|
| The recall `countTokens` omits the local flag | T2.20c |
| `estimate` is keyed on the live `presetConnectionState` (r1 row 2; T2.7b dropped per E1) | T2.20c-i |
| `subRun` reaches `requestChatDataMain`, directly or through an alias, with `staticModel` | T2.12e, T2.27 |
| The sink's `request` calls `requestChatDataMain` directly | T2.12e, T2.27 |
| `pinnedEntry` reads `getModelInfo` or `getDatabase()` | T2.15 (2) |
| r1 row 6 "the gate recomputes" is EQUIVALENT under T2.29: one `getDatabase()` (E4). It is replaced by "the gate takes `internalID` from `db.customProxyRequestModel` despite the pin's value" | T2.24 (a) |
| `pinOf` or the resolver copy uses `Object.hasOwn` | T2.15 (3), (4) |
| Rule 1 rejects an `undefined` proxy field | T2.15 (3b) |
| `pinnedTargetIdentity` returns or spreads the entry | T2.15 (5) |
| "Use global setting" assigns `undefined` (bound select) | T2.17 |
| **MH1a, MH1b, MH1c:** the filter is missing at `openAI/requests.ts:623`, `anthropic.ts:439` or `google.ts:521` | the T2.30 row for that format |
| **MH2:** the filter only runs for `reverse_proxy`, not for the model's own lines | T2.30b |
| **MH3:** the filter drops body lines too | T2.30 body assertion, T2.30b |
| **MH4:** the filter ignores `connectionPin` and filters every request | T2.30c |

## Locale keys

The r1 key list is unchanged:
- `utility.refusalPresetDamaged`, `utility.refusalPinMissing`, `utility.refusalPinMismatch`
- `utility.pinUnknownConnection`, `utility.pinRefusedAtSend`, `utility.fixInManager`
- `utility.manager.connection.*`, `utility.manager.samplers.*`
- `connectionsUsedByTaskPresets`, `connectionsTaskPresetUser`

New draft value for `utility.editor.globalSettingsNote` (MC-13480): `Anything left on "Use global" uses your global settings. Additional parameters still replace the values set here, but a preset with its own connection never sends their header lines.`

The coder checks the copy with `ui-copy`. The translator writes the 7 locales in this PR (MC-058).

## Risks and trade-offs

- **Carried from 2274:** credential routing, target identity, summaries follow the preset, refusal cost, a stale `connectionLabel`.
- **`DelegateSink`.** A future sink owner must build `request` from its own `PresetCopy`.
- **Recall counts.** They are local under a pin, so the Google fit can be slightly off (MGR-R8).
- **Header filter.** A pinned proxy that needed a global header line, such as an auth header, fails there. That is the ruled cost of MC-13480; the credential belongs in the connection's key.
- **Restore.** A numbered-backup restore also uses `commitStore2Import` (`storeRestore.ts:478`), so it blanks pins under the 2274 import rule. That is MGR-R1's accepted cost.
- **Parallel M3 and MT (E10).**
  - All three add `utility.manager.*` keys in the same objects of 8 locale files; the conflicts are textual.
  - If M2 merges first, its components ship without `data-part` and MT covers them. If MT merges first, the M2 coder adds parts and updates `MANAGER_PARTS` in the rebase.
  - Theme coverage is a pack-only gap (MC-3638).
  - `ManagerScreen.svelte` is untouched.
- **#2193 overlap.** At `request.ts:715-729` it is two condition lines.
- **Known limitation, unpinned counts (2274 :130; E7).** The global tokenizer counts:
  - the prompt
  - the settle estimate
  - since B1b, the memory recall of an unpinned bound Hybrid send (`:1861, :1866`)

  With a Gemini global model and `googleClaudeTokenizing` on, earlier-conversation text reaches the global Google account. MGR-R8 covers pinned presets only.

## Finding dispositions

**ADDRESSED:**

| finding | addressed by |
|---|---|
| E1 | T2.20c-i and the mutant row |
| E2 | the T2.12e fixture |
| E3 | T2.20c rare term and control |
| E4 | T2.29 fields; row 6 EQUIVALENT and replaced |
| E5 | `pinnedTargetIdentity` |
| E6 | Summary, §1 |
| E7 | Risks, known limitation |
| E8 | §3 `storedConnections`; O-a closed |
| E9 | A10d; subRun guard wording |
| E10 | Risks |
| Advisor target 1 CHANGE | §3, invariant 9, T2.15 (3)-(4), T2.17, T2.11b |
| Advisor target 5 CHANGE | §3, invariant 10, T2.15 (5) |
| NEXT 2 | §4 |
| NEXT 4 | §3 (bounded reading: bodies byte-identical, conditions guarded) |
| DO NOT list | select not bound; `utilityOverrides.test.ts` extended; T2.12e and T2.29 claims bounded; no scale changes; no downgrade work |
| MC-13480 | §4, A12e, T2.30-T2.30c, MH1-MH4, class (d), note value |

**Not adopted or deferred:**
- **NEXT 3** goes to Gate 2 as a review check: no writer assigns `''` or `undefined` to `connectionId` outside the cascade, Undo and import.
- **Target 3 optional belt** (refuse a pin with no `staticModel`): not adopted. The `Omit` rest type and T2.27's single `staticModel:` already hold the pair. Gate 1 may ask for it.

## Premises

**REOPENED r2:**
- `shared.ts:52-82, 98, 107`
- `openAI/requests.ts:61, 623, 1005`
- `anthropic.ts:86, 438-442, 501, 639-640`
- `google.ts:521`
- `responses.ts:632`
- `request.ts:680-781`, and the §4 callers (grep, COMPLETE for non-test `src/ts/process/request`)
- `subRun.ts:46-82`
- the sink literal (`:1645-1662`)
- `delegateSink.ts` in `src/ts/process/mcp/`
- `normalize.ts:11, 57-60, 94`
- `taskPreset.ts:57-63`
- `utilityOverrides.test.ts` exists
- `providers/anthropic.ts:94, 286-297`
- `commitStore2Import` callers `storeRestore.ts:478` and `backuplocal.ts:3932`

**REOPENED r1:**
- §1 and §2
- `pureToolsGate.ts:21`
- `memoryRecall.ts:86, 157`
- `modellist.ts:831, 882-897`

**INHERITED FROM GATE 1 r1:**
- `connections.ts:160-163, 221-231, 287-293`
- `memoryRecall.ts:133-161`
- the toolLoop scan
- `subRun.svelte.test.ts:363`
- `anthropic.ts:405-408`

**INHERITED FROM 2274:**
- the builder key, URL and format sites
- `getEffort`
- penalties
- `tokenizer.ts:240`
- `'tik'`
- tool rounds reusing `arg`
- the cascade
- `AsIs` windows

## Open items

- **Product questions:** none. MC-13480 covers headers; MGR-R8 covers N1; MGR-R1 and MC-13375 cover N2.
- **O-b.** The coder lists the reused sampler label keys in the handoff.
- **O-c (Orchestrator).** Place this file at `Agents/stages/2288/PLAN.md`.
- **O-d (lane A).** Does #2194's pinned identity hash `connectionId`? #2193 `requestTargetIdentity` must take the preset to see a pin.

## Artifacts

Scratch only: this file (edited in place) and `uc.diff` (r1). No repository writes. Size about 26.5 KB, above the ~20 KB target: §4 and the new test rows are the growth; r1 text was compressed by reference.
