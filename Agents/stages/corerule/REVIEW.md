[REJECT]

# Review of b89007681e1964194160cbd3594a226c78bea62b (documents only), worktree corerule

## Summary

The core rule reached the documents, and the quotes, links and tokens are sound. The shortening and the new precedence wording changed rules that the PR's purpose does not explain. Six SUBSTANTIVE findings (F1 to F6) and three EDITORIAL ones. All fixes are a sentence or two each. No finding needs a new mechanism. No new-risk hold.

## SUBSTANTIVE findings

All are classification `defect`, class fix-in-this-PR, plan-level: no (no plan document). "Reader" means a reviewer or orchestrator applying these documents, which happens on every ticket.

### F1. The core rule now also overrides older LOOSER rulings (theme packs)
- Files: docs/workflow/gates.md, Core rule: "It wins over every older or stricter ruling and over any sentence in these documents that reads stricter." AGENTS.md: "It wins over older or stricter rulings and documents."
- Contract: the question the maintainer answered says "above older stricter rulings"; CORE-RULE.md says "above older, stricter rulings".
- Wrong: "or" makes every older ruling lose, including looser ones such as MC-3638. gates.md also dropped all three statements that protected MC-3638: "except the theme-pack rule below" (What may block), "The theme-pack rule below keeps its own list of invariants" (point 7), and "(for what a theme pack can do, only as Theme-pack findings says)" (blocks-merge).
- Predicted outcome: a pack that hides the data-loss prompt or a Stop button gets a yes to question 1 or 3 in gates.md, so it blocks. Theme-pack findings (and MC-3639) say it is a known limitation. The review-change skill still states the exception, so the two disagree.
- Correction: "It wins over older rulings and sentences that read stricter." After the three questions add: "What a theme pack can do follows [Theme-pack findings](#theme-pack-findings-mc-3638) instead."
- Closure: both sentences present, in gates.md and AGENTS.md.

### F2. Opt-in changes to saved-data contracts can skip the full gates
- File: docs/workflow/gates.md, Size tiers: "Being near security does not make such a feature Tier 2. Changing a storage format or migration does, and so does weakening a protection against outsiders..." and "Derived: the one review is an `opus-reviewer`'s when the diff changes the code of a critical contract (MC-912)."
- Contract: MC-17061 option text "Storage and migration keep the full gates"; gates.md "Protected, with the full gates: saved data: loss or damage..."; the Tier 2 row lists commit order, dirty tracking and GC/asset lifecycle.
- Wrong: line one names only "format or migration", and line two gives a critical-contract change one review. An opt-in "auto-clean unused assets" that changes GC is Tier 1 by these two lines (no Gate 1) and Tier 2 by the table.
- Also open (brief case 3): an opt-in feature that adds a field to the saved database. "Changing a storage format" does not say whether an added field counts; the table also says "on-device data".
- Correction: "Changing how saved data is stored does (a new or changed saved field, migration, commit order, dirty tracking, GC or asset lifecycle), and so does ..."; and limit the derived line to "the code of a protection against outsiders", or say the Tier 2 cases keep their gates. If an added field should NOT be Tier 2, say that instead; this is a one-line choice for the session or maintainer.
- Closure: a reader gets one tier for the GC case and the added-field case.

### F3. The second and third rejection rules are now Tier 2 only
- File: docs/workflow/gates.md, heading line "**Repeated rejection (Tier 2).**"
- Old text: no tier limit ("Three consecutive substantive [REJECT] rounds, across plan and implementation gates, require senior-advisor").
- Contradicts AGENTS.md ("three in a row require advisor escalation"), the review-change skill and senior-advisor.md, none of which limit it. Not explained by the purpose: opt-in features have one round anyway.
- Predicted outcome: a Tier 1 ticket with three Gate 2 rejections takes a fourth revision with no escalation.
- Correction: delete "(Tier 2)".

### F4. MC-8040 "warn rather than restrict" is gone for everything that is not opt-in
- Files: gates.md, old point 6 and the whole "MC-8040 check (MC-12900)" paragraph removed; `grep 8040` over AGENTS.md, CLAUDE.md, docs and .claude returns nothing.
- Contract: MC-8040 is a standing maintainer product ruling ("warning is fine, but we should not straight up restrict user freedom or other potential genuine use because of potential risk"; "Later stages that add a protection the user did not ask for weigh it against this ruling"). MC-17060 says it supersedes the check "for opt-in features" and "Extends MC-8040".
- Predicted outcome: a design adds an unasked block to a normal, always-on workspace tool. The new "Product restrictions" paragraph only asks it to fill in fields; nothing asks it to weigh a warning first. This reads stricter than before, the opposite of the PR.
- Correction, in "Product restrictions": "Elsewhere too, weigh a warning first (MC-8040); it never weighs against the user's own rules."

### F5. A leaked key or other unchosen harm with no outsider passes all three questions
- Files: gates.md "How a reviewer decides" and the review-change skill (question 2: "Can an outsider do harm ..."); AGENTS.md "Strict:" list, which omits leaked keys.
- Contract: the approved rule "protect people from harm they did not choose"; gates.md "Leaked keys belong here"; CORE-RULE.md point 1 "Leaking keys belongs here"; AGENTS.md "Never read or quote signing secrets".
- State: an opt-in feature writes the provider API key into its debug log or a shareable export in normal use. No outsider acts, no saved data is lost, the app is not stuck.
- Predicted outcome: "If all three are no" it gets one review and one round, then ships; "Only a yes to one of the three questions above holds the change longer". A fix that misses the leak does not hold it.
- Correction: question 2 "Can a key or secret get out, or an outsider do harm through ...?" (gates.md and skill), and add "leaked keys" to the AGENTS.md "Strict:" bullet.

### F6. "When in doubt, take the higher tier" was narrowed
- Files: gates.md "When in doubt whether a change touches saved data or a protection against outsiders, take the higher tier." AGENTS.md: "Doubt about saved data or a protection against outsiders takes the higher tier."
- Old: "When in doubt, take the higher tier" / "uncertain scope or risk takes the higher tier".
- Predicted outcome: doubt whether a change is signing/build pipeline or expensive to reverse (public API or schema) no longer raises the tier. No MC entry or commit message names this change.
- Correction: add "or is expensive to reverse" in both sentences, or restore the old sentence with "Being near security is not doubt."

## EDITORIAL findings (class known-limitation or fix with the above)

### E1. Three sentences disagree on what holds an opt-in feature after its round
- gates.md: "Only a yes to one of the three questions above holds the change longer"; point 4: "only point 2 and defects caused by the latest revision block. For an opt-in or experimental feature this already holds after its one review and one round"; blocks-merge: "a failed acceptance row that normal or occasional use reaches".
- A fix that fails its own check, or breaks something in normal use, holds by point 4 and not by the first sentence.
- Correction: "Only a yes to one of the three questions, or a fix that fails its check, holds the change longer."

### E2. Session and lane A wording lost its label
- The old line "The maintainer decided the rule and its direction for security; the definitions in points 5 and 6 are lane A's wording ... and yield to any maintainer decision" is gone. Points 5 and 6, and the core rule's "Protected" list and "Only the user can make the choice", are unmarked under "This is the maintainer's top rule", although Agents/mc/corerule.md says that list is lane A's. The new intro says only items marked "derived" yield, so these now read as the maintainer's words.
- "The verifier checks the claims that feed a decision" also lost its "derived" mark.
- Correction: mark them "derived (lane A's wording, MC-16771 / MC-17060)".

### E3. MC-17063 overstates "first review rule on security"
- Agents/mc/corerule.md: "the first review rule on security is `MC-912`".
- Commit 7ccb62d8c (2026-10-08) already excluded "security" from the Haiku review tier and sent it to the specialist route.
- Correction: "the first rule that sends a security change to an Opus gate is MC-912".

## The five questions

1. Contradictions: F1, F3, F5 (AGENTS.md list), E1; F2 is internal to gates.md. In records, routing, subscription-first, ownership, project-reference, ui-copy and the other skills and agents, the keyword search showed no sentence that still contradicts the core rule.
2. Lost or changed rules: F1, F3, F4, F6, E2. Checked and kept in meaning: approval matrix (rows identical), "Before an unasked merge", upstream triage, device checks (identical), theme-pack section body, private-data output rule, fixtures, CI shards, flake and red-CI rule, run slots (A/B/C/D, 14 GB, 6 workers, 90 s, 3 hours), CI-skip import check, protected paths, repository discipline. Storage, migration and release rules in AGENTS.md "Compatibility and authorization" are untouched. The worked example removal is deliberate and nothing in the checked files still points to it.
3. Quotes: the four questions/answers quoted, the option texts, the "Not chosen" labels and the chat sentence match the transcript lines at 01:45:39, 01:45:43 and 01:48:11 (the auto-approve question is rightly left to #3052). Lane A's and the session's wording are kept apart in corerule.md. 9c691d01b (2026-10-31), cbc4e39bd (2026-11-20) and e712a3505 (2026-09-20) exist with those dates; MC-912's text and CHORE-552 match. Only E3.
4. Links: a script over 82 Markdown files (changed files, docs/workflow, .claude) checked 406 relative links and anchors; one miss, in docs/workflow/ui-copy-handoff.md, which this PR does not change. Tokens, SUBSTANTIVE/EDITORIAL, follow-up classes, `plan-level`, ACCEPTED / NOT ACCEPTED and `three-reject` keep their spelling.
5. Four cases, from gates.md and the skill:
   - Auto-approve switch, off by default, one warning: decidable. Chosen; misuse is not a finding; Tier 1; one review (Opus if it changes permission-gate code). A danger the warning omits is fixed in the warning.
   - Shared card can turn it on: decidable. Question 2 yes, blocks; protection weakened for people who did not switch it on, so Tier 2.
   - Opt-in feature adds a saved-database field: NOT decidable without F2's fix.
   - Rare double-click race in a normal feature: decidable. Blocks only if it loses saved data or sticks the app; otherwise one line under known limitations.

## Non-blocking improvements (optional)

- Restore "respect settled maintainer decisions and raise new consequences with the maintainer" (Evidence discipline).
- Restore "a record with a missing field goes back to the reviewer" and "a closure condition that proved too weak is corrected" (Blocking record).
- records.md "A materially greater harm that the user did not choose is raised" is narrower than its own reopen-trigger table; "A fired reopen trigger that means unchosen harm ..." would line them up.

## Evidence and limits

- Read: brief-review.md, CORE-RULE.md, Agents/mc/corerule.md, gates-before.md and the new gates.md in full; the path-scoped diff of the other 13 files; MC-912, 2746, 8040, 14550, 14770, 15078; the named transcript lines only.
- Commands: `git log/show/diff`, keyword grep over the files in question 1 (search-based, not a full read of the unchanged documents), a throwaway inline Python link/anchor check. No tests, builds, pnpm or workflow-control. No repository writes; this report is the only artifact.
- Not read: the unchanged bodies of routing, records, ownership, project-reference, ui-copy and unchanged agents beyond grep hits.
- Rebuttals: none supplied.
- Maintainer questions: none required. F2's added-field choice can be asked if the session does not want to settle it.
