# More model types in Utility and Hybrid (ticket session limits6, #3056 part 4, 2026-12-27)

Source: maintainer answers through AskUserQuestion, 2026-12-27, one round of three questions. MC block 17260..17269; 17262 to 17269 are unused. That the refused types are added, some of them text only, was settled by MC-17080. The table behind the questions is `Agents/stages/3056/SIZING-L2.md`.

### MC-17260 — Model types are added to Utility and Hybrid in three groups, 2026-12-27

Kind: product ruling

- Order, "1, then 2, then 3": (1) NanoGPT with tools, Ollama local and cloud and Mistral as text only; (2) OpenAI Responses with tools, AWS Bedrock Claude and Cohere as text only; (3) Kobold, Ooba and OpenRouter with the instruct prompt as text only. One small PR for each group.
- Asked which of these services they use or want to use there, the maintainer picked only "OpenAI Responses, Bedrock, Cohere", which is group 2.
- Rejected options: group 2 first; only groups 1 and 2; only group 1.

### MC-17261 — The story, community and very old model types stay refused in Utility and Hybrid, 2026-12-27

Kind: product ruling

- "Never, not wanted": NovelAI, NovelList, Horde, WebLLM, Mancer, the old OpenAI instruct format and the Echo test model. They keep a message that names what works; Roleplay is unchanged.
- Rejected options: build them later; build them too, with a warning.
