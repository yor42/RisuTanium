# S6 PR 2: mutant runs

20 Rust mutants and 25 page mutants, one change each. The Rust ones ran on Linux CI from a temporary branch (a switch per mutant, the test binary run once per mutant, unmutated base green). The page ones ran locally, each file restored and compared.

## Rust

| Id | Change | Result |
|---|---|---|
| K1 | a check stops at the first good place of an object | killed |
| K2 | a place that reads well stays in `bad` | killed |
| K3 | a locked or vanished pack counts as damaged | killed |
| K4, K4b | past the bound a place is dropped; a whole-pack mark goes though not every place was read | killed |
| K7 | Check refuses while something is pending | killed |
| K8 | the final lists are taken from what was known before | killed |
| K9a, K9b, K9c | without the stop for a later format in the view, for a second marker, for a later tree the walk meets | killed; K9a survived first (only a pack index of a later format reaches that guard alone), a row was added |
| K9d | a stop leaves the close able to write | killed |
| K10 | a known bad place that is not in use is forgotten | killed |
| K11 | the begin gives ages | killed |
| Kio, Kend | a loss that could not be written, a walk that ended early, are ignored | killed |
| G-A21e | the begin does not take | killed |
| G-A31 | the sweep writes a loss only after its unlinks (owed by PR 1) | killed |
| C8b | the clean-up stores the places its walk found failing (survived in PR 1; a test was added) | killed |
| Rbegin, Rstep | a changed member of each reply | killed |

## Page

Stage 2a (6): reply fields, command names, the fake's model of `bad` and of a dropped list. Stage 2b (8): G-T1, a sweep after the write-back, a sweep after a pull, G-T2, G-T3, G-T4, G-T5 in two forms. Stage 2c (11): M67, G-K5, G-K6 in two forms, G-K7, G-K9 in four forms, a repair that writes the base's table, M28. All killed.
