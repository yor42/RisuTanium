[EDITORIAL]

Short check of `git diff b89007681..e658cf7d2` (7 documents). No SUBSTANTIVE finding is left.

- F1 closed: gates.md and AGENTS.md now say older rulings "that read stricter" lose, and gates.md sends theme packs to Theme-pack findings.
- F2 closed: stored-data changes (format, migration, commit order, dirty tracking, GC, asset lifecycle) keep the full gates; the added optional setting is exempt, marked derived; the one-review Opus line now covers only protections against outsiders.
- F3 closed: "(Tier 2)" is gone from the repeated-rejection rule.
- F4 closed: MC-8040 is back for other product restrictions, never against deny rules or a defect.
- F5 closed: the leaked-key case is in question 2 (gates.md, skill, AGENTS.md), in the AGENTS.md Strict list, both reviewer profiles and the derived line.
- F6 closed: "When in doubt, take the higher tier" is restored in both files; being near security alone is not doubt.
- E1 closed in gates.md "Opt-in and experimental features" and the skill ("or a fix that fails its check"); see N1 for the profiles.
- E2 closed: the two core-rule lists, points 5 and 6 and the verifier scope are labelled.
- E3 closed: MC-17063 now says "first rule that sends a security change to an Opus gate" and names 7ccb62d8c correctly.

New, from the correction:

- N1 EDITORIAL (known-limitation or a few words): adversarial-reviewer.md and opus-reviewer.md still say "nothing else holds it after one round of fixes", which now disagrees with the new fix-check exception. Correction: add ", unless a fix fails its check" to both (the summaries in gates.md "How a reviewer decides" and AGENTS.md may take the same words).

Links: the one new link (#theme-pack-findings-mc-3638) resolves; no heading anchor changed. Limits: diff only, no tests or builds, repository not written. Rebuttals: none.
