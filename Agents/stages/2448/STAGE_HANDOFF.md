# Stage handoff #2448

- Stage: triage of upstream `f7c9b759a..95b12369d` (241 commits: 143 non-merge, 98 merge), findings only. PR: `claude/triage2448`, "Closes #2448", "Refs #2150" (number in the lane A message). Rule named: triage, then port PRs, then a `git merge -s ours` PR with a merge commit (MC-2341, MC-2976, MC-4470, MC-11050).
- Decisions (this session, AskUserQuestion): MC-14270 sionyw stack skipped for good; MC-14271 plugin patchDatabase and embedding API ported; MC-14272 port truncated-generation badge, token breakdown, shared model picker, bookmark sort (others skipped, not rejected); MC-14273 hide-images leak fix with themed placeholder ported, inlay options deferred. Entries in `Agents/mc/triage2448.md`.
- Changed files: `Agents/stages/2448/TRIAGE.md` (every hash in a table, 21 proposed tickets T1..T21, open questions), `Agents/mc/triage2448.md`, this file. No application code.
- Tests: none run (docs only; CI skips `Agents/**`; no CI-covered file imports these paths). Claims come from source reads and `git apply --check` dry runs; independent doc-verifier check in the PR.
- Unresolved: four open questions listed in TRIAGE.md (MCP helper `state`, auto-suggest layout and prompt migration, Voyage floor and tokenizer, small optional ports); tickets filed as #2470..#2493 by lane A; T1 needs an observation of whether the live MCP helper returns `state`.
- Next stage: lane A files the chosen tickets (T1..T21 as the maintainer approves) in dependency order (T3 -> T16 -> T17 serialized), each by its own session; after the ports merge, the `-s ours` PR.
