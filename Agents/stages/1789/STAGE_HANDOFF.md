# #1789 / #1790 stage handoff (single stage, closing)

**PR:** branch `claude/1789`, one PR closing #1789 and #1790. No application code ships: the PR adds the findings doc, `Agents/mc/1789.md` (MC-11360, MC-11361) and this file. A row-release change for the shell was built and gated (commit `e8aaa66ef`), measured on the Note 9, and removed again on the maintainer's ruling MC-11361 in the following commit; it stays in the branch history for reference.

## Decisions
- MC-11360 (2026-12-12): warm opens may show row placeholders if that makes the open's tasks shorter.
- MC-11361 (2026-12-13): the shell row-release change is dropped (shell warm open longest task 1.34 to 1.23 s, rows filled 0.6 s later, classic screen not covered); #1789 closes with findings; follow-ups #1979 and #1980 filed.
- #1790: no code; skipping the mount scan moves the style work on the classic screen (Part 1 verdict 1). The shell case is #1980.

## Changed files (net, against `origin/main` 4a832c993)
- `Agents/Findings-2026-12-12-1789-1790-warm-open-remeasure.md` (new; Part 1 classic re-measure and A/B, Part 2 shell change and device result)
- `Agents/mc/1789.md` (new; MC-11360, MC-11361)
- `Agents/stages/1789/STAGE_HANDOFF.md` (this file)

## Tests and gates
- The dropped change: Gate 1 round 2 accept, Gate 2 `[ACCEPT-WITH-NITS]` (editorial only), 28 new tests green, mutants killed by the coder's report. Not shipped, so none of it runs in CI.
- Device: Note 9 phone 1, leases `r1789-n9` (Part 1) and `r1789-n9b` (Part 2), both ended through the reset helper with end census equal to baseline. Raw data in `%TEMP%\risu-b715\1789\run\` and `run2\` (scratch, not committed).
- Docs-only PR: CI skips `Agents/**`; no CI-covered file imports these files.

## Unresolved and next
- #1979: the forced layout at `focus()` in the shell's warm open (0.31-0.47 s profiled).
- #1980: the `cardAnimationHold` A/B with the chat shell on (0.21-0.30 s `getAnimations` self time profiled; #1790 measured only the classic screen).
- Not filed, named in Part 1 verdict 3: the cold open's 1.56-1.72 s `Response.arrayBuffer` continuation (chat data load).
- Driver notes for whoever runs #1979/#1980: in the shell, Back opens the character drawer (avatars carry the character names as `aria-label`); the tap happens inside the open drawer, so a scroll gesture right after the tap lands on the drawer's scrim; a per-frame sampler must be bounded or it keeps the page busy. The probe is `%TEMP%\risu-b715\1789\run2\open2.mjs`.
