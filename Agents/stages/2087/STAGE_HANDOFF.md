# Stage handoff: #2087 / #2088 device measurement (storemeasure, docs only)

Date: 2026-12-15. Branch `claude/storemeasure` from origin/main 1330a9029 (includes #2085, #2086, #2073). PR refs #2087 #2088 (never closes them).

## Completed

- Production MEASURE release APK of 1330a9029 built, test-key signed, installed on Note 9 phone 2 (phone 1 was leased elsewhere), synthetic `wide-n9.bin` (505 characters, Wide Chats A/B, Heavy Bench) imported, save-pass meter read through CDP; cases C0 control, C1 put-back then re-entry, C3 create-character taint then revisits, C4 restore overlapping a commit, 5 reps each (C3 over two phases, C4 with a P2e control). C2 (#2072) not run: not reachable from the UI (trace).
- Findings: `Agents/Findings-2026-12-15-storesave-device-measure.md`; raw runner files: `Agents/Findings-2026-12-15-storesave-device-measure-raw.md`.

## Verdicts

- #2030/#2071 put-back re-entry: 0 of 5 whole encodes of the re-entered wide character. Keep the fixes.
- #2072: not reachable by UI, tally `settles 1 taken 0 givenBack 0`. Stay closed.
- #2087: 5 of 5 create reps followed by 3 whole encodes of the wide carried resident (7.4-8.1 s), controls 0-1 per rep; attribution partly confounded. Recommendation: implement (counter first). Maintainer's decision.
- #2088: 0 of 5, premise not exercised. Recommendation: keep as a known limit.
- Side: the #2071 race on a resident re-selection (4 of 10 controls, 1.8-2.6 s); a Heavy Bench whole pass after every put-back re-entry (5 of 5, 0.6-1.2 s). No tickets filed.

## Unresolved / leftovers

- Not compared against a base build before #2073. Stub state inferred from a counter. Library state carried between reps; created "Unnamed" characters were left (the phone was reset with `pm clear` at the end).
- Decisions for the maintainer: whether to open an implement ticket for #2087 (counter first), whether to close #2088 as a known limit, whether S1/S2 get tickets.

## Next

None in this PR. A #2087 implement ticket would start with the commit-path counter named in the issue.
