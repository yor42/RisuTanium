### MC-15360 — Port the write guard and the project hooks to Linux under pwsh; the laptop runs with hooks off until it merges, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling recorded in the body of #2733 ("Port it, and turn hooks off on the laptop meanwhile"). Until the port merges, the Kubuntu lane B laptop runs with `disableAllHooks` in its own user settings. The guard stays an honest-agent guard: parity with Windows, no tightening, and no existing denial weakened.

### MC-15361 — A Linux CI job runs the guard's test suite, only on PRs that touch the guard, the hooks or CI, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option "Add it in this PR"), amended the same day (AskUserQuestion, recommended option "Only when guard/hooks/CI change"). A `write-guard` job on ubuntu-latest runs `pwsh -NoProfile -File .claude/scripts/test-write-guard.ps1`. It runs when a changed path is under `.claude/scripts/`, is `.claude/settings.json` or is under `.github/` (a change made only of Markdown stays light), and in every doubt case. The CI gate requires it to succeed when it should run and to be skipped otherwise. Offered "Not in this ticket, build later" and "Never / not wanted"; then "Every PR" for the trigger.

### MC-15362 — The statusLine command is ported in this PR; the risutanium-lsp marketplace path is left as it is, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, option "Include statusLine in this PR"; the recommended option was "Not in this ticket, build later"). The `statusLine` command in `.claude/settings.json` moves to a form that works on Windows and Linux. The `extraKnownMarketplaces.risutanium-lsp` Windows path serves a disabled plugin and is not changed.

### MC-15363 — macOS and other hosts stay outside the guard's target and fail closed, 2026-12-22

Kind: scope cut

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option "Fail closed, not in this ticket"), corrected by the maintainer the same day: macOS is outside the guard's current target because there is no Mac in the setup, and it is low priority. On macOS and any other host that is neither Windows nor Linux, every guarded subagent Write/Edit stays denied, as before #2733. Follow-up #2738 was closed as not planned and is reopened when a macOS guard is actually needed.

### MC-15364 — The guard refuses a checkout on a case-insensitive filesystem on Linux, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). On the POSIX path family, when a checkout root's `.git` also resolves as `.GIT`, the guard denies every guarded write with "Case-insensitive checkouts are not supported." It applies whenever the checkout root folds case (vfat, exFAT, ntfs3 mounted with nocase, and WSL drvfs directories without the case-sensitive flag), where case-variant paths would otherwise slip past exclusions that Windows enforces case-insensitively. Offered "Accept as known limit".

### MC-15365 — WSL counts as a supported Linux host, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). Claude Code under WSL reports Linux and gets the same rules. A checkout on a Windows drive under `/mnt/` is refused by MC-15364 when its root folds case; a root with the case-sensitive flag is not refused, and case-folding subfolders below it fall under MC-15369. Offered "Not in this ticket, build later".

### MC-15366 — On Linux the subagent start text also names the temp folder the hook sees, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, option "Include in this PR"; the recommended option was "Not in this ticket, build later"). The SubagentStart identity context on Linux adds the validated temporary root the guard uses for scratch writes (from TMPDIR, else `/tmp`). The Windows text is unchanged.

### MC-15367 — The owed laptop row adds diagnosis steps, with no code change, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). The Kubuntu laptop row for #2733 adds `readlink -f "$CLAUDE_PROJECT_DIR"`, `findmnt -no FSTYPE,OPTIONS --target <checkout>` and the temp root named in a subagent's identity text, so an all-deny cause shows at once.

### MC-15368 — When Linux resolves no usable temp folder, the identity text keeps the agent's identity and says none is usable, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). The identity context still carries session, agent and role, so registration keeps working, and it says "Hook-visible temporary root on this host: none usable; scratch Write/Edit will be denied." Offered "Fail the whole identity text".

### MC-15369 — A single case-folded subfolder under a case-sensitive Linux checkout is accepted as a known limit, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). MC-15364 checks the checkout root only. A subfolder made case-insensitive below a case-sensitive root (ext4 `chattr +F`, or a mixed WSL layout) is not detected. That needs a deliberate setup, and the guard is honest-agent. Offered "Close it in this PR" (case-insensitive deny-side tree rules on Linux).