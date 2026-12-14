# MC entries from the #2078 (provider options, survey rows 7-9) ticket session

Block MC-12070..12079. Source: the #2078 ticket session, 2026-12-14.

### MC-12070 — #2078 OpenRouter reasoning is sent for known model families only, from the existing Reasoning effort slider, 2026-12-14

On 2026-12-14 the maintainer chose, for #2078 row 8, to send OpenRouter's `reasoning: {effort}` object from the existing Reasoning effort slider only when the OpenRouter model id matches a family the OpenRouter docs list as reasoning-capable (`openai/o*`, `openai/gpt-5*`/`gpt-6*`, `anthropic/claude*`, `x-ai/grok*`, `google/gemini-2.5` and later), with no new UI. Other ids send no reasoning field. Consequence accepted: at the default slider value existing users of those ids now get thinking at `low` effort, which is billed.

- Tag: maintainer decision (AskUserQuestion; product).
