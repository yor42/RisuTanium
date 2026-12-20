# MC entries from schedswitch (Scheduled runs switch UI, #2393)

Block MC-14040..MC-14049 (lane A). Lane A folds this file into Maintainer-Context.

### MC-14040 — Scheduled-run outcomes show as an in-app toast plus the run's last-outcome line; no system notification, 2026-12-20

Kind: product ruling

**Maintainer ruling.** Asked how a failed, skipped or missed run is told, the maintainer chose "Toast + list line (Recommended)". The report listener shows an in-app toast while the app is in front, keeps a report it took while the app is hidden and shows it on return, and the run's row keeps its last-outcome line. No system notification (MC-13590 stays).

### MC-14041 — The runner status shows under the switch only when it is on and not running, 2026-12-20

Kind: product ruling

**Maintainer ruling.** Asked what Scheduled runs shows for the runner status (MC-13932), the maintainer chose "Only when not running (Recommended)": with the switch on, one line for waiting for the host and one for gave up; nothing while running, since `running` means the boot ended with a port, not a live runner. No host is the existing off-app note.

### MC-14042 — Turning the switch on asks a confirm every time; off does not, 2026-12-20

Kind: product ruling

**Maintainer ruling.** Asked whether turning the switch on confirms first, the maintainer chose "Confirm each time on (Recommended)": the confirm says runs will send messages with the person's keys at their set times, even with the app closed; Cancel leaves the switch off. Turning it off needs no confirm.

### MC-14043 — Refusal copy in this ticket: refused revoke, refused prepare, clock set back, 2026-12-20

Kind: product ruling

**Maintainer ruling.** Asked which typed refusals get copy here (MC-13800, MC-13802 deferred it), the maintainer chose "Revoke + prepare + clock (Recommended)": a specific message for `native-refused` replacing `failGeneric`, a toast for `prepare-refused` and a toast for `clock-changed`. `intake-held` and the sync-owed events stay console-only.

Kind: scope cut (the console-only part only): user-facing copy for `intake-held` and the sync-owed events is deferred, not rejected; the follow-up issue is named in the PR leftovers.

### MC-14044 — A report taken while the app is hidden is held in memory and toasted on return; no engine change, 2026-12-20

Kind: product ruling

**Maintainer ruling.** Asked about an outcome that arrives while the app is hidden, the maintainer chose "Hold in memory (Recommended)" over declining it and draining it again on return. A kill while hidden loses only the toast; the run's last-outcome line remains. MC-13930's delivery contract is unchanged (plan Q1 = A).

### MC-14045 — A run the person stopped (`failed: stopped`) gets no toast, 2026-12-20

Kind: product ruling

**Maintainer ruling.** Asked whether a run ended by the person's own Stop, switch-off or delete is toasted, the maintainer chose "No toast (Recommended)". The row's last line still shows it (plan Q3).

### MC-14046 — The switch confirm is worded per platform, 2026-12-20

Kind: product ruling

**Maintainer ruling.** The maintainer chose "Per platform (Recommended)": on Android the confirm says runs send "even when the app is closed"; on desktop it says "while the app is open" (plan Q5).

### MC-14047 — No runner status line on the read-only page, 2026-12-20

Kind: product ruling

**Maintainer ruling.** The maintainer chose "Hide it (Recommended)": the read-only page, where the runner never starts and the status stays waiting, shows no status line (plan Q4).

### MC-14048 — Session decisions: refusal grouping and the locked-note removal, 2026-12-20

Kind: product ruling

**Orchestrator record** (not maintainer rulings). `prepare-refused` reasons map to five copy groups (key, connection, too large, conversation, generic) and three silent ones (unarmed, paused, no slots), per the plan's Q2. `switchLockedNote` is removed from en.ts and all 7 locales in this PR (Q6). A Wi-Fi window for D1/D3 is asked separately before the device run.

### MC-14049 — Wi-Fi window for the #2393 device rows, 2026-12-20

Kind: product ruling

**Maintainer ruling.** Asked for a Wi-Fi window for the rows that need a native run (D1, D3, the native-owned outcome and the DV rows on the native path), the maintainer chose "Grant for #2393 rows (Recommended)": Wi-Fi on only for those rows, synthetic data, a `*.invalid` connection host and a throwaway key, then off and read back (same terms as MC-13804).
