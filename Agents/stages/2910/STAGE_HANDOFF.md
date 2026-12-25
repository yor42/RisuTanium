# Stage handoff: #2910, typing lag in the Studio onboarding form

PR #2950, code commit `9c774be21` on `claude/studioq`. Next: #2864 (removed questions and options in Deleted items), a separate PR on `claude/studioq2` from the same session (MC-16337).

## Decisions
- When exactly one text of an object field differs, only that text is assigned to the live value. Any other change still replaces the whole value: rows matched by position could otherwise move held text into another question.
- A differing `id` counts as a structural change.
- One edit reads the property once; the builder, completion and planning share that read.
- The history format, the stored value and the marking for saving are unchanged.

## Changed files
- `src/ts/studio/edit/studioSetters.ts`, `src/ts/studio/history/ownerHistory.svelte.ts`
- Tests: `StudioOnboardingForm.svelte.test.ts`, `studioSetters.objWrites.test.ts`, `ownerHistory.onboarding.svelte.test.ts`
- `Agents/mc/studioq.md`: MC-16330 to MC-16339 (all but MC-16337 concern #2864)

## Evidence
- Gate 1: rejected for its #2864 part only; no finding against this part. Gate 2: approved, no findings.
- 5 tests fail without the fix. Mutants M1 to M8 are killed (M1, M6 and M7a from the coder's logs, the others repeated by the reviewer).
- CI on `9c774be21` is green.
- Phone: one Note 9, debug builds from the Android APK build workflow. Before: `main` `3973843db`, APK sha256 `fb086207d1fa63775920b96cd6c721e07b6f37a374c4c2cd994da313163b0913`. After: `9c774be21`, APK sha256 `8f1062b2fd4d657a7e71b02a976b092ca20b4e99a9da9e0850fd96ecaa2130ac`. 19 runs each, none void. The upper table is the time spent handling one key.

| Field (one key at a time, ms per key, mean / max) | 10 questions | 30 questions | 60 questions |
|---|---|---|---|
| Question title, before | 21.0 / 37.7 | 49.9 / 96.1 | 110.0 / 143.3 |
| Question title, after | 8.4 / 18.6 | 18.2 / 35.3 | 26.5 / 40.2 |
| Option label, before | | 48.7 / 69.2 | |
| Option label, after | | 16.4 / 35.3 | |
| Title outside the questions (control), before | 8.1 / 17.6 | 19.8 / 28.2 | 23.3 / 39.4 |
| Title outside the questions (control), after | 7.2 / 14.5 | 14.9 / 26.9 | 21.3 / 30.3 |

| Fast typing in a question title: key press to next frame, ms, mean of each of 3 runs | 10 questions | 30 questions | 60 questions |
|---|---|---|---|
| Before | 65 / 55 / 38 | 255 / 246 / 298 | 800 / 725 / 628 |
| After | 31 / 16 / 17 | 58 / 45 / 47 | 130 / 107 / 93 |

An earlier run on the other Note 9 with an older build (`af4068244`) gave the same picture before the fix (question title 25.2, 44.9 and 100.9 ms).

## Limits and leftovers
- Adding, removing, moving and opening questions is not faster.
- `oneTextEdit` assumes that no object occurs twice inside one stored value. Gate 2 found no writer that produces that. A new caller of `propField` has to keep it true.
- Known before and after this change: text held in a new blank option can land in a restored blank option when a restore line is applied, because options have no id. Not addressed.

## Next stage
#2864 follows the accepted plan with its amendments; Gate 1 round 2 is passed. Its restore writes go through the same `propField` path and always replace the list.
