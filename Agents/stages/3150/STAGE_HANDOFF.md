# #3150 upstream triage up to `c39132e74`: stage handoff, 2026-12-31

PR #3151 (port). The `git merge -s ours` PR follows after its merge.

## Triage (6 commits, `d7eba8929..c39132e74`, upstream 2026.12.244)

| Upstream commit | Disposition |
|---|---|
| `9b20d6629` RapidCBS 0.3.4; allocation message removed | Engine: ported, exact pin. Message removal: skipped, 0.3.4 still throws `alloc budget of 67108864 bytes exceeded` (probed), so `MC-15958` stands. |
| `579415afb`, `37a77f62e` defaults of unset toggles | Ported onto `parser/toggleDefaults.ts` (`MC-17660`). |
| `8712090f5`, `b0e982432` version numbers | Skipped; the suffix moves to `up2026.12.244` in the merge PR. |
| `c39132e74` merge | Nothing to port. |

## Decisions

- Toggle order: user value, author default, type default (`0` or empty), `null` only for undefined keys. The fork's own lookup is used instead of upstream's module-level cache: it follows character, chat, module and preset changes, and runs of a chat that is not selected.
- RapidCBS 0.3.4 waited out the 3-day release age (`MC-17661`). `minimumReleaseAgeExclude` is gone; no package is exempt.
- Between 0.3.2 and 0.3.4 the only Rust change that affects output is `{{metadata::mobile}}`, which now asks the host key `isMobile`; the fork's host answers false, so it stays `0`. The JavaScript glue catches host errors without unwinding the wasm and frees grown memory later. The list of accepted differences in `MC-15955` needs no change.
- #2964 is NOT fixed by 0.3.4 (`AMpril`, `AMugust`); the author plans it for 0.4.0. `rapidcbsHost.test.ts` pins the defect and fails when an engine update fixes it.

## #2911: dev server check (Windows, 2026-12-31, RapidCBS 0.3.4)

Headless Chrome with an empty profile, own port, every outside address blocked; first load and one uncached reload each.

| Command | `rcbs.wasm` | Loader |
|---|---|---|
| `pnpm dev` | one response, 200, `application/wasm` | ready, when called from the page |
| `pnpm dev:server`, empty data folder | one response, 200, `application/wasm` | ready, started by the app's own boot |

The dev server serves the file under its package path, not as `rcbs-<hash>.wasm`; the hash exists only in builds. Under plain `pnpm dev` the app stops before its boot, because a plain web page has no storage, so there the loader was called by hand.

## Install after the merge

`pnpm install` in the main checkout: `@panpka/rapidcbs` 0.3.4 and `tar` 8.2.2.

## Next stage

After the merge of #3151: `git fetch upstream`; from a branch off `origin/main`, `git merge -s ours c39132e74800087086718516d1dd130a71b0fd5b` (record newer commits only after triage), `appSubVer` and `version.json` suffix to `up2026.12.244`, `node util/checkVersionAgreement.mjs`, the dated section in `Agents/Upstream-Merges.md`. Merge that PR with a merge commit.
