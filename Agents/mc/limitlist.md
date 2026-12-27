# Limits on opt-in features: rulings (ticket session limitlist, 2026-12-27)

Source: maintainer answers through AskUserQuestion, 2026-12-27, two rounds of four multiSelect questions. MC block 17080..17089; 17088 and 17089 are unused. Every option stated what happens today, what changes, the cost or danger, and a size; none was marked recommended, and each question said that unticked options stay as they are. The maintainer ticked every option. Rows (L1 to L84), evidence and files: `Agents/stages/limitlist/LIMITS.md`. The rulings lift limits; they leave the shape of each setting to its ticket. None of this is built yet.

### MC-17080 — Own servers and models: built-in tools, more model types, no runner needed for Hybrid, reasoning settings, 2026-12-27

Kind: product ruling

- "Tools with own servers" (L1): a switch, off by default, gives Utility and Hybrid their built-in tools with a Custom API or custom model. Keeps the default of MC-12840; amends MC-12880, under which these always run without tools.
- "More model types in Hybrid" (L2): the refused formats are added type by type, some of them text only. Amends MC-934 (Q4: name-embedding formats and instruct mode refused at send).
- "Hybrid without a runner" (L3): a self-hosted server always shows Utility and Hybrid; only schedules need the runner. Replaces MC-13330, which the option named, its refinement MC-14217 (closed on a Node server without a paired runner), and the Node part of MC-3370.
- "Reasoning for own servers" (L4): the user ticks which reasoning settings their server understands.
- Built in #3056.

### MC-17081 — Larger images, a notice for what was not sent, no number ceilings, lasting plugin answers, 2026-12-27

Kind: product ruling

- "Larger images to models" (L7): a setting for the image size instead of the fixed 1024 x 1024 pixels in total.
- "Say what was not sent" (L5): one notice, naming the setting, when tools are dropped or an image is replaced by a caption.
- "No ceilings on numbers" (L6, L79): max response, lorebook budget and scan depth take any number in Studio, and max response in Iris suggestions. Amends the ranges of MC-4150; its rounding (MC-4172) stays.
- "Plugins: keep my answer" (L63): a choice for each plugin that ends the 3-day question of MC-1077. A changed plugin still asks.
- Built in #3056.

### MC-17082 — Files and workspaces: 5 MB files, larger workspaces, reading PDFs and images, skills without a workspace, 2026-12-27

Kind: product ruling

- "Folder files up to 5 MB" (L13): replaces the 1 MiB limit that MC-8007 took over for real folders.
- "Bigger in-app workspaces" (L14): the limits of MC-3373 and MC-3414 become a setting; the old values stay as the starting values.
- "Read PDFs and images" (L15): in workspaces and folders. Writing stays text only. Amends MC-3372 and MC-8007.
- "Skills without a workspace" (L16): library skills and MCP servers can be ticked for ordinary Utility chats. Replaces MC-7213.
- Built in #3057.

### MC-17083 — MCP servers and tools: http by name, own programs, adjustable tool limits, one tool step setting, 2026-12-27

Kind: product ruling

- "http servers by name" (L28): host names, Tailscale addresses and tailnet names work over http after one warning for each address. The option stated that keys and data travel unencrypted and that others could read them if the name leads to the internet. Amends MC-4120 for what the user types in Import MCP.
- "Own local programs" (L29): the user adds program names. The option stated that they run with the user's rights on the PC. Amends MC-16893.
- "More tools per server" (L30): the limits of MC-7999 become settings, and a first start gets more time.
- "Tool steps everywhere" (L31): the 4 to 250 setting also counts in roleplay chats and scheduled runs. Replaces what MC-13230 left of the fixed 25 of MC-1010.
- Built in #3057.

### MC-17084 — Scheduled runs: no maximums, no MCP block on Android, provider web search, hourly and monthly, 2026-12-27

Kind: product ruling

- "No maximums" (L43): any number, or 0 for no limit, also for the background limit per chat on Android. The option stated that a mistake can cost real money unnoticed. The starting values of MC-13148 stay. Amends MC-13701.
- "MCP no longer blocks Android" (L44): replaces the orchestrator record MC-13705.
- "Provider web search" (L45): allowed in background runs on Android, after a check on a phone. Amends the orchestrator record MC-13704.
- "Hourly and monthly" (L46): repeats every few hours, and monthly.
- Built in #3058.

### MC-17085 — Scheduled runs: memory and checklist, summarising long chats, own lateness limit, deletes and programs, 2026-12-27

Kind: product ruling

- "Use memory and checklist" (L47): a scheduled Hybrid reply uses them as a normal reply does. The option stated that the notes go to the provider without the user present.
- "Summarise long chats" (L48): the chat is summarised first instead of the run being skipped.
- "Late start: your choice" (L49): the 15 minutes of MC-13144 become a setting, as MC-13230 announced.
- "Deletes and programs" (L50): a switch on each schedule, off by default, with a warning, for deleting files, for scripts, and for local programs on a server. The option stated that hidden instructions in a page could then delete files unseen. Amends MC-14241 and MC-14693, and MC-17054 where it leaves Node schedules without local programs.
- Built in #3058.

### MC-17086 — Memory and lorebooks: note size, own embedding servers, the wait, local models on phones, 2026-12-27

Kind: product ruling

- "More remembered notes" (L77): settings for the tokens per reply and per note.
- "Lore with own embeddings" (L80): matching by meaning with an own embedding server and a threshold the user sets. Amends MC-8124 for own servers; voyage-context-4 stays with #2682.
- "Wait for slow embeddings" (L81): a setting for the 1.5 seconds.
- "Local embedding on phones" (L82): a switch with a warning, after a phone test. Amends MC-8072.
- Built in #3056.

### MC-17087 — Request plugins in Hybrid, more Iris suggestions, VOICEVOX and online voices on Android, 2026-12-27

Kind: product ruling

- "Request plugins in Hybrid" (L64): a switch for each plugin, with a warning. The option stated that the plugin then sees remembered notes and file contents. Amends MC-3378, MC-7886 and MC-13550; without the switch they still apply.
- "Iris suggests more settings" (L65): more settings, without keys or plugins; the user still taps Apply. Extends MC-13891.
- "VOICEVOX on Android" (L69): works with a server on the PC. Replaces "Not now" in MC-1530 for VOICEVOX only.
- "Online voices on Android" (L70): listed, with one warning. The option stated that the reply text goes to the maker of the voice. Replaces MC-14434, which it named.
- Built in #3056.
