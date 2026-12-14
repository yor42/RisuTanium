# CodeQL alerts triage, #2066 (2026-12-14)

Source: `gh api repos/yor42/RisuTanium/code-scanning/alerts?state=open` (read-only), 92 alerts, snapshot in the session scratch dir.

| Rule | Count | Location |
|---|---|---|
| js/bad-code-sanitization | 87 | `Agents/stages/devbatch-1212/evidence*/**`, `Agents/stages/deskbatch/evidence/scripts/**` (.mjs device/desktop driver scripts) |
| js/identity-replacement | 4 | `Agents/stages/devbatch-1212/evidence-r3/{C1,C3,M1,M2}/obs.mjs:3` |
| js/regex-injection | 1 | `Agents/stages/deskbatch/evidence/scripts/desktop/poll.mjs:2` |

Every one of the 92 is under `Agents/`. None is in `src`, `src-tauri`, `server`, `util` or `.github`. A search of `src server src-tauri/src util package.json .github/workflows` for `Agents/` finds only comments and tests that read `Agents/Tools` and `docs/design`, no import of an `Agents/stages` script. The scripts are historical device/desktop evidence (tap, restore, observe helpers); they are not run by CI or a release and are not rewritten here.

## How CodeQL runs

`.github/workflows/codeql.yml` (weekly Saturday and manual dispatch, not on PRs) with `config-file: ./.github/codeql/codeql-config.yml`. Not default setup, so the repo file is the control. The config already ignored tests and `Agents/Tools/**` but not `Agents/stages/**`.

## Change

`paths-ignore`: `Agents/Tools/**` becomes `Agents/**`. No alert is dismissed and no repository security setting changes. Alerts in ignored paths are closed by the next analysis, so the 92 close after the next scan (dispatch `codeql.yml` after merge to confirm; not done here).

No shipped or CI code has an alert, so nothing is hidden that is a real vulnerability there. If later evidence scripts are promoted into CI or a release, they leave `Agents/` or this ignore is narrowed.
