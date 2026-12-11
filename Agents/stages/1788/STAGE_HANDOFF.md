# #1788 STAGE_HANDOFF (2026-12-11)

**Completed:** measurement-only PR (`Closes #1788`): `Agents/Findings-2026-12-11-1788-sanitize-counters.md`, `Agents/mc/1788.md` (MC-10670..10672), this file. No application code.

**What was learned (nothing decided):** MEASURE build of `688e8407e`, Note 9 phone 1, 400-message fixture. A cold open from Home makes 31 sanitize calls (30 rows, 1 `<risu-style>` `parse` call), 0 repeated inputs, 721 ms (718-744, n = 3). A warm open makes 92 calls (30 rows, 2 `parse`, 60 empty-string placeholders), about 714-719 ms (631-755, n = 6); within the open only the empty inputs and one duplicate 160,599-character `parse` input repeat; across opens 24-25 of 30 row inputs and both `parse` inputs repeat an earlier open's input; 5-6 rows differ each time (cause unidentified). Rows cost 14-17 ms per call (about 2 ms per 1,000 characters); batching would not help. Recommendation: a narrow code ticket (dedupe the duplicate `parse` call; a bounded per-input memo for warm re-open after the 5-6 varying rows are understood; Tier 2 with an `opus-reviewer` gate because it is a sanitizer contract); no batch ticket.

**Changed files:** the three documents above only. Raw data stays in `%TEMP%\risu-b715\1788\` (not committed).

**Tests:** none (docs-only; CI skips Markdown and `Agents/**`).

**Unresolved / limits:** one phone, one fixture, n = 3 cold (Home only) and 9 warm; no profile, so the share of the open is not reconciled with #1773's profile; which caller makes the duplicate `parse` call is not traced.

**Device:** phone 1 lease `r1788-n9` released clean by the reset helper's `end` (end census equals baseline); `android-build` lease `r1788-build` released after the build. No device rows owed.

**Next stage:** none scheduled; starts only after the maintainer is asked.
