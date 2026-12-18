# Stage handoff: w2pre (W2-pre, #2150)

- Deliverable: PR `claude/w2pre`, docs only (`Agents/**`): `Agents/stages/hybrid-v2/W2-PRE-RESULTS.md`, `W2-PRE-RAW.txt`, `W2-PRE-probe.rs.txt`, `Agents/mc/w2pre.md`, this file. Base 8f255fc28.
- Decisions: none taken; results only. D1-1c plan packet should read RESULTS "Summary of consequences".
- Outcomes: (1) mapped and `subst` letters dissolve in the canon, cost 3 not needed; (2) loopback names and IPs all report the local serial, folder-mount case not run; (3) UNC first component is the whole prefix; (4) GUID/junction aliases one canon, real folder mount not run; (5) WSL host kept as written, serial 0, no file id.
- Tests: none (diagnostic). Gate 2: independent reader checks RESULTS against RAW (see MC-13001).
- Unresolved: folder-mounted volume (rows 2, 4, E4-a) needs an elevated step on this PC; no FQDN, no real `ipv6-literal.net` spelling. Lane A decides whether D1-1c needs them.
- Next: lane A merges; D1-1c plan packet (own session, maintainer asked first).
