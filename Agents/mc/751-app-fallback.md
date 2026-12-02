### MC-6900 — #751 Pack blur and filters follow the app's Low power state; no new setting, 2026-12-02

- Tag: decision (maintainer, 2026-12-02, via lane A, AskUserQuestion). Date: 2026-12-02. Exact times: UNKNOWN. Related: `#751`, `MC-4244`, `MC-4241`, `MC-3010`, `MC-695`.

**What the maintainer chose.** A theme pack's blur and filters (`filter`, `backdrop-filter`, and the filter an animation's keyframes can run) are switched off by the app's Low power state. No new app setting is added (MC-3010). Why: the Note 9 reported `prefers-reduced-transparency` false (D-5), so on that phone nothing could turn pack blur off, and MC-695 item 7 requires every blur to carry a reduced-effect fallback.

### MC-6901 — #751 Either the OS or the app reduces pack effects; the app's "Reduced motion: off" does not override the OS for packs, 2026-12-02

- Tag: decision (maintainer, 2026-12-02, via lane A, AskUserQuestion). Date: 2026-12-02. Exact times: UNKNOWN. Related: `#751`, `MC-4244`, `MC-6900`, `MC-1529`.

**What the maintainer chose.** Precedence for pack effects is OR: the OS preference or the app's reduced state reduces them. Pack motion (transition, animation) is reduced when the OS reduce-motion query or the app's resolved Reduced motion (root class `rm`) is on. Pack blur and filters are removed when the OS reduced-transparency query or Low power (root class `nexus-low-power`, attribute `data-low-power`) is on. This differs from the app's own motion, where an explicit "off" lifts the OS answer: for packs it does not, so a person who lets the OS reduce motion never sees a pack animate. The maintainer gave no further reason.

### MC-6902 — #751 The 24 px backdrop-blur cap stays; the app tail needs no change to the effects bounds, 2026-12-02

- Tag: decision (maintainer, 2026-12-02, via lane A, AskUserQuestion). Date: 2026-12-02. Exact times: UNKNOWN. Related: `#751`, `MC-4242`, `MC-6900`.

**What the maintainer chose.** The designer-default bounds of MC-4242 are kept: the backdrop blur cap stays at 24 px and effects.ts is unchanged. The shipped packs' `blur(12px)` is therefore unchanged.
