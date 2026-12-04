# #1266 (T3) S1 evidence: TODO(evidence) items owed before S1

Collected 2026-12-04 by a native investigator from source at origin/main 87f9dc38a (worktree `1266-s1`, clean). Source reading only, nothing executed. Full report: `%TEMP%/risu-b715/1266s1/evidence-report.md`. Paths are under `src/ts/` unless noted. E5 (Note 9 cost, T22) is a device row; E6 to E10 belong to S2 to S4.

## E2: Tauri single-write ceiling (sets HARD_UNIT_BYTES)
Result: HARD_UNIT_BYTES = 4 MiB stands. No write route has a ceiling that a 4 MiB unit reaches.
- Desktop: `storage/tauriDurableWrite.ts:62-74` and `storage/tauriByteTransport.ts:41,120-123`. A body of 4 MiB or less goes as one raw `write_durable` invoke (`src-tauri/src/durable_write.rs:302-315`, no length check). A larger body goes as 4 MiB raw chunks.
- Android: every write is chunked as base64 `write_chunk`, 8 MiB per chunk (`tauriByteTransport.ts:48`). Rust refuses only a chunk over 8 MiB decoded (`src-tauri/src/chunked_io.rs:26,49-60`). A 4 MiB unit is one chunk of about 5.6 MB of text. Nothing limits the total size.
- Node guarded route: the plan's citation is corrected. `store2/backend/node.ts:117-165` writes units with `writeChecked`, which sends one POST `/api/write-checked` (`storage/store/nodeHttpStore.ts:737-775`). That route is behind `authenticatedBodyParsers` with `NODE_BODY_LIMIT_BYTES` = 100 MiB (`server/node/server.cjs:64-68,2527`, `server/node/bodyLimit.cjs:5`). Over the limit, the server answers 413, which the client maps to `Store2PayloadTooLargeError`.
- Read side (a cost, not a failure): the batch read answers `large` for a stored file over 4 MiB (`src-tauri/src/asset_batch.rs:55,58`), and `readUnits` then reads that key with a ranged read (`store2/backend/tauri.ts:253-283`). With its frame header, a unit near HARD_UNIT_BYTES takes this slower per-key path.
- Not in the repository: a reverse proxy in front of a self-hosted Node server may set a lower body limit. The hosted build is private LAN/VPN, and this is recorded as a limitation only.

## E3: older-build `.rtb` restore on "newer"
`drive/rtb/refsFingerprint.ts:49-64` -> `rtbClassify.ts:189-193` -> `rtbVerify.ts:105-118,355-357` -> `drive/rtbRestorePlan.ts:341-344` shows `alertError(language.rtbRestoreNewer(...))`, with the item "the reference rows <list>" cut to 200 characters. `en.ts` key `rtbRestoreNewer`: "This .rtb backup was made by a newer version of RisuTanium and needs ${item}, which this version cannot read, so nothing was restored. Update the app and try again. Your current data was not changed." Nothing is replaced. A2 holds as planned.

## E4: what a fast-forward park shows
The park reason (`fastForward/prepare.ts:929`, sites 1068/1074/1081) is dropped at `saveLoop.ts:1867-1868`. The user sees the generic peer-conflict dialog (`store2/ui/peerUi.ts:151-181`, `store2Boot.peerCommitTitle` "Another tab saved changes. This tab has changes that are not saved.", with `peerReload`, `peerSaveMine` and `peerExportFirst`). There is no key specific to a park. A conversation-page park therefore looks the same as a workspace park. S1 adds no string here.

## E12: is "Bearer <token>" in a response body already scrubbed?
No. `fetchLogRedactor` (`globalApi.svelte.ts:166-178`) removes configured secret values and named JSON fields (`requestLogRedact.ts:140-160,279-295`). The `AUTH_SCHEME` Bearer rule (`requestLogRedact.ts:241`) applies only to header fields. Free text "Bearer abc" in a response stays as it is (`requestLogRedact.test.ts:89-97`). The plan's separate decision-leg Bearer rule (`Bearer\s+\S+` replaced by `Bearer [redacted]`) is required. It lands with the S2 writer (T32).

## E13: two user turns in a row (interrupted turn)
- OpenAI-format requests send them unchanged (`process/request/openAI/requests.ts`). Same-role turns are joined with a newline only in the Mistral branch or for models with `LLMFlags.requiresAlternateRole` (`process/request/request.ts:532,561-590`).
- Anthropic joins them with a blank line (`process/request/anthropic.ts:113-146`).
- Google joins them with a blank line (`process/request/google.ts:271-295`).
- No provider rejects them. The S2 behaviour "the next prompt has no empty assistant entry" (T28) is safe on every provider.

## E14: a config-root `utilityHistoryLimits` on the current or an older fork build
An unknown top-level key travels verbatim. `codec/bodies.ts:13-16` puts every field not in CONFIG_PARTITIONED_FIELDS in the config root. `codec/split.ts:61-72,102-124` copies every own key, and `codec/assemble.ts:125-129,283` defines every key back. No allow-list or schema check drops it. `setDatabase` deletes only `account`. Checked on current main only, which is the "older build" for S1. Dirty marking comes from whole assignment (plan "Dirty tracking"; `writeUtilityLimit` assigns a new `DBState.db` value).

## E15: where the full `.rtb` help string goes
No such string exists today. `lib/SettingsShell/data/BackupChooserSheet.svelte` renders the scope radios (around 153-172). Settings and Partial carry hint notes (`settingsShellDataScopeSettingsHint`, `settingsShellDataScopePartialHint`). "Everything" (`settingsShellDataScopeFull`) has only a label. S1 adds a hint for the Everything radio in the same pattern as its siblings, with the MC-7206 sentence: "A full backup includes your saved Utility conversations, including any file text quoted in them."

## Effect on S1
No product limit changes, so there is no maintainer question. HARD_UNIT_BYTES stays at 4 MiB, with HARD_TURN_BYTES and HARD_SUMMARY_BYTES as the plan derives them. E12 and E13 are input to S2.
