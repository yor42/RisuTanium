# Stage handoff: #3057 part 1 (limits of files, MCP servers and tools)

- Deliverable: the PR of branch `claude/limits2`, "Refs #3057". Rows L13, L28, L30 and L31. The issue stays open for parts 2 and 3.
- Rulings: MC-17130 to MC-17133 in `Agents/mc/limits2.md`; whether to lift the limits: MC-17082, MC-17083.

## What each row does

| Row | Result | Where |
|---|---|---|
| L13 | The assistant reads, searches and edits folder files up to 5 MiB. Undo copies and the write guards are the same ones as before | `folderclient.ts`, `folder/folderGate.ts` |
| L28 | An http server at a host name or in 100.64/10 works after one warning for that server and origin; also in Import MCP | `library/mcpServerRecord.ts`, `mcpServerNetworkConsent.ts`, `moduleAddress.ts`, `mcp.ts` |
| L30 | Settings for tools per server, tools per reply, result size and start time; 2 minutes until a program has started once | `mcpLimits.ts`, `McpLimitsSetting.svelte` |
| L31 | The tool rounds setting also counts in chats and scheduled runs | `request.ts`, `unattendedRun.ts`, `toolLoop.ts` |

## Decisions in the code

- `admitServerUrl(url, lanAllowed, confirmed)`: the local network permission never replaces `confirmed`, and `confirmed` never admits a private IP address. A public IP address over http stays refused.
- Consent for a module's server is stored as `module:<module id>` with its origin in `consent/mcp-server-network.json` on the device. Only Import MCP writes it, after the warning. Only then does `moduleSend` use the native path that reaches private addresses, and that path refuses a redirect to another origin. Cards, plugins and all other modules keep the untrusted path.
- The limits are in `consent/mcp-limits.json` on the device. A file this build cannot read is never overwritten.
- The Node server ends a program that never answered its first request after 11 minutes (was 2), so the page's own start time decides.
- No database field and no Rust change.

## For part 2 (L14, L29)

- L30's file and settings block are the place for more per-device MCP values.
- L14: all workspace text loads at start, so a value must never stop the app from starting.
- L29: a command that comes with a module, card or restored backup still asks.
- Start only after the maintainer is asked (MC-3621, MC-3622).

## Review

One independent review of 221b9ef07 (reject with three small findings and two editorial ones, all fixed in one round; nothing on saved data, keys or outsiders). The five changes that broke no test at the review now each fail a test.

# Part 2a: own programs (L29)

- Deliverable: the PR of branch `claude/limits3`, "Refs #3057". Row L29 only. L14 follows in its own PR, because it touches how workspaces are saved (Tier 2). The issue stays open.
- Rulings: MC-17210, MC-17211 in `Agents/mc/limits3.md` (L14: MC-17212, MC-17213); whether to lift the limits: MC-17083.

## How it works

- The user adds a program in Advanced Settings, "Own programs", after one warning. An entry is one bare name or one full path, never arguments, a `.cmd` or a `.bat`. Being listed is not consent: every question that existed before is still asked.
- Desktop: the list is `consent/mcp-own-programs.json` on the device (`ownPrograms.ts`). `mcp_own_program_allow` (`src-tauri/src/own_programs.rs`) reads that file itself at every start and then adds one runtime `shell:allow-spawn` capability for exactly that program. No capability file changed. The permission lasts until the app ends; a removed program is refused at its next start.
- Node server: the list is `save/__mcp-own-programs.json`, changed by the `own-*` routes of `/api/mcp-programs/`, only with `RISU_MCP_PROGRAMS=1`. `start` reads it every time (`mcpPrograms.cjs`, `mcpProgramLaunch.cjs`).
- Backups leave both lists out. A restore neither changes nor clears them. A file that cannot be read admits nothing and is never overwritten.
- The entry rules exist three times (page, native, server); `ownProgramVectors.json` holds the shared cases. Change all three together.

## For #3047 (local programs in scheduled runs)

- The check for "may this program start at all" is `programListed(command)` on the page and `mcp_own_program_allow` natively; `spawnStdioClient` already calls the native one. A scheduled run needs both, and its own consent on top.

## For part 2b (L14) and part 3 (L15, L16)

- L14: see part 2b below.
- L15 and L16 are not started. Start only after the maintainer is asked (MC-3621, MC-3622).

# Part 2b: workspace limits (L14)

- Deliverable: the PR of branch `claude/limits3b`, "Refs #3057". Row L14 only. The issue stays open for part 3 (L15, L16).
- Rulings: MC-17212, MC-17213 in `Agents/mc/limits3.md`; whether to lift the limits: MC-17083.

## How it works

- The user sets four limits in the workspace manager, "Workspace limits". They are in `consent/workspace-limits.json` on the device (`workspaceLimits.ts`), never in the database, `.bin` or `.rtb`. A file this build cannot read is never overwritten.
- The limits only stop growth, in `commitWorkspaceChange`. Nothing that loads, restores, syncs or merges workspaces reads them, so larger data stays whole and an over-limit file, workspace or total can still shrink. Keep it that way: a check in a load path could stop the app from starting or lose data.
- Callers read the limits and pass them in; a call without limits takes the starting values.
- The save encoder's workspace memo has no cap. The pruning at each adoption bounds it to the text the database holds. A cap below the stored text makes every save hash the pushed-out files again.
- A workspace can hold 10,000 files. Code that reads every file uses `readWorkspaceFiles`, never a lookup by path per file.
- No saved format changed.

## Phones

- `WORKSPACE_PHONE_MAX_MIB` is the highest workspace size and total on a phone or tablet. It is 500, the largest size tried on a Note 9 (Android 10, 6 GB RAM, 2026-12-27, release build of 9d2bd5700). Change the wiki table with it.
- 100, 250 and 500 MiB in workspaces of 25 MiB, and 100 MiB in one workspace of 10,000 files, each restored from an `.rtb` and then started 3 of 3 times without losing the app. At 500 MiB the restore took about 2 minutes, a start 33 to 36 s until the page answered, and the page's memory peaked at 1.8 GB.
- That text was half English, half Korean. One curly quote or emoji makes the page hold a whole file at two bytes per character. 500 MiB of such text, on the second Note 9, restored and started 5 of 5 times, 36 to 43 s until the page answered, with a peak of 2.4 GB.
- Not tried on a phone: one workspace above 100 MiB, sizes above 500 MiB, and phones with less memory.

# Part 3: PDFs and images (L15), PR 1 to 3

- Review: one independent review of b7dcc64a4, no defect; two wording points and one test row were taken.
- Deliverable: PR #3101 of branch `claude/limits7`, "Refs #3057". PDF text in real folders. The issue stays open for PR 2 and 3 of L15.
- Rulings: MC-17300 to MC-17302 in `Agents/mc/limits7.md`; that it is built: MC-17082. Sizing of all three PRs: `Agents/stages/3057/SIZING-L15.md`.

## How it works

- `folder_read` (`folderclient.ts`) knows a PDF by its bytes, not its name, and answers with its text: one line `--- Page N of M ---` before each page, then the same line numbers, `limit` and 64 KiB per call as for a text file. `pdfPages` is the number of pages; `pdfCut` says that not all were read.
- `dynamicutils/pdfText.ts` reads the PDF in a pdfjs worker made for that one read. The worker is terminated directly at the end, after 60 s, at Stop and on every error. Keep it that way: pdfjs `destroy()` waits for an answer that a hung worker never gives.
- `dynamicutils/pdfCMaps.ts` holds the character maps that many Korean, Japanese and Chinese PDFs need. They ship with the app (licence in `THIRD_PARTY_NOTICES.md`), so a read makes no network request.
- The text of the last whole PDF stays in memory, by its hash. The file itself is still read, and all its checks run, at every call.
- No saved format, setting, permission or native code changed.

## Windows check (2026-12-28, code of b7dcc64a4)

Debug app with its own identifier and an empty profile, a folder picked in the real dialog, made-up files, network blocked. The page came from the development server, so the built bundle was not part of this check.

| File | Result |
|---|---|
| 3 pages, English and Korean | text and page marks right; also when named `.txt` |
| Korean through a predefined character map | text right, no outside request |
| scan without text, cut-off file, other binary, file above 5 MiB | plain error for each |
| 4,000 pages (0.8 MB) | 4.5 s; the page never paused longer than 23 ms; the next read took 18 ms |
| Stop after 0.7 s | ended at 0.7 s |

Every worker that was started was also ended. Not tried: a phone, the Node server, a password-protected file (tests only).

## PR 2: images and scanned pages in folders

- Deliverable: PR #3102 of branch `claude/limits7b`, "Refs #3057". Rulings MC-17300, MC-17301, MC-17303.
- The folder client answers with text only, as before, and attaches the pictures to that result object in memory (`process/request/toolResultImages.ts`, a WeakMap). Each request builder takes them from there for the reply in progress. What is stored and replayed is the text, so the stored form of a tool call did not change. Never put a picture into the result content itself: it would be stored and sent with every later message.
- A builder passes `showsImages` in the call context only for a model with `hasImageInput`; without it the client attaches nothing and says why.
- Place in the request: Claude inside that `tool_result`; OpenAI-compatible and Responses one user message after all tool results of the round; Gemini after the function responses.
- `dynamicutils/pictureFile.ts` knows a picture by its first bytes, checks the size it claims before decoding, and keeps it within the setting for attached images. `pdfPictures.ts` draws up to three pages per call under the worker, time and Stop rules of `pdfText.ts`.
- Drawing a page needs font loading (`disableFontFace: false`), or text whose font is not in the file is missing from the picture. pdfjs then adds fonts to the app's page and removes them only after its worker answers; `pdfPageDocument.ts` removes them when the read ends. Reading text keeps font loading off.
- Encode a canvas with `media/canvasEncode.ts`, never `toBlob`: that takes about 4 s per JPEG in the Android WebView, and `canvasToBlobGuard.test.ts` fails on it.
- Review: one independent review of 0dfe7c508. It found two blockers, a type error and a `toBlob` call; both are fixed.
- `process/request/tests/toolRoundGoldens.json` holds request bodies recorded before this change; a request without a picture must stay equal to them.

Windows check (2026-12-28, same kit as below, made-up files, network blocked):

| File | Result |
|---|---|
| PNG, WebP | the file as it is, 5 to 16 ms |
| JPEG 4000 x 3000 | made smaller to 1182 x 886, 0.13 s |
| cut-off PNG; PNG claiming 60000 x 60000 | plain error for each |
| scan of 7 pages | pages 1 to 3, 4 to 6, 7; page 8 is refused; 0.9 s for three pages, longest pause of the page 32 ms |
| text pages, English and Korean, fonts not in the file | drawn and readable; no font or element left behind |
| model without image input | name, type and size, or "no text", and the reason |
| Stop while reading | ended at once |

Not tried: a real provider, a phone, the Node server.

## PR 3: PDFs and images in in-app workspaces

- Deliverable: the PR of branch `claude/limits7c`, "Closes #3057" (the last open part). Rulings MC-17302, MC-17304.
- Stored form, no format change: a picture is one file at its own path whose text is exactly `data:<type>;base64,<data>`; a PDF is a text file `<name>.pdf.txt` with the text `readPdfText` gives. The PDF itself is not kept.
- `utility/workspace/workspacePictures.ts` is the only place that knows the coded form. `pictureTypeOf` answers without decoding the picture, so a list or a search over many pictures stays cheap; `pictureOf` also gives the bytes. Every place that hands workspace text to a model has to ask it first: today the workspace tools, the instruction files and the approval judge do.
- `utility/workspace/workspaceImport.ts` holds the import rules for picked files and zips. The per-file limit counts the coded picture (a third more than the file) and the text of a PDF, not the PDF, which may be up to 16 MiB. The skill library and the copy of a skill into a workspace still take text only.
- Export writes the real picture, so a zip imported again gives the same stored text.
- Old versions: a workspace holding coded pictures (one of 4 MB as text) and PDF text in this form was encoded and loaded through the storage code of 0.1.3, 0.1.4 (5c72b686f), 0.1.5 and 0.1.6 unchanged. They show and send such a picture as text.

Windows check (2026-12-28, same kit, made-up files): the "Add files" button with two pictures, a PDF, a scan, a damaged PDF, another binary file and a picture that is only too large once coded: 3 added, 4 refused with the right reason. Read, list, search and edit through the workspace tools, with and without image input, never gave coded text. Export and import gave equal files; everything was the same after a restart. Not tried: a real provider, a phone, the Node server.

One independent review of 1a039cc7e: no blocking point. Its small points were taken in one round: a refused PDF leaves its `.pdf.txt` name to a text file, and the look at the first bytes of zip entries is cheap also for a crafted zip.

# Part 3b: skills and servers without a workspace (L16)

- Deliverable: the PR of branch `claude/limits8`, "Refs #3057". Row L16 only. The issue stays open until L15 (`claude/limits7`) is done too.
- Rulings: MC-17310, MC-17311 in `Agents/mc/limits8.md`; that it is built at all: MC-17082. Sizing: `SIZING-L16.md`.

## How it works

- "Skills and servers" beside the workspace choice opens one list for all Utility and Hybrid chats without a workspace (`LooseTools.svelte`). It is `consent/loose-tools.json` on the device (`library/looseTools.svelte.ts`), never in the database, `.bin` or `.rtb`. A file this build cannot read offers nothing and is never overwritten.
- A tick holds the content hash. A server or own skill changed since, by an edit, a restore or a sync, offers nothing until it is ticked again, so a restored or synced change needs a new tick (for an own skill the hash in its record is compared). Bundled skills follow app updates.
- `LOOSE_SCOPE` (`library/looseRun.ts`) stands where a workspace id stands: server clients, program start and its approval, saved "always" grants. It is never put on `toolLoop.workspace`, so these runs have no workspace file tool, script, deny rule or hook. Keep it that way.
- `markLooseRun` is the only way a run gets the scope, and only the attended conversation calls it. `loose` is its own input of `assembleRunScope` and `advertisedFor`, so `skills` and `servers` still offer nothing without a workspace.
- Every question of before is still asked. A chat with something ticked is hidden from request plugins the user did not allow, like a workspace chat; the hint of that plugin setting says so.

## Checked

- One independent review of 9db6ba27d (two blocking points, both about CI and one hint text; nothing on saved data, keys or outsiders), all fixed in one round.
- Real app on Windows, own identifier and empty profile, synthetic skill, program server and model, 2026-12-28: panel, program and tool questions, "always", skill file, untick, Hybrid, restart, workspace chat with its own list, server changed after its tick.

## For #3046 (scheduled runs)

- A scheduled run gets nothing from this list; `unattendedRun.test.ts` proves it for Utility and Hybrid. A schedule keeps its own ticks. Do not call `markLooseRun` there.
