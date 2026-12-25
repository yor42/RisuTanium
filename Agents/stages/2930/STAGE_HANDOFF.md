# #2930 stage handoff (2026-12-25)

One stage, one PR (#2947, branch `claude/imgbuild`). Tier 2, build pipeline. Decisions: MC-16450 to MC-16453 in `Agents/mc/imgbuild.md`.

## Cause
The Dockerfile's `builder` stage ran once per target platform, so a release compiled the frontend a second time under arm64 emulation. For v0.1.4 (run 51706173546, attempt 1) that step hung until the 120-minute job limit. Attempt 2 of the same run succeeded, so the hang is intermittent and 0.1.4 is published.

## Design
- `builder` starts from the image with `--platform=$BUILDPLATFORM` and repeats the instructions of `base`, because BuildKit ignores the flag on a FROM that names a stage. Only `server` and `dist` leave it; `node_modules` still comes from `deps`, per target platform.
- `docker-publish.yml` runs for pushed version tags only. The step limit (15 minutes) is below the job limit (25), so a stalled build ends as failed. The `notify` job opens one issue for each unsuccessful attempt.
- `docker-arm64-check.yml` never publishes. It runs for pull requests that change the image inputs, so every release pull request runs it.

## Changed files
`Dockerfile`, `.github/workflows/docker-publish.yml`, `.github/workflows/docker-arm64-check.yml`, `.github/scripts/docker-arm64-start.sh`. Tests: `util/dockerImageWorkflows.test.ts`, `src/ts/storage/tests/runnerDockerFiles.test.ts`.

## Results
Measurements, tests, gate results and known limitations: see the PR.

## Next
No later stage. At the next version tag, read the publish run once: login, push and the limits are first exercised there. The notice job stays unobserved until a publish fails.
