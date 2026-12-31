# Stage handoff: release 0.1.7, preparation (#3153, PR #3154)

Written 2026-12-31. This stage prepares the release. The build, the check of the draft, the publishing and the update of the own phone follow; the build and the publishing are the maintainer's.

## Done

- `main` at the freeze (`20d4249b5`) is merged; `854cf894b` is the final application code. Every later commit of this branch changes only documents.
- Version 0.1.7, Android version code 1007, suffix `up2026.12.244`.
- [release-notes-0.1.7.txt](release-notes-0.1.7.txt): three independent checks, approved by the maintainer (MC-17670). A change of this text needs a new question.
- [DATA-COMPARISON.md](DATA-COMPARISON.md): what changed in saved data since 0.1.6, checked independently.
- [ROWS-UPDATE.md](ROWS-UPDATE.md): update test on Node, Windows and a Note 9, with 0.1.6 over the newer data and back. The short repeat on the final code is its last section.
- [ROWS-REAL-SERVICES.md](ROWS-REAL-SERVICES.md): tool replies with the real Google Gemini and OpenRouter (#3157).
- Gate 2: accepted with edits, all applied. No finding on the application code.

## Decisions

- MC-17670 only. No other product question came up.
- The Stop fault of the WebSocket route is not fixed here (#3160): it is as old as 0.1.6, touches no saved data, and the setting is off by default.

## Known limits, none blocks the release

1. #3160: with "Local network mode (experimental)" on the self-hosted server, Stop does not end the request to the local model server.
2. Server back to 0.1.6 and then updated again: a reminder deleted in between can still be pushed, at most 24 hours late.
3. A tab of 0.1.6 left open over the update and used to restore a backup does not clear the waiting push reminders and the plugin permissions of the server. The notes ask to reload every tab.
4. Not tested: a scheduled run that comes due in an updated profile, and the `.rtb` of 0.1.7 made on a phone and restored in 0.1.6.

## Next stage

1. Lane A merges #3154 last. Main CI on the merge commit must be green, and nothing else is merged before the dispatch.
2. Follow [PRECHECKS.md](PRECHECKS.md) from section 2. Only the maintainer runs the dispatch of section 3 and publishes the draft.
3. Sections 5 and 6 on the private draft: the asset checks, and the rows A1, W1 and N1 with the published 0.1.6 files. The phone half of #3050 is step 5 of A1 and is still owed.
4. Section 7 after publishing. #3153 is closed only then.

## After publishing (2027-01-01)

- The maintainer published 0.1.7 on 2026-12-31 (UTC). The tag points to `e1d9747aa`, and the public update files equal the checked draft.
- The rows passed: [ROW-W1-N1.md](ROW-W1-N1.md) and [ROW-A1.md](ROW-A1.md), with the update offers on Windows and Android. The phone half of #3050 is done.
- The server image is published for amd64 and arm64. It was not started.
- The server test has the pin of 0.1.7, and the wiki names it as the latest release.
- #3160 and #3161 are fixed on main after the release commit (#3162, #3163). 0.1.7 does not have the fixes.
- Left: Live-State and the sync folder format note go through lane A. The maintainer updates their own phone. #3153 is closed after that.
