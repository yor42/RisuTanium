STATUS: ONE ITEM TO ASK; the rest are safe defaults to record

# #2385 grilling (MC-778), against PLAN-r1

## Summary
- Ask: 1 (what shows when no emotion fits, including the one-image case). It merges PLAN open item 2 with a choice the plan does not list.
- Record as defaults: D1 to D11. Two carry a small copy or plan fix that needs no maintainer answer.
- One note for Gate 1 (not a product question): the single in-memory pick slot can contradict MC-16742.
- Already settled: listed at the end.

## Ask

### A1. Can a reply end with no emotion, keeping the "Done" image?
**Situation.** A user adds "happy" and "angry". The reply is a flat factual answer. PLAN leaves `default` and the status names out of the candidates (stage 1, `emotionLabels`), so every successful pick shows happy or angry. With only "happy" added, it shows after every reply with no request, and the "Done" image is effectively never seen (PLAN stage 2 step 2; open item 2). The "Done" image appears only on failure, timeout or no match.

**Options.**
1. Always pick one of the added emotions. A user who wants a calm face adds an emotion called "neutral". With one image, it always shows.
2. Also offer the classifier a hidden "none of these" answer that keeps the Done image. With one image, this needs a real request. It is weak on the on-device method, where E5 scores are close together.
3. As option 1, but with only one emotion image do not force it; require two.

**Plan chose.** Option 1, without saying so for the two-or-more case.

**Recommendation.** Option 1. It matches the roleplay picker, which chooses from the character's images, and it behaves the same on all three methods. Add half a sentence to `.emotionHelp`, such as "Add a neutral one for ordinary replies."

**Why ask.** It is visible after every reply. "Done, unless there is a real emotion" is an equally reasonable expectation. Changing it later changes what users who already set this up see. It also decides what their Done image is for.

## Safe defaults to record

| Id | Situation | Options | Plan chose | Recommendation and reason |
|---|---|---|---|---|
| D1 | First use of "On this device": about 135 MB downloads on the first reply in the novel view, with no progress. The first replies may stay on "Done" | download on first pick / download when the method is chosen, with progress / confirm first | first pick, silent | Keep. MC-16740 already states the size, and progress can be added later without changing anything. Copy fix: the help line should say the download starts with the first reply and images change once it finishes, or it looks broken |
| D2 | A reply finishes in chat view (the default view, MC-15488) or with the layer closed; the user then opens the novel view | classify then / show "Done" | show "Done" | Keep. It matches the accepted #2374 DESIGN section 14 ("only when the VN theme shows") and makes no request just for looking. It is a design line, not an MC ruling; easy to add later |
| D3 | Duplicating an assistant that has a method on | copy it and say so / copy starts off | copy and say so | Keep. It is consistent with the memory switch and the images are copied too |
| D4 | The user has a custom roleplay emotion prompt and picks "Emotion model" | use that prompt / fixed prompt | fixed prompt | Keep. MC-16740 names the roleplay model, not the prompt, and that prompt is about roleplay outfits and actions (PLAN's reading; not re-checked here) |
| D5 | The same emotion on consecutive replies | allow / apply the roleplay repeat penalty | allow | Keep. Repeating is correct when the tone does not change |
| D6 | A pick fails | one toast per cause per session, silent on timeout / inline line in the novel view / silent | toast once | Keep. The issue asks for a status-image fallback and the reply is unaffected |
| D7 | Plugin text replacers, body interceptors and character triggers on the classifier request | run them / skip them | skip | Keep. Running a roleplay character's trigger on assistant text would be a defect. A user with a redaction plugin does not get it applied here; MC-16740 approved sending the tail |
| D8 | Restarting the app after a pick | save the emotion / memory only | memory only, shows "Done" | Keep. Saving it would add a persisted format, which is an ask item, and can be added later |
| D9 | Renaming an emotion | rename control / remove and add again | no rename | Keep, as "not in this ticket, build later". MC-16743 asks only for adding |
| D10 | Emotion name rules | refuse duplicates and status names, ignoring case / replace on duplicate | refuse with a message | Keep |
| D11 | Cost visibility: the decision request is not in usage statistics, and the emotion-model request does not count toward the conversation token cap | count / state it in help | stated for decision only | Keep. MC-16740 approved the extra paid request |

Also: every non-status image already on an assistant, including those brought in by Create from character (MC-13971 preselects emotion images), becomes a candidate once a method is on. That follows from the method question ("the assistant's named images"), so no question.

## Note for Gate 1 (not for the maintainer)
PLAN stage 3 keeps one record `{ conversationId, turnId, assistantId, name }`. A pick in side chat B overwrites the pick for side chat A, so returning to A shows "Done" although A has had no new message. MC-16742 says the emotion "stays until the next message". Each (character, assistant) pair has its own side chat (MC-14716), so this is reachable by switching assistant or character. The designer should keep one pick per conversation or state the limitation. Traced from the plan text; no code exists yet. `assistantRunStatus` returns `done` from the last turn's stored state, so the status condition does not block restoring it.

## Already settled (no question)
- Methods and Off by default: MC-16740, MC-14716.
- Per assistant, under Status images: MC-16741.
- "Done", then the emotion, until the next message: MC-16742.
- Adding names, limit of 16: MC-16743.
- No tag route here: MC-16744 (product ruling).
- Opt-in built in #2385: MC-15486 (scope cut).
- Only the visible tail is sent, never thoughts or tool results: MC-16740.

## Checked
RULES.md, SIZING.md, PLAN-r1.md, vnemotion.md, the MC entries above, the issue #2385 body (no comments), `SideChatNovel.svelte`, `SideChatLayer.svelte` (layer and view toggle), `App.svelte` (the layer is unmounted when hidden), `assistantStatus.ts`, `duplicateAssistant`. No tests or builds run. No repository edits.
