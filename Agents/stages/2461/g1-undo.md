[EDITORIAL]

# Gate 1, round 1: PLAN-undo.md (PR 1 of #2461)

Commit read: 656f9f6cc (worktree irisauto; only `Agents/mc/irisauto.md` untracked). Older versions read: 0.1.3 = tag `v0.1.3` (e69ebe03e), 0.1.4 = 5c72b686f, 0.1.5 = 038304591, 0.1.6 = 85fd31b75.
Path keys as in the plan: I = src/ts/iris, U = src/ts/process/utility/conversations, H = src/ts/studio.

## Summary
- The mechanism holds. I found no path by which saved data is lost, an outsider gains anything, or the app gets stuck.
- Three statements in the plan are false or imprecise (E1 to E3). None changes the behavior of the design. They become checklist items for the coder; no new plan is needed.
- The one that matters is E1: the stated reason for mutant M2 is wrong, so M2 will survive the tests that are said to kill it.
- No Maintainer questions. No `new-risk` holds.

## Findings

### E1. EDITORIAL. "A frozen object inside the `$state` database would break its proxy" is false, and mutant M2 is not killed by T3 or T4
- Class: fix-in-this-PR (checklist).
- Where: section 1 (last bullet of "Stored shape") and M2.
- Executed: a probe with the installed Svelte 5.61.1 proxy (`node_modules/svelte/src/internal/client/proxy.js`, browser condition). A deep-frozen `rows` list was stored in a turn of a proxied database. Assigning, reading, spreading, `JSON.stringify` and `$state.snapshot` all worked. Only an in-place write threw ("Cannot assign to read only property").
- Reason in source: the `get` trap makes a child source only for a writable property, and otherwise returns the plain value.
- Nothing in the design writes those objects in place:
  - a later card's outcome goes through a JSON copy (`writeIrisCardOutcome`);
  - template Undo goes through `buildFieldEdit`, which calls `cloneValue`;
  - regex Undo goes through `completeObjOps` and `buildRegexList`, which copy each row;
  - T3 has only text values, so there is nothing frozen to copy.
- Consequence: M2 is an equivalent mutant under T3 and T4. A coder would report a surviving mutant, or bend a test to kill it.
- Closure: correct the sentence (the copy avoids sharing the proposal's objects and avoids a throw on a later in-place edit). Then either drop M2, or give it a direct assertion, for example that no object of the stored member is frozen or identical to one in the proposal.

### E2. EDITORIAL. Preset regex: the room check does not come after the stale check
- Class: fix-in-this-PR (checklist).
- Where: section 4, "Presets", step 1; T13; M9.
- Source: in `applyStudioOwned` the stale checks before the write cover only fields and the template (`fieldsStale`, `templateStale`). A regex card's staleness is decided later, inside `applyRegex` in I/irisListApply.ts, during the write.
- Consequence: a stale regex card with `requireUndo` and no room answers `no-undo-room`, not `stale`. This is harmless: nothing is written and the card stays pending. It is also a narrow case, because `readIrisCard` normally answers `changed` first.
- Closure: say that the order holds for settings, persona, preset fields and template, and that T13 uses one of those. Moving the regex check is not needed.

### E3. EDITORIAL. Two absolute statements are not quite true
- Class: fix-in-this-PR (checklist).
- "The final record is never larger" (`undoUpperBound`). The plan does not say which `at` and `drop` the bound uses. With an empty old list and ten added scripts, the real `drop` is `10` where a bound built from the old list has `0`, so the record is one byte larger. On the exact boundary a `requireUndo` card would then be applied with `kept: false`, against invariant 2's purpose. Closure: build the bound with `at` and `drop` at least as long as they can become (for example the old length plus the ten allowed changes).
- "Only the newer has Undo" (section 7, two cards on one field). If card 1 sets A to B, card 2 sets B to C and card 3 sets C to B, cards 1 and 3 both offer Undo. No hand edit can be lost, because the value is exactly what each card applied. Closure: reword.

## Failure scenarios tried

| Scenario | Result | How checked |
|---|---|---|
| A turn or chat gets too big to save | Holds. `turnBudget` never exceeds `HARD_TURN_BYTES`, 64 KiB under the unit limit, also with the limit off. A turn larger than the chunk cap gets its own chunk | READ conversationModel, codec/conversations |
| A chat refuses its next message because of the old text | Holds. Both refusals compare the stored chat with `>=` before adding the new message (`utilityConversation.svelte.ts` "conversation is not full"; `fullReason` in scheduledRun.ts), so `<` is the right test | READ |
| Later outcomes on other cards of the same turn | Growth of a pending card to `applied` with `kept: false` is 5 to 15 bytes for small settings, persona and preset cards, and negative for a template delete. That is inside the 128-byte reserve; T25 is realistic | EXECUTED (size calculation) |
| A later edit is overwritten | Holds. The compare and the write run in one synchronous block. Lists use a hash of the whole list | READ |
| Mirror of the selected persona | Holds. `personaFactsAt` reads the mirror for the selected persona; `editPersona` writes the entry, and the mirror only when selected | READ |
| Active and inactive preset | Holds. `homeOf` and `regexHomeOf` pick the copy on each call; the name is always the slot's | READ |
| Missing versus empty | Holds. `clearField` works for the 14 fields on an inactive preset. On the active preset it is refused only for `keeps` fields, as the plan's limitation says. Settings: the key is deleted | READ |
| Deleting a root setting is not saved | Refuted. The settings effect walks the database with `for...in`, which depends on the key set, and the deletion was visible to that walk | READ dbChangeEffects 6a; key walk EXECUTED |
| Lists normalized on load | Only `role` and `role2` change (`normalizePromptTemplate`). T5 is the right test | READ |
| Regex step for Undo | Accepted by the history: label action `replace` parses, and untagged remove and insert drafts are allowed | READ parseObjLabel, completeObjOps |
| Old values checked against form ranges | Holds. `buildFieldEdit` checks only the kind of value | READ |
| Forged stored data | The allow-list covers only keys the same tool can write, and the live value must match the stored hash. No key, address or plugin permission is reachable. `moduleRefusal` stops a module with an MCP server | READ |
| Old text reaching a model or an export | Holds. `shownTurnOf` copies named members only. No `utilityConversations` use in src/ts/plugins or src/ts/process/mcp | READ / searched |
| 0.1.4 to 0.1.6 drop the member | Refuted. Each spreads the turn and copies the other items as JSON; the closed state list is the same in all three | READ at the three commits |
| 0.1.3 | Its store copies turns whole (`plainTurn`, spreads) and has no card code | READ in part (conversation store only); its sync and restore paths stay INHERITED from inv-c |
| Crash between chat and value | Both orders give a true card, as the plan says | Reasoning on inv-b section 5, not run |

**Premises marked INHERITED.** Unknown members in 0.1.5 and 0.1.6: confirmed above. "One oversize unit stops saving for the whole profile" rests on a comment; the plan only needs to stay below the limit, and it does. "Different commits" does not matter, since each order was considered.

**Tests.** T1 to T3 can fail on the base for the stated reason: the button does not exist there. The D tests are honestly labelled. Apart from M2, each mutant changes something its named test observes; M9 does so only with a card kind from E2. None of the planned tests was run, since none exists yet.

## Non-blocking improvements (no effect on the token)
1. **Room check, cheap completions.** Add `irisCardReserve` and `reminderCardReserve` to the turn size, so a later decision on another card can't push the turn a few bytes over the user's own limit. Use `entryGuardTripped(next, 2)`, as sending does, and `pagesFit`, as the other writers do. The last two are out of reach in practice.
2. **`readUndo` and the kind of a preset field.** `irisUndoRecord` is meant to be pure, but "number or text, as declared" lives in `PRESET_FIELDS` in the Studio code. A small literal in I/irisOwnedKind.ts keeps T26 true.
3. **One field edited later blocks the whole card.** Example: a persona card changes description and note, and the user later edits the note. The old description is still in the chat, but nothing offers it. The plan lists this. Undoing the parts that still match, as Studio's own replay does, would help the user but needs a "partly undone" text. Reasonable to leave out.

Known limitations to add to the PR body, one line each:
- `min_p`, `top_a` or `repetition_penalty` that had no value: after Undo and a restart the app fills in its default, so the card then says "Changed since" instead of "changed back".
- A preset regex list that holds a damaged row (not an object) inside the changed stretch can't be undone from the card. Undo fails and changes nothing.

## Simpler path
None found. Comparing live values instead of storing an "undone" mark is already the simpler mechanism: it removes the second chat write, the crash rule and the two-page conflict. Storing whole old lists instead of the changed stretch would save some code, but would fill chats much faster with long templates.

## Evidence and artifacts
- Commands: file reads and searches in the worktree; `git show` and `git grep` at the version commits; two inline `node` probes (Svelte proxy with frozen data and key deletion; card sizes). No test suite, build or server was run.
- `git status` was unchanged after the probes. One empty scratch file in the shell's temp folder was created and removed.
- Artifact: this report only.
