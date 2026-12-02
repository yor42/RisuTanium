# #1236 Iris I2 stage handoff

Stage I2 of the Iris side chat (parent #1208, findings `Agents/Findings-2026-12-02-iris-side-chat.md`). Branch `claude/1236-i2`, base origin/main `ce3a85164` (I0 #1216 and I1 #1217 merged). Decisions: MC-6960..6969 in `Agents/mc/1236-i2.md`.

## What shipped

- **Propose.** Iris gets two new tools on the `internal:iris` client: `iris-propose-character-edit` (classified `free`) and `iris-read-creator-notes` (`read`). Both go through the MC-3337 choke point with no prompt. The propose tool validates its arguments, snapshots the current values of the bound character and hands an in-memory proposal to the run's sink. It writes nothing. The old `risu-set-*` tools stay out of Iris's advertised set.
- **Allow-list (MC-6963, MC-6964).** Name, description, first message, global note replacement, background embedding, and one language section of the creator notes. Alternate greetings, lorebook, regex, triggers, Lua, assets and modules are out.
- **Card (MC-6961, MC-6967, MC-6969).** `IrisProposalCard.svelte` in the Iris sheet shows Before and After for each field, escaped for display the way the I0 approval escapes invisible and reordering characters. A long value opens collapsed below an always-visible size line. When a first message, background embedding or creator-notes section adds a link to a site the old value did not link to, a warning names up to 20 sites, then "+N". The scan is bounded: the first 100,000 characters of each text, a Set of raw lowercased authorities and at most 20 URL parses.
- **Apply (MC-6962, MC-6968, MC-6969).** `irisApply.ts` runs on the user's tap, outside `callMCPTool`. It checks the open character, the owner and every field's live value against the snapshot in one synchronous block, then writes each field with `editField` on the character owner. Each field is its own Studio History step. A refusal or a throw midway undoes the steps already written, and the outcome is decided by reading the values back. With Studio closed, `bindStudioCharacterWhileClosed` (`studioScreen.svelte.ts`) points Studio's character at the open one so the history service accepts the write. With Studio off, the outcome text says how to reach Undo.
- **Note lines (MC-6960, MC-6966).** Apply, an explicit Discard and a refusal leave a line with speaker `Note` in the character's Iris conversation; the request window sends it to Iris as a user-side note. The I1 reader shows it and never sends it, so the `IrisLine` shape is unchanged (MC-350). A card dropped by Stop, Back, Reset or a character switch leaves no note.
- **Prompt.** For a bound character, the system prompt names the propose tool and says nothing changes until the user taps Apply.

## Not done here (next stages)

- **I3:** lorebook, regex and alternate greetings through the Studio list ops. Reuse the proposal `changes[]` discriminant and the apply transaction runner (`irisApply.ts`) as the only place Iris-originated content is written.
- **I4:** triggers and Lua with a capability-raising confirmation. Iris never passes `confirmed`, so the service's risky-flag refusal is the guard to build on.
- **I5 (optional):** modules need `openModuleId`.
- **Visual pass:** #1227.

## Known limitations

- Undoing a whole proposal takes one Undo per field (MC-6962). History steps carry no "Iris" label.
- A rolled-back Apply clears the earlier Redo steps and can replace the visit restore point (MC-6968).
- Closed-Studio steps carry the leftover or empty visit id, so a later Restore sheet can group Iris edits with the last Studio visit.
- The link warning flags new sites only; a changed link on a site the old text already links to is not flagged (MC-6967). Hosts past the first 100,000 characters of the old text count as new.
- An Apply that lands during a Studio IME composition wins (MC-6965); for the single-line name field the composition can land as a later step.

## Device rows owed (Note 9 at 360 CSS px; synthetic character; not run)

- **I2-1 card readability:** ask Iris to change the synthetic character's description and creator notes. The card names the character, shows Before and After, the size line on a long value and the link warning for an added external image; Apply and Discard are reachable without horizontal scrolling. Screenshot.
- **I2-2 Apply and Undo round trip:** with Studio on but closed, tap Apply. The character's fields change; open Studio > History and see one step per field; Undo each and the exact old text returns. Repeat with Studio off and check the outcome text names Settings > Display & Audio.
- **I2-3 soft keyboard with a card:** with a pending card, tap the composer; the keyboard does not cover the card's buttons once scrolled, Send is blocked while an Apply is in flight, and Back with a pending card closes the sheet and leaves no note.

## Evidence

Plan, gate reports, mutant and translator reports were kept outside the repository during the session. The PR body carries the test counts, the Gate 1 and Gate 2 verdicts and the coder deviations.
