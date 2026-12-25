Block MC-16400..16409. Raised in #2918 (check the in-app update 0.1.3 to 0.1.4 on the Windows PC). Asked through AskUserQuestion on 2026-12-25.

### MC-16400 — The old RisuTanium 0.1.0 on this PC is test data and is discarded (#2918)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "It's test data, discard it"). Date: 2026-12-25. Sweep ref: none.
- Decided: the RisuTanium 0.1.0 installed on the Windows PC (user profile `yoonc`), its data folder and its cache, last written 2026-11-19, are test data. The session uninstalls it and deletes both folders for good.
- Rejected: backing it up and restoring it after the run (recommended); leaving it and not running the Windows rows.
- Scope: that install on that PC. It does not cover upstream RisuAI or its data, or any later RisuTanium install.

### MC-16401 — The session drives the tray and shortcut input itself in the #2918 run

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "I'm away: you drive"). Date: 2026-12-25. Sweep ref: none. Related: MC-12764.
- Decided: for this run the session sends real keyboard and mouse input for the Quick Chat shortcut and the tray icon, only to RisuTanium.
- Rejected: the maintainer pressing the keys themselves.
- Scope: this run only. The "no OS input without I'm away" rule in live-checks still applies to later runs.

### MC-16402 — Re-run the v0.1.4 server image publish once (#2918, #2930)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Re-run it once", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: the cancelled publish run for tag `v0.1.4` is run again once. A success publishes `v0.1.4` and moves `latest` to it.
- Rejected: leaving the image unpublished until #2930.
- Scope: this one re-run.
