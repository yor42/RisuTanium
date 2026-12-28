# Maintainer decisions: #3058 part 2 (schedctx)

### MC-17410 — #3058: scheduled Utility replies use notes and the checklist too, 2026-12-28

Kind: product ruling

- Question: a message the person sends in a Utility chat uses remembered notes and the checklist too, where memory is on. Should scheduled Utility replies do the same as scheduled Hybrid replies?
- Ruling ("Yes, both", recommended option): "A scheduled reply then always knows what a reply to your own message would know. Notes and matching past chats go to the provider while you are away, only where memory is switched on." Widens L47 in MC-17085, which named Hybrid.
- Not chosen: Hybrid only.

### MC-17411 — #3058: a scheduled reply reads the checklist; changing it comes later, 2026-12-28

Kind: scope cut

- Question: should schedules that use tools also be able to change the chat's checklist, as the model can in a normal chat?
- Ruling ("Read now, change later", recommended option): "This update only lets the reply read the checklist. Changing it stays on the list in #3058, because on a server the change needs a new way to reach the saved chat."
- Deferred part: the tool `update_checklist` in schedules that use tools. Follow-up: #3058 itself, which stays open.
- Not chosen: changing it in the desktop app now; only ever reading it.

### MC-17412 — #3058: schedules turned on before the update use notes right away, 2026-12-28

Kind: product ruling

- Question: it stated that hidden instructions in what an online server or a local program sends back could make a run pass remembered notes on to them, and asked whether schedules turned on before this update use notes right away.
- Ruling ("Yes, right away", recommended option): "Nothing to do after the update. The schedule's card and the release note say that notes are now used. Notes are only used where memory is on."
- Not chosen: only after turning each schedule on again; a switch on each schedule.
