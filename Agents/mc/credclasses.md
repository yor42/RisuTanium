### MC-14990 — #2577: the straddle refusal covers Chromium, Vivaldi, Thunderbird and Application Support root names, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). Extends MC-14601. Offered "Yes, refuse those root names (Recommended)", "Linux/Flatpak only", "Not in this ticket, build later" and "Never / not wanted", the maintainer chose "Yes, refuse those root names". A folder pick whose last component is exactly `Chromium`, `Vivaldi`, `Thunderbird` or `Application Support` answers `floor-dir` (folded on Windows, macOS and SAF; exact on Linux); binding one level lower works.
- Applies at: `floor_dir` shapes for Windows/macOS Chromium, Vivaldi and Thunderbird layouts (#2577).

### MC-14991 — #2577: gcloud name cover for CLOUDSDK_CONFIG relocation, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). Offered "Include name cover (Recommended)", "Not in this ticket, build later" and "Never / not wanted", the maintainer chose "Include name cover". The floor refuses the file names `credentials.db` and `access_tokens.db` and the tree `legacy_credentials` at any depth, because a path-name floor cannot follow the `CLOUDSDK_CONFIG` environment variable. The variable itself is not read.

### MC-14992 — #2577: Flatpak Firefox tree is folded into the PR, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). Offered "Include in this PR (Recommended)", "Not in this ticket, build later" and "Never / not wanted", the maintainer chose "Include in this PR". Tree `org.mozilla.firefox` joins the floor, closing the #2511 Flatpak Firefox leftover.
