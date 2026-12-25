# #2957 stage handoff (2026-12-26)

One stage, one PR from branch `claude/cardcss`, documents only. Decision: `MC-16710` (`Agents/mc/cardcss.md`). Evidence: `SIZING.md`.

- **Result:** cards keep loading web content as in upstream. No application code changed.
- **Changed files:** `Agents/mc/cardcss.md`, `Agents/stages/2957/`, and two sentences in `docs/wiki/HTML-Syntaxes.md` that were wrong (the `data:` import rule, and iframes as the only external content).
- **Tests:** none added. The survey test was temporary and is not in the repository; the method is in `SIZING.md`.
- **Not checked:** the other parts of CHORE-555 (confirmation of import links, what a plugin can read from the database, the inlay file types, the Realm frame's origin check). The browser check did not run on a phone or in the desktop app.
- **Next stage:** none. If a block is wanted later, start from "What a real block would need" in `SIZING.md`; it needs a new maintainer decision, because `MC-16710` is a product ruling.
