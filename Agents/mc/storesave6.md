### MC-12110 — #2087: a tainted commit's dropped bases are a known limit; the create taint gets its own ticket, 2026-12-15

- Tag: maintainer decision (AskUserQuestion in the storesave6 session). Date: 2026-12-15. Related: #2087, #2096, MC-9270, MC-12010; evidence `Agents/Findings-2026-12-15-2087-tainted-commit-basis.md`.

**Ruling.** Close #2087 as a known limit. A tainted pass that commits already gives a view basis back to every character it encoded. Carried residents it did not read keep no basis, because the taint's protection holds for them (MC-9270 as amended by MC-12010 is unchanged). The measurement-build counter `basisCommitDrop` ships. Narrowing the taint for appending a new character is filed as #2096, with its own trace, plan and gates. Rejected options: narrowing the taint inside #2087, which would amend its scope to the taint classifier, a separate critical contract; and closing with no follow-up ticket.
