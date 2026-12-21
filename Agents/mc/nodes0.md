# MC entries from nodes0 (Node always-on S0 spike, #2449)

Block MC-14370..MC-14379 (lane A). Lane A folds this file into Maintainer-Context. MC-14374..MC-14379 unused.

### MC-14370 — S0 branch outcomes: S1, S2 proceed; S3a is gated by a §3 revision for Utility-conversation delivery, 2026-12-21

Kind: scope cut

- Tag: decisions. Applies the S0 branch table of `Agents/stages/2395/D0-DESIGN.md` §9 to the measured result in `Agents/stages/2449/S0-RESULT.md`. The branch table is the D0 designer's and advisor's; this entry records which row each probe landed on and does not change the table.
- N5-b (i): the attended page **parks** when the runner appends a turn to a Utility conversation (clean or dirty attended page; both attended and runner pages park on any peer change to `utilityConversations`, a fast-forward rule in `fastForward/prepare.ts`). Branch: before the S3a plan, a designer revises D0 §3 (a schedule-owned conversation in its own page unit, or delivery through an intake). S1 and S2 are unaffected. Deferred part: the §3 revision itself; follow-up is the S3a sizing (not yet filed).
- N5-b (ii): schedule, connection and `proxyConnectionId` edits by an attended page fast-forward on the runner (24/24 within about 2 s); task-preset edits park the runner (8/8). Branch: as planned, idle reload covers parking.
- N5-b (iii): a restore parks the runner (`tree-replaced`); the runner writes nothing afterwards and does not reload itself. Branch: as planned; S3a must supply the idle reload.
- N5-d: memory flat and timers on time within the measured window; the bar of MC-14371 is the maintainer's to confirm. Branch: S1.
- Signal check: UNMEASURED (no Docker daemon on the PC). T-0: imports in Node with one build-time define (`import.meta.env`); branch: no change.

### MC-14371 — Proposed P7 memory bar for the 4 GB host class (confirmed by the maintainer), 2026-12-21

Kind: product ruling

- Tag: decisions. Confirmed by the maintainer on 2026-12-21 (the 600/800/20 option, over a tighter 500/700/10 and a looser 750/1000/30). Bar for the headless runner on a 4 GB host (d0design-P7), measured as OS private bytes of the browser process tree, after the first 10 minutes: steady at most 600 MB, boot peak at most 800 MB, growth at most 20 MB per hour over at least 1 h, server process at most 150 MB, and the pair under 1 GB, leaving at least 3 GB for the OS and other services. Measured on an i9 PC (lower bound): 357 MB steady, 477 MB boot peak, +6 MB/h (minified build); the S5 Pi row must re-measure on real 4 GB hardware.

### MC-14372 — The S0 spike's numbers are best-case PC figures with a synthetic library; Docker rows are unmeasured, 2026-12-21

Kind: scope cut

- Tag: constraints. The `docker stop` signal probe and the Chromium sandbox facts for QM-3 could not be run (the PC's Docker daemon was not running; starting it and pulling an image was not done in a scratch-only spike). Deferred part: S1 adds the SIGTERM handler regardless and measures `docker stop` on the image before relying on `CMD`; follow-up is the S1 sizing.

### MC-14373 — Utility-conversation delivery shape is left to the S3a designer, 2026-12-21

Kind: scope cut

- Tag: decisions. N5-b (i) showed every runner delivery to a Utility conversation parks an open attended page (and an attended conversation create parks a clean runner). The maintainer chose not to pick the reshape now: the S3a designer weighs a schedule-owned conversation in its own page unit against delivery through an intake and brings the choice back to the maintainer. Deferred part: the §3 revision, owned by the S3a plan (not yet filed as an issue). Never-wanted options: none named.
