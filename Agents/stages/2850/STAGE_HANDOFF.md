# #2850 stage handoff (2026-12-25)

One stage, one PR (branch `claude/onbundo`). Tier 2. Decisions: MC-16050 to MC-16052 (`Agents/mc/onbundo.md`).

## Design
- A Studio onboarding edit is one `propField` history op: one top-level key of `character.onboarding`. The four texts store the replaced span and hashes of the whole text; `enabled`, `mode`, `fullCustomHTML`, `floatingButton` and `questions` store the value before and after. Turning onboarding on for the first time is a `propSet` of the whole object.
- Undo is refused only when what the step recorded changed meanwhile. Two changes merge only when the second starts where the first ended.
- The history format version stays 2. A build that does not know the op, the property or the label field refuses the record whole and keeps it.
- `OBJ_PROPS.onboarding` journals under an `onboarding` row that no owner holds as a list. It only feeds the restore sheet line.
- Studio has its own editor (`StudioOnboardingForm.svelte`, `StudioOnboardingText.svelte`, builders in `onboardingOps.ts`), loaded on demand by `StudioDetail`. The classic `OnboardingEditor.svelte` keeps its behaviour: a control added to one is added to the other.
- A row named by position (a question without an id of its own, any option) drops held composition text when a list length changes. The position token is computed at each read; storing it brings the defect back on blur during removal.

## Local test runs
Node 26 needs `NODE_OPTIONS=--no-experimental-webstorage`, and running vitest without pnpm's launcher needs `NODE_PATH` set to `node_modules/.pnpm/node_modules`.

## Results
- Gate 1: round 1 [REJECT] (a journal merge could delete a classic question; editor controls not listed), round 2 [EDITORIAL].
- Gate 2: round 1 [REJECT] (held option text could land in another question), round 2 [REJECT] (the same for text fields when two questions share an id), round 3 [EDITORIAL] (commit message wording). After round 3 came a comment, commit message wording, this file, and the fix for the first CI run: the Studio editor's part is named `studio-onboarding-editor`, and `areaParts.test.ts` lists `StudioOnboardingText.svelte` as a component that forwards a part name.
- Folder run before the last fix: 339 files, 7,958 tests passed. After it: the onboarding and affected Studio tests passed. PR CI is the full run on the final snapshot.
- Undo reproducers fail with the previous Studio form. The v0.1.3 parser refuses the new records whole and still accepts older ones. Every mutant is caught except one proven equivalent.

## Open
- #2864: a removed question in Recently Deleted (scope cut MC-16051).
- Not measured: typing cost on very large onboarding HTML on a phone. No device run.
- Next: lane A merges on green CI and removes the worktree.
