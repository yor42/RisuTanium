# Review gates and evidence

Every AI-authored application-code change gets a fresh independent review after implementation; an implementer never self-approves. The [subscription-first contract](subscription-first.md) still defines batch scope, critical-contract classification, durable acceptance and device stop conditions. Items marked "derived" are a session's reading, not the maintainer's words, and yield to any maintainer decision.

## Core rule (MC-17060)

**We protect saved data, and protect people from harm they did not choose. What a person switches on knowingly is theirs: one clear warning, then it works, provided as is.**

This is the maintainer's top rule. It wins over older rulings, and over sentences in these documents, that read stricter. The two lists below are lane A's wording and yield to the maintainer.

**Protected, with the full gates:**

- saved data: loss or damage, storage formats, backups and migration;
- an app that gets stuck or cannot start;
- harm the user did not choose: an outsider acting through something the user did not knowingly give that power (a Realm page or iframe, a shared card, module, preset, plugin, theme, chat, lorebook or backup, a web page, an MCP server, a model's reply, another app on the device, another device that can reach the server). Leaked keys belong here.

**The user's own choice** is a feature or setting that is off by default and that the user switches on after one clear warning, which says in plain words what can happen.

- No plan, review or default blocks, caps or shrinks it because it could be misused or could go wrong. "It is not proven safe" is not a finding.
- Only the user can make the choice. Shared content, an import or a model cannot.
- The user's own deny rules are still enforced as written.
- Derived: what the warning names is chosen, also when files are deleted or sent. A danger that the warning leaves out is fixed by naming it there. A bug that loses saved data is never chosen.
- Limits that exist today are not removed on the side; the maintainer picks from a list which become a warning or a setting (MC-17062).

**How a reviewer decides.** Ask three questions:

1. Is saved data at risk?
2. Can a key or secret leak, or can an outsider do harm, through something the user did not knowingly give that power?
3. Is the app stuck, or unable to start?

What a theme pack can do follows [Theme-pack findings](#theme-pack-findings-mc-3638) instead.
A yes with a realistic path blocks. If all three are no, an opt-in or experimental feature gets one review and one round of fixes, then ships; any other change is held only by what normal or occasional use reaches ([What may block a change](#what-may-block-a-change-mc-16770-mc-16771)).

## Size tiers (MC-2746)

The session sizes each ticket before planning and states the tier in the PR body.

| Tier | Scope | Gates |
|---|---|---|
| 0 | Copy, style, locale, test-only or mechanical change | One independent review, then CI. No plan gate. |
| 1 | Contained logic or UI; opt-in and experimental features | A short plan in the session (no designer), one Gate 2, then CI. |
| 2 | Persisted format, on-device data, migration, signing or build pipeline, Tauri platform configuration, a protection against outsiders (network policy, permission gates, native bridges), any other critical contract (durability/commit order, dirty-tracking dependencies, persisted read/write/GC/asset lifecycle), or otherwise expensive to reverse (derived: also a public API or schema) | Designer plan, grilling (MC-778), Gate 1, opus-reviewer for the changed critical contract, senior-advisor challenge before implementation when the plan is expensive to reverse, Gate 2, then CI. |

When in doubt, take the higher tier. Being near security alone is not doubt.

**Opt-in and experimental features (MC-17061):** one short plan, one review, one round of fixes, then ship. The fixes get a short check that they do what they say, not a new hunt. What is left is one line each under known limitations in the PR body. Only a yes to one of the three questions above, or a fix that fails its check, holds the change longer.

- Being near security does not make such a feature Tier 2. Changing how saved data is stored does (format, migration, commit order, dirty tracking, GC or asset lifecycle), and so does weakening a protection against outsiders for people who have not switched the feature on. Derived: a new optional setting, such as the feature's own switch, is not a format change when older data loads without it. Where possible, only the affected part goes through Tier 2.
- Derived: the one review is an `opus-reviewer`'s when the diff changes the code of a protection against outsiders (MC-912).

## Gate sequence

1. **Plan (Tier 2).** The designer records requirements, scope, approach, expected files, invariants, risks, acceptance scenarios, required tests (each a regression reproducer, compatibility guard or diagnostic, with mutants to kill), trade-offs and upstream compatibility. The Orchestrator routes and does not author the plan. An independent reviewer with a clean context tries to falsify it, including accidental feature loss, broken existing artifacts or integrations and unsafe migration.
2. **Implement** the accepted plan through the appropriate worker. The implementer's private reasoning does not go to the reviewer.
3. **Check.** The session runs targeted tests and `pnpm check` before pushing; PR CI is the full run ([CI ownership](#ci-ownership-mc-2014-mc-2036-mc-2240)). Check exit codes. Evidence states working changes and relevant untracked files; HEAD alone is insufficient.
4. **Gate 2.** A different fresh reviewer gets the requirements, accepted plan, actual diff, relevant source and evidence, and challenges correctness, uncovered paths, assumptions, compatibility, drift, comments, commit claims and pre-change failures. A native Sonnet reviewer is the default (MC-2748). Use `opus-reviewer` when the diff changes a critical contract: format/backup compatibility, durability/commit/recovery order, dirty-tracking dependencies, persisted read/write/GC or asset lifecycle, migration, or a single point that enforces a protection against outsiders, such as network policy, permission gates or native bridges (MC-912). Name the changed contract and failure scenario; filename or save-path adjacency does not qualify.
5. **Arbitrate** by evidence, not model seniority or vote. The Orchestrator decides routine cases and records in the ledger row the single source read or command that settled each. A finding is disputed when a designer or coder marks it REBUTTED and the reviewer's next round answers NOT ACCEPTED. A verdict is borderline when the token disagrees with the SUBSTANTIVE/EDITORIAL labels, or when the implementer rebuts a label. A disputed or borderline case that one direct read or command does not settle goes to a fresh arbiter per [routing](routing.md) before the verdict is acted on; the ruling also decides whether the round counts toward the reject streak. Unresolved material disagreement goes to senior-advisor with both positions and the source evidence; if that is unavailable, a blocker remains, not acceptance.

## Batches and sessions (MC-14550)

A batch is one Gate 1, one implementation and one Gate 2 over tickets in the same area (shared files or mechanism), normally one PR; per-ticket commits inside it are fine. It is not one session working several tickets one after another: the earlier ticket's context rides along into the next, costs tokens, and a failure in the first spoils the rest. Tickets that do not share one gate round, and the stages of one design (S1, S2, S3, ...), each get their own fresh session, worktree, branch and PR, seeded from the stage handoff, the design documents and the repository, not the previous transcript. Lane A groups tickets into a batch only when they pass that test, and says so in the staging prompt; when unsure it stages separate sessions.

Existing same-origin follow-ups (open issues that came out of one design, port wave or review) are clustered into batches by the same test, so one Gate 1, one implementation and one Gate 2 cover them instead of one session per follow-up (MC-15078). A same-area follow-up that appears during a ticket is a scope-question answer ("Include in this PR"), not a new issue.

### Closing a sizing or design ticket (MC-14770)

When sizing is done, each stage is split into its own build ticket. The sizing or design PR files one issue per build stage first, lists them in its PR body and closes the concept issue with its own keyword (`Closes #N`, one keyword per issue, MC-2775); the closed sizing issue is never offered as a candidate again, its stage issues are. A docs PR alone does not close a concept issue that has no stage issues yet: it stays open and becomes a candidate again later. Tracker and umbrella issues (campaign trackers such as #2150, #2305, #2377) stay open until their stages are done. A design that concludes "do not build yet" files a trigger-condition issue, or keeps the issue open and says why in the PR body. Lane A checks before offering a ticket that it is not a sizing issue whose stages are already filed; if the sizing PR merged without closing it, lane A closes it by hand (standing permission for exactly this case, MC-14770) and names it in the handoff.

## Outcomes and remediation

- `[REJECT]`: substantive design, logic, data-safety or test correction required.
- `[EDITORIAL]`: behavior accepted, but a false or misleading comment, title, document or commit claim needs correction.
- `[APPROVE]`: acceptance scenarios hold, important invariants are evidenced and no substantiated blocker remains. Non-blocking improvements are listed separately.

These tokens, the SUBSTANTIVE and EDITORIAL labels, the follow-up classes, `plan-level`, ACCEPTED / NOT ACCEPTED and the escalation kind `three-reject` have machine and template consumers (`workflow-control.mjs` and its test, the follow-up issue template, the archived `lane-a-pr-check.template.js`). Recheck the consumers before renaming any of them.

**Who revises.** Consolidate remediation into one brief: each finding, affected requirement, change boundary and needed verification, with optional improvements apart.

- A Gate 1 `[REJECT]` goes back to a fresh designer instance. `[EDITORIAL]` findings and non-blocking amendments on an `[APPROVE]` become numbered items in the implementation checklist (MC-329); the plan is not rewritten.
- A Gate 2 `[REJECT]` goes to one fresh coder with the verdict, the diff and the acceptance requirements (MC-894). Each finding states plan-level: yes/no with the plan section. The designer returns, and the affected Gate 1 reopens at the affected breadth, when the reviewer says yes or the implementer writes AMENDMENT REQUESTED. Plan-level means a changed shared contract or invariant, a materially different design, contradicted evidence, invalidated acceptance, or a missing or wrong required test.

**Who re-checks.** Every executable fix is reviewed for the behavior it affects. Resume the finished reviewer only within about 5 minutes; otherwise start a fresh one with the earlier verdict, the fix diff and the acceptance requirements. The round count continues. A re-check goes to a fresh native Sonnet `adversarial-reviewer` unless the fix itself touches a critical contract (MC-895, MC-899, MC-3767; [test and registration](routing.md#remediation-re-checks-mc-3767)). Editorial fixes need only a check of the diff and the corrected claims.

**Repeated rejection.** `[EDITORIAL]` neither counts nor breaks the streak.

- Second substantive `[REJECT]`: reconsider the mechanism. If the rejections come from the subsystem's structure, the designer writes a short rewrite alternative beside the patch (MC-697). Derived: the session also offers the maintainer a product simplification of the case that keeps failing.
- Third in a row, across plan and implementation gates: senior-advisor weighs rewrite against patch before a fourth revision, and the designer revises under that direction.
- A rewrite is bounded: one subsystem with a named interface, callers keep their contract, the stored format is unchanged or changed only under MC-175, MC-223 or MC-350, and the size is estimated in files and lines. It wins only if it removes the failure class, costs about the same as or less than patching and keeps all working behavior. It needs the senior-advisor challenge, the maintainer's approval, a fresh designer and a fresh Gate 1; the streak then resets, the old tests stay as compatibility guards and each earlier finding becomes a reproducer.

Every Gate 1 verdict carries an advisory "Simpler path" section (MC-777): would a bounded rewrite or a simpler mechanism remove the failure class? "None found" is valid. A substantiated structural finding lets the orchestrator ask for the MC-697 alternative at any rejection.

Derived: split a risky tail into separately gated stages with the safe work first, and name scope drift aloud.

## What may block a change (MC-16770, MC-16771)

This section decides whether a finding about behavior is SUBSTANTIVE, at Gate 1, Gate 2 and re-checks. A false claim, a test that proves nothing about a required scenario, missing required evidence, a broken build or CI run and a breach of a settled ruling keep their own rules.

1. **Every finding about behavior states** how a user gets there (steps), how likely that is (normal use, occasional or rare) and what is lost. "Possible in theory" without steps is not a finding.
2. **Always blocks, also when rare:** a yes to one of the three questions of the [core rule](#core-rule-mc-17060). Saved data counts as lost even when a backup could bring it back. A case that needs two unrelated failures at the same time (for example a power cut plus a damaged file) is a known limitation.
3. **Anything else blocks only when normal or occasional use reaches it**, a failed acceptance row included. A rare case is a known limitation: one line in the PR body, with no fix, no issue and no further round. A missing test for it is not a `verification-gap`.
4. **From the third round of a gate on**, only point 2 and defects caused by the latest revision block. For an opt-in or experimental feature this already holds after its one review and one round of fixes.
5. **An outsider's attack counts only when all three hold** (points 5 and 6 are lane A's wording, MC-16771); otherwise it is `advisory`:
   - a realistic outside source, as listed in the core rule;
   - a path that works in the app as people run it, without the user having knowingly allowed it;
   - real harm: it runs code on the device; reads or sends out keys, passwords, private chats or files; changes or deletes files outside what the user allowed or against their own deny rule; takes over the server; or spends the user's money.

   Extra hardening, an attacker who already controls the PC, the account or the browser profile, and a plugin or tool doing what the permission shown to the user covers do not count.
6. **Holes that upstream has too** and that the change neither adds nor widens never block it, unless closing one is part of the ticket. When point 5 holds, the session names the hole to the maintainer in one question; that question holds nothing, and the hole is not fixed on the side. Upstream cards, modules, presets and plugins are not broken to close a hole that fails point 5 (MC-175, MC-14640, MC-16710).
7. **Removing or weakening a protection the app has today** is a maintainer decision. An opt-in switch that the maintainer approved is that decision.

## Finding classifications (MC-12896, MC-12901)

Every SUBSTANTIVE finding carries one of the first three classifications. The other three are listed apart from the findings, carry no label and never set the token.

| Report name | Meaning and effect | The item states |
|---|---|---|
| `defect` | Any SUBSTANTIVE ground that is not one of the next two, including a breach of a settled maintainer ruling (a product ruling, or an entry recorded before 2026-12-20 read as written; never a [scope cut](records.md#decision-kind-product-ruling-or-scope-cut-mc-14060)). Blocks | the blocking record below |
| `verification-gap` | Required evidence is missing, so correctness or data safety cannot be established. Blocks | the blocking record, with the smallest decisive check as closure condition |
| `new-risk` | Harm the user did not choose has become reachable beyond what an accepted record covers. `[REJECT]`, and the round counts; the orchestrator asks the maintainer, and the change does not commit or merge while the behavior is reachable. What a user switches on knowingly is never a `new-risk` | the blocking record, the record or MC entry that accepted the earlier exposure and the reopen trigger that fired. Closure: the maintainer's recorded answer, or the behavior removed or gated and shown by a test |
| `policy-conflict` | A choice no ruling settles, or two rulings in conflict; the core rule settles a conflict with a stricter one. Listed under "Maintainer questions"; does not count toward the streak. A PR whose diff contains the questioned behavior waits for the answer | the existing behavior and the options |
| `advisory` | Hardening or a usability improvement. Becomes a known limitation, or is dropped with a reason | its benefit and its cost to the user |
| `accepted-limitation` | Covered by an [accepted-risk record](records.md#accepted-risk-records-mc-12896-mc-12905) whose invariants hold and whose reopen triggers have not fired. A stricter option alone never reopens it. A broken invariant is a `defect`, a fired trigger a `new-risk` | the record and what was checked. A scope cut is reported this way only for the ticket that made it |

- An EDITORIAL finding takes no classification.
- Prior approval never suppresses a real defect in what the core rule protects (MC-12900). A record covers only the risk it names.
- A changed label or classification does not reset the round count or the history of the issue. Moving an open SUBSTANTIVE finding to a non-blocking class states what evidence changed; a dispute takes the arbiter route.
- A reviewer's handback line 3 names every open `new-risk` hold and Maintainer question.

**Blocking record (MC-12902).** Every SUBSTANTIVE finding records the governing contract, the input or reachable state, the expected and the observed (or predicted) outcome, the affected scope, the evidence and a testable closure condition. A record with a missing field is completed, never dismissed for it. Any fix that meets the closure condition and restores the contract closes the finding; a preferred fix is `advisory`. A finding that demands a new prerequisite (a stage, ticket or protection that must land first) explains why the next stage cannot safely proceed without it.

## Follow-up policy (MC-2745)

1. The reviewer gives every finding one class. The first two are SUBSTANTIVE; a SUBSTANTIVE finding becomes a known limitation only with a recorded maintainer acceptance, or as the core rule and [What may block a change](#what-may-block-a-change-mc-16770-mc-16771) say.
   - **blocks-merge**: a yes to one of the three questions, an OS break or softlock, or a failed acceptance row that normal or occasional use reaches;
   - **fix-in-this-PR**: small, or adjacent to the touched code, and, for behavior, reached by normal or occasional use;
   - **known-limitation**: one line in the PR body.
2. Reviewers never file issues. The owning session files one only for a real bug that the PR does not fix, or for a left-out part that the maintainer, when asked, wants built (MC-16772). Small polish is fixed in the same PR or dropped with a reason; "when the file is next touched" is no reason to file.
3. Before filing, search the open issues on the same file or area and comment on a match instead. Derived: close or update the trivial open issues on a file you touch in the same PR.
4. At most **2 new issues per PR**, each from the follow-up template with an owner, a trigger ("after #123 is merged" or a date), a severity and the `follow-up` label. More needs the maintainer's yes or folds into an existing issue. An issue filed for a scope cut (MC-14060) counts.
5. "Drop with reason" is a valid leftover disposition: the PR body names the finding and why it is not worth doing.
6. A gap a reviewer finds is not automatically a gate: weigh risk, test effectiveness, cost and blocked work, and prefer fast deterministic tests over long real-time runs (MC-2469).
7. Derived: a ui-audit run puts its candidates into one issue, with the same cap. When the closed/opened ratio falls, lane A pauses new filing in favor of sweep batches ([weekly sweep](records.md#weekly-sweep-mc-2745)).

### Theme-pack findings (MC-3638)

A theme pack is untrusted data the user chose to run. A finding about what a pack can do is blocks-merge only if it shows one of these invariants broken:

1. pack content runs code;
2. a network request leaves the app;
3. data is written outside the pack's own records (derived exception: the scheme switch);
4. intake is unbounded (derived: in bytes, entries or parse time; render cost is not part of this);
5. safe start fails (derived: after a cold "Start without theme pack" launch the pack still applies, Theme pack settings opened in that launch cannot turn it off or remove it, or pack-authored effects remain after it is off).

Anything else a pack can do, including hiding, covering or restyling any control, prompt or notice, is a known-limitation: one line in the PR body, with no new guard and no question to the maintainer per finding. MC-3638 is the recorded acceptance that the follow-up policy asks for. Data-loss prompts and the save-failure notice are included: their merged own-colour protection stays frozen as best-effort (MC-3639).

Derived from MC-3638:

- A blocking finding carries a reproducer. For invariants 1 to 3 that is an observed execution, request or write, and probing is free. Invariants 4 and 5 use one fixed corpus plus device rows.
- A softlock caused by a pack blocks only under invariant 5. A pack that hides or breaks Theme pack settings while it is on is a known-limitation as long as safe start works.
- A known-limitation under this rule is labelled EDITORIAL and does not change the review token.
- Plans carry no acceptance row about all packs outside the five invariants. Existing protections are tested by examples.
- Reviewers and designers propose no new invariant or protected part for a known-limitation.
- Ordinary bugs, compatibility and test defects in theme-pack code are reviewed as usual.

## Upstream triage and merge (MC-2341, MC-2976, MC-4470, MC-11050)

A set of new `upstream/main` commits (`git fetch upstream`; `git log HEAD..upstream/main`; upstream is read-only) is handled in three steps, always in this order:

1. **Triage ticket.** A findings-only session reads every commit against the fork (files the fork changed, `.bin`/`.rtb` compatibility, locale keys, Android, updater and native HTTP paths) and returns adopt, port, or skip per commit with reasons, a doc-verifier check, and port tickets proposed. Maintainer decisions on the ports are asked with AskUserQuestion.
2. **Port PRs.** Each adopted change is hand-ported by its own ticket (the fork's tree differs, so upstream commits are not merged as-is) and merged first.
3. **`-s ours` merge PR.** After the ports merge, lane A records upstream as merged: from a worktree on a branch off `origin/main`, `git merge -s ours upstream/main` (tree unchanged), then a docs commit adding the dated section to `Agents/Upstream-Merges.md` (disposition table: PORTED / SKIPPED / ALREADY COVERED / NOT APPLICABLE, persistence, follow-ups, next-merge recipe). Open the PR and merge it with a **merge commit**, never squash, so upstream stays a parent and `git rev-list --count HEAD..upstream/main` is 0. Skipped upstream changes cannot be re-merged; they are ported by hand or tracked as tickets. Move the version suffix (`appSubVer`, `version.json`) only when upstream bumps it, and run `node util/checkVersionAgreement.mjs` if it does.

A triage brief must name this rule so the session proposes ports and skips in terms the later merge can record. Main changes only through merged PRs (MC-2778), so the `-s ours` merge goes through a PR like any other change.

## CI ownership (MC-2014, MC-2036, MC-2240)

PR CI (`.github/workflows/ci.yml`: unit tests in six shards split by recorded duration, their coverage proven by `util/checkShards.mjs`, `pnpm check`, build, the release check `pnpm check:dist`, and a Node server smoke test) is the full run, on the PR's own snapshot, also for a change to shared test setup, mocks or configuration. Implementers, remediation workers and Gate 2 reviewers run targeted tests, reproducers, mutants and `pnpm check` (with `NODE_OPTIONS=--max-old-space-size=8192`, as CI does), never the full suite. Local full runs exist only for APK and Gradle builds.

**Local run slots** (MC-1826, MC-3775; basis `%TEMP%\risu-b715\fullrun-slot-README.txt`). `pnpm check`, `pnpm build`/`buildsite`, tauri/Android (Gradle) builds and mutant sweeps over many files need a slot; targeted vitest on named files does not.

- Slots: A (`%TEMP%\risu-b715\fullrun-slot`) and B (`fullrun-slot-b`), one job each. **Until 2027-01-03 inclusive, then revert:** also C (`fullrun-slot-c`, MC-14650) and D (`fullrun-slot-d`, MC-14890).
- Start only with at least 14 GB free RAM per job; otherwise wait.
- Claim the first free slot, in order, by a successful `mkdir`, and write `owner.txt` (session, job, start time, slot letter). If all are taken, wait in a background waiter, never a busy loop.
- Vitest inside a slot job uses `--maxWorkers 6` or fewer. Leave 90 s between two runs in the same slot.
- Remove your folder on every outcome (pass, fail, crash, cancel), never another session's; report a slot older than 3 hours to lane A.

A red CI run goes to the PR's session. A failure that matches a known flake class (a test or hook timeout in a file on `Agents/Tools/full-run/flake-list.json` that passes alone, MC-1122) is rerun once and recorded; a repeat or new failure is a regression for the session to fix, and red CI it cannot clear goes to the maintainer (MC-2015, MC-2744).

CI skips Markdown, `docs/**` (except `docs/design/**`) and `Agents/**`: before merging a PR whose `CI gate` passed with the heavy jobs skipped (relevant=false), check that nothing under CI-covered paths imports the changed files. Documentation-only changes require documentation or configuration verification, not application tests. The required check is the always-reporting `CI gate` job ([ci-gate](ci-gate.md), MC-4490).

## Evidence discipline

- **Reuse** an accepted observation while its recorded read/dependency scope, runtime, configuration and inputs still apply; unrelated commits do not invalidate it, changed relevant helpers, schema or runtime do. Reverify missing or ambiguous provenance, conflicts and overextended conclusions. Respect settled maintainer decisions and raise new consequences with the maintainer.
- **Independent check.** Every decision-critical high-risk inference gets one independent source-level or execution check at the consuming decision or accepting gate; the orchestrator need not repeat an adequate one, and no report-of-report review is added. A model's VERIFIED label is not evidence.
- **Handbacks are pointers.** The Orchestrator reads the verdict line and the decision-critical sections of the report itself and verifies them against source. It records the size and hash of a verdict file in the ledger row at hand-back and re-hashes before acting on it. Briefs forbid Write or Edit of any file the agent did not create.
- **Claims.** Source claims name accessible source. Execution claims name command, result, code and dirty changes, dependencies, runtime, configuration and inputs. Count with the actual command; check arithmetic and citations. A passing mocked test is not live or native-platform proof. Measurements name runtime, hardware, inputs and limits ([measurement procedures](../../Agents/Tools/README.md)).
- **Tests.** A regression reproducer fails on the relevant pre-fix base on the intended defect and passes after; import, setup and missing-export failures do not qualify, nor does a test that fails only against an earlier draft of the change. Record the demonstrated pre-fix failure in the gate and commit claim. Compatibility guards may pass before and after and are labelled as guards. Diagnostic experiments usually stay in scratch.
- **Private data.** A brief that decodes a real `.bin`, backup or profile, on the PC or a phone, never prints a settings or key-like field (`*Key`, `*token`, `*secret`, `*password`, proxy and auth fields); it prints counts, lengths, booleans and opaque hashes, and writes only allowlisted fields to output files.
- **Fixtures.** Sanitizer-output assertions use jsdom, not happy-dom, and must fail with an identity sanitizer (MC-239). Use synthetic fixtures and isolated tests; never probe real services.

## Implementation briefs and hand-back

Standing rule (MC-329).

- **Amendment checklist.** Every implementation brief pastes each binding Gate 1 amendment and applicable orchestrator ruling as a numbered checklist. The hand-back answers every item as met / not met / amendment requested, and the Gate 2 reviewer checks that table against the diff.
- **Fixtures built like the producer.** Fixtures for a compatibility or format rule are built the way the real producer builds them (for example upstream's actual export layout). Where a helper's defaults differ from the real producer, cover both.
- **Break the rule before hand-back.** The implementer breaks the new rule on purpose with mutants in scratch (a load hook or in-memory substitution, never swapping repository files) and shows that a repository test fails for each.
- **No full suite at Gate 2.** The reviewer reruns the reproducers, its own mutants and the targeted tests, and runs `pnpm check`. An approval is conditional on green PR CI; a regression found there is a remediation round in the same session.

## Device checks

Standing rule from 2026-10-21 (MC-330). It applies to checks on a physical Android device; the device policy, the per-brief checklist and the device-row template are in [live checks](live-checks.md#device-and-pc-checklist).

- **Ceiling, time limit, exit.** Every device-check brief states a data-size ceiling, a time limit and a pass/fail exit for each check. No open-ended sessions.
- **PC first (MC-2394).** Run on the PC unless the behaviour is Android-specific (WebView or TalkBack, SAF and pickers, share intents, native reply and notifications, Android lifecycle, low-spec performance); split mixed rows into a PC leg and a phone leg.
- **Data sized to the question.** A rate needs a synthetic set of about 200-500 MB, measured a few times and extrapolated. Large or real-shape runs are reserved for Android-only risk or pre-release (see the data tier rule in the checklist).
- **Power and heat.** Before each run the device stays awake while charging and the app is exempt from battery optimisation; the screen stays on unless the check is about screen-off behaviour (MC-330 item 2). Exception: thermal A/B timing runs use the dual gate before every window (screen off, battery and CPU zone both below their caps; MC-2308 method note); never keep the screen awake while cooling.
- **Batch.** Gather device checks of several stages into one planned session.
- **Stop and carry forward.** For each named claim/setup/hypothesis allow the planned check plus one targeted diagnostic retry, then park. Persist attempts and accepted limits across devices/batches/context clears. Reopen only for changed relevant implementation/setup, a new hypothesis, contradicted evidence or explicit maintainer instruction; name that predicate before dispatch. An optional inconclusive oddity does not block unrelated scope; a named required unmet claim blocks only its affected acceptance.

Still owed: the comparison between a scripted and a human SAF folder grant (MC-14174) has not been run; scripted SAF rows prove the app-level grant only.

Ports, processes, profiles, data tiers and the rest of standing practice are in the [device and PC checklist](live-checks.md#device-and-pc-checklist). On the two Note 9s, MC-1666 allows `pm clear` and app-storage edits; elsewhere never hand-edit app state.

## Repository and comment discipline

Reviewers are read-only in the repository by doctrine. Differential tests, mutants and scratch configs stay outside the tree; never mutate production source in place and restore it for a review.

Code and test comments state invariants and non-obvious consequences, not history, reviewer rounds or removed mechanisms. Test titles name required behavior. No repository source line numbers in comments. Before a code gate inspect added source lines for `round [0-9]|MAJOR|MINOR|mutant|brief|first implementation|previously|no longer|used to`, then read changed comments for stale mechanisms. Dated reports and gate records hold history and verified line references. No format churn.

## Documentation

Flow: evidence → bounded document writer → independent claim verification → orchestrator, on native doc-writer and doc-verifier (MC-2748). The verifier checks (derived: only the claims that feed a decision): VERIFIED / WRONG / STALE CITATION / OVERSTATED / INCOMPLETE / UNVERIFIABLE. Missing evidence stays `TODO(evidence)`. Reference packets list intended behavior and suspected bugs separately; a suspected bug needs its own investigation and plan before a fix. Record-clerk drafts do not decide product policy, edit governance or replace independent verification. Log dispatches and outcomes without altering old claim text or report numbering.

## Gate 1 and Gate 2 acceptance criteria

The orchestrator names a gate owner in the brief. The owner closes the record against the actual reviewed snapshot, with every blocking finding's disposition and the check evidence.

| Gate | Ready for review | Approve / editorial / reject |
|---|---|---|
| Gate 1: plan | Problem and scope; the expected user workflow, its boundaries, acceptance scenarios and known limitations; decision-critical product decisions settled (unresolved ones block the affected part); compatibility invariants; evidence for load-bearing premises; risks and target-specific checks; required tests classified and mutants named; each product restriction with the fields under [Before Gate 1](#before-gate-1-sizing-and-product-behavior). A missing restriction field is EDITORIAL; a restriction with no authority is a Maintainer question. | APPROVE when the approach can satisfy the requirements and no substantiated blocker remains. EDITORIAL when only wording or citations need correction. REJECT when scope, product behavior, premise, invariant or check strategy is materially unsafe or incomplete. |
| Gate 2: implementation | Accepted requirements and plan (Tier 0 and 1: the in-session plan or the issue's acceptance text), final diff and dirty snapshot, runtime and test evidence, comment and commit claims, disclosed residuals. The reviewer compares the diff with what Gate 1 recorded and inspects newly introduced behavior. | APPROVE when requirements and scenarios hold, invariants are evidenced and residuals are known and, where required, consented. EDITORIAL when behavior is accepted but a claim, title or comment is false or unclear. REJECT for a behavior, safety or meaningful verification defect. |

| Correction or finding | Closure | Reopen Gate 2? |
|---|---|---|
| Wording, citation or factual claim; executable semantics unchanged | The reviewer or a doc-verifier checks the claim and that the diff is editorial only. No test rerun. | No |
| Behavior fix within the accepted design | Targeted independent re-check and checks of the affected behavior | No; review the affected behavior |
| Changed shared contract or invariant, material design change, contradicted evidence or invalidated acceptance | Reopen the affected plan and the independent implementation gate | Yes, at the affected breadth |
| An editorial correction reveals a substantive misunderstanding | Reclassify as REJECT; reopen the affected analysis | By its substantive effect |
| Accepted optional improvement | Record as optional | No |

## Commit-message preparation

The orchestrator supplies the actual diff, requirements, test commands and results, limitations, gate dispositions and intended commit scope. Routine drafts go to `record-clerk`, complex technical explanation to `doc-writer`; a draft contains no invented statistics, full-suite claims or unsupplied behavior conclusions. A `doc-verifier` checks ordinary commit claims; for a changed critical contract the `opus-reviewer` does so within its gate. A corrected message without a behavior change does not reopen Gate 2. The orchestrator commits under the [approval matrix](#approval-matrix-mc-2744), staging exact owned paths and preserving others' work.

## Before Gate 1: sizing and product behavior

For Tier 2 work, obtain a targeted sizing packet before planning: the actual trigger and load-bearing evidence, affected subsystems and endpoints, the smallest coherent boundary, viable stages and user-visible error behavior (skip, repair, refuse or pause). Size the shared cause instead of patching endpoints; do not inventory speculative edge cases. An unresolved decision-critical product question blocks only the part that depends on it. Ask the maintainer for product trade-offs, not for facts that source or runtime evidence can settle.

**Product restrictions (MC-12896, MC-12904, MC-17060).** A plan, design or review does not add a restriction to an opt-in feature because of misuse or risk; it adds a warning. Any other proposed restriction (anything that removes, blocks or narrows a user-visible workflow) names its scope, its authority (a maintainer ruling with its MC ID, a design choice or an unconfirmed proposal), what it protects under the core rule, the concrete failure it prevents, the normal workflow it affects and the least restrictive alternative; one sentence is enough for a routine detail. A warning is weighed first here too (MC-8040), but never against the user's own deny rules or against closing a `defect`. Only a maintainer ruling settles product policy: a reviewer's recommendation, a specification's default, a test, an earlier implementation or a design choice recorded in an MC entry does not. A Tier 2 designer brief carries these fields and the core rule.

**Asking a choice (MC-12896, MC-17060).** A question shows the existing behavior, the actual consequence of each option and which option keeps the current scope. Separate decisions are separate questions. A question about a risk always offers the free option, "let the user switch it on, with a warning", and never marks the strict option as recommended only because it is safer.

**Scope questions (MC-14060, MC-15078).** A question about whether something belongs in this ticket offers "Include in this PR (same area, small)" first, then "Not in this ticket, build later" apart from "Never / not wanted". "Build later" is recorded as `Kind: scope cut` with the deferred part and its follow-up issue, "Never" as `Kind: product ruling`. Briefs carry each decision's `Kind` with its MC ID ([Decision kind](records.md#decision-kind-product-ruling-or-scope-cut-mc-14060)).

**Grilling step (MC-778).** For Tier 2 work, before Gate 1, an independent agent (not the designer) reads the sizing and the draft plan and lists every product or error-behavior ambiguity, each with a recommended option. The orchestrator drops what existing MCs or the core rule already settle and asks the maintainer the rest with AskUserQuestion, recommended option first; the designer finalises the plan with the answers. A product question that Gate 1 still raises goes to the maintainer and is not a substantive `[REJECT]`. The session records its own decisions from its own MC block; device rulings are asked by the PR's session (MC-2713, amended by MC-3774; lane B until the device lease PR merges).

If implementation materially drifts from the accepted design, reopen the affected part of Gate 1.

## Technical acceptance and administrative closeout

A review verdict accepts the technical evidence at its stated scope. An item is COMPLETE when its PR is merged on green CI, its issue is closed with a link to the PR, its board card has moved, and every leftover is dispositioned (MC-2747; [item records](records.md)). Missing records alone do not restart Gate 2 or rerun application tests; a substantive defect, contradicted evidence or invalidated acceptance found at closeout reopens the affected analysis.

## Approval matrix (MC-2744)

Once the maintainer has approved a ticket or task (chosen it, ordered it or queued it), its session runs it to a merged PR without asking at each step: sizing, product-decision grilling, plan, gates and their revisions, advisor escalation where the rules require it, implementation in its worktree, host tests, red-before-green and mutant evidence, remediation, then the actions below. A decision that the maintainer's records already settle is not asked again. Rows marked "derived" are not part of MC-2744.

| Action | Who | Ask? | Source |
|---|---|---|---|
| Commit in the ticket worktree after Gate 2 APPROVE or EDITORIAL (no `new-risk` hold or Maintainer question about behavior in the diff open) | ticket session | No | MC-2744; the hold is MC-12896 as applied in MC-12901 |
| Push the ticket branch; open the PR on yor42/RisuTanium (always `--repo yor42/RisuTanium`) | ticket session | No | MC-2744 |
| Turn Auto-fix on when the PR opens | ticket session | No | derived (practice since 2026-11-20) |
| Auto-fix CI commits on the PR | ticket session | No | MC-2744 |
| Merge (merge commit) when CI is green and the PR diff matches the reviewed diff | lane A | No | MC-2744, MC-2015 |
| Merge a PR that CI skips (docs or records only) when its diff matches and the import check in [CI ownership](#ci-ownership-mc-2014-mc-2036-mc-2240) passes | lane A | No | derived (MC-2015 applied to paths CI does not run) |
| PR diff differs from what was reviewed | ticket session | Re-review first | derived (MC-2015 merges only a matching diff) |
| Red CI the session cannot clear | maintainer | Yes | MC-2744, MC-2015 |
| Product, scope, persisted-format or security choice | maintainer | Yes | MC-2744 |
| Personal devices: the Fold 7 is never touched; a Tab S9 run is asked, except the [test-folder checks](live-checks.md#tab-s9-test-folder-checks) (MC-16441). Note 9 runs with synthetic data need no ask (MC-1666) | maintainer | Yes | MC-2744 as amended by MC-2776 and MC-16441 |
| Destructive cleanup | maintainer | Yes | MC-2744; a clean, merged ticket worktree is removed by lane A under MC-4189 (or by its own running session under MC-1918) |
| Protected paths (`docs/branding/**`, ToS, Privacy, `Legal.svelte`, `.claude/settings.json`, `.github/workflows/ci.yml`, `src/styles.css`, signing material) | maintainer | Yes | MC-2744; derived: `settings.json`, `ci.yml` and `styles.css` come from lane A's ask list (#2920) |
| Close an issue through the merged PR's own closing keyword | ticket session | No | MC-2775 |
| Closing an issue by hand (any close other than the merged PR's own keyword) | maintainer | Yes | MC-2744, MC-2775 |
| Upstream `-s ours` merge PR after the port PRs have merged (see [Upstream triage and merge](#upstream-triage-and-merge-mc-2341-mc-2976-mc-4470-mc-11050)) | lane A | No | MC-2341, MC-2976, MC-4470; ruling MC-11050 |
| Archive a finished session (deliverable merged or handed off, closeout clean, nothing running) | lane A | No | MC-3764; the test in parentheses is derived |
| Start a ticket session from lane A's staging prompt, which names its model ([routing](routing.md#session-and-designer-model-mc-3643-mc-3765)) | maintainer, in `claude -rc` | Yes: lane A recommends tickets through AskUserQuestion | MC-4187 (lane A no longer starts sessions; amends MC-3622 and MC-3764); naming the model is derived from MC-3643 |
| Remove a merged ticket's worktree and branch | lane A, right after the merge | No | MC-4189 |
| Push directly to `main` | nobody | Retired: `main` changes only through merged PRs | MC-2778 (supersedes MC-222 item 4 and the MC-1677 main-push clause) |

**Before an unasked merge** (derived from lane A practice): Gate 2 is APPROVE or EDITORIAL; no `new-risk` hold and no Maintainer question about behavior in the diff is open ([Finding classifications](#finding-classifications-mc-12896-mc-12901)); every gating device row is PASS or waived; `git merge-tree` against `origin/main` is clean; merge with `gh pr merge <n> --repo yor42/RisuTanium --merge --match-head-commit <sha>`; hold while a wait the maintainer asked for is open.

Every ask uses the AskUserQuestion tool (a push notification reaches the phone). While the work runs, other open tickets that could proceed in parallel (disjoint files and resources) are offered to the maintainer as options, as in [routing](routing.md#parallel-options-for-the-maintainer-mc-1069); lane A asks before starting any new session (MC-3622, MC-3764; derived: this replaces the no-ask start of MC-1676 item 3).
