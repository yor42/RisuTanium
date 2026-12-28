# Maintainer decisions: #3058, L48 (schedsum)

### MC-17420 — #3058: the limit "Reply length" does not hold the summary of a scheduled run, 2026-12-28

Kind: product ruling

- Question: scheduled runs will summarise a chat that is too long before they reply. Should "Reply length (tokens)", 1,000 at the start, also apply to the summary?
- Ruling ("No, only the reply", recommended option): "The summary can be as long as in a normal chat: the preset's own length, at most 8,192 tokens. It costs more per summary, but still counts in your tokens per day, time per run and the chat's token cap. The limits card says that a summary can be longer."
- Not chosen: the limit holds for the summary too.
