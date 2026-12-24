### MC-15970 — Release status (amends MC-011), 2026-12-24: the fork has shipped public releases and has a real user base

Kind: product ruling

- Tag: decisions (maintainer ruling, 2026-12-24). Date: 2026-12-24. Sweep ref: none.
- Decided: MC-011 ("this fork has never shipped and has no userbase") is outdated. yor42/RisuTanium has public GitHub releases v0.1.1 (2026-12-16), v0.1.2 (2026-12-16) and v0.1.3 (2026-12-17, Latest). There is release pressure and a real user base. Fork-local behavior still is not a reason to preserve a defect, and MC-350 stays in force unchanged (saved Android data carries forward without loss). MC-011 itself is not rewritten; this entry amends it.
- Related: `MC-011`, `MC-350`, `MC-089`.

### MC-15971 — Card-facing parity (amends MC-011), 2026-12-24: the upstream userbase fully adopts CBS and Lua and uses HTML/CSS/trigger scripts heavily, so card-facing gaps rank high and ship as a parity release

Kind: product ruling

- Tag: decisions (maintainer ruling, 2026-12-24). Date: 2026-12-24. Sweep ref: none.
- Decided: the real upstream RisuAI userbase fully adopts CBS and Lua and extensively uses HTML, CSS and trigger scripts. A card-facing deferral therefore shows as an immediate visible disparity and is weighed as high priority. If a major card-facing gap exists, the fork ships a parity release as soon as possible.
- Related: `MC-15970`, `MC-175`.

### MC-15972 — RapidCBS (#2794, implementation #2842), 2026-12-24: the fork ports upstream's default-on RapidCBS for parity

Kind: product ruling

- Tag: decisions (maintainer ruling, 2026-12-24). Date: 2026-12-24. Sweep ref: none.
- Decided: the fork ports upstream's default-on RapidCBS (panpka mode, upstream commit 546b2471e) for parity. This supersedes MC-15700 (opt-in experimental engine, JS parser default), MC-15702 and MC-15704. Implementation is in #2842.
- Related: `MC-15700`, `MC-15702`, `MC-15704`, `MC-15971`.

### MC-15973 — Parity with upstream (implementation #2843), 2026-12-24: move scripts match upstream (the `g` flag is stripped) and lorebook scan depth matches upstream

Kind: product ruling

- Tag: decisions (maintainer ruling, 2026-12-24). Date: 2026-12-24. Sweep ref: none.
- Decided: the behaviour that changes is move scripts (`@@move_top`/`@@move_bottom`): the fork currently honours the `g` flag (MC-208 chose that), upstream strips `g` so only the first match moves and is removed, and the fork stops honouring `g` to match upstream. This reverses the move-script part of MC-208. Lorebook scan depth matches upstream, which reverses the lorebook clamp decision. Lua and trigger caps are sized in part 3 of #2843. Implementation is in #2843.
- Related: `MC-208`, `MC-15971`.
