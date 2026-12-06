# #1401 slash S3a — Gate 2 record (2026-12-06)

Reviewer: fresh native opus-reviewer each round (contracts: draft put-back; window/admission ordering of follow-ups). Full reports stayed in the session scratch folder; this record keeps the verdicts, findings and dispositions.

## Round 1 — [REJECT]

- F1 SUBSTANTIVE: `/setinput x | /preset zz` lost `x` (S1 rule "the last /setinput value becomes the draft on every put-back path"). Maintainer ruling MC-8250: put back from the first `/setinput` on. Fixed.
- F2 SUBSTANTIVE: `/reroll | /preset zz` reported "Already ran: /reroll" although the reroll never ran and was not put back. Fixed: deferred follow-ups are never listed as ran; their segment is recorded.
- F3 SUBSTANTIVE: `writesWhen` read the argument before the pipe filled it, so `/pass rebuild | /memory` discarded the index without `noteWrite` (I2). Fixed (`arg || pipe`).
- F10 SUBSTANTIVE: the failure test's `/model` row cold-loaded the real model list and timed out at 20 s. Fixed (model list mocked; the file runs in about 7 s).
- F4 EDITORIAL: a Stop during the first follow-up post could still park a slot. Fixed (signal checked after `ensureReady`).
- F5..F9 EDITORIAL: known limitations, see the PR body (Stop at an open rebuild or `/model` confirm empties the draft; the `/model` caution prompt mirrors the picker; a typed `/reroll` while busy is refused before the line runs, so no "same reason" notice; "nothing to rebuild" can show when hybrid vectors persist; the hand-back overstated where the new entries are pinned).
- Contract 2 held; mutants M3a.1, M3a.3, M3a.5, M3a.9 rerun independently and killed.

## Round 2 — [REJECT]

- R2-F1 SUBSTANTIVE: the MC-8250 walk-back to the first `/setinput` also put back commands that ran in between (`/setinput x | /send a | /preset zz` posted `a` twice on resend). Maintainer ruling MC-8251: move the start back only over directly preceding `/setinput` or deferred follow-up segments; otherwise R28. Fixed.
- R2-F2, R2-F5 EDITORIAL: known limitations (pipe-fed `/setinput` value lost on a failed line; a deferred `/reroll` before an unknown command is dropped silently). R2-F3 fixed (comment). R2-F4 partly pinned (MF4b, the signal wiring into `postLineFollowUps`, stays unpinned).

## Round 3 — [REJECT] (third consecutive substantive reject)

- R3-F1 SUBSTANTIVE: the walk-back could start at a slashless upstream `setinput x` segment, so the put-back draft was no longer a command line and a resend posted it as chat.
- R3-F2, R3-F3 EDITORIAL: stale comments; dead `setInputAt` field.
- Also reviewed: the rebase onto S4 (#1400): conflict resolution kept both stages' entries; `generatedHelp` skips non-chat entries; `SlashSuggest` computes busy only on the chat surface and reads `isBusyIn` at call time.

## Senior-advisor escalation (three-reject rule)

- Recommendation: fix as is. MC-8251's rule stays; R3-F1 is closed by a postcondition on the draft text (a leading `/` is added when missing), not by a branch on `setinput`. Acceptance evidence: one enumerated property test through the real `sendMain` (474 lines; invariants I1 command line, I2 no request, I3 every earlier segment either put back or named, I4 no `/send` repeated on resend; rule checks R1..R3 computed from the generated kinds).
- Remaining cases dispositioned: the empty pipe on resend (maintainer ruling MC-8252, accepted known limitation); S1 F3 draft concatenation also applies to a failed line's put-back (known limitation).
- Pre-fix run: the property test failed only I1, on the 60 lines whose start is a slashless `setinput`; the three advisor mutants (start always the failed segment; start at the earliest `/setinput` or follow-up; postcondition removed) each fail the predicted assertion.

## Round 4 (targeted remediation review) — [EDITORIAL]

- R3-F1 fixed (verified by execution against the round 3 code); property test not vacuous; `setInputAt` removed; 18 target files, 854 tests pass; svelte-check 0 errors.
- R4-F1 EDITORIAL: the line-state comment still said every field is never reassigned. Applied.
- Gate 2 passed.
