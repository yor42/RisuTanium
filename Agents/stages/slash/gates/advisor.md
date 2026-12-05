CHANGES RECOMMENDED: keep the five mechanisms, but (1) pin the custom-command slot and substitution semantics and the container rules before the format ships, (2) move the trigger ask to the command's action point with a per-command memo, (3) ask the maintainer about ask-free trigger `/model` and `/preset`, (4) settle the slash-optional rule for new names in S1, and (5) split S3; reordering the stages so the three asks land first is optional.

# Summary

- Trigger: expensive-to-reverse plan (persisted format, command names and grammar, MC-350). Eligible; not a second Gate 1.
- Scope read: `plan-v2.md`, `rulings.md` (R1..R25), `sizing-result.md`, `grill-result.md`, issue #1386 (`gh issue view 1386 --repo yor42/RisuTanium`, OPEN, no comments). Source checks in worktree `slash-plan`, HEAD 2c4aa3001, `git status --short` empty. Nothing executed; every finding is a read or a grep, and every behaviour claim about the planned code is reasoning, not a test.
- No ruling is reopened. Three rulings get a question for the maintainer with a recommendation (Q-A on R12, Q-B on R20/Q7, Q-C on R13); each blocks only the part named.
- 5 plan-blocking changes (PB1..PB5), 10 optional (OP1..OP10).
- The plan's premises I re-opened hold (see Evidence), with one path correction and one new fact the plan does not use: the leading `/` of a command is optional in every segment and in trigger lines.
- Blocking caveat for the reader: PB3 (Q-B) is the only finding where the plan gives card or module content a power it does not have today.

# ROOT CAUSE

Why the plan carries reversal risk, in order of weight.

1. The issue asks for three things (autocomplete, Utility features such as `/skill`, custom commands). The plan sequences by code dependency, so the largest stage that none of the three asks need (S3: line state, subject switch, follow-up slot, trigger asks, 9 shortcuts, 20 tests, 14 mutants) sits in front of two of the three asks.
2. Precision is spent in the wrong place. In-code items that are cheap to change later are specified in detail (registry fields, ranking, memo keys). The items that become user data are underspecified: how `{{arg1}}`..`{{arg9}}` are cut out of the argument, when slots are substituted relative to the `|` split, whether command-versus-text is decided on the stored or the substituted expansion, what happens to a container that is not an array, and whether a custom command belongs to a surface.
3. The trigger ask is framed as security enforcement (S3 Gate 2 reason, plan section 8). It is not a boundary: the existing 20 stay ask-free from triggers, and they already delete messages, wipe a chat (`/multisend clear`) and spend tokens. The ask is an anti-surprise gate, so its main failure is nuisance, and the one real escalation in the plan is outside it (PB3).

# MISSED INSIGHT

M1. The leading `/` is optional. `commandParser` strips it only when present (`command.ts:380-382`), so `send hi` is a command in any segment after the first and as a whole trigger effect value (`triggers.ts:1550-1553`, `:2057-2061`). Consequences the plan does not address:
- New built-in names that are plain English (`new`, `chat`, `model`, `memory`, `continue`, `persona`, `preset`, `reroll`) and every custom name also match slashless. A trigger effect whose value is free text beginning with one of those words is a no-op today (unknown, false) and becomes a command, or an ask, after S3.
- R16 uses "starts with `/`" to tell a command expansion from a text expansion. That is a new distinction the engine does not make, so it must be stated as a rule on the stored text (see PB1c).
- T1.4's oracle corpus has no slashless line.

M2. Asking at the action point removes a whole mechanism. A nested line run from a trigger keeps `source: 'trigger'` and the shared memo, so every asking command inside a custom expansion asks by itself. The plan's separate "ask class of the substituted expansion" (section 7, M18, T5.4) is then redundant, and it is the fragile part: it needs a pre-parse of text whose command names can come from a slot.

M3. No new capability reaches a trigger through a custom command, provided the nested line keeps the trigger's source and ask identity. A trigger can already run every non-asking command directly. This is the property to state as an invariant and test, instead of classifying expansions.

M4. `/model` and `/preset` are the only new commands whose effect leaves the chat and that the plan leaves ask-free from triggers (R20/Q7). Traced: `triggers.ts` has no write of the model or the preset (grep `changeToPreset|aiModel|botPresetsId|subModel`: 0 hits besides persona reads); `command.ts` has none; the send path's own `changeToPreset` call is driven by the user's `presetChain` setting (`index.svelte.ts:1178-1192`). So this is new reach for card and module content: a global, persisted, cost-affecting change with no prompt. `/persona` is weaker: triggers can already rewrite the selected persona's text (`v2SetPersonaDesc`, `triggers.ts:2342-2348`), but not switch persona.

M5. The yes memo is keyed per trigger per run, while the prompt names one exact resolved line. A yes to `/continue` therefore also covers a later `/chat other` or `/memory rebuild` from the same trigger in that run. The prompt promises less than it grants.

M6. The custom record has no surface. The most likely user wish that joins asks 2 and 3 is a custom shortcut in the Utility composer (for example a text shortcut that pins a skill). With no field and no stated default, adding that later means guessing what v1 records meant.

M7. `.rtb` settings-only exclusion (R10) costs nothing: `SETTINGS_FIELDS` is an allowlist for both the write and the read side (`settingsFields.ts:6-10`, "A new Database field is excluded until it is added here"). T5.10 is a pure guard; S5 needs no code there.

M8. Loosening is free, tightening is not. The ASCII name rule `^[a-z][a-z0-9_-]{0,31}$` is the reversible choice (Korean names can be allowed later with no migration), and because it excludes `.` and `:` it leaves room to namespace module-shipped commands later (`/module.cmd`) without clashing with any stored custom name.

# RECOMMENDED STRATEGY

## Plan-blocking

PB1 (S5, persisted semantics; critical contract). Before Gate 1 accepts section 7, the plan states:
- a. Slot tokenization: how the argument is cut into `{{arg1}}`..`{{arg9}}` (recommend: split on spaces, a token that starts with `"` runs to the next `"`, quotes stripped; `{{arg}}` is the whole argument untouched). Use the same rule for `/skill <name> [text]`, whose name and text boundary is undefined today.
- b. Substitution order: split the stored expansion into segments first, read each segment's command name, then fill slots inside that segment's argument. Argument text then never adds a segment, removes one (an unbalanced `"` swallowing a `|`) or changes a command name. With text substitution before the split, an expansion `/send "{{arg}}"` and an argument `a" | /del 5 | /echo "` yields three commands.
- c. Command versus text is decided on the stored expansion, never after substitution.
- d. Container rule, as the `utilityLibrary` precedent has it (`storeImport.ts:797-798`, `backuplocal.ts:1114-1116`): a `slashCommands` value that is not an array is kept verbatim, counts as no commands, is named in the `.bin` leave-out, and the editor's Save never overwrites it. On a readable record, keys this build does not know survive an edit. Add both to T5.9.
- e. Surface: v1 customs are chat-only, and an absent `surfaces` means chat. Either reserve the optional field now or write the default into the format note.

PB2 (S3, ask mechanism). One mechanism: the command handler asks through the context at the point it is about to act (the same place `/memory rebuild` confirms). Drop the pre-classification of custom expansions (section 7 last bullet, M18, T5.4 becomes "each asking command inside an expansion asks once"). Key the yes memo by trigger and command (or resolved line), so a yes covers what the prompt showed. `/memory rebuild`'s confirm is never satisfied by another command's yes. The registry's `triggerAsk` stays as a declared flag for autocomplete, help and a test that runtime asks never exceed it. This is a reading of R12 ("remembered per trigger"), so it goes to the maintainer as Q-A; recommendation: per trigger and command.

PB3 (S3, maintainer question Q-B on R20/Q7). Should a trigger-run `/model` and `/preset` stay ask-free? Recommendation: ask, as `/new` and `/chat` do, or refuse them from triggers. Reason: M4. Blocks only the trigger reach of those two commands; user-typed use is unaffected. `/persona` from triggers: recommend the same ask for consistency, lower priority.

PB4 (S1, grammar). Decide the slash-optional rule for names that are not among the 20. Recommendation: new built-ins and customs match only when the segment starts with `/`, in the composer and in trigger lines; the 20 stay slash-optional as upstream. Add slashless lines to the T1.4 corpus and a guard that a slashless `new x` trigger line stays unknown. Cheap now; once trigger authors or stored expansions rely on slashless new names it cannot be taken back.

PB5 (stages). Split S3. It bundles four independent mechanisms, each on a sensitive contract (window and admission ordering, subject resolution, draft put-back, ask enforcement). Suggested cut: S3a failure rule, `/memory`, `/memory rebuild`, `/persona`, `/preset`, `/model`, user-typed `/reroll` and `/continue` with the follow-up slot; S3b line state, `/new`, `/chat`, trigger asks and trigger-run follow-ups. Each half keeps an opus Gate 2 with one named contract.

## Optional

OP1 (order). Deliver the three asks first: S1, S2, S4 (Utility), S5 (customs), then S3a, S3b. S4's only tie to S3 is the failure rule, and the Utility branch does not run through `processMultiCommand`, so it needs the rule, not the code. S5 needs the chat failure rule (move it into S5 or S1) and can ship with customs unknown from triggers until S3b lands, which is the fail-safe direction (absent source counts as trigger). Cost: R4's trigger reach for customs arrives one stage later, and the persisted format gets less soak. Orchestrator and maintainer decide.

OP2 (Q-A addendum, R12). Key the session-long no by source (the character or the module), not by trigger index, and let the first no in a run deny the rest of that run. A module with many triggers otherwise shows one prompt per trigger, each holding the chat's send until answered. Index keys also move when the trigger list is edited.

OP3 (ask text). Fixed template; the kind label ("character", "module") comes from the app; name and resolved line are length-capped with newlines collapsed. The message already renders as plain text (`AlertComp.svelte:555`), so this is against spoofed wording and length, not markup.

OP4 (format). Drop `aliases` from the v1 record. It adds uniqueness and shadowing rules per alias and can be added later as an optional key; removing it later cannot be done cleanly. Keep `id` only if something reads it (editor identity, ask key); say what.

OP5 (registry). `origin: 'builtin' | 'custom'` now, one resolved-entry type for lookup, autocomplete, help and ask text. Make `/memory rebuild` its own entry or accept that the ask is the handler's (PB2 already does). In-code only, so cheap either way.

OP6 (maintainer question Q-C on R13). R-c: after `/send a | /chat zz` the whole line returns to the draft and a second Enter posts `a` again. Recommendation: when an earlier segment wrote, put back the line from the failed segment on. Alternative: keep the literal rule and say so in the notice.

OP7 (R14, inform only). `/new | /multisend x` generates in the new chat while the shown chat stays the old one with its composer locked, until the line ends. Follows from the ruling; put it in the help line and D3.

OP8. After `createNewChat`, call `keepChatPageOf` for the owner whether or not it is selected; the helper works for any owner (`chatOpen.ts:60-72`), and the unshift moves an unselected owner's `chatPage` just the same.

OP9 (R22). Implement the multi-segment and trigger text expansion as its own post-and-generate path with `/multisend`'s admission rule, never by calling the `/multisend` handler: that handler treats a leading `clear` segment as "empty the chat" and splits on `|||` (`command.ts:274-279`, `:297-303`).

OP10. Carry the expansion budget on the shared recursion object, so a custom that runs `/trigger`, whose command effect runs a custom again, draws from one budget; otherwise the bound is 16 times the trigger nesting limit (10 or 50, `triggerLimits.ts`).

## Questions for the maintainer (all three with AskUserQuestion; none reopens a ruling's intent)

- Q-A (R12): does a yes cover only the command the prompt named, and does a no silence the whole character or module for the session? Recommended: yes to both.
- Q-B (R20/Q7): trigger-run `/model` and `/preset` ask first? Recommended: yes.
- Q-C (R13): after a partial run, put back only the part that did not run? Recommended: yes.

# NEXT INVESTIGATION

1. `/model` target (plan item O1, still open). Find what a per-chat or global model switch writes. If it writes a global persisted setting: Q-B stands as written. If a per-chat override exists and is used: the effect stays in the chat and Q-B narrows to `/preset`.
2. `createNewChat` inside a running send. A trigger-run `/new` can fire from a start or output trigger while that owner's send is in flight. Check whether any in-flight code holds a chat by array index or `chatPage` across an await. If none: ask-then-create is fine. If any: trigger-run `/new` during a send is refused through the failure rule instead of asked.
3. Lua and plugin reach to model or preset. `triggers.ts` and `command.ts` are traced; the Lua API is not. If Lua can already switch model or preset without low-level access: Q-B loses its "new capability" argument and becomes consistency only. If not: unchanged.
4. Editor Save path for PB1d. Check how the settings page would write the list back. If it rebuilds the array from validated rows: unreadable records are lost on the first Save and the plan must say they are spliced back in place. If it edits in place: only the non-array container needs the refusal.

# DO NOT

- Do not ship `Database.slashCommands` before PB1 is written down: slot cutting and substitution order live in user-typed stored text, and MC-350 makes every later build read it.
- Do not classify a custom expansion's ask by parsing its substituted text: a slot can supply the command name, and the nested commands already ask.
- Do not treat the trigger ask as the guard against untrusted modules, and do not size its review as one: the 20 stay ask-free, so the ask bounds surprise, not damage.
- Do not route a text expansion through the `/multisend` handler (OP9).
- Do not widen the custom name charset to `.` or `:` (M8), and do not make the 20 case-insensitive or slash-mandatory (I1).
- Do not add a REQ token to make up for anything above: R9 holds, the config root passes unknown keys through and no unit or asset depends on the field.
- Do not read `STATUS: PLAN READY` as acceptance of section 7: its tests are designed, not demonstrated, and T5.9 has no base seam.

# UNCERTAINTY

- Nothing was executed. The injection example in PB1b and the memo behaviour in M5 are reasoning over the plan's text and the base parser, not runs.
- M4 rests on greps of `triggers.ts`, `command.ts`, `scriptings.ts` and a read of `index.svelte.ts:1178-1192`. The Lua API and plugin reach were not traced (investigation 3). Whether `v2SetPersonaDesc` sits behind a low-level gate was not traced beyond the case body.
- No upstream content was surveyed, so the size of the slashless risk (M1) is unknown; the recommendation is a rule, not a measurement.
- A queued prompt is checked for on-screen at ask time only; by the time it reaches the front of the prompt queue the chat may be off screen. Accepted as minor because the prompt names the character and chat.
- OP1 trades soak time of the persisted format for earlier delivery; which matters more is the maintainer's call.

# Evidence

Checked in worktree `slash-plan` (HEAD 2c4aa3001, clean), reads and greps only. 14 claims, all listed, COMPLETE for what this report relies on.

| claim | result | source |
|---|---|---|
| Leading `/` optional in `commandParser` | CONFIRMED | `src/ts/process/command.ts:380-382` |
| Splitter: `"` toggles protection, 3+ pipes stay | CONFIRMED | `command.ts:72-93` |
| Named args split on `=` per space token; unknown returns false | CONFIRMED | `command.ts:387-391`, `:375` |
| `/multisend` `clear` and `|||` handling | CONFIRMED | `command.ts:274-279`, `:297-303` |
| Trigger `command` and `v2Command` call the line with no gate | CONFIRMED | `src/ts/process/triggers.ts:1549-1556`, `:2057-2063` |
| `commandContext` has no source field | CONFIRMED | `triggers.ts:1205-1219` |
| `getModuleTriggers` drops module identity | CONFIRMED | `src/ts/process/modules.ts:1003-1017` |
| `isChatOnScreen` conditions; true until installed; installed by App | CONFIRMED | `src/ts/process/chatOnScreen.svelte.ts:61-66`, `src/App.svelte:61` |
| Prompts queue and take only their own answer | CONFIRMED | `src/ts/alertPrompts.ts:7-16`, `:198-203`; `alert.ts:443-450` |
| `alertToast` non-modal, deduplicated | CONFIRMED | `src/ts/alert.ts:383-393` |
| Ask message renders as text, not markup | CONFIRMED | `src/lib/Others/AlertComp.svelte:555` |
| `.bin` export deletes fork-only keys; import replaces the profile and re-applies an explicit list of page values | CONFIRMED | `src/ts/drive/backuplocal.ts:338-342`, `:1106-1117`; `src/ts/storage/store2/legacy/importTree.ts:280-312`; `src/ts/drive/storeImport.ts:797-801`, `:879-931`, `:971` |
| Settings-only `.rtb` is an allowlist on both sides | CONFIRMED | `src/ts/drive/rtb/settingsFields.ts:6-10` and the `SETTINGS_FIELDS` comment |
| Composer slash branch, `refuseGeneration` skip, put-back of `''` | CONFIRMED | `src/ts/process/composerActions.svelte.ts` (peek check before the take; slash branch after the module wait) |

Stale citation in the plan: `ShellSidebar.svelte:435-452` is at `src/lib/ChatShell/sidebar/ShellSidebar.svelte` (call at `:440`); `chatOpen.ts` is `src/ts/chatShell/chatOpen.ts`. `createNewChat` unshift and the empty character chat are as the plan says (`src/ts/characters.ts:86-110`).

Not verified here and taken from the plan: store2 config-root passthrough of unknown keys (`split.ts` `configFields`, `assemble.ts` `copyInto` located, bodies not read), the Utility run path, the memory panel logic, the autocomplete key handlers.

# Open items

- Q-A, Q-B, Q-C for the maintainer.
- PB1..PB5 for the designer's next revision; OP1 for the orchestrator.
- Investigations 1..4 above; 1 and 2 before S3b, 4 before S5's Gate 1.

No repository files written. Scratch: this file only.
