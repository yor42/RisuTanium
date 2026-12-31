# Release notes, RisuTanium 0.1.7, prepared 2026-12-31

Refs #3153. Source: the merges since 0.1.6 (`85fd31b75..20d4249b5`). Three independent checks compared the sentences with the source on 2026-12-31; their corrections are in. The maintainer approved the text on 2026-12-31 (MC-17670).

## 1. User notes

The dispatch reads `release-notes-0.1.7.txt` in this folder, which holds this block and nothing else (6260 bytes). Every item is a full sentence, so the text still reads when line breaks are flattened to spaces.

```text
RisuTanium 0.1.7 is a large update. The Android build is signed with the same key as before, so it installs over the earlier one. Please make a backup before you update, and use a full .rtb backup if you want to keep Utility and Hybrid conversations, assistants, their memory, schedules and workspaces, because a .bin backup leaves them out.

SYNC FOLDER (NEW, OFF UNTIL YOU CHOOSE A FOLDER). Move your data between several PCs and Android devices through a folder that your own sync app carries. You press Sync on each device. Changes are not merged: if two devices changed, you choose one, and the changes of the other are lost. The folder is protected by a password and also holds your saved API keys. You find it under Settings, Backup & Files, Sync folder. Make a backup on every device first, and set up the folder on one device before you join with the others. PCs delete old syncs, normally all but the newest 3, and files that are no longer used. Phones delete nothing, so without a PC the folder keeps growing. It was tested with MEGA, on Windows and on one Android phone. Other sync apps, network drives, macOS and Linux were not tested.

SCHEDULED RUNS. In the desktop app, a scheduled run can now use tools and the servers you tick, work in the assistant's folders, and stop and ask you before a file change. In the desktop app and on a self-hosted server, it can now also delete files, start local programs, and change characters and settings. Each of these works only if you switch it on for that schedule. Runs can repeat every few hours or monthly. You can raise the limits, turn them off with 0, and choose how late a missed run may still start; high limits can cost a lot of money unnoticed. Schedules you already use now also send the conversation's checklist to the AI provider and, where memory is on, your remembered notes and matching past chats. They also summarize a conversation that has become too long, which is an extra request; Android runs in the background can't do that.

UTILITY, HYBRID AND ASSISTANTS. NanoGPT and OpenAI Responses now work here, also with tools. Ollama, Mistral, AWS Bedrock Claude, Cohere, Kobold and Ooba work without tools, and so does OpenRouter with the instruct prompt. With Response streaming on, replies from Google, Vertex, DeepSeek, OpenRouter, NanoGPT and OpenAI-compatible Custom servers now also appear while they are written when tools are offered. If your Custom server now fails there, turn off Response streaming or turn on Simplified tool usage. The assistant can read PDFs and, if the model can see images, look at pictures in your real folders. You can add both to in-app workspaces; from a PDF, only the text is kept there. Skills and MCP servers also work in chats without a workspace. When you apply a suggestion card that changes a persona, settings or a preset, you can undo it until the same thing is changed again. If you are tired of confirming each tool call, you can choose auto-approve for a chat or an assistant. It is off by default. The model can then change and delete files without asking, and with "Auto-approve everything" also run scripts, use servers and change characters. Scheduled runs there then also change files without asking, but what a run may delete or use is still set in the schedule.

YOUR OWN SERVERS AND LIMITS. Many fixed limits are now settings, for example the size of attached images and workspaces. If you changed the number of tool rounds per reply for Utility and Hybrid, it now also applies to normal chats and scheduled runs. In Utility and Hybrid, you can offer the built-in tools to your own model servers. MCP servers can use http with a host name or a Tailscale address after a warning. In the desktop app, and on a server that allows it, you can add your own programs for local MCP servers.

ANDROID. Some devices stop an app in the background. RisuTanium now tells you when the battery setting may hold back reminders and scheduled runs, and takes you to the app's settings page. VOICEVOX works with a server on your PC over http. Online system voices and local embedding models can be turned on; both are off by default.

SELF-HOSTED SERVER. After updating the server, reload every open tab and restart a schedule runner that you start yourself. Local programs in scheduled runs need RISU_MCP_PROGRAMS=1 on the server. The server can now send reminders and questions of scheduled runs to your phone or computer when no page is open. Turn this on for each device under Settings, Reminders and scheduled runs. It needs https, and on an iPhone or iPad the app on the home screen. Reminders you confirmed before the update are sent by the server only after you open the browser where you confirmed them and turn this on there, or press "Send to all devices" on the reminder. Utility and Hybrid work without a paired runner; only schedules need one. If the server can't be reached, the app says so once and saves your changes when it is back. Keep the tab open until then, or they are lost. The ws package of the server has a security update.

ALSO NEW. Translation, memory summaries, suggestions and image prompts no longer offer the chat's tools to the model. If a question waits while you can't see the app, you get a system notification, if notifications are allowed. With Cohere, the model you choose is now the one that answers; if you chose an older Command R model that Cohere has retired, choose a newer one. Long lists of plugins and personas open faster. In prompts, a toggle of a character, module or preset that you never set and that has no default from its author now reads as 0, or as empty for a text field, as in upstream RisuAI. Before, it read as the word null. The CBS engine is now RapidCBS 0.3.4.

GOOD TO KNOW. RisuTanium 0.1.6 can still open your data after this update, but it does not run schedules with the new repeat choices, and it reads a limit of 0 as its lowest limit. Versions 0.1.3 to 0.1.5 can refuse the data, as before. Replies that use tools were tried on Windows with the real Google Gemini and OpenRouter, each with a few models, and worked. The other providers and the scheduled runs were tested only with imitation servers and made-up data. If something fails with your provider, please report it.
```

## 2. For the maintainer (not part of the dispatch input)

1. **Not proven until the draft exists:** "signed with the same key as before" (`PRECHECKS.md` section 5).
2. **Real services:** replies with tools were checked on Windows with Google Gemini and OpenRouter ([ROWS-REAL-SERVICES.md](ROWS-REAL-SERVICES.md)), with a debug build of `25825dd87`. Response streaming off was tried only with Gemini. Everything else for AI providers, and the scheduled runs, met only imitation servers.
3. **Two changes can break a setup that works today,** and the notes name both: a Custom server that cannot stream with tools (MC-17154), and older Command R models of Cohere. That Cohere has retired them comes from PR #3144 and was not checked here.
4. **The build writes the notes into `latest.json` and `latest-android.json`.** Editing the draft body changes neither; a correction means replacing both files on the draft.

## 3. Merges in this release

| PR | What | In the notes |
|---|---|---|
| #3061, #3068, #3074, #3084, #3092, #3103, #3108, #3117, #3131, #3139 | sync folder on PCs and Android | yes |
| #3079, #3087, #3094, #3106, #3129, #3132, #3133, #3136 | desktop schedules: tools, servers, folders, pause, programs, changes, deletes | yes |
| #3134, #3135, #3138, #3140 | the same on a server | yes |
| #3112, #3123, #3130 | limits without maximums, late start, new repeats | yes |
| #3115, #3118, #3124 | schedules use notes and past chats, and summarize | yes |
| #3069 | scheduled replies keep their tool steps | no: small |
| #3119 | plugin models in scheduled runs on a server | no: needs an allowed plugin |
| #3121 | the provider's own web search in Android background runs | no: only for users who added it to a connection by hand |
| #3060 | auto-approve | yes |
| #3066, #3081 | streaming with tools | yes |
| #3089, #3091, #3093 | more model types in Utility and Hybrid | yes |
| #3099 | skills and MCP servers without a workspace | yes |
| #3101, #3102, #3105 | PDFs and pictures | yes |
| #3109 | sub-tasks use the assistant's folders | no: small |
| #3126 | Undo on suggestion cards | yes |
| #3070, #3077 | Hybrid voice | no: small |
| #3062, #3065, #3078, #3080, #3085, #3086 | limits that are settings now, own servers and programs, Utility without a runner | yes; the plugin settings are not named |
| #3088, #3100 | VOICEVOX over http, online voices, local embedding on phones | yes |
| #3152 | battery setting on Android | yes |
| #3116, #3122 | notifications from the server | yes |
| #3143 | a server that cannot be reached | yes |
| #3073 | background requests without the chat's tools | yes |
| #3076 | notice for a waiting question | yes |
| #3144 | Cohere sends its model | yes; the VOICEVOX message is not named |
| #3146 | faster plugin and persona lists | yes |
| #3082 | a stored call of an undeclared tool is sent as text | no: small |
| #3083, #3090, #3098, #3104, #3111, #3113, #3114, #3120, #3125, #3127, #3128, #3137, #3148, #3149 | records, sizing, tests | no |
| #3151 | unset toggles read 0 or empty text, RapidCBS 0.3.4, `tar` 8.2.2 | yes; `tar` is in no app build and not named |
| #3158 | `ws` 8.23.4 for the Node server, four published advisories | yes |
| #3156 | a sync root that needs an unknown feature counts as newer | no: no such root exists yet |
| #3157, #3159 | record of the check on real services; upstream recorded up to `c39132e74` | no |
