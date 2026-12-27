# #2679 rulings (ticket session schedfolders, 2026-12-27)

Source: maintainer answers through AskUserQuestion, 2026-12-27. Ticket #2679 (assistant folder permissions in scheduled runs and sub-tasks; stage B of #2603). MC block 17240..17249. Quoted text is the option the maintainer picked.

### MC-17240 — #2679: folder access for sub-tasks comes later, in its own PR, 2026-12-27

Kind: scope cut

- Question: whether helpers (sub-tasks) get the assistant's allowed folders. It stated that today a helper sees only the text it is given and has the small built-in tools, in chats and in schedules, and that the assistant can read files itself and pass the text on.
- Ruling ("Later, in its own PR"): "This PR covers schedules only and #2679 stays open for the helper part. We then decide whether helpers may only read, or also change files."
- Deferred part: folder access in sub-tasks, in chats and schedules. Follow-up: #2679 itself, which stays open.
- Not chosen: not wanted (recommended); reading only, in this PR.

### MC-17241 — #2679: the schedule half takes the shorter process for opt-in features, 2026-12-27

Kind: product ruling

- Question: it stated that a run reads and changes real files while nobody watches, that the switch is off by default for each schedule, that nothing changes in how anything is saved, that the existing permission check still decides every file change, and that the main risks are a folder that was not allowed permanently and Undo missing a folder.
- Ruling ("Shorter process", recommended option): "As for #3045: a short plan by me, the build, then one strict independent review that also checks that server schedules, Android and schedules without files behave as before. One round of fixes, a check of those fixes, and the test in the real Windows app."
- Not chosen: the full process with a designer and a plan review.
