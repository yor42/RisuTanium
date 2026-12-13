# #1961 stage handoff (measure-only Note 9 row), 2026-12-13

- Completed: Note 9 phone 2 measurement of the classic chat list and `SideChatList`; report `Agents/stages/1961/REPORT.md`, raw rows in `Agents/stages/1961/raw/`. No application code changed; the PR refs #1961 and does not close it.
- Decision owed (maintainer, MC-11491 follow-up): close #1961 with these findings (recommended, MC-11612) or ask for a Tier 2 windowing design. The smallest fixes and their tiers are in the report's Recommendation section.
- Unresolved: no 30-row control pass; no chat of thousands of messages (5,000-row cost is an extrapolation).
- Devices: phone 2 reset (`pm clear` via the helper `end`) and its lease `rclassic1961-n9` released clean by census class; the forward on port 6310 removed; Wi-Fi off at the end. The build slot and phone 1 were never used.
