Block MC-17060..17069. Raised in the corerule session (the core rule goes into AGENTS.md and docs/workflow). Lane A asked the questions with AskUserQuestion on 2026-12-27 and the maintainer answered at 01:48 UTC; the quotes are from lane A's transcript of that session.

### MC-17060 — Core rule: protect saved data and people from harm they did not choose; what a person switches on knowingly is theirs, 2026-12-27

Kind: product ruling

- Tag: maintainer ruling (AskUserQuestion, asked by lane A). Date: 2026-12-27. Sweep ref: none.
- Question (verbatim): "Should this become the top rule of the project, above older stricter rulings? "We protect saved data, and protect people from harm they did not choose. What a person switches on knowingly is theirs: one clear warning, then it works, provided as is." Today a design only has to weigh "warn rather than restrict" and may still restrict."
- Answer: "Yes, top rule (Recommended)". Its option text: "Goes into AGENTS.md and gates.md. Agents may no longer block or shrink an opt-in feature because it could be misused. Your own deny rules, saved data and hidden dangers stay protected." Not chosen: "Only for Hybrid and Utility"; "No, keep today's rules".
- Supersedes, for opt-in features, every older or stricter reading, including the `MC-8040` check as `MC-12900` and `MC-12904` worded it (weigh it, but a restriction may still win) and the undefined word "security" in `MC-2745` and `MC-2746`. Extends `MC-8040`, `MC-14640`, `MC-16770` and `MC-16771`.
- Related: `MC-175`, `MC-912`, `MC-16710`, `MC-16810`, #3052 (auto-approve switch; that session records its own answer).

Lane A's wording, not the maintainer's: the list of what stays strict (saved data, storage formats and migration, a stuck app, an outsider acting through something the user did not knowingly give that power, leaked keys); that shared content, an import or a model cannot make the choice for the user; that "It is not proven safe" is not a finding; that a question about a risk always offers "let the user switch it on, with a warning" and does not recommend the strict option only because it is safer.

This session's wording, not the maintainer's: a danger that the warning leaves out is fixed by naming it there; what the warning names is chosen, also when files are deleted or sent; weakening a protection counts as Tier 2 only when it changes something for people who have not switched the feature on; a new optional setting is no format change when older data loads without it; a leaked key counts even when no outsider acts.

### MC-17061 — Opt-in and experimental features get one review and one round of fixes, then ship, 2026-12-27

Kind: product ruling

- Tag: maintainer ruling (AskUserQuestion, asked by lane A). Date: 2026-12-27. Sweep ref: none.
- Question (verbatim): "How should opt-in and experimental features be reviewed? Today anything near security gets a designer, two gates and as many rounds as it takes; 29 of 101 recent tickets had three or more rejections. Fewer rounds mean faster features and more bugs that users find first."
- Answer: "One review, then ship (Recommended)". Its option text: "One short plan, one review, one round of fixes. What is left is listed as a known limit. Only lost data, a stuck app or harm the user did not choose holds it longer. Storage and migration keep the full gates." Not chosen: "Two rounds at most"; "Keep the gates as they are".
- Amends, for these features: `MC-2746` (Tier 2 for "security") and the round rules of `MC-16770`.

Lane A's wording, not the maintainer's: the fixes get a short check that they do what they say, not a new hunt; being near security does not make such a feature Tier 2. This session's wording: the one review is an opus-reviewer's when the diff changes the code of a protection against outsiders (`MC-912`).

### MC-17062 — Existing limits on opt-in features are listed and the maintainer picks, 2026-12-27

Kind: product ruling

- Tag: maintainer ruling (AskUserQuestion, asked by lane A). Date: 2026-12-27. Sweep ref: none.
- Question (verbatim): "What should happen to the restrictions that already exist? Many were chosen by an agent or by a question whose recommended answer was the strict one: for example limits on changes per reply, files that always ask, and features that are refused instead of warned about."
- Answer: "List them for me to pick (Recommended)". Its option text: "One session collects every restriction on opt-in features in one plain table: what it blocks, why, who decided it. You choose which become a warning or a setting." Not chosen: "Only from now on"; "Loosen them all".
- Consequence: `MC-8861`, `MC-8863` and the other existing limits stay in the app until the maintainer picks from that table (session limitlist). No ticket removes one on the side.

### MC-17063 — What "security" was meant for in the rules, 2026-12-27

Kind: product ruling

- Tag: maintainer statement (typed to lane A in chat, 01:45 UTC). Date: 2026-12-27. Sweep ref: none.
- Verbatim: "I think problem was my initial security scope - I remember adding security to the rule to fix major security holes, where 3rd party attacker could attack the app through iframe of realm, etc. but I think it drifted to 'everything must be proven safe'."
- Meaning for the rules: "security" means protection against an outsider's attack, not proof that a feature is safe.

What the repository shows (session evidence, not the maintainer's words): the first rule that sends a security change to an Opus gate is `MC-912` (2026-10-31, commit 9c691d01b). It sent changes to a single point that enforces a security boundary to an Opus review, and its case was CHORE-552, the native network policy for untrusted card and plugin requests. `MC-2745` and `MC-2746` (2026-11-20, commit cbc4e39bd) then made the bare word "security" a Tier 2 ground and a blocks-merge ground, without saying whose attack is meant. `MC-16771` (2026-12-26) narrowed it to genuine dangers. Older mentions are minor: AGENTS.md (e712a3505, 2026-09-20) names "security isolation checks" as an example of a specialist task, and 7ccb62d8c (2026-10-08) kept security work out of the low-cost review pilot. No record of the Realm iframe reason was found in the decision log.

### MC-17064 — The wording of the core rule in the workflow documents is approved (PR #3054), 2026-12-27

Kind: product ruling

- Tag: maintainer approval (AskUserQuestion, asked by the corerule session). Date: 2026-12-27. Sweep ref: none.
- Question (its first sentence, verbatim): "Do you approve writing your core rule into the workflow documents like this (PR #3054, documents only)?" The preview showed each changed rule, old and new.
- Answer: "Approve (Recommended)". Not chosen: "Change something first"; "Do not merge".
- Shown in the preview, among others: a new optional setting does not count as a change to how data is stored; a leaked key counts like an outsider's attack; the example table of `MC-12903` is removed; existing limits stay until the maintainer picks (`MC-17062`).
