# Lane A handoff, 2026-12-24: durable facts

The tracked part of lane A's working handoff of 2026-12-24 (sections 1, 5, 6 and 7), which is untracked in the main checkout and keeps its own event log. Session ids, account paths and facts already held elsewhere are left out. Unless a line says otherwise, it is the handoff's statement and was not rechecked here. If it disagrees with `gh` or `git`, trust those. Current state: [Live-State](../Live-State.md).

## Rulings in force: where they are recorded

- Public releases, card-facing parity, default-on RapidCBS: MC-15970 to MC-15973, MC-15950 to MC-15959. Move-script `g` flag: MC-15960.
- Plugin-added providers are never refused by guards: MC-14640.
- Temporary caps and the standing permission to stage the next ticket, until 2027-01-03: MC-14890, MC-14891, MC-15077.
- Upstream handling and the approval matrix: [gates](../../docs/workflow/gates.md) and [AGENTS](../../AGENTS.md).
- The handoff's ask list is wider than the matrix's protected-path row. Ask before editing `.claude/settings.json`, `.github/workflows/ci.yml`, `src/styles.css`, `src/lib/Others/Legal.svelte`, `docs/branding/**`, `docs/Terms-of-Services.md` or `docs/Privacy-Policy.md`, and before any outward comment.
- Said only in the handoff: ask before deleting scratch under `%TEMP%\risu-b715`; a scheduled task to revert the temporary caps was set on the previous account for 2027-01-04 and is not visible from the new one, so the revert needs its own reminder or ticket.

## Release

- The v0.1.4 parity release is the maintainer's to approve. Its open items are in [Live-State](../Live-State.md).

## Findings worth keeping

- Card-parity audit headline (an earlier audit on the previous PC; its evidence is not in the repository, so verify before relying on it): the major gap was CBS evaluation (lazy `#when`/`#if`, `call::` inside a false `#if`, opaque `#pure`, millisecond timestamps, as upstream's engine does it). #2858 has since made that engine the default. `{{//}}` comment removal (MC-9480) and date seconds (MC-9110) are fork-local differences that stay unless ruled otherwise. Lua, trigger, regex and sanitizer API parity was found near-complete, with no data lost on round trip.
- The chat shell is opt-in. Making it the default would first need an audit of its effect on card CSS.
- The RapidCBS S5 plan that passed Gate 1 (#2815, now closed) exists only in scratch on the previous PC.
- The upstream hook request drafted under MC-15781 (`Agents/stages/2794/DESIGN.md`) was left for the maintainer to post. Whether it still applies after the default-on port is UNKNOWN.

## Recipes

- **Merge watcher:** poll `gh pr checks` until nothing is pending and `CI gate` is present. Only if `CI gate` **passed** and the head is the reviewed one, `gh pr merge <n> --repo yor42/RisuTanium --merge --match-head-commit <sha>`. Run it in the background. A watcher can die or report a merge already in progress while the PR did merge, so confirm state `MERGED` with `gh pr view` before any cleanup.
- **Before a merge** (in addition to [gates](../../docs/workflow/gates.md#approval-matrix-mc-2744)): the head equals the reviewed head and no protected path is in the file list. A head change after Gate 2 gets a fresh independent re-check; a fresh Sonnet reviewer is enough for a test-only or rename-only delta. Red CI goes back to the PR's session (annotations: `gh api repos/yor42/RisuTanium/check-runs/<job>/annotations`).
- **Cleanup after a merge:** remove the worktree's `node_modules` junction with `cmd //c rmdir` first, then `git worktree remove --force`, then `git branch -D`; check the issue closed and put new issues on board 1. Removal can fail on long file names and leave a partly deleted directory to retry. Fast-forward main and check that the shared `node_modules` was not emptied (count its entries before and after).
- **Known CI flakes and traps:** `EnvironmentTeardownError` after tests passed; `StudioLoreForm.svelte.test.ts` once (#2820). A static `platform.ts` import can cause `window is not defined`; `MANAGER_PART_NAMES` in `src/ts/themePack/areaParts.ts` is a census; `advertisedForAppData.test.ts` scans source text.
- **Devices:** leases through `node .claude/scripts/workflow-control.mjs lease-status --pool note9`, commands through `node Agents/Tools/device-guard/adbg.mjs`, one device subagent per run, Wi-Fi off, `pm clear` at the end. The controller refuses a device dispatch without a `device:` resource and the policy lists only the two Note 9s, so PC rows run inline; a PC resource in the policy is an open governance question.

## Owed

Some rows were later taken up: check #2816, #2855 and the event log before scheduling them.

- Device rows: the #2651 Note 9 visual row (markup list on a proposal card, sheet and module card); Iris batch N9-3 (#2770), a TalkBack note, novel-view delete and the Quick Chat compact toast on desktop; #2455 PC live rows L1 to L10; #2584 PC rows D2, D3, D11 (#2855); the S4 RapidCBS L4 row (#2816); rows of #2306, #2555, #2305 and #2507. The Note 9 onboarding rows of PR #2859 were never run.
- Follow-ups not filed: the "in-place mutants" process item from W2a; S4a-D follow-ups (runner image tag, arm64 sandbox row, bare-host preflight and lock unlink); a seeding and image-push tool ticket. Optional: add the `StudioLoreForm` flake to `Agents/Tools/full-run/flake-list.json`; move the board card of #2111 (closed).
- #2725, #2377 and #2150 stay open as evidence thread and trackers.
- Cleanup on the previous PC (not reachable from the current one): partly deleted worktree directories, scratch and two spike Docker images. Deleting any of them needs the maintainer's approval.
