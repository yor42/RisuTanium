### MC-16860 — Voices that got a speech server without a confirm in 0.1.4 or 0.1.5 stay as they are, 2026-12-26

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #3012. Asked what to do with voices that already got their server without a confirm in 0.1.4 or 0.1.5, with the caveat that the saved file does not show which voices were confirmed. Offered "Leave them as they are (Recommended)", "Ask only for unnamed ones" and "Ask once for every server voice", the maintainer chose the first. Date: 2026-12-26. Sweep ref: none.
- Decided: existing voices keep working and nothing asks after the update. This covers a voice whose connection was switched to a speech server in the old version and that has no voice name yet: naming it asks nothing.
- Related: `MC-13850` item 4, `MC-16696`, #2984.
