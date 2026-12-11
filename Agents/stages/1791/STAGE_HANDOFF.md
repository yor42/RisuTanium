# #1791 open-path Lua trigger - stage handoff (2026-12-11)

- Docs-only PR from `claude/1791` (`Closes #1791`), base origin/main `688e8407e`. No code, no device run.
- Output: `Agents/Findings-2026-12-11-1791-open-lua-trigger.md`; decision record `Agents/mc/1791.md` (MC-10660).
- Answer: the open's Lua is `editDisplay` per mounted row; its result is the row's text; paint of placeholders does not depend on it, text does. Deferring it past first paint is either text-delaying or a trigger-order change (critical contract, maintainer ruling).
- Next: optional measure-first counter ticket (Tier 1, one lease); no code ticket. Next stage starts only after the maintainer is asked.
- Unresolved: fixture `listenEdit` modes and `display` triggers; Lua ms split by row position.
