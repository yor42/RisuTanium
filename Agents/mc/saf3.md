# MC entries from #1920 stage S3 (#2591; block MC-15030..15039)

### MC-15030 — S3: an in-place overwrite whose undo copy can't be kept is allowed with "No undo", 2026-12-22

- Kind: product ruling
- Tag: maintainer ruling (AskUserQuestion, 2026-12-22). Source: `Agents/stages/1920/S3_PLAN.md` OQ-1. Related: MC-13151, MC-8001, MC-8008(3).

Question: on Android a `saf:` file is overwritten in place (`"wt"`), and only the undo copy can recover it if the write is cut off. What happens when that copy can't be kept (the file is over the 5 MiB copy limit, or the undo journal is off)?
Answer (maintainer): **allow, with no undo** (the designer recommended refusing). The approval card shows "No undo" and the in-place warning; a cut-off write can leave the file damaged with no way back. MC-13151's "refuse if the pre-image cannot be saved" keeps applying where a copy is expected: when the journal is on and the file is within the copy limit, a failed copy still refuses the write (MC-8008(3)).

### MC-15031 — S3: Undo while folder access is removed says "Folder access was removed", 2026-12-22

- Kind: product ruling
- Tag: maintainer ruling (AskUserQuestion, 2026-12-22). Source: S3_PLAN OQ-2. Related: MC-13158(3), MC-14733.

Answer (maintainer): **access removed** (recommended). An Undo on a `saf:` folder whose grant is revoked or evicted is refused with "Folder access was removed. Pick the folder again to undo." (final wording by `ui-copy`). MC-14733 (a revoked grant reads like missing) keeps covering tool and run texts.

### MC-15032 — Undo caps never evict pending journal entries, on every platform, 2026-12-22

- Kind: product ruling
- Tag: maintainer ruling (AskUserQuestion, 2026-12-22). Source: S3_PLAN OQ-3. Related: MC-8001, MC-13154, MC-13159.

A `pending` entry (outcome unknown) can hold the only good copy of a half-written file. Answer (maintainer): **never evict pending** (recommended). The size and count caps skip `pending` entries on every platform; the 30-day trim stays as MC-8001 and MC-13159 define it. No format change.

### MC-15033 — #2592 (S4 closeout) is folded into the #2591 PR, 2026-12-22

- Kind: product ruling
- Tag: maintainer ruling (AskUserQuestion, 2026-12-22). Source: S3_PLAN "#2592 fold recommendation".

Answer (maintainer): **include in this PR** (recommended). The PR adds device rows D-13 (second Note 9 `.rtb` restore) and D-22 (Hybrid parity) and the S4 docs, and says `Closes #2591, closes #2592`. If phone 2 is unavailable, D-13 stays owed on #2592 and #2592 stays open.

### MC-15034 — The file-changes tier covers in-place writes to a phone folder, with the warning moved to the tier, 2026-12-22

- Kind: product ruling
- Tag: maintainer ruling (AskUserQuestion, 2026-12-22). Source: `Agents/stages/1920/S3_GATE1_r1.md` F3 / Q1. Related: #2411, MC-13151, MC-7191.

Question: should the file-changes approval tier (#2411: a saved row or "this reply") also cover in-place writes to a `saf:` folder, where the card's in-place warning would then never show?
Answer (maintainer): **yes, warn at the tier** (recommended). Eligible `saf:` creates, replaces and edits run under the tier as on desktop (the tier still requires an undo copy, `keep`). The in-place disclosure of MC-13151 moves to where the tier is turned on (its offer card or settings text); writes that show a card still carry the in-place line.

### MC-15035 — Pending journal entries do not count toward the undo caps, 2026-12-22

- Kind: product ruling
- Tag: maintainer ruling (AskUserQuestion, 2026-12-22). Source: `Agents/stages/1920/S3_ADVISOR.md` A5. Refines MC-15032.

Answer (maintainer): **don't count pending** (recommended). The 50-entry and 50 MiB caps are computed over non-pending entries only, so stuck pending entries never push out normal Undo history or the copy of an unverified write. Disk used by pending entries is bounded by the 30-day trim (MC-8001, MC-13159).

### MC-15036 — An unflushed journal write before an in-place phone overwrite is accepted, 2026-12-22

- Kind: product ruling
- Tag: maintainer ruling (AskUserQuestion, 2026-12-22). Source: S3_ADVISOR A6. Related: MC-9441, MC-13151.

Answer (maintainer): **accept and record** (recommended). A journal write whose file is synced but whose directory entry is not flushed (`flushed:false`, MC-9441) still counts as a kept copy for a `saf:` replace. Recorded residual: for an in-place phone overwrite, a power cut at that moment and during the write can lose both the copy and the file content, not only the undo entry.

### MC-15037 — S3 runs a short Tab S9 smoke with synthetic data, 2026-12-22

- Kind: product ruling
- Tag: maintainer ruling (AskUserQuestion, 2026-12-22; personal-device ask per MC-2776). Source: S3_ADVISOR A9.

Answer (maintainer): **Tab S9 smoke** (the designer recommended a docs line only). Three rows (write, overwrite, cut-off write) run on the Tab S9 (Android 11+) with synthetic data in its own test folder only; no user folder is listed or touched. The Fold 7 is never touched.
