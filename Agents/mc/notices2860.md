### MC-16010 — RapidCBS notice gaps accepted for the parity release, GPL text and source mirror built later

Kind: scope cut

2026-12-24, #2860. The notice names panpka (Cargo.toml `authors`, npm publisher) and states that the project gives no copyright holder. The tag is `v0.3.2`, commit c366d2839b00ada0d413c44c108cab45a274e377. The maintainer accepted the remaining gaps for this PR: the build ships `THIRD_PARTY_NOTICES.md` (which reaches the Docker image through `dist`) but no GPL text file (M1), and source is only the upstream GitHub link with no mirror (M2). Deferred part: shipping the licence text and a source mirror or offer. Follow-up issue: to be filed by lane A.
