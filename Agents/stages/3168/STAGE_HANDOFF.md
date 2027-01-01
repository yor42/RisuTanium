# Stage handoff: release 0.1.8, preparation (#3168)

Written 2027-01-01. This stage prepares the release. The build and the publishing are the maintainer's.

## Done

- Version 0.1.8, Android version code 1008, suffix `up2026.12.244`, in the files that #3154 changed.
- [release-notes-0.1.8.txt](release-notes-0.1.8.txt), and the short comparison with 0.1.7 in [PRECHECKS.md](PRECHECKS.md) section 2: no saved format, server file, package or workflow changed.
- No application code changes in this PR apart from the version.
- One independent review of the PR and of every sentence of the notes: accepted with two wording edits, both applied.
- The maintainer approved the notes (MC-17730). A change of the text needs a new question.

## Known limits, none blocks the release

- Stop during the short request that creates the job on the server can leave that job running, as in 0.1.7 (#3162).
- A reply that holds only thoughts or tool calls has an empty preview (#3167).

## Next stage

1. Lane A merges the version PR last. Main CI on the merge commit must be green, and nothing else is merged before the dispatch.
2. Follow [PRECHECKS.md](PRECHECKS.md) from section 3. Only the maintainer runs the dispatch and publishes the draft.
3. Sections 5 and 6 on the private draft, then section 7 after publishing.

## After publishing (2027-01-01)

- The maintainer published 0.1.8 on 2027-01-01 (UTC). The tag points to `f28dadcd3`, and the public update files equal the checked draft.
- The rows, the draft check and the update offers are in [ROWS.md](ROWS.md), with what did not go straight and what was not tested.
- The server image is published for amd64 and arm64. It was not started.
- No new server pin: the server files have the hash of 0.1.7.
- The wiki names 0.1.8 as the latest release and marks the two known limits of 0.1.7 as fixed.
- Left: Live-State and the fold of `Agents/mc/rel018.md` go through lane A. #3168 is closed after that.
