# Pre-checks for the 0.1.3 dispatch (maintainer), prepared 2026-12-17

Refs #2179. Agent-prepared; the agent holds no key, dispatches nothing, publishes nothing, tags nothing. Commands below were run read-only on 2026-12-17 against `origin/main` `c929047a0` (merge of #2176); results are dated and must be re-run at dispatch time. Source of the procedure: `Agents/stages/2065/RELEASE_PLAN_0.1.2.md` sections 1.2 to 1.5 and `Agents/stages/1825/RELEASE_RUNBOOK_0.1.1.md`.

## 1. Results today (CHECKED, names only, no value read)

| Check | Command | Result |
|---|---|---|
| Upstream moved? | `git fetch upstream main; git rev-list --count HEAD..upstream/main` | `0` (the bump may proceed; the `-s ours` rule is not triggered) |
| `android-release` secrets | `gh api repos/yor42/RisuTanium/environments/android-release/secrets --jq '.secrets[].name'` | `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` |
| `android-release` variable | `.../android-release/variables --jq '.variables[].name'` | `ANDROID_RELEASE_CERT_SHA256` |
| `desktop-release` secrets | `.../desktop-release/secrets --jq '.secrets[].name'` | `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` |
| Releases | `gh release list --repo yor42/RisuTanium` | `v0.1.2` (Latest, 2026-12-16T23:53:15Z) and `v0.1.1`; no `v0.1.3`, no draft |
| Tag | `git ls-remote --tags origin 'v0.1.3*'` | none |
| Main CI | `gh run list --workflow ci.yml --branch main` | newest run on `c929047a0` completed success; the one before it (`ed9fb8f2c`) was cancelled (superseded by the next push, not read further) |

A secret can be rotated or deleted without a repository diff; names present today prove nothing about values. A wrong key costs one red `guard` or `sign` run, not a bad release (plan 1.2).

## 2. Before you dispatch

1. This PR merged (the bump). The dispatch builds whatever `main` holds at dispatch time (`GITHUB_SHA`), so re-run `git fetch origin; git log origin/main --first-parent -5` and read the delta since the merge; any later PR ships in 0.1.3.
2. Re-run section 1 with the same commands: no `v0.1.3` tag or draft (a draft of the same commit makes `release-check` refuse a new dispatch), CI green on the newest `main` commit, secret names unchanged.
3. Re-check upstream once more (`rev-list --count HEAD..upstream/main` must be `0`).
4. Have the keystore SHA-256 at hand. The 0.1.1 and 0.1.2 signer was `c8619986a8e1d0a782c35d7d5104bb9354b7d68064949d8ef2afc4b623ecb2e0` (plan 1.2); the sign job's `Signer #1` line and `apksigner verify --print-certs` on the draft APK must show the same digest.
5. The notes: `Agents/stages/2179/RELEASE_NOTES_0.1.3.md`, section 1 block. Save that block alone as `$env:TEMP\notes-0.1.3.md`. Decide on the maintainer-only items in section 2 of that file first (the A1 paragraph, the owed keep-screen-on row).

## 3. The dispatch (maintainer only)

```powershell
gh workflow run release-desktop.yml --repo yor42/RisuTanium --ref main -f includeAndroid=true -f releaseNotes="$(Get-Content -Raw "$env:TEMP\notes-0.1.3.md")"
```

- `--ref main` and `includeAndroid=true` are both required (an Android-off run makes no APK and no `latest-android.json`; a later desktop-only release would hide the Android update).
- The notes are baked into `latest.json` and `latest-android.json` at dispatch. Editing the draft body later changes neither. The 0.1.1 notes reached `latest-android.json` as one line, so the notes are written as full sentences; after the run, read both JSON files from the draft and check the `notes` field before publishing.

## 4. Time budget and re-run rule

- 0.1.1 took 77 minutes in four attempts; 0.1.2's wall time is in `Agents/Findings-2026-12-17-0.1.2-draft-verify.md` if you want a second data point. Budget up to 2 hours and up to 4 attempts.
- If a macOS build job is cancelled with no runner assigned (empty `runner_name`, no steps; read as macOS capacity), use "Re-run failed jobs" on the same run, not a new dispatch. Do it within 3 days: the signed-APK and lock artifacts expire after 3 days (`release-desktop.yml:25,36`). A new dispatch while a draft of the same commit exists is refused.
- Any other red job (guard, sign, inspect-signed) is not a capacity problem: read the fixed error line (runbook 0.1.1 section 8) before re-running.

## 5. After the green run (not done here)

Verify the draft read-only as in `Agents/Findings-2026-12-17-0.1.2-draft-verify.md` (an agent may do this on request), then publish yourself. #2179 stays open until the release is published and verified; you close it.
