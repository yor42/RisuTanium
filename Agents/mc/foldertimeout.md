# #2940 rulings (ticket session foldertimeout, 2026-12-25)

MC block: 16510 to 16519, none used: the build needed no new maintainer decision. MC-16418 below is a verbatim copy from the #2600 session (`Agents/mc/pauseb1.md`), because this PR reaches main first; that session removes its own copy.

### MC-16418 — the scheduler's folder requests get a time limit, as a separate fix before #2600, 2026-12-25

Kind: product ruling

- Question: a folder that stops answering lets a scheduled task block all schedules until the server's scheduler is restarted (0.1.4 has this fault).
- Ruling: "Yes, scheduler only": "I file a small separate issue. The scheduler's folder requests end after about 30 seconds. Nothing changes when you use the app yourself. It should be merged before #2600."
- Filed as #2940.
- Rejected: the limit on every page; shipping it only inside #2600; filing it without scheduling.
