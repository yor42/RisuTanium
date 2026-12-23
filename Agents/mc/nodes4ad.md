# nodes4ad (#2606 S4a-D build) decisions

Block MC-15660..15669, assigned by lane A. Lane A folds these into Maintainer-Context.

### MC-15660 — QD-2: when the Docker runner stops for good, the container keeps the server running, 2026-12-23
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), plan question QD-2 (error behaviour) of the S4a-D build plan. In the `runner` image the server and the schedule runner supervisor share one container under tini. When the supervisor exits on its own for good (unpaired or replaced, MC-15520 exit 4; gave up after repeated failures, MC-15521; sandbox unavailable, exit 3; a refused setting, exit 2), the container entry logs one line naming the status and why, does not respawn the supervisor, and keeps the server running. Restarting the container starts the runner again. Offered "Keep server running (Recommended)", "Stop whole container" (exit with the runner's status, so the restart policy cycles the server), "Not in this ticket, later" and "Never / not wanted". Applies at: S4a-D (#2606).

### MC-15661 — MQ-1: the Docker runner container makes the save folder private to the server at start, 2026-12-23
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), Gate 1 r1 question MQ-1 (security) of the S4a-D build plan. Gate 1 measured that in the `runner` image the save volume's top folder is `755 root` and `save/__password` is `644 root`, so the browser's own user (uid 10001) can read the login credential, the same exposure as a bare host. At container start, the runner entry sets the save volume's top folder to owner-only (0700). The owner stays the same, so MC-14699's "no ownership change" stands; the plain and upstream images, which run as root, are unaffected. Offered "Make it private (Recommended)", "Leave as bare host, document", "Not in this ticket, later" and "Never / not wanted". Applies at: S4a-D (#2606).

### MC-15662 — QM-2: if making the save folder private fails, the Docker runner container runs the server only, 2026-12-23
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), plan r2 question QM-2 (security, error behaviour) of the S4a-D build. If the entry's chmod of the save volume's top folder to 0700 (MC-15661) fails, or the folder still is not owner-only afterwards (for example a mount that ignores permission changes), the entry logs one line saying why, starts the server but not the schedule runner supervisor, and stays up; restarting the container tries again. This matches MC-15660's end state. Offered "Server only, log why (Recommended)", "Start runner with a warning", "Stop whole container" and "Not in this ticket, later". Applies at: S4a-D (#2606).

### MC-15663 — O-2: a stale supervisor pid file after a hard container kill is fixed in S4a-D, 2026-12-23
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), plan r2 open item O-2 (risk R-10). `.supervisor.pid` survives a hard kill (docker kill, OOM, power loss); in the next container the stale pid can name another live process, most likely the new supervisor itself, giving `already-running` and leaving the runner down. Included in this PR: the liveness check also requires that process's command line to name `scheduleRunner.cjs`, with its own test and docker-check row. Offered "Include in this PR (Recommended)", "Not in this ticket, later" and "Never / not wanted". Applies at: S4a-D (#2606).

### MC-15664 — amends MC-15663: the supervisor pid file identifies the process by pid plus start time, 2026-12-23
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), after Gate 1 r2 measured that MC-15663's command-line rule still refuses `already-running` when the stale pid names one of the new supervisor's own threads (threads share the command line; 15 of 210 restart pairs in a mimic). Amends MC-15663's mechanism: `.supervisor.pid` also records the process start time (`/proc/<pid>/stat` field 22), and a live pid counts as a running supervisor only if both the pid and its start time match; the command-line check is dropped. Where the start time cannot be read (Windows, no /proc), today's decision stands. The pid file is transient, so no saved user data changes. Offered "Pid + start time (Recommended)", "Keep cmdline + thread check" and "Not in this ticket, later". Applies at: S4a-D (#2606).
