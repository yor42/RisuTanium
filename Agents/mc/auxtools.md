# MC entries of ticket #3071 (auxtools)

## MC-17160 — Background requests get no chat tools (2026-12-27)

Kind: product ruling

Maintainer, AskUserQuestion, #3071: "Stop all". Besides translation, memory summaries, reply suggestions, image-prompt writing, subtitle making and image translation no longer offer the chat's switched-on tools to the model. The chat's own replies, triggers, Lua scripts and the "run LLM" tool keep them.

## MC-17161 — The post-response prompt keeps the chat's tools (2026-12-27)

Kind: product ruling

Maintainer, AskUserQuestion, #3071: "Keep them". The user's post-response prompt, whose answer is appended to the reply, is offered the chat's tools as before.
