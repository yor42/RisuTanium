# #2167 stage handoff: web search, page fetch and browser access design (design only)

Date: 2026-12-18. Session: webdesign2167 (branch `claude/webdesign2167`, base origin/main `932479303`). Campaign: Hybrid v2 (#2150).

## Completed

- One docs PR (this branch) adds:
  - `Agents/stages/hybrid-v2/WEB-DESIGN.md`, the accepted design (revision 6);
  - `Agents/mc/2167.md`, the maintainer rulings MC-12740 to MC-12749 with six dated amendments;
  - this handoff.
- No application code changed.

## Architectural decisions (detail in WEB-DESIGN.md and Agents/mc/2167.md)

- A new built-in client `internal:web` offers `web_search` (Brave Search API and/or the user's own SearXNG) and `web_fetch` (public pages, text-extracted, capped). Browser automation is out of v1.
- Web tools run on Tauri desktop and Android only. A Node-hosted page shows both switches disabled; Node support moves to the later ticket W6 (MC-12740 amendment). A plain web page gets nothing.
- Authority is an app-side gate plus two native `NetPolicy` flags (refuse loopback; manual redirects, so the app rechecks every hop). There is no native-minted network grant (MC-12746). Private addresses follow the device-local "allow private network" switch (MC-12749). A user-typed SearXNG address may be on localhost (MC-12749 amendment).
- Taint: once outside text (web, or a third-party tool result in Hybrid/Utility) enters a chat, approval shortcuts stay off for the rest of that chat (MC-12741, MC-12748). Under taint, searches also ask. A page link or an address the assistant invented always asks with the full address shown; site grants cover only addresses from the user's message and search results (MC-12742 amendment).
- Memory: a separate web mark keeps web-informed replies out of other chats' recall; the user's own messages stay searchable. Replies store the host names they read (MC-12747 and its amendment).
- The search key is a fork-only connection slot: Keystore-wrapped on Android, carried in `.rtb`, and left out of `.bin` with a named warning.
- Hybrid and Utility requests, compaction included, strip OpenAI's server-side search (MC-12743).

## Gate record

- Sizing: an independent investigator.
- Grilling: an independent adversarial reviewer (MC-778). The maintainer then answered 16 questions with AskUserQuestion in six rounds: 10 after grilling, 3 after the first security review, 2 open questions in r3 and 1 after the advisor escalation.
- Gate 1 and the security review:
  - round 1 (r2): Gate 1 [REJECT], opus-reviewer [REJECT], plus a senior-advisor challenge;
  - round 2 (r3): Gate 1 [EDITORIAL], opus [REJECT];
  - r4: opus [REJECT]. This was the third consecutive reject, so a senior-advisor escalation ran, and the maintainer chose to defer Node web tools;
  - r5: opus [EDITORIAL];
  - r6 applies those editorials.
- Gate 2 (documentation): an independent doc-verifier check of the final files, recorded in the PR body.

## Unresolved items

- The MC block 12740-12749 was used up, so later rulings are dated amendments inside existing entries, with no new IDs. Lane A may renumber them when it folds the file.
- The M1 evaluation still needs the revision that MC-12701's consequence requires ("must be revised to match Ask B1 before M1 is implemented"). OM1 (list the web mark as never eligible) belongs to that revision and gates stage B1.
- WEB-DESIGN.md "Risks and trade-offs" items 9 and 10 list premises left unverified for the stage S and F Gate 1: the extraction library's bundle size and Note 9 parse time, and the Brave facts.

## Next stages (each its own ticket, session and PR; see WEB-DESIGN.md section 12)

1. **T: taint and gate.** Critical: security enforcement and persisted extras.
2. **S: search** (depends on T). Covers the key slot, settings, `webSearchFetch`, the OpenAI strip and the web marks.
3. **F: fetch** (depends on S). Covers the Rust flags, URL policy, extraction, site grants and dialogs.
4. **R: desktop and Note 9 rows** (depends on F).
5. **W6, later:** Node-hosted search and fetch through a dedicated server route.
6. **W7, separate:** Google search key hardening.

Each stage starts from WEB-DESIGN.md, its stage row, required tests and mutants. Its own Gate 1 traces the premises the design labels UNVERIFIED. Shared files serialize by PR order with D1-3 and D2-1.
