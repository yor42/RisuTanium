# #2840 stage handoff: character onboarding UI port

Single-stage ticket; the PR for branch `claude/onbui` closes #2840.

- **Decisions:** `Agents/mc/onbui.md` (MC-15980..15989, MC-15989 addendum). MC-15984 is a scope cut; the follow-up is #2850 (Studio undo history for onboarding edits).
- **Architecture:**
  - `src/ts/onboarding.ts` holds the pure helpers and the cold-pointer readiness check.
  - `src/ts/onboardingChat.ts` holds the chat-variable reads and writes, including the HTML-mode session with its once-only restore of touched keys on the captured chat.
  - `src/ts/onboardingRender.ts` is the coalesced renderer, and `src/ts/onboardingModal.svelte.ts` the open-time target store.
  - The sanitizer is a dedicated purifier pair in the onboarding block of `src/ts/parser/parser.svelte.ts`: the chat config plus four attributes.
- **Tests:** targeted suites green. `pnpm check` is green with a 14 GB heap. Every scratch mutant was killed except M37b, which survives by design.
- **Unresolved:**
  - The Note 9 device rows have not been run: the full custom layout with Back and the chip, a fixed card footer, and the shell entries.
  - Once #2842 (RapidCBS default-on) lands, re-check that onboarding CBS goes through its seam. Only `dispatchParse` routing is involved; no onboarding change is expected.
- **Next stage:** none. A later Studio-undo ticket starts from #2850.
