# Findings 2026-12-12: upstream's 3 new commits over origin/main (#1894)

Findings only. Nothing merged, no app code changed. Base: origin/main `9bd6f811e`; upstream/main `b50f29ab6` (fetched 2026-12-12); merge-base `7be086964`. Evidence: `git log HEAD..upstream/main`, `git diff HEAD...upstream/main`, `git apply --check` of that diff against this worktree, and reads of the fork files named below. Relevant decisions: MC-175 and MC-223 (two-way `.bin` round trip), MC-350 (saved Android data), MC-058 (locales), MC-011 (no release pressure).

## Summary

| Commit | What | Fork overlap | Recommendation |
|---|---|---|---|
| `8f7c1c255` + `b50f29ab6` | One feature, not two: `8f7c1c255` is the PR branch commit, `b50f29ab6` is the merge of PR #1533 (same 6 files, same 143 insertions; `git merge-base --is-ancestor 8f7c1c255 upstream/main` is true). Adds `gpt-5.6`, `gpt-5.6-sol`, `-terra`, `-luna` and a new `max` reasoning effort (stored number 4). | Models: none. Effort UI and plumbing: fork rewrote it (`separateParamBlocks.ts`, `presetFields.ts`), so 2 of 7 files do not apply and the rest are incomplete in the fork. | **Port with changes**, Tier 1 |
| `e4b71ddec` | Reuse one `reqwest::Client`; stop `unwrap()` panic on non-ASCII response header bytes. Touches only `src-tauri/src/main.rs`. | The code it edits no longer exists in the fork: `main.rs` is 5 lines; `native_request` is gone. | **Skip the client reuse; port the header decode only (optional)**, Tier 1 |

No double registration: applying the diff once registers four ids once. Applying both commits as written would conflict with itself (identical hunks), so use the merge `b50f29ab6` only, never both cherry-picks.

## 1. GPT-5.6 (`8f7c1c255` / `b50f29ab6`)

What it does (upstream diff, 6 files, +143/-5):
- `model/providers/openai.ts`: four `OpenAIModels` entries (`gpt-5.6` recommended, `-sol`, `-terra` recommended, `-luna` recommended) with the same flags as gpt-5.5, tokenizer `tiktokenO200Base`, parameters `GPT5MaxParameters`.
- `model/types.ts`: `GPT5MaxParameters = [...GPT5XHighParameters, 'reasoning_effort_max']`.
- `request/shared.ts`: `LLMParameter` gains `reasoning_effort_max`; `getEffort` gets a `supportsMax` argument and `case 4` returns `max`, falling back to `xhigh` then `high`.
- `AllSeperateParameters.svelte`, `botSettingsParamsData.ts`: a "Max" option (value 4) and a clamp from 4 to 3 or 2 when the model lacks it.
- New `request/tests/shared.test.ts` (2 tests).

Overlap with fork changes since the merge-base:
- `openai.ts`, `types.ts`, `shared.ts`: fork touched them (1, 1 and 3 commits); the hunks apply cleanly (`git apply --3way`; `main.rs` and `AllSeperateParameters.svelte` still conflict under it).
- `botSettingsParamsData.ts`: applies only through the 3-way fallback.
- `AllSeperateParameters.svelte`: **does not apply**. The fork replaced the inline `$effect` clamp with `clampReasoningEffort(...)` from `src/ts/setting/separateParamBlocks.ts` (9 fork commits on this file).
- Not in upstream's diff but needed in the fork, because the fork moved the same logic elsewhere:
  - `separateParamBlocks.ts`: `hasReasoningEffort` (line 79) and the option list (line 141) know `reasoning_effort_xhigh` only; `clampReasoningEffort` (line 219) only clamps 3.
  - `studio/edit/presetFields.ts`: `REASON_EFFORTS = [-1, 0, 1, 2, 3]` (line 215) and `WIDEST_MODEL` (line 203) offer no 4, so the Studio preset form could not show or accept Max. What the form does with a stored 4 is not verified here; the port ticket must test it.
- Fork-only model data path: `model/modelData/addedModelsData.ts` builds user-added OpenAI models with `GPT5XHighParameters`. A user can already add `gpt-5.6` from the catalog, with no Max.

Data compatibility:
- Model ids are plain strings in `aiModel`/`subModel`; no schema change. An upstream `.bin` with `gpt-5.6*` already loads in the fork: `getModelInfo` falls through to its unknown-model branch, so the id is kept, nothing is lost, and the picker just does not list it.
- The stored effort value 4 is the compat point. Upstream `.bin` with `reasoningEffort: 4` (or a per-model block with `reasoning_effort: 4`) imports into the fork unchanged (numbers are not validated on import), but in today's fork `getEffort` falls to `default: 'medium'`, so a Max choice silently becomes medium. Porting `case 4` fixes that. Fork to upstream: a fork 4 is a value upstream already reads. No lossy translation is needed (MC-175 holds).
- The `-response-api` variants are generated from the base entries in `modellist.ts` (loop at line 593); the port adds no second registration.

en.ts and locales: none. The Max label is a literal `'Max'`, like `'XHigh'`; no key, no locale parity work (MC-058 not triggered). The existing `max` key (en.ts line 1998) belongs to the adaptive-effort row.

Android and native HTTP: pure TypeScript and data; no Rust, no updater or build impact.

Recommendation: **port with changes, Tier 1** (Tier 2 gates are not needed; no critical contract: persisted value 4 is an existing number field, no format or dirty-tracking change). Smallest coherent port:
1. Take upstream's `openai.ts`, `types.ts`, `shared.ts` changes and `shared.test.ts` as is.
2. Port the UI by hand into the fork's homes: `separateParamBlocks.ts` (`hasReasoningEffort`, the options at line 141, `clampReasoningEffort` 4 to 3 to 2) and `botSettingsParamsData.ts`. Leave `AllSeperateParameters.svelte` as the fork has it unless the clamp edit needs a change there.
3. Extend `presetFields.ts` `REASON_EFFORTS`/`WIDEST_MODEL` with 4 and `reasoning_effort_max`.
4. Decide whether `addedModelsData.ts` should give catalog `gpt-5.6*` the Max parameters (small follow-on; ask the maintainer or keep the hand-listed entries authoritative).
Tests: upstream's two `applyParameters` tests; `separateParamBlocks.test.ts` (options with and without max, clamp 4); `requests.responses.test.ts` (effort 4 on a max-capable model); a `presetFields` test that 4 is accepted; a round-trip check that a block with `reasoning_effort: 4` survives `.bin` export and import. Prove each fails on the pre-port base.

## 2. reqwest client reuse and header decode (`e4b71ddec`)

What it does: a `LazyLock<reqwest::Client>` replaces `reqwest::Client::new()` in `native_request` and `streamed_fetch_inner`; `header_map_to_json` maps each header byte to the char of the same code (Latin-1) instead of `value.to_str().unwrap()`, which panicked on non-ASCII bytes.

Overlap: heavy, and it makes the commit mostly obsolete here. The fork's `main.rs` is a 5-line `alib::run()`; `native_request` does not exist; fetches run through `src-tauri/src/streamed_fetch.rs` (`run_fetch_slotted`).
- Client reuse: the fork's `build_client(policy, lookup, idle)` (line 815) builds a client per request on purpose: a read-timeout per request (`idle_for`), and with a `NetPolicy` the `no_proxy`, `CheckedResolver` and a custom redirect policy (same-origin option). One shared plain client would drop the SSRF-checking resolver and per-request idle timeout, so adopting it is wrong. A cache keyed on (policy, idle) is possible but is a performance change with no measured need and no ticket; skip.
- Panic: the fork's `header_map_to_json` (line 750) already uses `String::from_utf8_lossy`, so it does not panic. It differs from upstream in one way: invalid bytes become U+FFFD, a char above U+00FF; the JS `new Headers(...)` (`globalApi.svelte.ts` lines 3061 and 3473) rejects values with such characters (this is upstream's stated reason). Not reproduced here; the JS side is read from source only.

Data compat: none (response headers only). en.ts: none. Android and Tauri updater: the Rust change would touch the Android build's HTTP path but there is no such code to change; the updater is not involved.

Recommendation: **skip the client reuse**. Optionally **port the Latin-1 header decode** into `streamed_fetch.rs` `header_map_to_json` (one expression, plus one Rust unit test with a non-ASCII byte value asserting every output char is at most U+00FF). Tier 1, low value; it matters only for a server that sends non-ASCII header bytes. Needs the Rust test run; no device row.

## Follow-up ticket proposal (for lane A)

- **Ticket A (recommended): "Port upstream GPT-5.6 models and Max reasoning effort"**, Tier 1, files: `openai.ts`, `types.ts`, `request/shared.ts` (+ new `shared.test.ts`), `separateParamBlocks.ts`, `botSettingsParamsData.ts`, `presetFields.ts` and their tests. No locale change. Closes the silent Max to medium downgrade for upstream backups too.
- **Ticket B (optional, low priority): "Latin-1 decode for response headers in streamed_fetch"**, Tier 1, `streamed_fetch.rs` only.
- The sync record entry in `Agents/Upstream-Merges.md` is lane A's; the client reuse is recorded here as skipped with the reason above.

## Confidence

High: commit identity, file overlap, apply results, the fork's existing code paths (read from source). Medium: that `presetFields.ts` rejects or mishandles 4 (read, not run). Not tested: any runtime behavior; no repository tests were run for this ticket.

## Independent check

`doc-verifier` (dispatch 1894-docverify) returned 7 of 7 claims VERIFIED; its three wording caveats (3-way conflicts on two files, `resolveAdded` before the fallback, loop at line 593) are folded in above. Its own limits: it did not open `build_client`'s body (the per-request call is at `streamed_fetch.rs` line 892, read by the author) and did not cover the Medium-confidence `presetFields.ts` point.
