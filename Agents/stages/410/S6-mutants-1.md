# S6 PR 1: mutant runs

171 Rust mutants and 9 TypeScript mutants, one change each, seen to fail or not. The Rust ones ran on Linux CI from a temporary branch (a switch per mutant, the test binary run once per mutant, unmutated base green each time). The TypeScript ones ran locally.

| Round | Code | Rust result |
|---|---|---|
| 1a, 1b1 | `5e9eb75ea` | all killed (one is not seen by S6-AGE-SEQ alone, and is killed by its unit test) |
| 1b2 | `70278bfc6`, `352a587cd` | all but `A25-due` and `ret-tips`; the test for `A7` was added after it survived |
| 1c | `8e49683c0`, then `0e0c155d7` | all but `C-used` and `C8b`; test rows for `C-newer`, `G-stray` and `L1a` were added after they survived |
| rest | `9d4d9191b` | `C7`, `C8a` killed |

TypeScript: G-V6 and four forms of G-R5; the begin of the fake (G-O1), a renamed reply field (G-W1), a new record member (G-A5) and the arriving time. All killed.

**Survivors (4)**
- `A25-due` (the due list is kept after a failed record write): equivalent. The remembered failure stops the sweep anyway.
- `ret-tips` (tips not kept by the planner): equivalent. A root the two delete rules can reach is named by another root, so it is no tip.
- `C-used` (the clean-up does not ask whether a pack is used): equivalent. The take of the same look has already removed that pack's age.
- `C8b` (the clean-up stores the places a walk found failing): no test. It deletes nothing; the next Sync stores them as well.
