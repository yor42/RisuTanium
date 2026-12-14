### MC-11880 — #1919: Hybrid gets the real-folder tools under exactly the Utility rules, 2026-12-14

- Tag: maintainer decision (asked with AskUserQuestion by the #1919 sizing session, answer "Same as Utility (Recommended)"). Date: 2026-12-14. Related: #1919, #1269, #1271, `MC-8009`, `Agents/Findings-2026-12-14-hybrid-folder-tools-sizing.md`.

**Decision.** A Hybrid run whose workspace has a folder consented on this device is offered the folder read and write tools exactly as a Utility run: same secret floor and deny list, same diff card (only once or deny), same Undo, same changed-file cap. This is the ruling MC-8009(9) waited for; the withholding is lifted when the build PR merges. Rejected: read-only in Hybrid; keep withheld.

### MC-11881 — #1919: Hybrid replies stay plain text now; sanitized Markdown may come later without a new ruling, 2026-12-14

- Tag: maintainer decision (asked with AskUserQuestion, answer "Allow sanitized Markdown later"; the recommended "Lock plain text" was not chosen). Date: 2026-12-14. Related: #1919, `MC-239`.

**Decision.** Utility and Hybrid show reply text as plain text, which is why folder text the model repeats reaches no role-play render path. A later ticket may add sanitized Markdown to Utility and Hybrid replies without asking again; it is reviewed at its own gates, with the MC-239 sanitizer evidence. No HTML or CBS parse of reply text is authorized by this entry.

### MC-11882 — #1919: The folder approval card is the same in Hybrid, 2026-12-14

- Tag: maintainer decision (asked with AskUserQuestion, answer "Same card (Recommended)"). Date: 2026-12-14. Related: #1919, `MC-8009`(2).

**Decision.** The folder write card is built from the bytes the write will put on disk, not from the persona's reply, so Hybrid shows the same card with no Hybrid-specific line. No new `en.ts` key or locale. Rejected: a Hybrid note line on the card.

### MC-11883 — #1919: Hybrid folder tools ship in 0.1.1, 2026-12-14

- Tag: maintainer decision (asked with AskUserQuestion, answer "0.1.1 (Recommended)"). Date: 2026-12-14. Related: #1919, `MC-10716`, `Agents/Roadmap-0.1.0.md`.

**Decision.** #1919's build carries `release:0.1.1`. It is a Tier 2 PR (security surface) with an `opus-reviewer` Gate 2 and Windows PC rows H1 to H4 from the findings file; no Android rows.
