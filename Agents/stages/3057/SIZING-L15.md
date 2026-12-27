# Sizing: the assistant reads PDFs and images (#3057, row L15)

Read from the code at 2c0d30ecb on 2026-12-28. Nothing was run and no provider was called. Decision: MC-17082 (amends MC-3372 and MC-8007). Writing stays text only.

## What is there today

- **Folders.** `folder_read` (`folderclient.ts`) gets the raw bytes of one file, at most 5 MiB, on Windows, Android and the Node server alike, and then refuses what is not UTF-8 text. `folder_search` skips such files. Only the page has to change; no Rust, Kotlin or server change.
- **PDF reader.** `pdfjs-dist` 4.10.38 is already a dependency, with `extractPdfText` and `convertPdfToImages` in `dynamicutils/pdf.ts`. No new package. The helper has no time limit, runs every page, drops line and page breaks, and loads character maps from a CDN, which many Korean and Japanese PDFs need.
- **Images in tool results.** The result type has an image part. Only the Claude builders pass it on. The OpenAI-compatible, OpenAI Responses and Google/Vertex builders keep text parts only, both live and when a stored call is replayed, and two of them only the first one.
- **Images in Utility and Hybrid messages:** none in any format (SIZING-L2.md).
- **Stored tool calls.** The result of a call is kept on the device (`encodeToolCall`) and sent again with later messages. An image kept there would be sent, and paid for, on every later message.
- **Undo copies** belong to writes. Reading makes none.
- **In-app workspaces.** A file is one unit `{ v: 1, text }`. Zip import and picked files refuse everything that is not text (`workspaceZip.ts`, `workspaceFiles.ts`).

## Parts

| PR | What | Tier | Main files |
|---|---|---|---|
| 1 | PDF text in real folders | 1 | `folderclient.ts`, a new PDF reader module |
| 2 | Images in real folders (and pages of scanned PDFs, if wanted) | 1 | `folderclient.ts`, the four request builders |
| 3 | PDFs and images in in-app workspaces | 1 or 2, by the stored form | `workspaceFiles.ts`, `workspaceZip.ts`, `workspaceclient.ts` |

PR 2 edits `src/ts/process/request/**`, which #3056 also edits: tell lane A first.

## Plan of PR 1

- `folder_read` recognises a PDF by its first bytes, not its name, and returns its text with a mark at each page. `offset`, `limit` and the 64 KiB per call work as for text.
- The PDF is read in the pdfjs worker with script evaluation off, a time limit and a limit on extracted text. At the time limit or on Stop the worker is ended, so a broken or hostile file cannot hang the app. A broken, locked or empty PDF gives a plain error to the model.
- Character maps ship with the app (about 1.5 MB); reading a file makes no network request.
- The text is a tool result like any other file text: data, with no extra rights. All approvals, deny rules and folder checks run before the file is read, as today.
- `folder_search` keeps skipping PDFs, and its description says so.
- `folder_write` and `folder_edit` still refuse a file that is not text.
- Tests: made-up PDFs with text, Korean text, several pages, no text; cut off, locked, oversized, and one that never finishes. The existing binary refusal stays for everything else.

## Stored form in in-app workspaces (PR 3)

| Form | Saved format | Versions 0.1.3 to 0.1.6 | Cost |
|---|---|---|---|
| A. PDF: only its text, as a text file. Image: coded as text (data URL) in the file's `text` | unchanged | open it and keep it whole; show an image as long text and would send that text to the model if asked to read it | small; the original PDF is not kept; an image takes a third more space |
| B. A new unit that holds bytes | changed, Tier 2, migration | not traced yet; must be proven before any code | large: codec, load, sync merge, `.rtb`, cleanup |
| C. Folders only | unchanged | nothing to do | none, but leaves out half of MC-17082 |

Chosen: A (MC-17302).

## Answers of the maintainer (2026-12-28)

1. Scanned PDFs: pages as pictures for models that can see images, in PR 2 (MC-17300).
2. A model that cannot see images: say so plainly (MC-17301).
3. In-app workspaces: form A (MC-17302).
