# Stage handoff: #2944 (wiki and in-app texts that were already stale)

One stage, one PR (`claude/wikiold`). Base `ef78691fc`.

**Done.** `docs/wiki`: the statements the issue lists, further stale statements found while checking, and the 0.1.5 release and known-limit notes. In the app: the cold-storage load-failure message (8 locales) no longer names a removed button; `cbs.ts` descriptions and the bundled CBS skills describe the default engine.

**Decisions.** None by the maintainer; no MC entry.

**Checks.** Documentation: independent doc-verifier, round 1 (141 claims, 4 corrections and 1 omission), round 2 verified. App text: GATE2.md, reject then approve. Targeted tests only (107, then 29 after the F1 fix); type check and full tests are the CI run of the PR.

**Unresolved.** #2964 (default engine prints AMpril/AMugust). Plugin-Docs still has the "writing to a non-selected character" known issue, not traced. The static web build is still mentioned in a few wiki sentences that were not checked.

**Next.** Lane A merges only after 0.1.5 is published (merging publishes the wiki). If #2948 merged first, the upstream suffix in `Changes-from-upstream.md` must read 2026.12.242 for 0.1.5.
