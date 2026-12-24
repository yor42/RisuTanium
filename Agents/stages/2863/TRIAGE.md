# Upstream triage, 7 commits: 3bf07ec45..c5c6aa550 (issue #2863)

Fork base: origin/main 34f043794 (2026-12-24). Upstream fetched read-only; `git rev-list --count HEAD..upstream/main` is 7. Three clusters were each read by one reader and independently re-derived by a second agent. Rule for the closing step: port PRs first, then a `git merge -s ours upstream/main` PR merged with a merge commit and recorded in `Agents/Upstream-Merges.md` (MC-2341, MC-2976, MC-4470). Commits are hand-ported, never merged as-is.

| Commit | Change | Verdict | Port ticket |
|---|---|---|---|
| `546b2471e` | RapidCBS as the default CBS parser | ALREADY COVERED (#2842, PR #2858). Differences are deliberate | none |
| `b55148ba8` | merge commit | NOT APPLICABLE: its tree equals the automatic merge of its parents; the tts change in it is `3bf07ec45`, already recorded | none |
| `978655854` | custom HTML onboarding, live CBS updates, floating button HTML | ALREADY COVERED (#2839 PR #2841, #2840 PR #2859) except one hunk: PORT the live refresh of the chat behind an open HTML onboarding (MC-16022) | #2869 |
| `ced3a409f` | version 2026.12.240 | SKIP the version base; suffix only, in the `-s ours` PR | none |
| `76eb848d8` | bounded multi-pass CBS (5 passes) in the regex-script step | PORT (MC-16020, MC-16021). Gates the v0.1.4 parity release | #2868 |
| `c187f3cba` | cold-storage skeletons keep lastInteraction, trashTime, type, lastDate | creating half NOT APPLICABLE; reading half ALREADY COVERED. No port | none |
| `c5c6aa550` | version 2026.12.241 | SKIP the version base; suffix only, in the `-s ours` PR | none |

## Ports

| Issue | Content | Tier | Model | Order |
|---|---|---|---|---|
| #2868 | multi-pass CBS in `process/scripts.ts`, with a size stop | 2 | Sonnet coder, Opus Gate 2 | first: gates v0.1.4 |
| #2869 | refresh the chat behind an open HTML onboarding | 1 | Sonnet | parallel, disjoint files |

## `76eb848d8`: findings

- The fork parses once at the initial parse and after an ordinary replacement, and not at all after `@@inject`, `@@move_top`/`@@move_bottom` or `@@repeat_back` (`process/scripts.ts:runScriptPass`). Upstream's three new tests fail on the fork (verifier, executed).
- Visible today: CBS written by a move, repeat_back or inject shows as raw tags.
- One parser call does not re-parse what `getvar`, `lastmessage`, `previouscharchat`, `file`, `#pure` or `#code` return. Upstream's looped parser and the fork's looped parser gave the same results on the five cases tried.
- Stored text changes under the upstream loop (accepted, MC-16020). Rendering differs less than storage does: chat display and prompt history already parse once before this pass, so only deeper nesting renders differently there.
- No new side effects: `runVar` is never set in `processScriptFull`, so `setvar`/`addvar` do not run; resolved `random`/`roll` output is not re-rolled.
- Growth: N `{{lastmessage}}` in the last message grows about N times per pass (150 to 15,000,000 characters at N=10); self-referencing chat variables do the same. Upstream has no bound (MC-16021 adds one).
- RapidCBS: each pass needs a fresh options object with `subject`, `promptView` and `engineGroup`; the display hook engine matched the fork parser on repeated passes (seven templates).
- Caches: the script cache key is built after the initial parse, so it uses the converged text; no stale-hit path found.
- Cost: about two calls per site for converging text, five in the worst case. No Android timing.
- Move-script `g` flag (#2843): no interaction beyond the reparse running after the move.

## `c187f3cba`: findings

- Nothing in the fork creates legacy character skeletons or cold chat stubs, so the writing hunks have no site. The fork's own skeletons (`store2/codec/stub.ts:stubFromEntry`, `.bin` export) already keep `type`, `lastInteraction` and `trashTime`.
- Import replaces every skeleton with the unit's character and applies the skeleton's state (`legacy/resolve.ts:resolveLegacyCharacter`, `applyStubStateOnRestore`). A group stays a group even from a pre-fix skeleton typed `character`; `lastDate` survives; a post-fix trashed character stays trashed.
- A pre-fix skeleton of a character trashed before archiving restores as not trashed. This is ruled (MC-148 item 2, MC-149 item 4) and matches upstream after its fix. Nothing is deleted.
- With the cold unit missing, the placeholder keeps the skeleton's values, so a pre-fix group typed `character` becomes a character (the group data was in the missing unit).
- Executed by the verifier: 20 existing test files (1016 tests) passed, plus a scratch round trip. No full `.bin` file round trip over these inputs and no native run.

## The `-s ours` PR (after #2868 and #2869 merge)

- `src/ts/storage/database.svelte.ts`: `appSubVer = 'up2026.10.295'` to `'up2026.12.241'`.
- `version.json`: `"0.1.3-up2026.10.295"` to `"0.1.3-up2026.12.241"`. If the v0.1.4 base version has moved by then, keep that base and change the suffix only.
- `appVer`, `tauri.conf.json`, `package.json`, Cargo and Android values do not change for this.
- Run `node util/checkVersionAgreement.mjs`. It passed on scratch copies with both edits; it also passes with neither, so it does not catch a forgotten move.
- `docs/wiki/Changes-from-upstream.md` states the current suffix as fact; update it in the same PR.
- New dated section in `Agents/Upstream-Merges.md`; `git rev-list --count HEAD..upstream/main` back to 0. The next range starts at `git log --first-parent c5c6aa550..upstream/main`.

## Evidence

Scratch reports (this PC, untrusted data): `%TEMP%\risu-b715\triage2863\{cbs,cold,ported}-{reader,verify}.md`. No repository application file was changed.
