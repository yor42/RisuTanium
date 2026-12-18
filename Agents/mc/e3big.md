# MC entries for the e3big session (#2111 E3 400k Fold 7 findings; block 13090-13099)

### MC-13090 — e3big: maintainer facts about the 400k E3 run, 2026-12-18

- Tag: maintainer fact (relayed in the session brief; not checked). Date: 2026-12-18. Related: #2111, `Agents/Findings-2026-12-18-2111-e3-400k-fold7.md` section 1.

The maintainer ran the 450,000-entry synthetic file (41,110,218,419 B) on their Fold 7 with the MEASURE variant. The slowness did not reproduce from the visible side. The one pause in the process was another app taking focus from the test build, so the page was hidden. Neither this run's source route and folder nor whether the variant was cleared between the 50k and 400k runs was stated.

### MC-13091 — e3big: reading of the 400k result, 2026-12-18

- Tag: session disposition, not a maintainer ruling. Date: 2026-12-18. Related: MC-13090, MC-13071, `Agents/stages/2111/PLAN.md` 2.4.

905.3 s for 400,000 copied entries (441.8 files/s; 815 files/s over the 490.8 s visible). The page was hidden 82.5 to 497.0 s (414.6 s): 29 to 41 files/s over the span, 3 to 5 times slower in its first minute, then no progress for about 355 s (one source read of 354.8 s, no timer row for 356 s, INFERRED a suspended page; the cause and layer are unmeasured). Visible per-slice read cost 0.11 to 0.27 ms, so PLAN 2.4's "at or below the Note 9's" branch holds at 400k and up to file offset 41 GB. After resume the page-side costs returned to the run's start values and drifted up together (CRC 2.4x by 300k to 400k); no file-count term is visible page-side. Temperature, the real library's content, whether the original run had hidden periods and a second run are untested. #2111 stays open.

### MC-13092 — e3big: header 400,000 against file name 450,000, 2026-12-18

- Tag: session disposition (INFERRED, strong). Date: 2026-12-18. Related: MC-13091, findings section 1.1.

The header counts `plan.assets.copy` and the plan skips same-name, same-size hash assets the target already holds. The first 4.561 GB of the 50k and 450k fixtures are byte-identical (`cmp`), the earlier 50k run wrote them to the same variant profile, and 450,000 minus 50,000 is 400,000. The directory therefore held about 50,000 + entries-done files. To confirm with the maintainer: the variant was not cleared between the runs.

### MC-13093 — e3big: candidate follow-ups named, none created, 2026-12-18

- Tag: session disposition; no ticket created. Date: 2026-12-18. Related: MC-13091, findings section 8.

Named as proposals only: a visible-page guard or keep-alive for `.rtb` restore, tolerance for a suspended page, temperature and clock in the MEASURE log, and a second 400k run with a hand-back line. Each is the maintainer's to decide; none is justified by one run.
