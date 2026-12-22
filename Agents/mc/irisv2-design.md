# MC entries, Iris v2 unified design (#2374, #2375, #2376; tracker #2377), block MC-14710..14719

### MC-14710 — Iris v2 design (#2376), 2026-12-22: the seeded built-in Iris starts with "Read app data" on

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-22: "On for built-in Iris", recommended). Date: 2026-12-22. Sweep ref: none.
- Decided: when turning Iris on seeds the built-in assistant (MC-13896 Q12), its record carries `readsAppData` on. Turning Iris on is the privacy opt-in and its help text names workspace reads. The user can switch it off on the record; a re-seed never switches it back on. Every other assistant keeps the default off (MC-14366).
- Related: `MC-13896`, `MC-14366`.

### MC-14711 — Iris v2 design (#2375), 2026-12-22: Apply for a character that is not open refuses with "open it to apply" and an Open chip

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-22: "Refuse, offer Open", recommended). Date: 2026-12-22. Sweep ref: none.
- Decided: a card whose target is not the selected character cannot be applied; it shows that the character must be opened and offers the Open chip (MC-13892). After the user opens it, Apply works with the usual live re-read and stale check. The Studio History open-and-sole rule of stage E0 stays.
- Related: `MC-13892`, `MC-13890`.

### MC-14712 — Iris v2 design (#2376), 2026-12-22: side-chat conversations are kept one per character

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-22: "One per character", recommended). Date: 2026-12-22. Sweep ref: none.
- Decided: each character has its own side-chat conversation with the chosen side-chat assistant, bound to that character as its app-data target, like today's Iris buckets. Iris history imports one bucket to one conversation (MC-13896 Q11).
- Related: `MC-13896`, `MC-14560`.

### MC-14713 — Iris v2 design (#2375), 2026-12-22: the wider write kinds in this expansion are allow-listed settings, modules, presets and personas

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-22, all four chosen). Date: 2026-12-22. Sweep ref: none.
- Decided: stage E6 covers proposals for (1) allow-listed settings (a written-key allow-list, MC-13891 Q4; keys, plugins, grants, approval policy, MCP/stdio and sync never), (2) modules (info, lorebook, regex, background embedding; never `lowLevelAccess`), (3) presets (the MC-14361 non-secret field set; never keys, endpoints, plugin or proxy fields), (4) personas (name, description, note). All are propose-then-apply cards (MC-13892).
- Related: `MC-13891`, `MC-14361`, `MC-13893`.

### MC-14714 — Iris v2 design (census, #2377), 2026-12-22: the 13 `internal:risuai` write tools stay for module roleplay runs and are never offered to assistants

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-22: "Keep for modules only", recommended). Date: 2026-12-22. Sweep ref: none.
- Decided: upstream ships these tools and upstream modules can call them (MC-175), so they are not retired. Module-side roleplay runs keep calling them with their existing structured approval; no assistant run advertises them. Amends MC-13890 Q1: "one write path" means the assistant path (Iris propose/apply cards) only.
- Related: `MC-13890`, `MC-175`.

### MC-14715 — Iris v2 design (E2a, #2376), 2026-12-22: seeding of the built-in Iris for existing profiles, its preset model and a failed seed

Kind: product ruling

- Tag: decisions (maintainer answers via AskUserQuestion, 2026-12-22, all recommended). Date: 2026-12-22. Sweep ref: none.
- Existing profiles ("Seed with reads off"): a profile that already has Iris on when E2a ships is seeded at boot with "Read app data" off and shown a one-time notice. A seed after a `.rtb` restore also starts off. Only the user's own Iris toggle seeds it on (narrows MC-14710 to that path).
- Preset model ("Copy at seed time"): the bundled preset copies the current Iris model (`otherAx` slot, else the sub model) when seeded; the user edits it like any preset afterwards.
- Failed seed ("Stay on, toast, retry"): if the record cannot be written (assistant limit, unreadable store), Iris stays on, a toast names the reason, and the next toggle or boot retries.
- Related: `MC-14710`, `MC-13896`, `MC-6892`.

### MC-14716 — Iris v2 design (E2b and #2385, #2376), 2026-12-22: one side chat per character and assistant; the VN theme uses no emotion call by default

Kind: product ruling

- Tag: decisions (maintainer answers via AskUserQuestion, 2026-12-22, recommended). Date: 2026-12-22. Sweep ref: none.
- Switching assistant ("One per character+assistant"): each (character, assistant) pair has its own side-chat conversation; switching back returns to the earlier one. Refines MC-14712.
- Emotion method ("None by default, opt-in"): the side chat's VN theme shows status images and makes no extra model call by default; the user can opt in to the character emotion method (#2385).
- Related: `MC-14712`, `MC-13897`.

### MC-14717 — Iris v2 design (E3b, #2375), 2026-12-22: proposal cards come with the "Read app data" switch

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-22: "Same 'Read app data' switch", recommended). Date: 2026-12-22. Sweep ref: none.
- Decided: an assistant with "Read app data" on may also propose changes; the switch's help text widens to say it suggests changes the user applies. Every apply stays a user tap (MC-13892). No separate switch.
- Related: `MC-14366`, `MC-13892`.

### MC-14718 — Iris v2 design (E5, #2375), 2026-12-22: the pending-delete and pending-create limits go up to 10 behind the higher-limits toggle

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-22: "10 each"; not the recommended 3). Date: 2026-12-22. Sweep ref: none.
- Decided: the limits default to 1 each (MC-13895) and become settings in E5 (the follow-up named by MC-14194); values above the default need the single higher-limits toggle (MC-14191), with an upper bound of 10 each.
- Related: `MC-13895`, `MC-14191`, `MC-14194`.

### MC-14719 — Iris v2 design (E7/E8, #2376), 2026-12-22: history import rules for unreadable, general and group buckets; the delete-all button lasts until E8

Kind: product ruling

- Tag: decisions (maintainer answers via AskUserQuestion, 2026-12-22, all recommended). Date: 2026-12-22. Sweep ref: none.
- Unreadable bucket ("Not imported, kept"): nothing is imported from it; it stays as it is, in `.rtb`, with the unreadable copy.
- General and group buckets ("Import, unbound"): each becomes a built-in Iris conversation bound to no character.
- "Delete all Iris conversations" ("Keep until shell retired"): kept as a settings button until E8 removes the sheet, then removed; the old store stays in `.rtb`.
- Related: `MC-13896`, `MC-6896`.
## Overflow entries (block MC-14710..14719 is full; lane A assigns MC IDs when folding, as with d0design-P1..P8)

### irisv2-P1 — Iris v2 design (E2b/E7, #2376), 2026-12-22: side chats are exempt from the conversation count; one per group and one general; kept when their character is gone

Kind: product ruling

- Tag: decisions (maintainer answers via AskUserQuestion, 2026-12-22, all recommended). Date: 2026-12-22. Sweep ref: senior-advisor challenge P1, P3, P4.
- Count ("Exempt from count"): side chats and imported Iris history do not count toward the saved-conversation limit and are never offered by delete-oldest; they still count toward total size.
- Group and no character ("One per group, one general"): each group chat has its own side chat, plus one general side chat when no character is open.
- Removed character ("Keep, marked removed"): side chats of a permanently deleted character stay as ordinary conversations, marked as belonging to a removed character.
- Related: `MC-14712`, `MC-14716`, `MC-14719`.

### irisv2-P2 — Iris v2 design (E3b, #2375), 2026-12-22: a decided card keeps its labels and outcome only

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-22: "Labels and outcome only", recommended). Date: 2026-12-22. Sweep ref: senior-advisor challenge P2.
- Decided: after a card is applied, refused or discarded, the turn keeps what was changed (field labels) and the outcome note; the full proposed text is dropped.
- Related: `MC-13890`.

### irisv2-P3 — Hybrid (#2150), 2026-12-22: plugin-added models are not refused on assistant runs; tools are dropped and everything else is sent

Kind: product ruling

- Tag: decisions (maintainer ruling 2026-12-22 that guards must not refuse plugin-added providers, and answers via AskUserQuestion, 2026-12-22: "Own ticket, before E8" and "Everything", both recommended). Date: 2026-12-22. Sweep ref: Gate 1 round 1 finding F1.
- Ruling: plugins are opt-in; refusing the user's explicit choice of a plugin-added provider or model for security reasons is a non-goal. A guard may refuse only for real technical impossibility and says so. Plugin requests cannot carry tools, so a plugin-model run gets no tools (no app-data reads, no cards) and is otherwise sent.
- Content: the plugin receives the whole prompt, memory block and granted-file text included (the user opted in). Supersedes MC-7886 and MC-13550 on this point.
- Delivery: a separate Hybrid ticket under #2150 lifts today's refusal (`utilityRefusal`, `blockPlugins` on assistant runs and the Iris sheet) and must merge before Iris v2 E8 retires the sheet.
- Related: `MC-7886`, `MC-13550`, `MC-3378`, `MC-6895`.

### irisv2-P4 — Iris v2 design (E2a, #2376), 2026-12-22: the built-in Iris is always named in the .bin warning; "Reset to bundled" restores the shipped persona text

Kind: product ruling

- Tag: decisions (maintainer answers via AskUserQuestion, 2026-12-22, both recommended). Date: 2026-12-22. Sweep ref: senior-advisor P5, P8; Gate 1 F5.
- `.bin` ("Always named"): the fork-to-upstream warning names the built-in like any assistant; no "untouched" fingerprint.
- Reset ("Text shipped in the build"): restores the persona text of the installed build, whatever preset the record points at.
- Related: `MC-13896`, `MC-14715`.

### irisv2-P5 — Iris v2 design (E6, E9, #2375), 2026-12-22: module cards apply only on an open module; session read grants come with the asker now

Kind: product ruling

- Tag: decisions (maintainer answers via AskUserQuestion, 2026-12-22, both recommended). Date: 2026-12-22. Sweep ref: senior-advisor P6, P7.
- Module apply ("Open it to apply"): as MC-14711 for characters.
- Grants ("Session now, remembered later"): grants that last the conversation are built with the asker in this expansion.
- Related: `MC-14711`, `MC-14103`, `MC-14367`.

### irisv2-P6 — Iris v2 design (E9, #2375), 2026-12-22: remembered read grants are left out of this expansion

Kind: scope cut

- Tag: decisions (same answer as irisv2-P5). Date: 2026-12-22. Sweep ref: none.
- Deferred, not refused: read grants remembered across conversations, and their list UI. Follow-up: a new issue under #2377, filed with this design's stage issues.
- Related: `MC-14103`, `MC-14060`.
### irisv2-P7 — Iris v2 design (E7, E9; #2376, #2375), 2026-12-22: imported character history is its own "Iris history" conversation; a session grant does not cover the private confirm

Kind: product ruling

- Tag: decisions (maintainer answers via AskUserQuestion, 2026-12-22, both recommended). Date: 2026-12-22. Sweep ref: design revision 2 Q-1, Q-2.
- Import ("Own 'Iris history' chat"): a character bucket always imports into a separate conversation marked as Iris history, bound to the character for reading, with no side-chat key; an existing side chat is never rewritten.
- Private ("No, private asks each reply"): a conversation-long read grant covers which characters may be read; a private-license card still asks every reply (MC-14364, MC-14367).
- Related: `MC-14716`, `MC-14719`, `MC-14364`.
### irisv2-P8 — Iris v2 design (E2b, #2376), 2026-12-22: a full side chat offers a fresh side chat

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-22: "Offer a fresh side chat", recommended). Date: 2026-12-22. Sweep ref: senior-advisor re-check PQ-1.
- Decided: when a side chat reaches its size limit, the side chat offers "Start a fresh side chat"; the full one stays in the list as an earlier side chat. Stored turns are never dropped or rewritten. The newest writable side chat of a (character, assistant) pair is the one the side chat opens.
- Related: `MC-14716`, `irisv2-P1`.
### irisv2-P9 — Hybrid plugin-model ticket (#2150), 2026-12-22: scheduled runs on a plugin-added model stay refused for now

Kind: scope cut

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-22: "Not in this ticket, build later", recommended). Date: 2026-12-22. Sweep ref: Gate 1 round 3 finding S1; senior-advisor escalation PQ-2.
- Deferred, not refused: scheduled assistant runs on a plugin-added model (they could run only while the app is open; the Android background runner cannot run them). The plugin-model ticket (irisv2-P3) frees attended runs only; creating a scheduled run on a plugin model keeps its refusal, reworded to say it is not supported yet. Follow-up: a new issue under #2150 for app-open-only plugin schedules.
- Related: `irisv2-P3`, `MC-14060`.
### irisv2-P10 — Iris v2 design (E2a, #2376), 2026-12-22: turning Iris off also turns the built-in's reads off

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-22: "Off also turns reads off", recommended). Date: 2026-12-22. Sweep ref: design revision 4 PQ-3.
- Decided: switching the Iris setting off sets the built-in record's "Read app data" off and ends its conversation grants. The record, its conversations and its other settings stay. Turning Iris on again does not switch reads back on (no seed runs for an existing record); the user turns them on in Iris's settings.
- Related: `MC-13896`, `MC-14710`, `MC-14715`.
### irisv2-P11 — Iris v2 design (E4, #2375), 2026-12-22: the background-markup disclosure list is left out of E4

Kind: scope cut

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-22: "Tick + full text; list later", recommended). Date: 2026-12-22. Sweep ref: Gate 1 rounds 4 and 5 (R4-S1, R5-S1).
- E4 ships the explicit confirm tick for every background-HTML change (MC-14193) and the card's full escaped text. Deferred, not refused: the list that classifies what the markup can do (scripts, iframes, remote styles, forms); it is designed and gated in a follow-up issue under #2375. The tick stays the control; the list was never one.
- Related: `MC-13893`, `MC-14193`, `MC-14060`.