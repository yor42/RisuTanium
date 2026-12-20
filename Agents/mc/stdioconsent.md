# MC entries from stdioconsent (#2174 S1 docs + S2 engine)

Block MC-13810..MC-13819 (lane A). Lane A folds these into Maintainer-Context. Sizing: `Agents/stages/2174/SIZING.md`. Rulings are the maintainer's answers through AskUserQuestion on 2026-12-20, unless tagged otherwise.

### MC-13810 — Stdio spawn rights are disclosed, not enforced natively, 2026-12-20

**Maintainer ruling** (SIZING Q1, option a). Native spawn enforcement (S5) is out. The page keeps its shell spawn right; the residual risk of a compromised page is recorded and disclosed. No hard refusals of arguments (Q5) and no pattern-keyed approvals (Q4): approvals stay keyed on the exact spec, with no persisted-format change. Existing approval rows keep admitting silently; a saved server config still asks at its first start (Q6).

### MC-13811 — Stdio consent offers Once, Session and Remember, 2026-12-20

**Maintainer ruling** (SIZING Q2). The stdio prompts offer Remember, Session, Once and Decline. Remember behaves exactly like today's accept (the v1 row in `consent/mcp-stdio-approvals.json`). Session lasts until the page reloads and stores nothing. Once stores nothing. Decline lasts until reload as before. Remember is the default answer; the engine puts it first and the UI session gives it the visible default highlight.

### MC-13812 — Once is literal: it asks at every admission, 2026-12-20

**Maintainer ruling** (Q1 of the S2 plan, "Literal: ask at every use"). Admission runs before the live-entry check, so after Once a later tool call or activity on the same running program asks again. Session is the quiet choice. The UI session may refine this.

### MC-13813 — The disclosure is one plain sentence in the stdio prompts, the Filesystem starter and the wiki, 2026-12-20

**Maintainer ruling** (SIZING Q3, Q7, Q8). Prompt content stays as is, plus one sentence that a stdio program runs with the user's own rights and outside the folder-grant guarantee, best effort, no guarantee. It appears in both stdio prompts, the Filesystem starter and the `docs/wiki` Utility Mode page. The engine session writes the prompt strings and the wiki page; the starter note goes to the UI session.

### MC-13814 — Saved stdio approvals have no revocation screen; a list is a later ticket, 2026-12-20

**Maintainer ruling** (SIZING Q9). Verified at base a443375b4: no screen shows or revokes remembered stdio approvals; only a backup restore clears the workspace rows. The maintainer chose to leave a "remembered programs" list for a later ticket; this stage adds none.

### MC-13815 — Engine and UI are split for the three-choice prompt, 2026-12-19

**Maintainer ruling** (SIZING Q10). This session builds the engine and the minimal functional four-button prompt behind the current alert path; a separate Opus frontend-design session builds the polished prompt and the starter note after the merge.
