# Limits on features people switch on themselves (2026-12-27)

Purpose: the maintainer picks which of these limits become a warning, a setting, or go away. The rule behind it is the core rule of 2026-12-27: "We protect saved data, and protect people from harm they did not choose. What a person switches on knowingly is theirs: one clear warning, then it works, provided as is."

How it was made: read from source at `4796d8c35`; nothing was run. Five surveys covered five areas (140 raw records, merged here). A separate check then read the rows with a suggested change against the code and the decision log; its corrections are included. Rows marked ° were not part of that check. L77 and L79 to L84 were added by a checker; the session then read those limits in the source itself, but no separate agent did.

How to read the table:
- **Who decided**: *own words* = the maintainer's own answer; *picked (rec.)* = the maintainer picked the option marked recommended; *picked* = picked, with no recommended mark on record; *agent* = a design choice nobody asked about; *no record* = searched, nothing found.
- **Outcome**: **change** = put to the maintainer, who chose the change (the issue builds it); *#3052* = the auto-approve switch covers it; *#n* = an open issue already lifts it; *list* = only listed, because few people meet it or the suggestion is to keep it.
- Paths are under `src/ts/` unless they start with another top folder. `P/` = `src/ts/process/`, `S/` = `src/ts/process/utility/schedules/`.

## What the maintainer chose (2026-12-27)

33 rows were put to the maintainer as 32 options (L6 and L79 were one), and they chose to change all of them (MC-17080 to MC-17087). Three batch issues build them, each in several PRs, small parts first:

| Order | Issue | Rows | Shares files with |
|---|---|---|---|
| 1 | #3056 own servers, models, plugins, voice, memory | L1 to L7, L63, L64, L65, L69, L70, L77, L79 to L82 | #3001, #2924, #2682 |
| 2 | #3057 files, workspaces, MCP servers, tools | L13 to L16, L28 to L31 | #3052; the schedule tickets for L31 |
| 3 | #3058 scheduled runs | L43 to L50 | #2611, #2570, #2679, #2461, #3045 to #3047 |

The order is a suggestion for lane A: #3056 part 1 has the most limits for the least work, and #3058 has to take turns with the schedule tickets that are already queued. Nothing is built yet.

## 1. Own servers, models and providers

| ID | What a person can't do today | Protects from, how realistic | Who decided | Suggestion | Size, files | Outcome |
|---|---|---|---|---|---|---|
| L1 | Use the clock, calculator, dice, checklist, reminders or sub-tasks in Utility and Hybrid with a Custom API, a custom model or an unlisted format. Someone with a tool-capable local model has no switch for it. | A server that rejects requests with tools. Happens with some local servers; the error is visible. | picked (rec.) "off by default" (MC-12840, MC-12880). That it can't be switched on: agent | setting, off by default, per device | small: `P/utility/pureToolsGate.ts`, settings, lang | **change**, #3056 |
| L2 | Use Ollama, Mistral, OpenAI Responses, Cohere, Bedrock, NanoGPT, NovelAI, Kobold, Ooba or Horde models in Utility and Hybrid. Way round for some: reach the same server through Custom API. | Requests that were not built for that format. | exact list: agent; name-embedding formats and instruct mode: picked (rec.) (MC-934) | remove, format by format, text only where no tool loop exists | medium to large: `P/utility/utilityConversation.svelte.ts`, request builders | **change**, #3056 |
| L3 | See Utility or Hybrid on a self-hosted server that has never paired a schedule runner. A Raspberry Pi owner who only wants to chat. Reading the code, only schedules need the runner; not run. | Nothing for chat. | picked (rec.) (MC-13330, MC-14217); MC-3370 | show both modes; only schedules ask for the runner | medium: `P/utility/utilityAvailable.ts`, `S/nodeRunnerGate.ts` | **change**, #3056 |
| L4 | Set reasoning effort or verbosity for an own endpoint. Way round: type the field under additional parameters. | A server that rejects the field. | no record | setting | small to medium: `model/modellist.ts`, `setting/botSettingsParamsData.ts` | **change**, #3056 |
| L5 | Learn that tools were not sent (Mistral, Ollama, Cohere, NovelAI, NovelList, Kobold, Ooba, Horde, WebLLM, old instruct), or that an image was replaced by a caption because the model is not marked as able to see. Way round for Ollama: Custom API pointed at its OpenAI-compatible address. | Nothing; there is no notice. | no record | one notice that names the setting; tools and images for Ollama are separate work | small: `P/request/request.ts`, `P/index.svelte.ts`, lang | **change**, #3056 |
| L6 | Raise max response above 2048 in Studio or through Iris; the classic number box appears to accept more. | Nothing found. | no record | remove the ceiling | small: `studio/edit/presetFields.ts`, `iris/irisSettingsProposal.ts`, `setting/botSettingsParamsData.ts` | **change**, #3056 |
| L7 | Send images above 1024 x 1024 pixels in total to any model. A manga page or screenshot with small text becomes unreadable. The Vision Quality setting also starts at "low". | Token cost. Modest. | no record | setting for the image size | small: `P/files/inlays.ts`, settings | **change**, #3056 |
| L8 | See a tool reply arrive word by word on most providers. ° | Unproven tool loops. | scope cut (MC-16720) | keep building | in #3001 | #3001 |
| L9 | Use tools with a plugin model. | Nothing; plugin requests can't carry tools yet. | maintainer's principle (MC-15052) | keep; needs a larger plugin interface | large | list |
| L10 | Ask for several responses at once while a tool is on: the send fails. Other models ignore the setting. | The tool loop handles one answer. | no record | warn once, send one | small: `P/request/openAI/requests.ts` | list |
| L11 | Wait longer than 600 s for a silent streamed reply. Local Network Mode already changes it for two formats (30 to 3600 s). | A stuck request. | picked (MC-1078) | setting if someone asks | small to medium: `src-tauri/src/streamed_fetch.rs` | list |
| L12 | On a self-hosted server, reach another machine in the home network unless the server owner sets `RISU_PROXY_ALLOW_PRIVATE=1`. ° | Other devices using the server to reach the home network. Real. | picked (MC-878, MC-884) | keep, the owner has a switch | none | list |

## 2. Files, folders and workspaces

| ID | What a person can't do today | Protects from, how realistic | Who decided | Suggestion | Size, files | Outcome |
|---|---|---|---|---|---|---|
| L13 | Have the assistant read or change a file over 1 MiB in a real folder: a log, a CSV, a long novel. The app's inner layer already allows 5 MiB, and approval cards are shortened anyway. | Memory use. Low. | picked (rec.) "Reuse in-app limits" (MC-8007) | raise to 5 MiB | small to medium: `P/mcp/folderclient.ts`, `P/mcp/folder/folderGate.ts` | **change**, #3057 |
| L14 | Keep more than 1 MiB per file, 25 MiB or 500 files in one in-app workspace, or 100 MiB in all. | All workspace text loads at start, so a very large value could stop a phone from starting. | picked, "not measured" (MC-3373, MC-3414) | setting with a warning and a hard stop where the app could no longer start | medium: `P/utility/workspace/workspaceModel.svelte.ts`, `workspaceZip.ts` | **change**, #3057 |
| L15 | Let the assistant read PDFs, images or Word files in a workspace or folder. "Summarise the PDFs in this folder." | Nothing, not built. | picked (MC-3372); (rec.) (MC-8007) | build reading for PDF and images; writing stays text | large: `P/mcp/folderclient.ts`, `P/utility/workspace/textGuard.ts` | **change**, #3057 |
| L16 | Use library skills or MCP servers in an ordinary Utility chat without a workspace. | Nothing; the on/off list is stored in the workspace. | picked "No, needs a workspace" (MC-7213) | a list for chats without a workspace | medium to large: `P/utility/runScope.ts` | **change**, #3057 |
| L17 | Skip the question for character, module, memory, instruction-file and program-file (`.js`, `.py`, `.sh` and similar) changes and overwrites, and for most deletes. Deletes in real folders can already go without a question (a switch for the whole device, off by default), except files over 5 MiB or without an Undo copy. | Unwanted changes to saved data, or a file you later run. | picked (MC-3375, MC-12923, MC-3614); rulings MC-14391, MC-14392, MC-7190 | the auto-approve switch | in #3052 | #3052 |
| L18 | Make more than 50 changes per reply in real folders without being asked again (starts at 20). | A runaway loop; Undo keeps 50 steps. | picked (MC-14391) | decide with #3052, which lists this limit | small to medium: `P/mcp/folder/folderTier.ts` | #3052 |
| L19 | Let the assistant touch key files (`.env`, `.ssh`, `*.pem`, browser profiles) or write under `.git`. ° | Keys sent to a provider without a question. Real. | picked (rec.) (MC-8002) | keep; #3052 keeps it too | none | list |
| L20 | Choose a drive root, the user folder, or a folder whose name is Google, Microsoft, Firefox, .config, Roaming, Chromium, Application Support, Vivaldi or Thunderbird. | Browser profiles and the app's own data. Real. | picked (rec.) (MC-8863, MC-14990); MC-14601 | keep; relaxing the names alone would expose browser profiles | large to do safely: `src-tauri/src/folder_fs` | list |
| L21 | Use folders on two network shares at once, or WSL folders (Windows). | The app's own data reached by a second path. | maintainer (MC-12543) | keep | large | list |
| L22 | Use the workspace folder and the assistant's own folders in one chat. | Nothing; simpler design. | picked (rec.) (MC-14940) | keep until asked for | large | list |
| L23 | Grant an assistant a folder on Android. ° | Nothing, not built. | picked (rec.) (MC-13156) | keep until asked for | large | list |
| L24 | Get more than 64 KiB per read, 200 search hits or 1,000 list entries in one step. ° | Token cost; the model can read on. | agent | keep | small | list |
| L25 | Use more than 48 KiB of AGENTS.md text and skill index. The cut is shown. | Token cost. | picked (MC-3376) | setting if someone asks | small: `P/utility/workspace/instructionSources.ts` | list |
| L26 | Undo more than the last 50 steps, 50 MiB or 30 days in the app. A server owner can change it. | Disk space. | picked (rec.) (MC-8001) | setting; worth another look once auto-approve is out | medium: `P/mcp/folder/folderUndoPlan.ts` | list |
| L27 | Keep editing a file that changed three times behind the assistant's back in one reply. ° | Endless questions. | retry cap: maintainer (MC-11170); the number: agent | keep | small | list |

## 3. MCP servers, programs, scripts and sub-tasks

| ID | What a person can't do today | Protects from, how realistic | Who decided | Suggestion | Size, files | Outcome |
|---|---|---|---|---|---|---|
| L28 | Save an MCP server at `http://nas.local:3000`, a Tailscale address (100.x) or a tailnet name, even with local network allowed. Import MCP refuses even `http://192.168.x.x`. | Keys and data sent unencrypted. Low at home or in a VPN; real if the name leads to the internet. | library rule: agent; Import MCP: picked (rec.) (MC-4120) | one warning for each address, then it works | small for 100.x, medium with names: `P/mcp/library/mcpServerRecord.ts`, `P/mcp/mcp.ts` | **change**, #3057 |
| L29 | Start a local MCP program other than node, npm, npx, uvx or docker: no `python my_server.py`, bun, deno or own `.exe`. | Little; those five can already run anything. | server: picked (rec.) (MC-16893); desktop: no record | setting: names the user adds | medium: `src-tauri/capabilities`, `server/node/mcpProgramLaunch.cjs` | **change**, #3057 |
| L30 | Get more than 64 tools per workspace server, 128 per reply or 64 KiB per result; or wait over 20 s for servers to connect, or for a program to start. A first `npx` download can miss that. | Token cost, and a reply that hangs. | caps: picked (rec.) (MC-7999); 20 s: agent | setting for the caps; longer wait for a first start | medium: `P/mcp/serverToolText.ts`, `P/utility/runServerTools.ts` | **change**, #3057 |
| L31 | Use more than 25 tool steps per reply in roleplay chats and scheduled runs. The 4 to 250 setting covers only Utility and Hybrid replies. | A model that loops and spends money. | roleplay: picked (rec.) (MC-1010); scheduled: agent | use the existing setting everywhere | small: `P/request/toolLoop.ts`, `S/unattendedRun.ts` | **change**, #3057 |
| L32 | Say "always" for a module's or plugin's MCP server. "Allow for this chat" exists and ends with the chat or a restart. | Third-party tools acting unasked. | picked (MC-3413, MC-7197) | the auto-approve switch | in #3052 | #3052 |
| L33 | Say "always" for an own approved script. | Little; scripts reach no files or network. | picked (rec.) (MC-9735) | the auto-approve switch | in #3052 | #3052 |
| L34 | Start a library program without one yes for each workspace. "Remember" makes it one time. ° | Commands from an import or a restore. | picked (rec.) (MC-16891) | keep | none | #3052 |
| L35 | Let a script read files or use the network. | A model starting code that reaches data. | picked (rec.) "Pure first, reads later" (MC-8523) | build file reading later | large | list |
| L36 | Keep more than 16 scripts of 8 KiB, or run one longer than 10 s. | A frozen app (the time limit). | run limits: picked (MC-9730, MC-9731); 24 KiB in all: picked (rec.) (MC-9734); 16 and 8 KiB: no record | keep the run limits; raise storage if asked | small: `P/utility/workspace/scriptRecords.ts` | list |
| L37 | Use sub-tasks in a workspace chat, or give a helper files or web. ° | Nothing stated for reading; unseen changes for writing. | picked (rec.) as a first step (MC-13140, MC-12893) | keep building; folder part in #2679 | large | list |
| L38 | Give a sub-task more than 8,000 characters, or get a longer answer back. | Spending, already limited by steps and tokens. | agent | raise | small: `P/mcp/delegateclient.ts`, `P/utility/subRun.ts` | list |
| L39 | Go on after 5 failed tool calls in a row without pressing Continue. | Wasted tokens. | maintainer (MC-7170) | keep | small | list |
| L40 | Let a hook approve or rewrite a call, run a script, or work outside workspaces. ° | One place that decides approvals. | picked (rec.) (MC-8521); MC-8520, MC-8524 | keep | large | list |
| L41 | Follow a server's redirect to another address. ° | Keys sent to a stranger. Real. | picked (rec.) (MC-7995) | keep | none | list |
| L42 | Edit a server's address, command or keys and keep its "always" answers. Renaming keeps them. | A swapped definition that inherits trust. | picked (rec.) (MC-7993) | keep | none | list |

## 4. Scheduled runs

| ID | What a person can't do today | Protects from, how realistic | Who decided | Suggestion | Size, files | Outcome |
|---|---|---|---|---|---|---|
| L43 | Go past 8,000 reply tokens, 15 minutes, 50 runs or 2,000,000 tokens a day, or 50 schedules. Replies start at 1,000 tokens, which cuts long briefings. In the background on Android, one chat also gets about 10 runs a day whatever the setting. | Unattended spending. Real. | defaults: own words "fixed default, configurable" (MC-13148); maximums: no record; the 10: ruling (MC-13701) | no maximums; 0 turns a limit off | small to medium: `S/scheduleLedger.ts`, `S/schedulePrepare.ts`, Android `SchedDue.kt` | **change**, #3058 |
| L44 | Run any schedule in the background on Android while one MCP server is ticked in any workspace, even an unrelated one. The notice doesn't name the cause. | Nothing here; these runs send no tools. | agent (MC-13705, "reopen if the maintainer prefers") | remove | small: `S/schedulePrepare.ts` | **change**, #3058 |
| L45 | Use a preset with the provider's own web search in background runs on Android. A daily news digest. | Tool calls the background can't run; provider search needs none. | agent (MC-13704) | allow, after a check that the Android side can read the reply | medium: `S/schedulePrepare.ts`, Android readers | **change**, #3058 |
| L46 | Repeat every few hours, or monthly. Only once, daily, weekdays, weekly. | Nothing stated. | no record | add both | large: `S/scheduleRunRule.ts`, Android, server, card | **change**, #3058 |
| L47 | Have a scheduled Hybrid reply use long-term memory or the checklist. "Remind me what I planned this week" does not see the notes. | Reading memory unattended. | agent, waiting for a design | include it | medium: `S/scheduledRun.ts`, `S/schedulePrepare.ts` | **change**, #3058 |
| L48 | Keep a daily schedule going in a long chat: it is skipped as too long instead of being summarised as in a normal send. | Summarising while nobody looks. | no record | summarise as a normal send does | medium: `S/scheduledRun.ts` | **change**, #3058 |
| L49 | Let a missed run start more than 15 minutes late. It is marked missed, and "Run now" is offered. | Old runs starting when you open the app. | picked (rec.) (MC-13144); later ruled adjustable (MC-13230) | setting | medium: `S/scheduleGrace.ts`, Android `SchedClaims.kt` | **change**, #3058 |
| L50 | Let a schedule delete files, run scripts, or start local programs on a server. "Clean up last week's files every Friday." | Damage while nobody looks, also through hidden instructions in a page or server reply. | picked (rec.) (MC-14693); MC-14241 | a switch on each schedule, off by default, with a warning | large: `P/mcp/unattended.ts`, `S/unattendedRun.ts` | **change**, #3058 |
| L51 | Change more than 50 files per run, files over 5 MB or program files. With "pause and ask" on a server, it asks instead. | Undo can't cover it. | scope cut (MC-14826); #2613 closed | decide together with L50 and #3052 | medium | list |
| L52 | Use tools in schedules on the desktop. ° | Not built. | ruled (MC-17051 to MC-17057) | keep building | in #3045, #3046, #3047, #2679 | #3045 |
| L53 | Let a schedule change characters or modules. ° | Unwanted edits to saved data. | ruled for later (MC-15073) | keep building | in #2461 | #2461 |
| L54 | Use a plugin model in a schedule on a server. ° | Not built. | picked (rec.) (MC-14956) | keep building | in #2715 | #2715 |
| L55 | Schedule a workspace conversation. | Unattended reading. | picked (rec.) (MC-13149) | keep; no open issue covers it | large | list |
| L56 | Turn on tools for a schedule in a conversation without an assistant. | Nothing stated. | picked (rec.) (MC-15310) | keep | medium | list |
| L57 | Run hidden Android schedules with `http://` addresses. With the app open they run. | Android can only allow this for the whole app, shared cards included. | picked (rec.) (MC-13655) | keep | medium | list |
| L58 | Run hidden Android schedules with Azure's key header or another own header. The ruling allows a named header; the code takes only one. | Nothing. | picked (MC-13413); the narrower code: agent | allow named headers | small: `S/schedulePrepare.ts` | list |
| L59 | Run hidden Android schedules with Vertex, Bedrock and other formats. With the app open they run. ° | Requests the background can't build. | picked (MC-13413); other formats: agent | keep, add on demand | large | list |
| L60 | Change a schedule's model without confirming the schedule again. The list shows "Needs confirmation". | An import that redirects spending. | picked (rec.) (MC-13147) | keep; possible for a change made by hand in the app | medium | list |
| L61 | Write a schedule message over 4,000 characters, or keep all schedules and reminders above 96 KiB. | Size of the saved settings. | agent | raise if asked | small: `S/scheduleList.ts` | list |
| L62 | Pause and ask more than 3 times in one run. ° | Endless questions. | picked (MC-16913) | keep | small | list |

## 5. Plugins, Iris, cards, voice and themes

| ID | What a person can't do today | Protects from, how realistic | Who decided | Suggestion | Size, files | Outcome |
|---|---|---|---|---|---|---|
| L63 | Allow a plugin for good: every 3 days it asks again. A changed plugin asks anyway. | A plugin you forgot about. | picked (MC-1077) | setting for each plugin: "Keep my answer" | small: `plugins/apiV3/v3.svelte.ts`, `pluginPermissionCache.ts` | **change**, #3056 |
| L64 | Let a plugin that edits requests work in Hybrid, or in Utility chats with a workspace or assistant. | The plugin would see remembered notes and file contents. | picked (rec.) "Always block" (MC-7886); MC-3378, MC-13550 | setting for each plugin, with a warning | small to medium: `P/utility/utilityConversation.svelte.ts` | **change**, #3056 |
| L65 | Have Iris suggest a model, font size or most other settings. It can suggest temperature, max response, theme, line height, modules and preset fields. | Keys and plugins must stay out. | picked (rec.) (MC-13891) | more harmless settings; you still tap Apply | medium: `iris/irisOwnedKind.ts` | **change**, #3056 |
| L66 | Let Iris apply its own suggestions. | Unwanted edits to saved data. | picked (rec.) (MC-13892); #3052 changes it | the auto-approve switch | in #3052 | #3052 |
| L67 | Get more than 10 changes or 100,000 characters in one Iris suggestion. | A card too long to read. | scope cut (MC-14194) | extend the "higher limits" switch | small to medium: `iris/irisLimits.ts` | list |
| L68 | Give an assistant a private-licence card without a question in each run. | The card author's licence. | maintainer (MC-14364) | keep | small | list |
| L69 | Use a VOICEVOX server on the PC from the Android app. | Unencrypted traffic; low, the server has no key. AI requests already go this way. | picked (rec.) "Not now" (MC-1530) | make it work | small to medium: `P/tts.ts` | **change**, #3056 |
| L70 | Pick an online system voice on Android for reading aloud. | The reply text goes to the voice's maker. | maintainer (MC-14434) | show them, with one warning | small: `P/utility/speech/adapters/nativeSpeech.ts`, `TtsHost.kt` | **change**, #3056 |
| L71 | Use a voice server with a key over plain http by name (`http://nas.local`) or Tailscale address. | The key sent unencrypted. | picked, warning rejected (MC-13852) | keep; strict for keys | small: `P/utility/speech/clipPolicy.ts` | list |
| L72 | Have more than 4,096 characters read aloud from an online voice in one go. The cut is shown. | Provider limits. | no record | split into parts | small to medium: `P/utility/speech/adapters/openaiClip.ts` | list |
| L73 | Hear early speech in chats with tools. ° | Text that is taken back. | scope cut (MC-16460) | keep building | large | list |
| L74 | Let a card's own script send data, use http or a long address. It gets 6 short https requests a minute. | A shared card sending your chats away. Real. | no record | keep; it protects from strangers' cards | small to medium: `P/scriptings.ts` | list |
| L75 | Use web fonts, SVG, outside images, unusual selectors or animations slower than 20 s in a theme pack, or install a pack with one refused sheet. Custom CSS has no such limits. | A downloaded pack that phones home. The app can't tell your own pack from a downloaded one. | mostly picked (MC-1351, MC-3638, MC-3008, MC-3123); effect numbers and sibling selectors: no record | keep; Custom CSS is the free way | large: `themePack/**` | list |
| L76 | Send audio or video over 20 MiB to a model. | Memory; some providers stop near there too. | unclear (MC-1928) | keep | small | list |

## 6. Memory and lorebooks

| ID | What a person can't do today | Protects from, how realistic | Who decided | Suggestion | Size, files | Outcome |
|---|---|---|---|---|---|---|
| L77 | Have more than 1,024 tokens of remembered notes per reply, or 384 per note, in assistant chats. Longer notes are shortened without a word. | Token cost. | agent | setting | small: `P/utility/memory/memoryRecall.ts` | **change**, #3056 |
| L78 | Keep more than 500 notes, 2,000 characters per note or 256 KiB for all assistants. | Size of saved data. | agent (MC-13265 says the numbers are not part of the ruling) | setting | small to medium: `P/utility/assistants/memoryModel.ts` | list |
| L79 | Set a lorebook budget above 4,096 tokens or a scan depth above 20 in Studio. The classic screen appears to accept more. | Token cost. | agent (MC-4150) | remove the ceiling | small: `studio/edit/loreSettingsOps.ts` | **change**, #3056 |
| L80 | Use LoreBook+ matching by meaning with an own embedding server or voyage-context-4. | Wrong matches; the threshold was not measured. | picked (rec.) (MC-8124) | setting: own threshold, with a hint | small to medium: `P/memory/chroMemory/loreDense.ts`; Voyage part in #2682 | **change**, #3056 |
| L81 | Give a slow home embedding server more than 1.5 s. After that only keywords count, for 60 s. | A send that hangs. | no record | setting for the wait | small: `P/memory/chroMemory/dense.ts` | **change**, #3056 |
| L82 | Use a local embedding model on a phone. | The app stalling while it loads. Not measured. | picked (rec.) (MC-8072) | setting with a warning, after a phone test | medium: `P/memory/chroMemory/denseEmbedder.ts` | **change**, #3056 |
| L83 | Get more than 8 LoreBook+ entries per message. | Token cost. | picked (MC-8281) | keep, or raise | small: `P/memory/chroMemory/lorePicks.ts` | list |
| L84 | Match by meaning past the first 2,000 characters of a lore entry with an online model. | One long entry breaking the whole batch. | picked (rec.) (MC-8775) | keep | none | list |

## Left out, with the reason

- **Saved data:** import and restore clear approvals, permissions and armed schedules; damaged-file and link refusals; atomic writes; the sync folder closed to assistant tools; one place that writes app data.
- **Outsiders:** consent for commands in modules and cards; Low Level Access questions; local network off until allowed; the plugin sandbox lists; video frames in cards; secrets and outside redirects; the server switch for programs (`RISU_MCP_PROGRAMS`); runner pairing on the same machine and its browser sandbox.
- **A stuck app:** the 10 s stop for card scripts, nested triggers, text growth, zip and asset sizes, the 64 MiB plugin call.
- **Upstream compatibility:** plugin V2.1 is retired; plugins can't call risuai.xyz; what a `.bin` can hold.
- **Operating system or provider:** no local programs on Android, inexact Android timing, a plain web page without storage.
- **The user's own deny rules and hooks.**
- **Already a setting that can be switched off:** the token cap per conversation, saved-conversation limits, skill library sizes, waiting Iris cards.
- **Kept or covered elsewhere, so not a row:** "Allow for this reply" ends with the reply; the Google Search custom address needs https; local programs stop when idle, 16 at once; few retries in scheduled runs; desktop schedules only while the app runs; plugin models and request plugins in Android schedules only with the app open; the size of the server's reply outbox; assistant folders in schedules (#2679); an edited server must be ticked again for a schedule; the plugin `sendChat` loop guard; what Iris may not write or switch on; module cards only on an open module; no `internal:risuai` write tools for assistants; reading other characters (it asks, and "always" is one of the answers); voice servers with a key in Hybrid and Utility (not built, MC-13910); the 64 MiB limit on lore vectors.

## What was not checked

Nothing was run, so L3, L5, L45 and L82 need a live look before they are built. HypaV3 summary settings, SupaMemory, Hanurai and the import size of lorebook files were not surveyed. How often people meet a limit is a judgement, not a measurement.
