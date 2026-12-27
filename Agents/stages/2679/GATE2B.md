[APPROVE]

Commit read: b75810256 (diff 2271a680c..b75810256, PR #3087, head confirmed with `gh`). Check of the fixes after Gate 2 round 1.

## Summary

S1, S2, E1, E2 and E3 are closed; E4 and E5 are in the PR body. The web search claim holds for the app's own search switch on every route I tried. The fixes caused no new defect. No blocking finding.

Before merging: the type check and build are green, but the six unit test shards were still pending when I last looked.

## 1. First-round findings

| Finding | State | Checked by |
|---|---|---|
| S1 card limits with auto-approve | closed | With the choice on, the desktop card shows `cardFilesAutoApproved` instead of the limits. Tests cover the choice on and off; removing the condition turns the card test red. |
| S2 type check, empty assertion | closed | CI job "Check, build and release check" passed. The line now compares `.text` with `'v0'`. |
| E1 "workspace folder" text | closed | `folder-missing` reads "the folder isn't available" in `en.ts` and the seven locales. It also still fits the server's folder. |
| E2 untested web search half | closed by removal | See section 2. |
| E3 German sentence | closed | "können sie dazu bringen, das zu tun oder Dateien zu ändern". |
| E4 "gone" said too early | named in the PR body | Known limitations, third point. |
| E5 large runs over several folders | first half named in the PR body | Fourth point. The second half (all entries gone, changes auto-approved: nothing is shown) is not named. That function is unchanged by this PR, so nothing is required. |

## 2. Web search claim: confirmed for the app's search switch

By reading:

- `buildResponsesBody` in `responses.ts` is the only code that reads `modelTools` for a request, and the only place that adds a provider search tool. I found no such tool in the Anthropic, Google or OpenAI-compatible builders.
- A schedule's preset goes through `resolvePresetCopy`, which calls `utilityRefusal`. `UTILITY_FORMATS` holds OpenAI-compatible, Anthropic, Google Cloud and Vertex only.
- The request goes straight to `requestChatDataMain`. The fallback model list is read only in `requestChatData`, so a fallback model on the Responses API cannot step in.
- Sub-tasks of a run use the same preset copy.

Executed (my probe on a copy of the commit, `prepareRun` with the search switch on):

| Route | Result |
|---|---|
| All 342 catalog models, 66 of them on a Responses format | only formats 0, 2, 5, 6 and 12 (plugin) accepted |
| Custom API, global format Responses, no pin | refused |
| Custom API, pinned, own format Responses | refused |
| Custom API, pinned, no own format, global Responses | refused |
| Custom API, pinned, own format OpenAI-compatible, global Responses | accepted; the request uses the pin's format |
| Custom API, no pin, leftover own format Responses, global OpenAI-compatible | accepted; the request uses the global format |
| Custom model on a Responses format, pinned or not | refused |
| Ollama Cloud set to the Responses format | refused |

Plugin models pass the format check, but a desktop run on one gets no tool loop, so it reads no folder. Plugin models always carry the `Plugin` format.

## 3. New defects: none found

- **Same key.** `prepareRun` asks for `<mode>:<conversationId>` with the bound assistant's id. The run's loop sets `conversation.key` to the same string and the same assistant (`buildLoop`), and the gate reads it through `runAutoApprove`. Both call `effectiveAutoApprove`. My probe also confirmed the hybrid key.
- **True sentence.** "Without asking and without a limit", program files and "never deleted" match the gate and the first round's executed probe. "Large files" is true for moves. "Not everything can be undone" covers those moves.
- **Locales.** The seven versions of `cardFilesAutoApproved` and `cardFilesOnlineWarning` match `en.ts` in meaning and use each locale's own words for auto-approve and Undo. The parity test passes.
- **Warning.** It still appears for a ticked server and stays hidden on a server page and with File operations off.

## Non-blocking improvements

- The PR body and `PLAN.md` say the provider's web search "can't occur". That is exact for the app's search switch. A user can still get search by hand: with an extra request parameter typed into the settings, or by choosing a model that searches by itself. Both are the user's own choice and need no code. Benefit: an exact statement; cost: a few words.
- Two of my mutants survived. Neither needs a test for this PR:
  - the hybrid key replaced by the utility key in `prepareRun`; my probe shows the code is right.
  - the auto-approve sentence shown on a server page too.

## Maintainer questions

None.

## Evidence

- Worktree at b75810256, clean before and after. Five test files (card, `runCommands`, `runFolderGrants`, `scheduleToolReport`, `localeParity`): 272 passed.
- Mutants on a copy outside the tree: 8 run, 6 killed, 2 survived (above).
- CI at my last look: type check and build, Node smoke test and both image builds passed; shards 1 to 6 pending.
- Not checked: the real Windows app (W1 to W3), as in the first round.

## Artifacts

`C:/Users/yoonc/AppData/Local/Temp/risu-b715/schedfolders/review2-scratch/`: `tests.log`, `probe-tail.ts`, `probe.log`, `probe-out.txt`, `mut.py`, `mut.log`. The source copy and its `node_modules` link were removed; the shared `node_modules` is intact.
