# Stage handoff: #2606 Docker runner spike (precondition of S4a-D)

Branch `claude/dockerspike`, base origin/main `d0b2c0119`. Docs-only. Plan: `Agents/stages/2454/PLAN-S3b-S4a.md` r4, section S4a-D, and `Agents/stages/2454/ADVISOR.md` C8. Rulings: MC-14690, MC-14699; new MC-15640 (`Agents/mc/dockerspike.md`).

## What was done

- The spike was run on this PC's Docker Desktop (engine 29.8.1, amd64, WSL2 kernel 6.18). Findings: `Agents/Findings-2026-12-23-docker-runner-spike.md`, which has the branch table, commands, digests and what could not be measured. Scratch: `C:\Users\yor42\AppData\Local\Temp\risu-b715\dockerspike` (images `risu-spike:amd64` and `risu-spike:amd64-b`, probe, profile, results).
- No application code, Dockerfile or profile was added to the repository.

## Result

- Branch: **(i) fails, (ii) starts**.
  - Debian `chromium` 156 as uid 10001 fails under Docker's default seccomp profile.
  - It starts with "You are adequately sandboxed" under Docker's default profile plus one rule allowing `clone`, `unshare` and `chroot`.
  - That also holds with all capabilities dropped except `KILL`, `SETUID`, `SETGID` and `CHOWN`, a read-only root, `no-new-privileges` and pids and memory limits.
  - `SYS_ADMIN` also works. Debian's setuid `chromium-sandbox` does not.
- PID 1: a Node entry left 60 zombies after 10 kills; tini left 0. The planned tini entry is required.
- Not measured:
  - any arm64 run (package availability only);
  - Pi memory;
  - AppArmor-restricted (Ubuntu 23.10+) hosts;
  - the full runner image.

  The Pi 3 is feasible only with a 64-bit OS, is memory-marginal and is not a supported floor without a measured row.

## For S4a-D's plan (Gate 1 inputs)

- Supervisor items S-1 to S-9 in the findings. The decision-critical ones:
  - **S-3:** `No usable sandbox` is not the only failure text. Detect the zygote failure set, or check `chrome://sandbox` positively, so the failure exits 3 instead of entering MC-15521's restart loop.
  - **S-4:** tini as PID 1.
  - **S-5:** a root supervisor needs `CAP_KILL` to kill the uid-10001 tree once capabilities are dropped.
  - **S-6:** keep the profile on a volume.
- Ship the profile (MC-15640). Pin it to the `moby/profiles` commit it was built from and say how to refresh it.
- The docker-check sandbox-positive row should assert the sandbox text. GitHub's Ubuntu runners are the first AppArmor evidence.
- Base: `node:24-slim` (bookworm) plus Debian `chromium` from bookworm-security. Chrome for Testing (amd64 and arm64) is the fallback, and the Playwright image is not recommended.

## QA-3 (asked and answered)

AskUserQuestion-ready form, as asked on 2026-12-23:

"QA-3 (#2606 Docker runner): The spike ran Chromium as uid 10001 in a container. With Docker's default settings it does not start ('No usable sandbox'). It does start, fully sandboxed, with either (a) a security profile file that is Docker's default plus one rule letting processes create their own namespaces, or (b) the broad SYS_ADMIN permission. Under (b) the root server in the same container also gets SYS_ADMIN. Which does the runner image's example configuration ship?"

- **Security profile (Recommended)** [product ruling]
- SYS_ADMIN, documented [product ruling]
- Not in this ticket, later: bare-host runner first (follow-up 9) [scope cut]
- Never / no Docker runner [product ruling]

The maintainer answered: Security profile (MC-15640).

## Next stage

S4a-D (#2606) build: Tier 2, `opus-reviewer`; Gate 1 on a plan that takes this file, the findings and MC-15640 as inputs. #2606 stays open (this PR is `Refs #2606`). Start only after the maintainer is asked (MC-3621, MC-3622).

## Verification

Independent doc-verifier (fresh native Sonnet, dispatch dockerspike-verify-1): PASS, 24 claims confirmed, 0 wrong, 0 overclaim, 5 unverifiable (digests, sizes, arm64 and web facts). It re-ran 4 rows (default fails, profile starts, Node PID 1 gives 60 zombies, tini gives 0) with matching results. Its two wording notes are folded into the findings. Report: scratch `verify\verify-r1.md`.
