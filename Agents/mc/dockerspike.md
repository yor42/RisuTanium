# dockerspike (#2606 spike) decisions

Block MC-15640..15649, assigned by lane A. Lane A folds these into Maintainer-Context. MC-15641 to MC-15649 are unused.

### MC-15640 — QA-3: the Docker runner's example configuration ships a seccomp profile allowing Chromium's namespace sandbox, 2026-12-23
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), plan question QA-3 (security, packaging), asked after the #2606 spike (`Agents/Findings-2026-12-23-docker-runner-spike.md`). The spike measured that Debian `chromium` as uid 10001 does not start under Docker's default settings (`No usable sandbox`), and that it starts with both sandbox layers either with a seccomp profile (Docker's default plus one rule allowing `clone`, `unshare` and `chroot`) or with `SYS_ADMIN`. Offered "Security profile (Recommended)", "SYS_ADMIN, documented", "Not in this ticket, later" and "Never / no Docker runner". The maintainer chose the security profile. S4a-D ships that profile file with the compose `runner` variant, and the readme names it as the way to start the runner in Docker. `SYS_ADMIN` and `--no-sandbox` are not offered (MC-14690, MC-14699 stand). Applies at: S4a-D (#2606).
