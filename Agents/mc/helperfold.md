# Folder access for helpers (#2679, second half): rulings (ticket session helperfold, 2026-12-28)

Source: maintainer answers through AskUserQuestion, 2026-12-28, one round of two questions after the sizing and before the plan. MC block 17350 to 17359; 17352 to 17359 are unused so far. They settle what MC-17240 left open.

### MC-17350 — #2679: helpers may read and change files in the assistant's allowed folders, 2026-12-28

Kind: product ruling

- Question: it stated that a helper sees only the text it is sent today, that it would never get more than the assistant has (same folders, same deny rules, Stop and removed access work from its next step), and that the reply's step list would show the files a helper used.
- Ruling ("Read and change", over the recommended "Read only"): "Helpers can also create, change, move and delete files wherever the assistant may. The same approval questions appear, and Undo and the change limit count them with the reply. With auto-approve on, nobody is asked. In schedules, helpers never delete files."
- Not chosen: read only; not wanted.

### MC-17351 — #2679: no new switch for helpers' folder access, 2026-12-28

Kind: product ruling

- Ruling ("No new switch", recommended option): "In chats, 'Allow sub-tasks' covers it. In schedules, 'File operations' covers it. The help texts will say so. If you already have these on, your helpers can use the assistant's folders after the update."
- Not chosen: a separate switch (with one on each schedule's card); chats only.
