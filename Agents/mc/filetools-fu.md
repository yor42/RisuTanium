# File tools follow-ups rulings (ticket session filetools-fu, 2026-12-22)

MC block 14600..14609 (14603..14609 unused so far).

### MC-14600 — #2510: the grant-path file-changes tier waits for the access manager and auto-create stages, 2026-12-22

Kind: scope cut

- Decided only to bound this batch: #2510 is not built here. No production caller passes assistant folder grants into a run, so the tier would have nothing to enforce, and it needs a grants-file v2 plus forward migration. Lane A agreed (2026-12-22).
- Deferred part: the grant-path tier (create, modify, move "this reply" and saved "always" on assistant grants). Follow-up: #2510 itself stays open, blocked on the access-manager D1-4 and auto-create stages of #2150.

### MC-14601 — #2511: a folder pick whose last name starts a floored browser or gcloud shape is refused, 2026-12-22

Kind: product ruling

- Ruling (maintainer, AskUserQuestion 2026-12-22): a folder pick (and a stored root on every call) whose last component is Google, Microsoft, Firefox, .config or Roaming is refused as `floor-dir` on every platform, so a floored subtree (Google/Chrome, Microsoft/Edge, Firefox/Profiles, .config/gcloud, Roaming/gcloud) never sits below a root. Cost accepted: a harmless folder with one of those exact names is refused as a root.

### MC-14602 — #2511: more browsers and credential files are deferred, 2026-12-22

Kind: scope cut

- Deferred part: Chromium, Vivaldi, Opera, Chrome/Edge channel folders, Thunderbird, `application_default_credentials.json`, `.kdb`, `CLOUDSDK_CONFIG`. Follow-up issue to be filed by lane A.
