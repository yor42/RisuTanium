### MC-15810 — RapidCBS S3 (#2813), 2026-12-23: the S3 PR may add one dist-check step to ci.yml

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Allow the one step", recommended). Date: 2026-12-23. Sweep ref: none.
- Decided: the S3 session may edit the protected `.github/workflows/ci.yml` for exactly one step, which runs `node util/checkRcbsDist.mjs` after the existing web build step, so PR CI goes red when the built wasm does not match the pin. Nothing else in ci.yml changes in this PR. "No ci.yml, tauribuild only" and "maintainer adds it later" were not chosen. The authorization covers this one step in this ticket only; any other ci.yml change still asks.
- Related: `MC-15707`, #2813, `Agents/stages/2794/DESIGN.md` (S3).

### MC-15811 — RapidCBS S3 (#2813), 2026-12-23: @panpka/rapidcbs is exempt from pnpm's minimumReleaseAge

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Exclude this one package"; the recommended option was "Wait until 12-26"). Date: 2026-12-23. Sweep ref: none.
- Decided: `@panpka/rapidcbs` is listed in pnpm's `minimumReleaseAgeExclude`, so S3 installs 0.3.2 (published 2026-12-23T08:17Z) without waiting the 3-day release age. The exact version pin, the lockfile integrity and the pinned wasm hash checks remain. Waiting until 2026-12-26 and pinning 0.3.1 were not chosen.
- Related: `MC-15812`, `MC-15700` (R4: each SDK bump is a deliberate ticket).

### MC-15812 — RapidCBS S3 (#2813), 2026-12-23: dependabot ignores @panpka/rapidcbs

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Ignore it in dependabot", recommended). Date: 2026-12-23. Sweep ref: none.
- Decided: `.github/dependabot.yml` ignores `@panpka/rapidcbs`, as MC-15201 does for svelte. The package is bumped by hand, each bump as its own ticket that updates the pin and re-runs the differentials (design R4). "Leave dependabot as is" and "Not in this ticket" were not chosen.
- Related: `MC-15201`, `MC-15811`.
