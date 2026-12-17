# Stage handoff: #2159 (Hybrid v2 D1-0 native authority design for folder grants)

- **Completed:** design-only docs PR. Deliverable `Agents/stages/hybrid-v2/D1-DESIGN.md` (revision 4 plus the Gate 1 closure section), MC entries `Agents/mc/2159.md` (MC-12540..MC-12545).
- **Decisions:** D-01..D-29 in the design's "Decisions recorded" table (maintainer answers dated 2026-12-17). Core: two native authorities (grants never in the roots allow set), run-scoped native handles, sibling `.folder-roots.grants.json`, Once = run then first approved change, network folders one share at a time, WSL refused, `.bin` import clears all four consent stores after its last question.
- **Gate record:** Gate 1 r1-r3 [REJECT], senior-advisor direction after the third, r4 [EDITORIAL] (six carry-over items E4-a..f, listed at the end of the design). Gate 2: doc-verifier, three corrections applied.
- **Next stage (starts only after the maintainer is asked):** D1-1b-pre (`held_file.rs` extraction), then D1-1a (native memory-only authority), D1-1b (persistence), W2-pre probes on this PC before D1-1c (network lift), then D1-2..D1-5. Each is a Tier 2 critical-contract stage: its own plan packet carries the carry-over items.
- **Unresolved:** none for D1-1b-pre and D1-1a. W2-pre rows (mapped/subst canon, own-name loopback serial, `\?\UNC` components) must run before D1-1c coding. Leftover L1 (shell-capability hardening ticket) is not filed.
- **Note:** `pnpm decision-index -Check` fails on `Agents/mc/2145.md` (a hyphen heading, already on origin/main); this PR's own six headings match the expected shape.
