# Stage handoff, #2066

- Change: `.github/codeql/codeql-config.yml` paths-ignore `Agents/Tools/**` -> `Agents/**` (branch `claude/codeql`).
- Decision: exclude by config (CodeQL runs from `codeql.yml`, not default setup); no dismissals, no settings change. Details: `Agents/Findings-2026-12-14-codeql-2066.md`.
- Tests: none apply (config only; CI skips `Agents/**` but this `.github` file triggers CI).
- Unresolved: the 92 alerts close only after the next CodeQL run on main. After merge, run `gh workflow run codeql.yml --repo yor42/RisuTanium`, then check `gh api repos/yor42/RisuTanium/code-scanning/alerts?state=open` is empty and close #2066.
