### MC-15120 — #2665 batch takes turn-id convergence and the busy wait; the conflict row, delete-versus-edit and unreadable/duplicate handling are left out, 2026-12-22

Kind: scope cut

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended options), at the start of the store2b session. This batch builds #2538, #2665 item 4 (MC-14673) and item 5 (MC-14671). Deferred parts, each with its own issue: the keep-mine/theirs/copy conflict row for a conversation both pages changed (MC-14666, #2699), the delete-versus-edit rule (MC-14667, #2700) and merging around an unreadable or duplicate-id conversation (MC-14670, #2701). Offered "Not in this ticket, build later" apart from "Never / not wanted".

### MC-15121 — Two pages importing the same scheduled reply converge: the second committer takes the first page's copy, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). When both pages changed one conversation and the two copies hold the same turn ids in the same order and differ only in the `at` of turns both hold and in the record's `updatedAt` (each page stamps these at import), the page that commits second takes the first page's copy without parking. Any other difference still parks. Offered "Take the first page's copy (Recommended)", "Keep parking until reload" and "Not in this ticket, build later". It ends the residual MC-14673 left. No new strings.

### MC-15122 — A conversation with a live run or a preparing view makes the fast-forward wait, with no time cap, instead of parking, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). It replaces the park of MC-14671 with a wait on the existing whole-run wait: nothing is committed while a peer-changed conversation is busy here, the existing waiting line shows after 30 s, and the merge decides again over the live list once the page is idle. No time cap. If the reply wrote that conversation, it still parks as both-changed (MC-14666) until #2699 is built. Offered "Wait, no time cap (Recommended)", "Wait, then park at 2 hours" and "Not in this ticket, build later". No new strings.

### MC-15123 — A plugin write of a character is refused when its chats or messages have a shape the store2 codec refuses, 2026-12-22

Kind: product ruling

- Tag: decisions. Derived from MC-175/MC-011 and the pluginV2 rule (refuse exactly when the next save would throw); not a new maintainer question. A plugin write (setDatabase, setDatabaseLite, the V2 getDatabase proxy, setChar, setCharacter, setCharacterToIndex) is rejected before any assignment when a character's `chats` is a non-list, a chat or message slot is not a plain object, or a `message` is a non-list. Existing saved data that loads today is not affected. Refusal texts are developer-facing English errors like the neighbours in `characterWriteCheck.ts`, not locale strings.

### MC-15124 — The chat-shape refusal of MC-15123 also covers V3 setChatToIndex, 2026-12-22

Kind: product ruling

- Tag: decisions. Derived from MC-15123, no new maintainer question. A chat that `setChatToIndex` would write is refused, with a warning and nothing written, when the chat is not a plain object, its `message` is a non-list, or a message slot is not a plain object. `patchGuards` names setChatToIndex as the way to write a chat, so the same codec rule applies there. The shape check runs before an archived target is restored, so a refused write does not restore the character.

### MC-15125 — Three small merge follow-ups from the store2b batch are left for later, 2026-12-22

Kind: scope cut

- Tag: decisions. Scope cut by the session, not a maintainer question. Left out: Guard B entries with mine's pre-take digests on a converge (N1), a conversation oracle after apply (N2) and round-trip tolerance for a character with an already-malformed chats shape (N4). Follow-up issue #2709. The live check of the wait and the racing-import convergence is owed in #2710.
