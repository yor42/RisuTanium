# Findings 2026-12-09: the held-temp routine (Hc) on the Note 9 import (#1545 T3, ticket #1646)

`Refs #1545`, ticket #1646. Raw files: `%TEMP%\risu-b715\1646-t3\dev\` (`setup`, `r1` to `r6`, `k1` to `k3`: `result.md`, `put-status.json`, `ring-poll.jsonl`, `thermal-*.txt`, `adb-commands.log`).

## What was measured

| Item | Value |
|---|---|
| Source | `claude/1646-t3` at `e1368b54f`, isolated detached worktree, node_modules junction, generated Android files copied from another checkout (no source copied) |
| Measure build | `build-apk.ps1 -Kind release -Measure -MeasureFeature`, unsigned sha256 `EC40869412C98DAD5639AE655FB1FB1AADA2390EE0A1905A44CDCFB164AB6D1A`, test-key signed by `sign-install.ps1` |
| Release build | `build-apk.ps1 -Kind release`, unsigned sha256 `441F906B18844BC0305FCB755D76D9D31B74634AAAAC74E179FC334AA4CEC169` |
| Phone | Samsung Note 9 SM-N960N, phone 1, Wi-Fi off, own ports 6270 and 6271; kernel 4.9 from MC-9760 (`uname -r` not read) |
| Fixture | `m2-mix18k.bin`, 1,331,537,701 B, 18,101 entries, synthetic (sha256 `98B1FE45...835367`), same as #1545 and #1645 |

## Release absence and A5

`release-absence.mjs --expect release` on the release `libalib.so`: OK (new markers `risu-measure-put-step2` and `measure_put_step2` at 0 hits; controls `write_chunk` 55 and `put_store2_units_b64` 23 present). `--expect measure` on the measure `.so`: OK. `llvm-readelf --dyn-syms` on the release `.so` lists `dlsym@LIBC` and no `sync_file_range` or `sync_file_range2`, so the app loads on API 24 to 27.

## Import A/B, n = 3 per arm, alternating Hc, Step 2, Hc, Step 2, Hc, Step 2

Toggle `measure_put_step2` over CDP after `pm clear`, boot and reload (native state, resets at process restart); read back before the picker and after the import. Each run after `pm clear`; thermal gate (battery at most 34.0 C and CPU zone at most 36.0 C) met before wake, but the CPU zone rose above 36.0 C during the scan phase before the import window in several runs (39.5 C at the start of run 1, 37.4 C in run 2, 40.2 C at the end of run 6): the same drift as #1545 and #1645. 9,887 puts and 147,062,144 B in every run; 485 characters after reload every time.

| Run | Arm | Build total, ms | Inside the uploader, ms | Per put, ms | Native wall, ms |
|---|---|---|---|---|---|
| 1 | Hc | 50,185 | 20,698 | 2.09 | 8,881 |
| 3 | Hc | 49,935 | 20,433 | 2.07 | 9,093 |
| 5 | Hc | 51,539 | 21,080 | 2.13 | 8,991 |
| 2 | Step 2 | 93,896 | 62,372 | 6.31 | 49,838 |
| 4 | Step 2 | 109,489 | 70,453 | 7.13 | 56,210 |
| 6 | Step 2 | 97,487 | 64,749 | 6.55 | 51,714 |

Hc saves about 4.4 ms per put (uploader figure) and about 47 s of the build, a bar of 1 ms exceeded many times over (soft, MC-7895). Hc native wall is about 9 s for 9,887 units against 50 to 56 s for Step 2. Counters (`put_status()["batches"]`, last 200 of 208 calls, 9,728 units): every run 9,728 file syncs and 9,728 renames and 200 directory syncs; Hc 9,728 kicks (every file kicked), Step 2 none.

## Kill rows

Three kills with `am force-stop` of the own package on the Hc routine: k1 at +30 s after the entry-count confirm landed too early (still "import base indexed", before any commit record, so it is not a mid-batch row), k2 10.2 s and k3 30 s after the ring first showed "import commit start", before "streamed build done". After each, the app restarted to the first-run wizard (step 1 of 7) with no recovery prompt or error, and `pm clear` ended the row. The phone had been cleared before the import, so there was no earlier committed state to compare; this proves the app boots after a kill in the commit window, not what a populated phone offers on recovery. The crash-state order is proven in Rust (R-CS) and by the replay recovery tests, not by these rows.

## Limits

- One phone, one fixture, three runs per arm in a fixed alternate order.
- The ring's last records (`final write end`, `import committed`) were lost to the reload in every run, as in #1545 and #1645.
- A loaded Hc arm was not run (the bake-off loads only P or S); the longest-batch comparison under load stays open.
- The kill rows have no populated pre-kill state (see above).
- A foreign forward `tcp:6280` (and `tcp:6311` on the other phone) existed throughout and was not used.

## Decision input

S's margin over Hc in the bake-off was under 1 ms per put, so no S design ticket question is raised. #1545 stage work (Steps 1, 2 and 3) is complete with this ticket if the PR merges; the maintainer closes #1545 by hand.
