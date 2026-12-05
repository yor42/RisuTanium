# S1 Gate 2 record (#1398), 2026-12-05

Two rounds by fresh opus-reviewers. Round 1 [REJECT] (F1, F2 substantive; F3-F5 editorial) was fixed by a fresh sonnet-coder. Round 2 [EDITORIAL] (R2-E1..E3) was applied in the same PR by that coder. Incremental check: the orchestrator spot-checked the editorial diff and re-ran the targeted, source-scan and svelte-check runs on the final tree.

---

[REJECT]

# Gate 2: slash S1 (#1398, closes #1376), opus-reviewer, 2026-12-05

## Summary
- The verdict is REJECT because of two SUBSTANTIVE findings. Both are small, fix-in-this-PR, plan-level: no.
  - **F1, upstream command-string contract.** A `/sendas` line with a quoted multi-word value for any key other than `name` now posts different text from base. R19 rules only `name=`.
  - **F2, composer put-back.** Now that `/setinput` writes, a composer line with `/setinput` that is cancelled with the busy button loses the typed line and also the `/setinput` value: the draft becomes `''`.
- Everything else holds:
  - noteWrite before the first await (I2): held.
  - Splitter and the parse of the 19 non-sendas commands: byte-identical.
  - Case-sensitive names, unknown -> false, recursion and nesting limits: all held.
  - `source` plumbing, group `/speak`, `/sendas name=` member resolution and the trigger-side draft write (it stays in its own chat): correct.
- The brief asks for `[ACCEPT]` as the approving token; governance (review-change skill) uses `[APPROVE]`. The question does not arise here because the verdict is a reject.
- Snapshot reviewed: worktree C:\Projects\RisuAI\.claude\worktrees\slash-s1, branch claude/slash-s1, base 5e21d099c. The change is the uncommitted working tree: 12 modified files (git diff --stat: 385+/55-) plus 5 untracked files (commandRegistry.ts and 4 slashS1 tests). `git status --short` was unchanged at the end of the review.

## Findings

### F1 SUBSTANTIVE: `/sendas` reads every `key="a b"` pair as quoted, not only `name=`
- follow-up class: fix-in-this-PR. plan-level: no. PLAN S1 "Parser" and R19 cover only `name="Bob Smith"` for `/sendas`. I1's exception is "`/sendas name="..."`".
- Location: worktree src/ts/process/command.ts:248-277 (`parseQuotedNamed`, the regex `^([^\s="]+)="` accepts any key) and command.ts:294 (`entry?.quotedNamed ? parseQuotedNamed(rawArg) : null`).
- **Failure scenario.** An upstream trigger or typed line such as `/sendas he said x="y z" ok`:
  - Base posts the text `he said z" ok` (base parser: namedArg x=`"y`).
  - The branch posts `he said ok` (namedArg x=`y z`).
  - Further cases checked:

    | Line | Base text | Branch text |
    |---|---|---|
    | `sendas mood="very happy" hello` (slashless) | `happy" hello` | `hello` |
    | `/sendas <font color="dark red" >hi` | `<font red" >hi` | `<font >hi` |
- **Evidence.**
  - Execution 1: g2scratch\probe.cjs and compare.cts. These extract the real `parseQuotedNamed`/`commandParser` from the worktree and the base `commandParser` from `git show 5e21d099c`, with `findCommand` stubbed to quotedNamed = (name === 'sendas'). Result: 7 DIFF of 10 lines. 4 of the DIFF lines use a key other than `name`. The others are the ruled `name=` lines plus empty or single-word values that change only namedArg.
  - Execution 2: end-to-end in the scratch copy, probe P2 (`/sendas he said x="y z" ok` typed in the composer). The posted message is `{"role":"char","data":"he said ok"}`.
- **Why the tests miss it.** The T1.4 oracle skips every `/sendas` tail that contains `"` (slashS1.grammar.test.ts:143). That is broader than the ruled exception.
- **Smallest fix.** Limit the quoted reading for `/sendas` to the key `name`. For example:
  - give `quotedNamed` an allowed-key list (`['name']` for sendas; the S2+ commands can allow all keys later), or
  - pass the allowed keys to `parseQuotedNamed` and require `open[1]` to be one of them.

  Then narrow the oracle exclusion to tails containing `name="`, and add `/sendas x="y z" ok` (slashed and slashless) to the oracle corpus.
- **Fix safety (executed).** Own mutant G-j (`if(open && open[1] === 'name')`) leaves all 107 slashS1 tests green.
- **Alternative.** If the owning session prefers, the maintainer may accept this as a known limitation. Upstream's own result for these lines is already a garbled half-split. Without that acceptance, it is a failed I1 row.

### F2 SUBSTANTIVE: a cancelled composer line containing `/setinput` puts back `''`, losing both the typed line and the `/setinput` value
- follow-up class: fix-in-this-PR. plan-level: no. PLAN S1 "#1376" says "the composer puts the value back instead of `''`". The implementation does that only on the commandHandled path.
- **Location.**
  - composerActions.svelte.ts:372 and :380: `setInputText` is a local variable of `sendMain`.
  - composerActions.svelte.ts:131-133: `textToPutBack` returns `''` whenever `record.wrote`.
  - composerActions.svelte.ts:501-512 (the `refused` put-back in `finally`) and :870-880 (`cancelInflight`, the busy button and chat delete).
- **Failure scenario.** The user types `/setinput keep | /input Name?`, or any `/setinput` followed by an awaited command (`/input`, `/buttons`, `/speak`, `/multisend`, `/trigger`, `/test_lorebook`).
  1. The line calls `noteWrite` (`/setinput` now has `writes: true`, as I2 requires).
  2. The user presses the busy button during the dialog.
  3. `cancelInflight` puts back `textToPutBack(record)`, which is `''`.
  4. `setInputText` is never used on this path.
  - Result: the draft is empty. The typed line is gone and `keep` was never applied.
  - The rationale of `textToPutBack` ("a resend would repeat what the pipe already did") does not apply. `/setinput` changes no chat state, and its effect has not landed on this path.
  - Comparison: a non-writing line cancelled the same way (`/echo a|/input q`) gets its typed text back.
  - It also contradicts the composer comment at composerActions.svelte.ts:370-371 ("The last `/setinput` of the line gives the draft that goes back in place of the consumed text, also when the line then fails").
- **Evidence.** Execution in the scratch copy of the branch:
  - P4: `/setinput keep|/input q`, `abortChat()` while the dialog is held. Result: `{"draft":"","msgs":["Hi"]}`.
  - P5: `/echo a|/input q`, same steps. Result: `{"draft":"/echo a|/input q","msgs":["Hi"]}`.
- **Smallest fix.**
  - Keep the value on the record (`record.setInputText`, set by the `setInput` callback).
  - Have `textToPutBack` return `record.wrote ? record.setInputText : record.takenMessageInput`. The default `''` keeps today's result for the other writing commands.
  - Use the same field in the commandHandled put-back.
  - Add a row: `/setinput keep | /input q` cancelled with the busy button leaves the draft `keep`.

  A design alternative (put back the original text) is the session's call. Either is better than `''`.

### F3 EDITORIAL: composer `/setinput a | /trigger t` where `t` runs `/setinput foo` leaves the draft `afoo`
- follow-up class: known-limitation (one line in the PR body), or fold it into the F2 fix if convenient.
- **Location.** command.ts:209-216. The nested `runTrigger` context (triggers.ts:1205-1220) carries no `setInput`, so the inner line writes the record directly. `putBack` (composerDrafts.svelte.ts:163-169) then prefixes the composer's value.
- **Evidence.** Execution, probe P1: draft `"afoo"`. Nothing is lost and nothing escapes its chat; the result is a concatenation instead of "last wins".
- The same prefixing gives `taken + trigger text` if a trigger writes the draft while a plain send has taken it and that send is then put back. A send that appends its message leaves the trigger's text as the draft, which is correct. This answers the brief's question: nothing is lost, and no write escapes its chat. Probe P3 shows the trigger write keeps staged files.

### F4 EDITORIAL: test-purpose labels are wrong in several rows (no behavioural gap)
These rows pass under base logic but are titled as reproducers:
- slashS1.grammar.test.ts "T1.4 the quoted-value reading is limited to /sendas …" (:172).
- slashS1.grammar.test.ts "T1.8 /sendas keeps a quote that does not open a complete named value …" (:194).

  The grammar header (:11) says untitled rows are reproducers. Both rows give the base parser's result and failed on base only because `commandParser` was not exported.
- slashS1.svelte.test.ts T1.5: the 10 writing rows other than `/setinput` and all READING rows pass on base, but are not titled "guard:".

This row fails on base but is titled as a guard:
- slashS1.svelte.test.ts:891 "guard: /setinput passes the incoming pipe on unchanged". On base `/setinput` returned false, and base-red.txt:62 shows it failing. It is a reproducer.

Rows whose base failure comes from another command:
- slashS1.svelte.test.ts:1005-1016, T1.3 "no member" rows. Base speaks nothing too; these rows failed on base only because the line contains `/setinput`. Their `/speak` assertion is a guard.

Smallest fix: retitle these rows (or say this in the file headers).

### F5 EDITORIAL: two rules are not pinned by any test (own surviving mutants)
- **G-f** (command.ts:262, the closing quote must be followed by a space or the end): removing the condition leaves 107/107 green. This rule keeps `/sendas name="a b"c d` on the base reading. It falls under the ruled `name=` exception, so it is a gap, not a defect. Fix: one grammar row.
- **G-i** (command.ts:209-212, the `ctx.setInput` branch): replacing it with an unconditional `composerDrafts.write` leaves 107/107 green. The callback matters only on cancel paths. The F2 test row would pin it.

## T1.1-T1.10

| id | Test exists (file) | Purpose class correct | Catches the planned mutant |
|---|---|---|---|
| T1.1 | yes: slashS1.svelte.test.ts:845-896 (composer, `command` and `v2Command` triggers, own chat after a switch, last wins, pipe fallback) | R: yes, red on base (base-red.txt:57-62). The :891 row is mislabelled as a guard (F4). | M1.4: yes, mut-indep.txt:4 (2 rows; the plain composer row survives M1.4 because `wrote` still consumes the line). Own G-k (writes the on-screen chat): killed. |
| T1.2 | yes: :910-971 (group member, non-member, single character, no name, duplicates) | R: yes (base-red.txt:64-69); the no-name row is a guard and labelled as one | M1.6: yes (mut-indep.txt:6) |
| T1.3 | yes: :974-1025 | R for arg, empty and pipe: yes. The no-member rows' `/speak` part is a guard (F4). | M1.7: yes, 1 row (:977, last reply amy vs first member bob) |
| T1.4 | yes: grammar oracle (frozen base splitter and parser, 20 names x 19 tails, slashed and slashless) plus svelte :1061-1096 end-to-end | G: yes (red on base only through the missing export, as documented) | M1.1, M1.2, M1.9, M1.10: yes (mut-indep.txt). **Gap:** the oracle excludes every quoted `/sendas` tail, which hides F1. |
| T1.5 | yes: svelte :1028-1059 (synchronous assertion before the await) plus registry :46 | G (`/setinput` row R): class right, labels incomplete (F4) | M1.3: yes. Own G-a (noteWrite after an `await`): killed, 11 rows. |
| T1.6 | yes: :898-908 | R: yes (base-red.txt:63) | M1.5: yes; M1.11: yes |
| T1.7 | yes: source.svelte.test.ts:811-829 (stand-in command module, real composer and runTrigger) plus grammar :213 | R: yes (base-red.txt:53-56) | M1.8 (`'user'` in triggers.ts): yes. M1.12 (composer source dropped): yes. The T3b.8 half is deferred to S3b, as planned. |
| T1.8 | yes: grammar :188 and svelte :943 | R: yes | covered by M1.6 and M1.9 |
| T1.9 | yes: grammar :131 and :199, svelte :956 | G: yes | n/a. G-f survives (F5). |
| T1.10 | yes: registry :65-92, grammar :204 | D: yes | M1.10: yes |

## Contracts

**C1, upstream command strings: NOT HELD (F1).** What I checked:
- **Splitter.** `splitCommandLine` (command.ts:103-136) has the same loop as base. `processMultiCommand` trims `.text` as before. The log line now prints segment texts. The T1.4 oracle covers 19 lines, including `|||`, `||||`, quoted `|` and an unterminated quote.
- **Parser for the 19 others.** In the non-quotedNamed path, `tokens = sliced.slice(1)` is the base loop. The `{{pipe}}`/`{{slot}}` replacement is unchanged. Unquoted and unpaired-quote `/sendas` lines take the same path and are identical; probe rows 8 and 9 came out SAME.
- **Dispatch.** `switch(entry?.id)` has the same 20 case labels as base (base command.ts:148-368 vs registry ids). `lookupCommand` uses an exact `names.includes`, so `/Send` gives null and then false. An empty segment gives commandName undefined, then null, then false. Unknown names still run the arg CBS parse and return false.
- **Recursion and nesting.** The `trigger` case is unchanged; triggers.ts only gains `source: 'trigger'`.
- **Ruled changes.** The `/setinput` change (it now returns the pipe and continues the line), group `/speak` and `/sendas name=` are covered by R7, R19 and R-a.
- **Other callers.** Only composerActions and triggers.ts call `processMultiCommand` in production (grep over src).

**C2, noteWrite before the first await: HELD.** What I checked:
- `writes` covers exactly the base 10 plus `setinput` (commandRegistry.ts:76-89; registry test :46).
- In `processCommand`, only sync steps run before `ctx.noteWrite` (command.ts:146-161): the abort check, `subject.resolve()` and `commandParser`, which calls the sync `findCommand`. No state changes before it. This is proven by own mutant G-a: an inserted `await` before noteWrite is killed by 11 T1.5 rows.
- **Composer decision.** `commandProcessed !== false || record.wrote` (composerActions.svelte.ts:385) is correct on the completion path: `/setinput x | /foo` is consumed with draft `x`, and an unknown-only line is still sent. The cancel and refused put-back paths are wrong for `/setinput` (F2). That is a put-back defect, not a noteWrite-order defect.

**Also judged:**
- **`source`.** `commandSourceOf` defaults to `'trigger'`. The composer passes `'user'` (:378) and `commandContext()` passes `'trigger'` (triggers.ts:1213). Nested `/trigger` runs go through `commandContext` and so say `'trigger'`. No production reader exists yet; consumers arrive in S3.
- **Trigger draft write.** It is keyed to `subject.origin`, which is fixed at run start (test :865 proves it holds after a chat switch). A gone chat returns false before any write. It keeps staged files (P3). It never escapes its chat. The concatenation behaviour is F3.
- **`/sendas name=`.** The first member in `owner.characters` order whose `memberName` matches exactly gets `saying`; any other name becomes `name` (an existing upstream `Message` field, database.svelte.ts:2189).
- **Group `/speak`.** It uses the `saying` of the last `char` message, through `liveMember`. With no reply, no `saying` or a gone member, it is a no-op that passes the pipe (R20).
- **Async patterns.** No Promise.all, BroadcastChannel or Svelte snapshot in the diff. No loud failure becomes a silent one: `/setinput` used to fail and send the line, and now succeeds.

## Evidence
All runs used node v24.19.0 with vitest 4.1.12 through the `node_modules` junction to C:\Projects\RisuAI\node_modules.
- **Worktree, targeted tests.**
  - Command: `node node_modules/vitest/vitest.mjs run src/ts/process/tests/slashS1 src/ts/process/command.help.test.ts src/ts/process/command.speak.test.ts src/ts/process/command.supaResume.test.ts src/ts/process/tests/commandMultisendClear.test.ts src/lang/localeParity.test.ts`
  - Result: 9 files, 177 passed, exit 0 (g2scratch\run-tests.txt).
- **Worktree, pnpm check equivalent.**
  - Command: `NODE_OPTIONS=--max-old-space-size=8192 node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json`
  - Result: 10715 files, 0 errors, 5 warnings (none in changed files), exit 0 (g2scratch\check.txt).
- **Own mutants.** Run in the scratch copy (g2scratch\wt, a copy of the worktree's src, patches and configs) with driver g2scratch\mut2.cjs; output in mut2-out.txt.
  - G-a: killed (11).
  - G-f: survived.
  - G-i: survived.
  - G-j (the F1 fix): all green.
  - G-k: killed (1).
- **Probes (execution).** g2scratch\wt\src\ts\process\tests\g2probe.svelte.test.ts holds probes P1-P5, written as forced-fail asserts that print the observed values. Results are quoted under F1-F3.
- **Parser comparison (execution on extracted source).** g2scratch\probe.cjs and compare.cts.
- **Supplied evidence.**
  - base-red.txt: 71 of 99 failed on the base copy; consistent with my reading, with the label caveats in F4.
  - mut-indep.txt: 12 of 12 killed. mut.cjs read; the patterns match the source.
  - I did not rerun the base-red run.
- **Not run.** The full suite (CI's job), base-red reproduction, device rows (none planned for S1).

## Rebuttals from the previous round
None; this is round 1 of Gate 2.

## Artifacts (all outside the repository; none in the worktree)
- C:\Users\yor42\AppData\Local\Temp\risu-b715\slash-s1\g2-diff.txt
- C:\Users\yor42\AppData\Local\Temp\risu-b715\slash-s1\g2-base-command.ts
- C:\Users\yor42\AppData\Local\Temp\risu-b715\slash-s1\g2scratch\ containing:
  - probe.cjs, compare.cts, extracted.ts, base-extracted.ts
  - mut2.cjs, mut2-out.txt
  - run-tests.txt, check.txt
  - wt\ (a copy of src, patches and configs, plus g2probe.svelte.test.ts). `wt\node_modules` is a **junction** to C:\Projects\RisuAI\node_modules: remove the junction alone first and never delete `wt` recursively through it.


---

[EDITORIAL]

# Gate 2 round 2: slash S1 (#1398, closes #1376), opus-reviewer, 2026-12-05

## Summary
- The verdict is EDITORIAL. There are no SUBSTANTIVE findings, so the round has no blockers.
- **Round 1 findings.**
  - F1: resolved.
  - F2: resolved.
  - F3: accepted by the session as a known limitation. Its one line belongs in the PR body.
  - F4: resolved, except two leftover mislabels (R2-E2).
  - F5: G-f is resolved. G-i is not.
- **The session claims G-i is equivalent. That claim is REFUTED by execution (R2-E1).**
  - A late write to the draft while the line runs, such as a paste or Post File result, survives a later `/setinput` only because of the `ctx.setInput` callback.
  - With the branch disabled, that text is lost. Draft `/input q|/setinput keep` plus a late `LATE` gives `keep` instead of `keepLATE`.
  - The production code is correct. The finding is a missing test, plus a false claim that must not reach the PR body or commit message.
- **Contracts.**
  - C1, upstream command strings: HELD. A differential fuzz over 2,000,000 lines found 0 differences outside the ruled `/sendas ... name="..."` lines.
  - C2, noteWrite before the first await: HELD.
- **Snapshot reviewed.**
  - Worktree C:\Projects\RisuAI\.claude\worktrees\slash-s1, branch claude/slash-s1, HEAD 5e21d099c.
  - Uncommitted changes: 12 modified source/test/locale files and 5 untracked files (commandRegistry.ts, slashS1.{grammar,registry,source.svelte,svelte}.test.ts).
  - During the review `Agents/stages/slash/STAGE_HANDOFF.md` also became modified. That edit is not mine; it was presumably made by the session. It is outside the reviewed code.

## Findings

### R2-E1 EDITORIAL: the G-i equivalence claim is false; the callback's purpose (keeping a late write) is not pinned
- follow-up class: known-limitation, unless the session takes the one-row fix, which I recommend. plan-level: no.
- **Location.**
  - worktree src/ts/process/command.ts:209-216, the `ctx.setInput` branch.
  - composerActions.svelte.ts:384, the callback.
  - composerActions.svelte.ts:396, 513 and 881, the put-back paths.
  - composerDrafts.svelte.ts:163-169 (`putBack` prefixes; "a late result that landed there first is never displaced").
- **Failure scenario.** Someone later "simplifies" the branch to always use `composerDrafts.write`, as the remediation report says is safe. Then:
  1. The user sends `/input q|/setinput keep`.
  2. While the `/input` dialog is open, a late writer (paste or Post File result) appends `LATE` to the origin's record.
  3. `/setinput` overwrites the record with `keep`.
  4. The put-back prefixes `''`, so the draft is `keep` and the user's late text is lost.
  - With the callback (the current code), the draft is `keepLATE`.
  - The repository tests stay green under that mutant: 114/114 in the remediation run, and 115/115 of the repository rows in mine.
- **Evidence (execution).** Scratch copy g2r2scratch\wt, with probe row G2R2-a appended to the copy's slashS1.svelte.test.ts. On the unmutated copy: green. Under G-i (`if(ctx.setInput){` changed to `if(false){`): `expected 'keep' to be 'keepLATE'`, received `"keep"`.
- **Trade-off with F3.** The same callback causes F3: a nested trigger's `/setinput` gets concatenated instead of "last wins". The direct write would remove F3 but lose late writes. The current choice is the safer one. The PR body's F3 line should not say that G-i is equivalent.
- **Smallest fix.**
  - Copy probe G2R2-a into slashS1.svelte.test.ts under the F2 describe. It is 11 lines, and its text is quoted under Evidence.
  - Or record it as a known limitation without the equivalence wording.

### R2-E2 EDITORIAL: two grammar rows titled "guard:" hold assertions that fail on base
- follow-up class: known-limitation, or a retitle in this PR. plan-level: no.
- The grammar header (slashS1.grammar.test.ts:11-12) says "guard:" rows give the base parser's own result. Two rows do not:
  - **slashS1.grammar.test.ts:200** "guard: T1.8 a closing quote must be followed by a space or the end…". Its last assertion, `/sendas name="a b"` giving `{ name: 'a b' }`, is the ruled change. Base gives `{ name: '"a' }`.
  - **slashS1.grammar.test.ts:215** "guard: T1.9 … a quoted value may hold =". `/sendas name="a=b" hi` gives `{ name: 'a=b' }`. Base gives `{ name: '"a' }`.
- Evidence (execution): g2r2scratch\spot2.cts runs the base `commandParser`, extracted from `git show 5e21d099c:src/ts/process/command.ts`, on these lines.
- Smallest fix: split each row into its base-identical guard half and a reproducer half, or drop "guard:" from the title.

### R2-E3 EDITORIAL: the `writes` docs still say "change chat state"
- follow-up class: known-limitation. plan-level: no.
- commandRegistry.ts:30 ("True when the command can change chat state") and the `wrote` doc in composerActions.svelte.ts (the InflightRecord block, "a command that can change chat state") now also cover `/setinput`, which changes only the composer draft.
- command.ts:88-91 states it correctly ("`/setinput` writes the composer's draft and so is a writing command").
- Smallest fix: say "chat state or the composer draft" in those two docs.

## Round 1 findings: status

| id | Status | Evidence |
|---|---|---|
| F1 | **Resolved** | See "F1 detail" below. |
| F2 | **Resolved** | See "F2 detail" below. |
| F3 | Not changed; accepted by the session as a known limitation (EDITORIAL, PR body) | No new evidence is needed. See R2-E1 for why the callback that causes it is the safer design. |
| F4 | **Mostly resolved** | The round 1 rows are retitled: grammar :173 and :195 are "guard:"; svelte :891 is "reproducer:"; T1.5 rows are "guard:" with `/setinput a` split out (:1108); the T1.3 no-member title is split (:1073). Residue: R2-E2. |
| F5 | **G-f resolved, G-i not** | G-f is pinned by grammar :200 (remediation mutant run: killed 1). G-i: R2-E1. |

### F1 detail
- **Code.**
  - `quotedNamed` is now an allowed-key list (commandRegistry.ts:36). Default `[]` (:57); `/sendas` has `['name']` (:79).
  - `parseQuotedNamed` opens a pair only when `keys.includes(open[1])` (command.ts:461), and is called only when `entry.quotedNamed.length > 0` (:493).
- **Spot check (execution, g2r2scratch\spot.cts).** Same result as base for each of `/sendas x="y z" ok`, `sendas he said x="y z" ok`, `/sendas <font color="dark red" >hi`, `/sendas name="a b"c d` and `/send name="a b" hi`.
- **Differential fuzz (execution, g2r2scratch\fuzz2.cts).**
  - Setup: 2,000,000 random lines; 22 names (the 20, plus `Sendas` and `foo`); slashed and slashless; a hostile alphabet (quotes, `=`, `name="`, `x="`, tabs, `{{pipe}}`, double spaces).
  - Result: 696 differences, all `/sendas` lines whose rawArg contains ` name="` (the R19 exception). 0 other differences.
- **Oracle corpus.** The four round 1 tails were added (grammar :113). The exclusion is narrowed to `sendas` plus `name="` (grammar :144).

### F2 detail
- **Code.**
  - `record.setInputText` is set by the callback (composerActions.svelte.ts:384).
  - `textToPutBack` returns `record.wrote ? (record.setInputText ?? '') : takenMessageInput` (:136). It is used by the `refused` put-back in finally (:513) and by `cancelInflight` (:881).
  - The commandHandled put-back uses `setInputText ?? ''` (:396).
  - A non-null `setInputText` implies `wrote`: noteWrite runs at command.ts:159-161 before the `setinput` case.
- **Rows (svelte :910-972).** The rows cover the cancel, last-wins and throw paths. Both guard rows hold.
- **Own mutants (execution).**

  | Mutant | Result |
  |---|---|
  | G-o: cancel path ignores the value | killed, 3 rows |
  | G-n: refused path ignores the value | killed, 1 row (the throwing `/speak` row) |
  | G-l: first `/setinput` wins | killed, 2 rows |
  | G-m: the handled path uses `textToPutBack`, so a handled read-only line would put back its text | survives in slashS1; killed by composerActions.svelte.test.ts "guard: a handled command consumes the text…" |

## Contracts

**C1, upstream command strings: HELD.**
- **Unchanged since round 1.** The splitter, the switch over 20 ids, `lookupCommand` exact-case matching, unknown giving false, and the recursion paths. I re-read the diff of command.ts and triggers.ts against the base.
- **The only parser change since round 1 is the key restriction.** The fuzz above shows the parser output (`commandName`, `arg`, `namedArg`) is identical to base except for the ruled lines.
- The `/setinput` behaviour change (returns the pipe and writes the draft), group `/speak` and `/sendas name=` member resolution are ruled changes (R7, R19, R20) and were accepted in round 1. The remediation did not touch them.

**C2, noteWrite before the first await: HELD.**
- `processMultiCommand` has no await before the first `processCommand` call. In `processCommand`, only the abort check, `subject.resolve()` and the synchronous `commandParser`/`findCommand` run before `ctx.noteWrite` (command.ts:146-161). The remediation did not touch this.
- The `writes` set is the base 10 plus `setinput` (commandRegistry.ts:76-89).
- T1.5 rows assert synchronously before awaiting (svelte :1099-1131).
- **Composer decision.**
  - `commandProcessed !== false || record.wrote` is unchanged (:389).
  - The F2 fix changes only what text is put back, never whether the line is consumed.
  - On a cancel during `ensureModulesOrAlert`, `wrote` is false and the typed text returns. That is correct, since nothing ran.

## Rebuttals from the previous round

| Item | Answer | Reason |
|---|---|---|
| G-i equivalence ("observationally equivalent on every path … no test can distinguish it", remed-report.md) | **NOT ACCEPTED** | Refuted by execution; see R2-E1. |
| F3 kept as a known limitation | **ACCEPTED** | F3 was EDITORIAL in round 1, and the session decided to put it in the PR body. |

## Evidence
- **Runtime.** node v24.19.0, vitest 4.1.12. The worktree's `node_modules` is a junction to C:\Projects\RisuAI\node_modules.
- **Worktree targeted tests (execution).**
  - Command: `node node_modules/vitest/vitest.mjs run src/ts/process/tests/slashS1 src/ts/process/command src/ts/process/tests/commandLineOrigin src/ts/process/tests/commandMultisendClear.test.ts src/ts/process/tests/composerActions src/lang/localeParity.test.ts`
  - Result: 14 files, 456 passed, exit 0 (g2r2scratch\run-tests.txt). This matches the remediation report's count.
- **Worktree type check (execution).**
  - Command: `NODE_OPTIONS=--max-old-space-size=8192 node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json`
  - Result: 10715 files, 0 errors, 5 warnings, exit 0. None of the warnings is in a changed file (g2r2scratch\check.txt).
- **Own mutants (execution).**
  - Run in scratch copy g2r2scratch\wt: worktree src, public, patches and configs copied by robocopy at review time, plus probe rows G2R2-a and G2R2-b. Driver g2r2scratch\mut.cjs; output g2r2scratch\mut-out.txt.
  - Results are listed under F2 detail and R2-E1. G2R2-b (late write, then cancel after `/setinput`) is green on the copy and killed by G-o.
- **Parser differential (execution on extracted source).** g2r2scratch\build.cjs extracts:
  - from the worktree: the real registry and the real `parseQuotedNamed`/`commandParser`, into new.cts;
  - from `git show 5e21d099c:src/ts/process/command.ts`: the base `commandParser`, into base.cts.

  fuzz.cts (200k lines; 69 differences, all ruled) and fuzz2.cts (2M lines; 696, all ruled) compare the two.
- **Probe G2R2-a, the text to copy for the R2-E1 fix:**
  ```ts
  test('G2R2-a a late write during the line survives a later /setinput', async () => {
      installWorld()
      const input = holdNextInput('answer')
      seedDraft('/input q|/setinput keep')
      const sending = send(makeSource())
      await input.reached
      composerDrafts.write(line0, (record) => { record.messageInput = record.messageInput + 'LATE' })
      input.release()
      await sending
      expect(draftText()).toBe('keepLATE')
  })
  ```
- **Not run.** The full suite (that is CI's job), the base-red reproduction (not repeated) and device rows (none planned for S1).

## Open items
- R2-E1: the owning session decides whether to add the row or carry a known-limitation line. In either case, the "G-i equivalent" wording must not appear in the PR body or commit message.

## Artifacts (all outside the repository; the worktree was not written)
C:\Users\yor42\AppData\Local\Temp\risu-b715\slash-s1\g2r2scratch\ holds:
- diff.txt, base-command.ts
- build.cjs, new.cts, base.cts
- spot.cts, spot2.cts, fuzz.cts, fuzz2.cts
- mut.cjs, mut-out.txt
- run-tests.txt, check.txt
- wt\ (scratch copy with the probe rows). Its `node_modules` junction was removed alone, without recursion; the target C:\Projects\RisuAI\node_modules is intact.
