# Upstream triage, 13 commits: 95b12369d..3bf07ec45 (issue #2800)

Fork base: origin/main 57fe2a5ae (2026-12-23). Upstream fetched read-only; 13 commits, 12 distinct changes (`efce99c81` and its merge `3bf07ec45` are one patch). Each cluster was read by one reader and independently re-derived by a second verifier against primary source; all verdicts below were confirmed by the verifier. Rule for the closing step: port PRs first, then a `git merge -s ours upstream/main` PR merged with a merge commit and recorded in `Agents/Upstream-Merges.md` (MC-2341, MC-2976, MC-4470). Commits are hand-ported, never merged as-is. No maintainer decision is open: none of the ports changes a stored shape, `.bin`/`.rtb` data or a locale key.

| Commit | Change | Verdict | Port ticket |
|---|---|---|---|
| `5e1e3963c` | default `chatSessionId` `prompt_cache_key` for GPT-5.6 | ALREADY COVERED: `providerOptions.ts` already sends `prompt_cache_key` (`risu-<chaId>-<chatId>`). Residual: the key is about 78 characters, upstream slices to 64 | folded into #2803 as a check |
| `e312b73f5` | no fetch log on OAuth requests | PORT (MCP OAuth half; the `sionyw.ts` half is NOT APPLICABLE, MC-14270) | #2801 |
| `8c0b47a84` | passthrough stream for fetch-log piping, guards | PORT, guards only (the pump itself is covered by #2670, MC-14899): status outside 200-599, locked body | #2801 |
| `8913552c1` | reset `lastValue` before post-tool stream retry | ALREADY COVERED (`openAI/requests.ts`, `google.ts`) | none |
| `962f3e276` | ignore internal stream keys, `generationInfo` on continue | ALREADY COVERED (fork's `streamCandidates`, `writeReplyGenerationInfo`); cosmetic residual only | none |
| `5e53fba89` | no hardcoded tool `cachePoint`, no `prompt_cache_key` on instruct | PORT, tool half only (`processToolCalls`); the instruct move is not needed (MC-14331) | #2803 |
| `72a9644f5` | `int8shiftAll` gemm-precision for Firefox intgemm8 models | PORT (Tier 0/1; effect inferred from library source, no model translate was run) | #2804 |
| `08e813468` | keep V3 sandbox abort controllers while bridged streams are open | PORT (Tier 1, independent review): the fork has the same defect in `apiV3/factory.ts` | #2802 |
| `1c5c8e916` | Aurora theme `rounded-r-track` selector | NOT APPLICABLE: the fork has no Aurora theme (`risu-aurora`, `risu-slider-track` absent). Carry with the theme if it is ever ported; `src/styles.css` is a protected edit area | none |
| `e7d057786` | pause `saveDb` retries when Sionyw re-login is declined | NOT APPLICABLE: no Sionyw login in the fork (MC-14270); the fork's save loop is `storage/store2/saveLoop.ts` | none |
| `b1ed21bd6` | optional non-account local backup encryption on risuai.xyz | NOT APPLICABLE: the fork has no `cryptokey` code, refuses `encryption.risudat` backups (MC-477) and ruled the sibling `1d7768a28` NOT APPLICABLE (`Agents/stages/2448/TRIAGE.md`); the new `encryptLocalBackup` field is not needed and an unknown field is ignored | none |
| `efce99c81`, `3bf07ec45` | percent-encode the VOICEVOX `audio_query` text | PORT: `tts.ts` interpolates `jpText` raw via `directFetch`; `3bf07ec45` is ALREADY COVERED by the same port | #2804 |

## Ports

- **#2801** fetch log: `logFetch:false` on the MCP OAuth calls (refresh, register, helper, token), guards in `fetchLogResponse.ts`. Security-adjacent (an authorization code was not in the redactor's name list), Tier 1.
- **#2802** V3 abort lifetime. Tier 1 with independent review; guest and host halves share one file and port together.
- **#2803** one GPT-5.6 breakpoint on tool turns, plus a check of the `prompt_cache_key` length against OpenAI's documented limit (docs only, no service probe).
- **#2804** bergamot `files.config` and VOICEVOX `encodeURIComponent`.

## Evidence

Cluster reports and verifier notes (scratch, untrusted data): `triage13/{A-cache,B-fetchlog,C-misc,D-backup-tts}-{triage,verify}-result.md`. Decisive citations are in the table's ticket bodies. The verifier did not run a native or live check; the bergamot effect and the 64-character key limit are unconfirmed.

## Next merge

After #2801 to #2804 merge: `git merge -s ours upstream/main` PR, new dated section in `Agents/Upstream-Merges.md`, `git rev-list --count HEAD..upstream/main` back to 0. The next range starts at `git log --first-parent 3bf07ec45..upstream/main`.
