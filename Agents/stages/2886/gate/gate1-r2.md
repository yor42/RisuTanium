[APPROVE]

# Gate 1, round 2 (remediation check): #2886, plan-v1 plus checklist.md

Scope: only whether F1's closure condition is met and F2 is carried. The rest of round 1 (gate1.md) stands and was not redone. Snapshot: de795f4d7, only `Agents/mc/slownotice.md` untracked. The accepted plan is plan-v1.md as amended by checklist.md C1 to C5.

## F1 (silent `.bin` leave-out had no authority): CLOSED, by option (a)
- MC-16211 now records a maintainer answer, "Leave out silently (Recommended)", as an explicit exception to MC-774 item 2 for this key. Its tag and `Kind: product ruling` now agree, and the field details are marked as not the maintainer's words.
- It also covers the full `.rtb` and sync (kept) and the settings-only `.rtb` (not kept), which matches plan I5, I6, A7 and A8. No plan mechanism or test changes.
- The wrong attribution in the plan and grill is corrected by C1, which is binding over plan-v1.
- What moved the finding: a new maintainer ruling, not a relabel.

## F2 (`PluginSettings.v21` guard goes vacuous): CARRIED
C2 scopes both page-wide input queries, `controlCount` and the 3.0 row's `input >= 1`, to the plugin list box.

## Maintainer questions
Both answered: question 1 by MC-16211, question 2 by MC-16212 (nothing shown while off). None open.

## Advisory items
Taken up: the `allowedDbKeys` pin (C3), `valueNames` as a guard (C4), and T5 asserting the stored `true` first (C5). The ko/ja toast wording note is not in the checklist; it is optional and holds nothing.

## Findings
None new.

## Evidence limits
I read the MC entries and the checklist. The context copied to me at spawn shows the same two questions and answers. I did not see the full option text, so the `.rtb` part of MC-16211 rests on the session's record of it. In MC-16212, "no pings are sent" is the plan's way of doing what the maintainer answered ("Nothing"); it is consistent with that answer.

Gate 2 should check C1 to C5 against the diff.

Artifacts: this file only. Nothing was executed beyond reading.
