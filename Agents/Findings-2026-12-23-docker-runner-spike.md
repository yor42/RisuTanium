# Findings 2026-12-23: Docker runner sandbox spike (#2606, precondition of S4a-D)

Refs #2606, #2453. Plan: `Agents/stages/2454/PLAN-S3b-S4a.md` (S4a-D, spike table), `Agents/stages/2454/ADVISOR.md` (C8, NEXT INVESTIGATION). Rulings: MC-14690 (Chromium as a non-root user with its sandbox on; refuse with an operator-doc reason where it cannot start), MC-14699 (one `runner` image, root supervisor dropping Chromium to a non-root user). Supervisor as merged in PR #2784: `server/node/scheduleRunner.cjs`.

Findings only. No application code, Dockerfile or profile was added to the repository. Everything ran in throwaway scratch at `%TEMP%\risu-b715\dockerspike` (`C:\Users\yor42\AppData\Local\Temp\risu-b715\dockerspike`) with synthetic pages only (`chrome://sandbox`). No RisuAI or community service was contacted.

## Result in one paragraph

On amd64, Debian's `chromium` started as uid 10001 under Docker's **default** settings fails with `No usable sandbox`. With a seccomp profile that is Docker's default plus one rule allowing `clone`, `unshare` and `chroot`, it starts and reports "You are adequately sandboxed" (namespace layer 1 with PID and network namespaces, seccomp-BPF layer 2). This also holds in a hardened form: all capabilities dropped except those the root supervisor needs, read-only root, tmpfs `/tmp`, `no-new-privileges`, pids and memory limits. `--cap-add SYS_ADMIN` also starts it. Debian's setuid helper (`chromium-sandbox`) does not help under the default profile. With a Node process as PID 1, ten browser kills left 60 zombie processes. With tini as PID 1 they left 0. The plan's branch is therefore **"(i) fails, (ii) starts: ship the profile with the compose variant (QA-3 a)"**, and tini as PID 1 is required, not optional.

## Environment and inputs

| Item | Value |
|---|---|
| Host | Windows 11 Pro 10.0.26300, Docker Desktop (engine started for the spike; no setting changed) |
| Engine | Docker 29.8.1, `linux/amd64`, kernel `6.18.33.1-microsoft-standard-WSL2`, cgroup v2, security options `seccomp (builtin)`, `cgroupns`; no AppArmor/SELinux in the engine VM |
| User namespaces in the VM | `user.max_user_namespaces` = 127828; `kernel.apparmor_restrict_unprivileged_userns` absent |
| Base image | `node:24-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202` (index; amd64 manifest `sha256:1e2a191d...60e0`, arm64 `sha256:d7c0d0e2...c365`), Debian 12.15 bookworm-slim, Node v24.24.0. Index platforms: `linux/amd64`, `linux/arm64/v8`, `linux/ppc64le`; **no `linux/arm/v7`** |
| Packages (amd64, bookworm-security) | `chromium` 156.0.8078.159-1~deb12u1, `tini` 0.19.0-1+b3, `fonts-noto-cjk` 1:20220127+repack1-1, `tzdata` 2026f-0+deb12u1 (present in the base) |
| Spike image A | base + `chromium tini fonts-noto-cjk procps`, user `risu` 10001:10001; 1.49 GB uncompressed, 423,651,655 bytes as `docker save \| gzip -1` |
| Spike image B | base + `chromium chromium-sandbox tini procps` (setuid `/usr/lib/chromium/chrome-sandbox`, no CJK fonts); 1.32 GB, 347,862,197 bytes gzip-1 |
| `/usr/lib/chromium` | 348 MB installed (amd64) |
| Seccomp base | `moby/profiles` `seccomp/default.json` at commit `9ee3204f0d0cfa19ca2c6a7b0fcf5a2b353954ae`, sha256 `3320527d...5406` |
| Profile (ii) | that file plus one appended rule `{"names":["clone","unshare","chroot"],"action":"SCMP_ACT_ALLOW"}`; sha256 `c4f4547c...2d53` (scratch `chromium-userns.json`). `clone3` stays `ENOSYS` as in the default, and glibc falls back to `clone` |

In the default profile, `clone` with any namespace flag (mask `0x7E020000`), `unshare`, `setns` and `mount` are allowed only when the container holds `CAP_SYS_ADMIN`, and `chroot` only with `CAP_SYS_CHROOT`. Chromium's namespace sandbox needs the first two, and `chroot` inside its own user namespace.

## Probe

`ctx/probe.cjs` (scratch) starts `/usr/bin/chromium` with exactly the supervisor's `chromiumArgs` (`--headless=new --remote-debugging-pipe --user-data-dir=<profile> --no-first-run ...`, no `--no-sandbox`). It runs as root and passes `uid`/`gid` 10001 to `spawn`, with `HOME`, `XDG_CONFIG_HOME` and `XDG_CACHE_HOME` under the profile (0700, chowned to 10001). Over the pipe it sends `Browser.getVersion`, opens `chrome://sandbox`, reads its text, and reads `/proc/<pid>/status` (`Uid`, `Seccomp`, `Seccomp_filters`, `NSpid` depth, `NoNewPrivs`) for every Chromium process. Stdio is `ignore, ignore, pipe(stderr), pipe, pipe`. Only the spike reads stderr; the supervisor ignores it.

Commands: `bash run-matrix.sh risu-spike:amd64` (rows below), then individual `docker run --rm` rows with the flags shown. Results: `results/*.json` and `*.err`. Summary: `python summarize.py <prefix>`.

`HARD` = `--cap-drop ALL --cap-add SETUID --cap-add SETGID --cap-add CHOWN --read-only --tmpfs /tmp:rw,nosuid,nodev,size=256m --security-opt no-new-privileges --pids-limit 256 --memory 1g --cpus 2` (one row without `no-new-privileges` is marked).

## Branch table (amd64, measured)

| Row | Configuration | Starts? | Evidence |
|---|---|---|---|
| (i) | default settings, image A | **No** | exit code 1; stderr `No usable sandbox! If this is a Debian system, please install the chromium-sandbox package ...` |
| (i)-B | default settings, image B (setuid helper present) | **No** | SIGABRT; `Failed to move to new namespace: PID namespaces supported, Network namespace supported, but failed: errno = Operation not permitted`, `Zygote process exited prematurely` |
| (i)-B nnp | image B + `no-new-privileges` | No | as above plus `The setuid sandbox is not running as root` |
| (i)-B hard | image B, `HARD` without `no-new-privileges` | No | as (i)-B |
| (ii) | `--security-opt seccomp=chromium-userns.json` | **Yes**, 2.7 s to answer | `chrome://sandbox`: Layer 1 Namespace, PID namespaces Yes, Network namespaces Yes, Seccomp-BPF Yes, TSYNC Yes, "You are adequately sandboxed". Renderer: uid 10001, `Seccomp_filters` 3 (Docker's 2 plus Chromium's), `NSpid` depth 3, `NoNewPrivs` 1 |
| (ii)-B | same profile, image B | Yes | same as (ii); the namespace sandbox is used, not the setuid helper |
| (ii) hard | (ii) + `HARD` | **Yes** | same sandbox text; browser `NoNewPrivs` 1. Root could not kill the uid-10001 browser: `kill EPERM` (see S-5) |
| (ii) hard + `KILL` | (ii) + `HARD` + `--cap-add KILL` | **Yes** | kill succeeds (`SIGKILL`) |
| (ii) user | `--user 10001:10001 --cap-drop ALL --read-only --tmpfs /tmp --security-opt no-new-privileges` + profile | Yes | same sandbox text (whole container non-root; not the MC-14699 form) |
| (ii) hard, no `CHOWN` | `HARD` minus `CHOWN` | n/a | root `chown` of the profile fails `EPERM` before launch |
| (ii) mem | (ii) + `HARD` with `--memory 512m`, `--memory 256m` | Yes | `chrome://sandbox` only; this says nothing about the runner page's real footprint |
| (iii) | `--cap-add SYS_ADMIN`, default caps otherwise | **Yes** | same sandbox text as (ii) |
| (iii) hard | `HARD` + `--cap-add SYS_ADMIN` | **No** | SIGABRT; `Failed to receive hello message from zygote` |
| (iii) hard + chroot | `HARD` + `SYS_ADMIN` + `SYS_CHROOT` | Yes | same sandbox text |
| diag | `--security-opt seccomp=unconfined` | Yes | diagnostic only; `Seccomp_filters` one lower than (ii) |

Per branch:

- **(ii), a seccomp profile (works).** What ships: one JSON profile next to the compose variant (`security_opt: ["seccomp=./runner-seccomp.json"]`). What must be dropped: nothing in MC-14690. The root supervisor keeps its server-side files, and Chromium keeps both sandbox layers.
  - Risks:
    - The rule lets *every* process in the container create user namespaces, the root server included. That widens the kernel attack surface (unprivileged user namespaces) beyond Docker's default, but far less than `SYS_ADMIN`.
    - The profile is a copy of a moving upstream file: it needs a pinned source commit and an update note.
    - Docker on a host with an AppArmor userns restriction (Ubuntu 23.10+, `kernel.apparmor_restrict_unprivileged_userns=1`) may also need an AppArmor allowance. This is **not measured**: the engine VM here has no AppArmor.
    - Podman and other runtimes take the same OCI seccomp JSON (not measured).
- **(iii), `SYS_ADMIN` (works, broader).** What ships: `cap_add: [SYS_ADMIN]`, plus `SYS_CHROOT` if capabilities are dropped. What must be dropped: the containment of the **root** server and supervisor. Under MC-14699 they share the container, so the root server gets mount, namespace and many other administrative syscalls.
  - Risk: a server compromise becomes much closer to a host escape. This is the option the advisor's DO NOT list says must not be a default.
- **Setuid helper (`chromium-sandbox`) (does not work).** It also needs namespace `clone`, which the default profile blocks, and `no-new-privileges` defeats it anyway. It is not an alternative.
- **`--no-sandbox` (not tested, excluded).** MC-14690 and the advisor's DO NOT forbid it. The "user-namespaced container" form the brief mentions is also not needed: the profile gives a real sandbox.

## PID 1 and zombies (measured)

`zombie.cjs` runs the probe 10 times (each starts Chromium as 10001 and SIGKILLs it), waits 3 s, then counts processes in state `Z` and Chromium processes left.

| Entry | Kill | Runs ok | Zombies | Chromium left |
|---|---|---|---|---|
| `node` as PID 1 | browser pid only | 10/10 | **60** | 40 (zombies counted again) |
| `node` as PID 1 | process group (`detached` + `kill(-pid)`, as the supervisor does) | 10/10 | **60** | 40 |
| `tini` as PID 1 (`--entrypoint /usr/bin/tini ... -- node`) | group | 10/10 | 0 | 0 |
| `tini` as PID 1 | browser only | 10/10 | 0 | 0 |
| `tini`, `HARD` + `KILL` + profile | group | 10/10 | 0 | 0 |
| `tini`, `HARD` without `KILL` + profile | group (kill fails `EPERM`) | 10/10 | 0 | 0 |

The last row is clean only because Chromium exits when its debugging pipe closes as the probe exits. A long-lived supervisor killing a hung browser would still meet `EPERM` (S-5). "Chromium left 40" counts the zombie Chromium entries again (10 runs × 6 processes = 60 zombies). That reading follows from the counts but was not checked separately.

The plan's branch "defunct processes: tini as PID 1 (planned anyway)" applies. The entry must **not** be PID 1. Docker's `--init` would also work, but the image should not depend on the operator passing it.

## TZ, locale, fonts

- **TZ.** `TZ=Asia/Seoul` in Chromium's env: `Intl...timeZone` reports `Asia/Seoul`. Unset: `UTC`. With a bogus `TZ=Mars/Olympus`, Chromium silently reports `Etc/Unknown`, so the supervisor's existing `tz-invalid` check (Node's `Intl`) is what catches a typo. `tzdata` is already in `node:24-slim`.
- **Locale.** `--lang=ko-KR` with `LANG=ko_KR.UTF-8` left `navigator.language` at `en-US` in `--headless=new`. If the runner page ever depends on the browser locale, it needs CDP (`Emulation.setLocaleOverride`). Today nothing in the plan needs it (not traced further).
- **Fonts.** Not meaningfully measured. The probe's `document.fonts.check` returned true even in image B, which has no CJK fonts, so that check is not evidence. Headless runs need no fonts to work. Fonts matter only if something renders or measures text. `fonts-noto-cjk` costs about 89 MB installed and about 76 MB in the gzip-1 export (image A minus B, which also differs by the 0.2 MB `chromium-sandbox`).

## Image base and Chromium source

| Source | Architectures | Version / size | License | Update path | Verdict |
|---|---|---|---|---|---|
| Debian `chromium` from bookworm-security on `node:24-slim` | amd64, arm64 (both checked with `apt-cache show`); armhf exists in Debian but the node base has no arm/v7 | 156.0.8078.159 (arm64: `chromium` 71.1 MB + `chromium-common` 36.9 MB download, 277 + 87 MB installed) | Chromium BSD-3-Clause plus bundled third-party licenses (Debian `copyright`) | Rebuild the image; bookworm-security ships Chromium releases. The compose already pulls the base on build. It lags Google's stable channel (Chrome for Testing stable was 159.0.8154.112 on the same day) | **Recommended**: matches the plan, the only arm64 source on the same base |
| Chrome for Testing / `chrome-headless-shell` | `linux64`, `linux-arm64` (last-known-good JSON, 2026-12-23) | 159.0.8154.112 | Chrome for Testing terms (Google); headless-shell is Chromium-licensed | Manual pin by version in the Dockerfile, no apt security feed; needs its own library dependencies | Viable fallback, more maintenance; not tried in a container |
| `mcr.microsoft.com/playwright` | amd64, arm64 (index `sha256:02810c97...74e2`) | Ubuntu-based, bundles three browsers; size not measured (not pulled) | Apache-2.0 image, browsers under their own terms | Playwright release cadence | Not recommended: a different base from `runtime`, much larger, and an Ubuntu host-style AppArmor question |

**arm64 and Pi.**
- Package availability is confirmed for arm64. The sandbox was **not run on arm64**: no arm64 host was at hand, and QEMU user-mode emulation does not faithfully emulate seccomp-BPF or namespace syscalls, so a run under it would not be evidence.
- **Pi 4/5 class (arm64, 2 GB or more):** expected to behave as amd64, because the profile and Chromium's sandbox are architecture-neutral in shape. A sandbox-positive row on a real arm64 host is owed (S4a-D's TD-3, or a device row).
- **Pi 3:**
  - Feasible only with a 64-bit OS. Its Cortex-A53 is ARMv8, but the node base has no 32-bit arm image.
  - Memory is marginal: S4a-1's soak measured Chrome at 329 MB steady and 452 MB peak, the server at 78 MB and the supervisor at 22 MB (desktop Chrome on Windows). That totals about 550 MB at peak on a 1 GB board before the OS.
  - The image is about 1.3 to 1.5 GB on its SD card.
  - Not measured. Treat the Pi 3 as not a supported Docker-runner floor without a measured row.

## What the supervisor and S4a-D need (nothing changed here; list for the build stage)

- **S-1 Root with a drop user.** `parseSettings` refuses euid 0 (`root-without-user`). S4a-D's `RISU_RUNNER_CHROMIUM_UID`/`_GID` must lift that refusal only when both are set and non-zero. Planned (PLAN S4a-D "Form").
- **S-2 Spawn.** Pass `uid`/`gid` to `spawn`, with `HOME`/`XDG_CONFIG_HOME`/`XDG_CACHE_HOME` under the profile (TD-2). The profile must be owned by the drop user with mode 0700. Measured working.
- **S-3 Sandbox failure detection.** `CHROMIUM_STDIO` ignores stderr today, so exit 3 `sandbox-unavailable` needs at least a bounded stderr scan (not logged).
  - The marker `No usable sandbox` covers only row (i). Rows (i)-B and (iii) hard fail with `Failed to move to new namespace`, `Zygote process exited prematurely` or `Failed to receive hello message from zygote`, and exit with SIGABRT.
  - Either match that set or, more robustly, run a positive check: after the pipe answers, read `chrome://sandbox` (or equivalent) and refuse unless the namespace layer is on.
  - Without that check, these failures enter the restart backoff and end in MC-15521's give-up after 10 restarts, not in exit 3.
- **S-4 tini as PID 1.** `ENTRYPOINT ["/usr/bin/tini","--"]` as planned. Measured necessary (60 zombies without it).
- **S-5 Capabilities if the operator drops them.** A root supervisor killing a uid-10001 browser needs `CAP_KILL` (EPERM measured). Spawning as 10001 needs `SETUID`/`SETGID`, and creating the profile needs `CHOWN` unless the volume is pre-owned. Docker's default set includes all four. A hardened compose variant would list them: `cap_drop: [ALL]`, `cap_add: [KILL, SETUID, SETGID, CHOWN]`, plus `NET_BIND_SERVICE` only for a port below 1024 (not tested). The server's own needs under `cap_drop: ALL` were not tested.
- **S-6 Profile location.** The tmpfs `/tmp` profile worked for the sandbox. The runner's paired state is in the Chromium profile (INFERRED from S4a-1's pairing), so a tmpfs profile would re-pair after every container restart. Keep a named volume owned by 10001, as the plan says.
- **S-7 Read-only root.** Chromium ran with `--read-only` and only `/tmp` writable. The server's writable paths (`save/`, the pid and lock files) were not tested read-only.
- **S-8 TZ.** No change; the env path works (above).
- **S-9 docker-check.** The sandbox-positive row should assert the `chrome://sandbox` text (or the namespace marker), not only "starts", because rows (i)-B and (iii) hard fail with zygote messages that carry no `No usable sandbox` marker. CI's GitHub runners are Ubuntu hosts with AppArmor, so that row is also the first evidence for the AppArmor question.

## Not measured

- arm64 run (no host; emulation not evidence), Pi 3 and Pi 4/5 memory, the real runner page's memory inside a container.
- Ubuntu 23.10+/AppArmor hosts, Podman, rootless Docker, SELinux hosts.
- The full `runner` image (server + supervisor + page). Only Chromium and the probe ran. The repository `Dockerfile` was not built.
- Signal forwarding and the 143-within-10-s stop (TD-1, D-3).
- Font rendering (see above). Chrome for Testing in a container. The Playwright image's size.
- The time from launch to Chromium's failure exit in rows (i) and (iii) hard: the probe noticed only at its 15 s pipe timeout, though the browser had already exited.
