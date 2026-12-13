### MC-11660 — #1995: Korean accepted, coverage pages folded into the handoff, E6 and E7 passes approved, 2026-12-13

- Tag: maintainer decision (free-text message in the copyinv session: "you can remove the worktrees, and fold new covetages into handoff. korean looks okay and start E6/E7."). Date: 2026-12-13. Related: MC-11620 (scope and rules of the round, `Agents/mc/copyinv-e45.md`), MC-11630 (E2), MC-11640 (E3), MC-11650 (follow-up, `Agents/mc/copyinv-b2.md`), `#1995`.

**Ruling.**
- The Korean strings of the round are accepted: the 12 strings of #2019 (`Korean for maintainer review` on [its page](../../docs/workflow/ui-copy-coverage-b2.md)) and the earlier Korean tables of the E4 and E5, E2 and E3 pages. No Korean item of the round stays open.
- The coverage pages of the E4 and E5, E2, E3 and follow-up PRs are linked from `docs/workflow/ui-copy-handoff.md` (new section "Class passes since the snapshot"). That is the only change of this PR.
- The local worktrees of the merged PRs (`copyinv`, `copyinv-e2`, `copyinv-e3`, `copyinv-b2`) and the scratch worktree `copyinv-all` are removed. The remote branches stay.
- The passes for class E6 (settings labels and everything else not in E1 to E5 or E7) and class E7 (`help.*`) start now, replacing the "ask before starting them" rule of MC-11650. They run under the rules of MC-11620 (all seven locales in one pass, no `en.ts` edit without the maintainer's answer to an AskUserQuestion, German register Sie where the same flow uses it, the three `pickedAssetLimit` strings left to #2003, Korean reviewed by the maintainer only, no merge waits for the other six locales).

**Not changed.** The Needs review items that were reported and not applied (`chatShellLoadFailed`, the German du blocks and the dead `sidebarUi.modelsFetchError`) stay reported only.
