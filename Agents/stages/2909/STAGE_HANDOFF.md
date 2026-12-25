# #2909 stage handoff (2026-12-25)

- **PR:** https://github.com/yor42/RisuTanium/pull/2931, code commit `feca3d450`. Size tier 1, one stage. No maintainer decision was needed, so no `Agents/mc` file.
- **Design:** `Resolve-Jdk21` in `Agents/Tools/device/lib.ps1` is the one JDK lookup (`-JdkHome`, then `JAVA_HOME`, then a search). A wrong `-JdkHome` is final; a wrong `JAVA_HOME` falls through, so a PC whose `JAVA_HOME` is another version still works.
- **Changed files:** `build-apk.ps1`, `sign-install.ps1`, `sign-release.ps1` (lookup only), `lib.ps1`, `tests/Test-Runner.ps1`, `README.md`, all under `Agents/Tools/device/`.
- **Tests:** full `Test-Runner.ps1` on YOR-LAPTOP: 554 PASS, 0 FAIL, 0 SKIP. Gate 2 (`opus-reviewer`, security boundary) APPROVE; the later one-line test change re-checked APPROVE.
- **Unresolved:** not run on the other PC. `Agents/Tools/saf-spike/build.ps1` still pins the old path. `sign-release.ps1` does not print the chosen JDK. An absurdly large `JAVA_VERSION` makes the search stop with an error.
- **Next:** lane A merges #2931 (closes #2909) and removes the worktree. Unlink the `node_modules` junction without recursion first.
