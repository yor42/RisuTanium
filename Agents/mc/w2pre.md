# MC entries for the w2pre session (Hybrid v2 D1 W2-pre, #2150; block 13000-13009)

### MC-13000 — w2pre: W2-pre rows 1-5 results and D1-1c consequences, 2026-12-18

- Tag: session disposition, not a maintainer ruling. Date: 2026-12-18. Related: #2150, `Agents/stages/hybrid-v2/D1-DESIGN.md` 6.2, 6.3, 6.9, 13, O-W2, E4-a; `Agents/stages/hybrid-v2/W2-PRE-RESULTS.md`.

Diagnostic probes on this PC (not elevated, synthetic `%TEMP%` folder, no application code). Row 1: `canonicalize` dissolves a mapped letter into `\\?\UNC\server\share\...` and a `subst` letter into the target's `\\?\C:\...`, so 6.9 cost 3 does not apply. Row 2: own name, all local IPv4s and both IPv6 loopback spellings report the local serial and file id; no folder-mounted volume exists here, so that part was not run. Row 3: the first component of a UNC canon is the whole `\\?\UNC\server\share`. Row 4: letter, volume-GUID and junction spellings give one `\\?\C:\...` canon; a real folder mount was not run (needs elevation). Row 5: WSL is installed; the canon keeps the host as written (`wsl.localhost` and `wsl$` stay distinct), serial 0, no file id.

### MC-13001 — w2pre: Gate 2 disposition, 2026-12-18

- Tag: session disposition. Date: 2026-12-18. Related: MC-13000.

doc-verifier read RESULTS against RAW: 22 claims, 17 verified, 5 corrections (loopback-only scope of row 1, unlogged WSL steps, count of nine spellings, C:-only limit on row 2, MC typo), all applied in the PR.
