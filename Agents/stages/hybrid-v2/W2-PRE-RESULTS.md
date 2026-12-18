# W2-pre results (Hybrid v2 D1, #2150)

Diagnostic only, PC rows 1-5 of `D1-DESIGN.md` section 13. Date 2026-12-18. Base `origin/main` 8f255fc28 (D1-1b merged, #2224). No application code changed. Raw output: `W2-PRE-RAW.txt` (verbatim, in run order); probe source: `W2-PRE-probe.rs.txt` (throw-away, built with plain `rustc -O` outside the repo, no dependencies).

## Method and environment

- Windows 11 Pro 10.0.26300, **not elevated** (verified: `IsInRole(Administrator)` False). Rust toolchain from `~/.cargo`.
- The probe calls the same std/Win32 entry points as `src-tauri/src/folder_fs/real_windows.rs`: `std::fs::canonicalize` (`real_windows.rs:138-139`), `GetDriveTypeW` (`:240-244`), `GetVolumeInformationByHandleW` and `GetFileInformationByHandleEx(FileIdInfo)` on a `FILE_FLAG_BACKUP_SEMANTICS` handle (`dir_ident`, `:199-238`), and `Path::components()` as `walk.rs:55-71` consumes it. It does **not** link the repo crate; the numbers are the Windows/std behaviour those calls give, not a run of `RealFs`.
- Fixtures: synthetic `%TEMP%\risu-b715\w2pre\syn\a\f.txt` only. Loopback paths reach it through the built-in `C$` admin share (`\\<name>\c$\Users\yor42\AppData\Local\Temp\risu-b715\w2pre\syn\a`), which this account can open without elevation. No share was created, no firewall or system setting changed.
- Not touched: the maintainer's existing `Y:` and `Z:` mapped drives (`\\home\...`, both "Disconnected"); only `GetDriveTypeW` on them (both type 4, no I/O to the share). No folder listing outside the scratch tree.
- Machine: NetBIOS and DNS host name both `DESKTOP-UET8V7C` (no domain, so **no distinct FQDN exists** to test); IPv4 172.30.1.65 (Ethernet), 10.204.103.126 (Wi-Fi), 100.82.142.23 (Tailscale), 127.0.0.1; volumes C, D, E, F.

## Row 1 - canon and drive type of a mapped letter and a `subst` letter

Done: `net use W: \\localhost\c$` (mapped letter to a loopback share) and `subst S: <scratch>\syn`; canonicalized `W:\Users\...\syn\a`, `w:\...` (lower case), `S:\a`, `S:\`, `s:\a`; `GetDriveTypeW` on `W:` and `S:`.

| Input | canon | drive type of the input letter |
|---|---|---|
| `W:\Users\...\syn\a` (mapped) | `\\?\UNC\localhost\c$\Users\...\syn\a` | `W:` = 4 (remote) |
| `S:\a` (`subst`) | `\\?\C:\Users\...\syn\a` | `S:` = 3 (fixed) |
| `S:\` | `\\?\C:\Users\...\syn` | same |

Observed: `canonicalize` **dissolves both letters**. A mapped letter canonicalizes to the verbatim UNC form of its share; a `subst` letter to the verbatim disk path of its target. Letter case does not matter. The canon of a mapped drive is byte-identical to the canon of `\\localhost\c$\...` typed directly.

Consequence B (6.9 cost 3): **did not apply for a mapped letter to a loopback SMB share** (the only mapped case run; a mapped letter to a real NAS, another redirector or DFS, was not observed, and that it dissolves the same way is INFERRED, not shown). On the observed case the share keys agree, so `Z:\x` and `\\nas\share\y` are not refused together, and D-21's text needs no "mapped letter" sentence. The `\\?\Z:` remote-letter branch of the 6.2 Class definition and of the share key was not reached by any canon in this run; whether `GetFinalPathNameByHandleW` can ever yield `\\?\X:` for a remote drive on another Windows build or redirector is **not shown** (this run proves only that it did not for a mapped SMB letter here). Keep the `drive_type` seam as a defence, but nothing observed needs it. A `subst` of a folder is Local with its real drive type; `subst` cannot target a UNC path, so no remote `subst` case exists to test.

## Row 2 - loopback paths and the volume serial

Done: canonicalized the same scratch folder through `\\localhost`, own NetBIOS/DNS name, the three LAN/VPN IPv4 addresses, `127.0.0.1`, `\\::1`, `\\[::1]`, and `\\?\UNC\localhost`; read serial and file id of each canon, and of the direct local path; enumerated every volume by GUID path (`FindFirstVolumeW`) with its mount points and, where readable, serial.

Observed (all nine network spellings (own name, three IPv4 addresses, `127.0.0.1`, `localhost`, `::1`, `[::1]`, verbatim UNC input) and the direct path): volume serial `E47E6FAC` and file id `00000000000000000056000000192e2d`, identical to the local `C:` canon and to `C:` in the volume list. SMB loopback therefore forwards the local serial and a stable file id, whichever name or address reaches it.

Volume enumeration (E4-a): seven GUID volumes. Four mounted at a drive letter only (C `E47E6FAC`, D `D0327236`, E `60EBBA24`, F `267C3E18`), all readable. Three have **no mount point at all**: two answer "device not ready" (os error 21) and one "access denied" (os error 5); their serials could not be read. **No folder-mounted volume exists on this PC**, so the folder-mount part of row 2 (and the E4-a "add a folder-mounted volume to row 2") was **not run**; creating one needs elevation (see "Not run").

Other facts the name-class mechanism needs: `\\::1\c$` canonicalizes with host `::1` and `\\[::1]\c$` with host `[::1]` (the bracket is kept literally in the canon), so the loopback name list must accept both forms. `\\ipv6-literal.net\c$` failed with os error 53 because it is not a valid literal host (I passed no encoded address); the real `::1`-as-`ipv6-literal.net` spelling (`0.ipv6-literal.net` style) was not tried.

Consequence B: **no new name class is forced** by this PC: own name, every local IPv4 and both loopback spellings all report the local serial, so the 6.3 step 3 serial backstop catches them even if step 1's name list misses one. RES-2 does not widen on this evidence for a local lettered volume (C: was the only share target; D, E, F and the unmounted volumes were not exported). Limits: one volume (C:) was the share target, so "the serial equals *any* letter's" was exercised only against C; the fail-open skip of unreadable volumes (E4-a) has no case here beyond the three unmounted volumes above, which no share can export while they are unreadable. The backstop compares against `GetVolumeInformationByHandleW` serials, which are 32-bit; D's, E's and F's volume ids differ, but a 32-bit serial collision between a remote disk and a local one cannot be excluded by this run.

## Row 3 - first `Path::components()` element of a UNC canon

Observed for every UNC canon above: the first component is `Prefix(VerbatimUNC(server, share))` and `as_os_str()` is the whole `\\?\UNC\server\share` (for example `\\?\UNC\localhost\c$`, `\\?\UNC\172.30.1.65\c$`, `\\?\UNC\wsl.localhost\Ubuntu`); the second component is the root `\`. A disk canon's first component is `VerbatimDisk` with `\\?\C:`. The server text is kept exactly as typed (`localhost` vs `DESKTOP-UET8V7C` vs `172.30.1.65` give different first components for the same folder, as 6.2 says).

Consequence B (two-component extraction): **not needed**. `N/walk.rs` `starts_with_components` compares this whole first element with the lower-case fold, which is the share key as 6.2 states.

## Row 4 - one volume at a letter and a folder mount, one DOS canon

Done (partial): canonicalized the same folder as `C:\...`, as `\\?\Volume{<C GUID>}\...`, and through a directory junction in the scratch tree (a proxy for "a second path to the same place").

Observed: the volume-GUID spelling canonicalizes to `\\?\C:\...`, identical to the letter spelling; the junction canonicalizes to the target's `\\?\C:\...` path. So std's `canonicalize` returns one DOS-letter canon for the GUID spelling and for a reparse-point alias of a folder.

**Not run:** an actual folder-mounted volume. None exists on this PC, and `mountvol` / `SetVolumeMountPoint` need elevation, which this task does not attempt. The GUID-path and junction results make the inference more likely but do not test a mount point: a volume mounted only at a folder, with no letter, could canonicalize as `\\?\Volume{...}\` (the 6.2 Class table already makes that form `unusable`), and a volume at both a letter and a folder was not observed. Consequence B ("local residual") stays undecided; the inference stays INFERRED. If D1-1c wants it closed, a maintainer-run elevated step is listed under "Not run".

## Row 5 - WSL canon host

WSL is already installed (`wsl -l -q`: `Ubuntu`, `docker-desktop`; nothing installed or enabled). The pre-run "both stopped" state came from `wsl -l -v` (not in the raw file). Canonicalized `\\wsl.localhost\Ubuntu`, `\\wsl.localhost\Ubuntu\tmp`, `\\wsl$\Ubuntu`, `\\wsl$\Ubuntu\tmp` (distro root and `/tmp` only, no listing).

Observed: canonicalize works and **keeps the host as written**: `\\?\UNC\wsl.localhost\Ubuntu\...` stays `wsl.localhost`, and `\\?\UNC\wsl$\Ubuntu\...` stays `wsl$`. It does not normalize one spelling to the other. First component = whole `\\?\UNC\<host>\Ubuntu`. Identity: `GetVolumeInformationByHandleW` answers serial `00000000`; the `FileIdInfo` query **fails** (so `file` is `None`).

Consequence B: the 6.3 step 2 list must keep **both** spellings (`wsl.localhost` and `wsl$`), as the design already has; the two spellings of one distro are different share keys, so they are caught by name (step 2), not by path or identity. WSL roots can never get an identity match (`file` absent, so `same_dir` is never true) and a zero serial matches no local letter, so the step 3 backstop does not help; step 2 is the only guard. Running the probe started `Ubuntu`; the terminate step and the before/after `wsl --list --running` output are session console output, not in the raw file (its Korean text was garbled). After `wsl --terminate Ubuntu`, no distro was reported running.

## Summary of consequences for D1-1c

1. Row 1: no `Z:`-vs-UNC split for a loopback-mapped letter (NAS letter not observed); 6.9 cost 3 and the matching D-21 sentence are not needed. The remote-letter canon branch stays unobserved.
2. Row 2: for a local lettered volume (C: only), the local serial backstop works for own name, all local IPv4s and both IPv6 loopback spellings; the name class must accept `::1` and `[::1]`. Folder-mount volume not run.
3. Row 3: whole-prefix share key confirmed; no two-component extraction.
4. Row 4: GUID and junction aliases give one DOS canon; real folder mount not run.
5. Row 5: WSL host is kept as written; both `wsl.localhost` and `wsl$` need listing; no identity or serial help, step 2 only.

## Not run (needs elevation or a different machine)

- Folder-mounted volume (rows 2 and 4, E4-a). Needs an elevated shell, for example `mountvol <empty scratch dir> \\?\Volume{<guid of a spare volume>}\` on a volume with no other use, then undo with `mountvol <dir> /d`. Not attempted; the maintainer has not been asked, because rows 1, 3 and 5 and the letter/GUID part of rows 2 and 4 settle the consequences above and only the folder-mount residual remains.
- A distinct FQDN, a real `*.ipv6-literal.net` spelling, and an SMB share created with `net share` (not needed: the built-in `C$` share served).

## Cleanup (verified)

`subst S: /d`: `subst` lists nothing. `net use W: /delete /y`: "W: was deleted successfully"; `net use` shows only the maintainer's pre-existing `Y:` and `Z:` (Disconnected, untouched). Junction removed (`Test-Path` False), scratch source intact. `wsl --terminate Ubuntu`: no running distro. No process of mine remains. The scratch tree `%TEMP%\risu-b715\w2pre` (probe binary and synthetic fixture) is outside the repo and left in place.
