[EDITORIAL]

# Gate 2 round 6, #2891 (claude/plugstop, base 66924a127, uncommitted)

## Summary
R5-F1 and R5-F2 are closed. No SUBSTANTIVE finding. All five new checks have a mutant that fails a named test (rerun by me). The change is ready to merge from this review's side. Not covered here: `pnpm check` / svelte-check (queued separately) and PR CI. The PR body should carry the limitation lines below (E1, E2) along with Amendment 6's list.

## Findings

### E1. EDITORIAL (known-limitation): the image screen still draws its picture when the reload lands while the prompt is being written
`src/ts/process/stableDiff.ts` `stableDiff`: after its `submodel` request returns, only `signal.aborted` is checked before `generateAIImage`.
Scenario: character with `viewScreen: 'imggen'`; the reply arrives; plugins reload while the image prompt is being written. The image request then still goes out. A reload before that step refuses the prompt request and no image is asked for.
Executed (real `stableDiff` and `sendChat`, provider `webui`, `globalFetch` mocked):

    reload during reply    sent ["model"], one reload error
    reload during prompt   sent ["model","submodel","legacy"]   ("legacy" is the image endpoint here)

Why not a blocker: it is an image of an arrived reply, which Amendment 6 lists (MC-16325). The image request passes no plugin step on any path, so nothing goes out that would otherwise have been edited. Neither round 5's list nor Amendment 6 names this step. Suggested PR line: "An image-screen picture whose prompt was already being written when plugins reloaded is still drawn."

### E2. EDITORIAL (known-limitation): an output trigger's image after an arrived reply is skipped without a message
Executed for `runImgGen`, `v2ImgGen` and Lua `onOutput`: the reply is kept, no image is requested, no error shows; the script's variable or return value holds the usual "Error: Image generation failed". This follows item 32 and MC-16324 (MC-16325 lets only the tag images and speech finish). A user with such a card would see the missing picture, so name it in the PR. No code change asked.

## Decisions asked

### 1. R5-F1 and R5-F2: CLOSED
- Emotion: decision, embedding and sub-model ask nothing after a reload; the reply stays and one error shows. Removing the check fails R27 decision and R27 embedding. The sub-model case also stays refused by `requestChatData` when the check is removed.
- Images: `runImgGen`, `v2ImgGen` and Lua `generateImage` are covered by R28 (start trigger) and each has its own killed mutant. I executed input and output phases for all three, and a nested `runtrigger`: 0 image requests in each. The input-trigger cases append nothing (the text goes back). Python reaches the same `generateImage` function (traced, not executed).
- The request trigger cannot make images or model calls: request mode runs only `requestAllowList`, so its fresh unstamped origin is not a route. The edit-listener Lua rebuild of the origin also drops the stamp, but listeners run with `lowLevelAccess: false`, so they cannot call a model or make an image.

### 2. Round 5's list against source
Every entry is now refused (groups A and B, C4), ruled (MC-16325) or named in Amendment 6. Items not in the list:
- The image-screen render (E1). A user can notice it: a picture appears after the reload error path, or a paid image is made.
- The approval judge (`process/mcp/approvalJudge.ts`, a direct model request for a pending workspace write). It runs only as part of executing a tool, so "the tools of a reply whose request was already running" covers it. Worth no more than a few words in that PR line.
- Google's remote token count (`tokenizer.ts`, under `process/`'s parent) can still send chat text for counting. It generates nothing, costs nothing and shows nothing, so a user would not notice it. No action.
Request-caller search: `requestChatData` / `requestChatDataLazy` / `generateAIImage` / `sendChat` callers across `src/ts` and `src/lib`. A trigger's `/multisend` or custom command from the input trigger starts a `sendChat` that inherits the composer's stamp (traced).

### 3. The new checks refuse nothing they should not: confirmed
- No reload, and a manual trigger run after a reload: guards pass. A send started after a reload gets a new stamp. A Stop never raises the counter, so `sendBlockedByReload` stays false.
- Tag images (`runInlayScreen`) and automatic speech with its translation pass none of the new checks.
- The second checkpoint in `requestChatData` is before `clearLease`, before the reply grant is offered and before the provider call. Nothing has been taken for that attempt. A retried attempt's earlier answer (key limit, server error, banned characters, blank) was already being discarded, and the first checkpoint returns the same result. The refused request is a send's own request after a reload (MC-16324).

### 4. At most one error, nothing lost: confirmed
The emotion refusal goes through `throwError`, so `claimReloadReport` dedups it. The reply stays in all three methods.
"Couldn't finish sending because plugins reloaded. Try again." after a complete reply is acceptable: MC-16324 fixes that wording, MC-16325 names emotion choice as refused, and the case is on the accepted list. Two small facts, neither needing a change:
- With `inlayErrorResponse` on, the text is appended to the complete reply as a `risuerror` block (executed). Every other emotion error already does that.
- With an emotion screen that has no images, the error shows although nothing would have been asked (executed). This needs an empty emotion list and a reload together.

### 5. Ready to merge
Nothing blocks. The Stop button path (MC-9892) and the earlier rounds' code are unchanged since round 5 (diff of `gate2-r5.diff` against `gate2-r6.diff`: only the five checks, their tests, the round 5 verdict file and Amendment 6). MC-16320 to MC-16325 hold on what I checked.

## Previous round
- R5-F1: fix ACCEPTED.
- R5-F2: fix ACCEPTED.
- R5-E1 (incomplete list): ACCEPTED; Amendment 6 covers group C items 1 to 3 and fixes item 4.

## Commands and results
All vitest through `laneA/lightrun.mjs`, `--maxWorkers=2 --hookTimeout=60000`; no exit 75.
- Worktree: pluginReloadMemory, bodyInterceptors.stop, pluginReloadReply, pluginReloadSend, emotionDecision: 114/114.
- Worktree: emotionClassifier, triggerOriginWrites, stableDiff, inlayScreen, v3.sessionStop: 113/113.
- Worktree: pluginHealthNotice, factory.stop, v3.lifecycle, pluginWatchdog, PluginRow.stopped: 70/70.
- Scratch mutants against pluginReloadMemory and bodyInterceptors.stop (64), all killed: emotion check (R27 decision, R27 embedding); `runImgGen` (R28 trigger); `v2ImgGen` (R28 v2); Lua `generateImage` (R28 Lua); request-trigger checkpoint (R29).
- Scratch probes: 11/11 ran; results quoted above.

## Limitations
- No `pnpm check`, svelte-check, build, full suite or device run. Type correctness unverified here.
- I did not rerun the orchestrator's other image and request test files as a set, or `PluginSettings.stopped` and localeParity; their sources did not change since round 5.
- Probes mock providers, `globalFetch`, image generation (except E1) and embeddings.
- `pr-body.draft.md` in the scratch folder predates Amendments 4 to 6 and was not reviewed.

## Artifacts (outside the repository)
`C:/Users/yoonc/AppData/Local/Temp/plugstop-g2r6-a30e/` (copy of src, util, patches, public/lua, configs; `mk.py`, `mut.mjs`, `mut.out`, `probe.log`, `probe.res`, two `zz_probe*` test files in the copy, `t1.log` to `t3.log`, `end.diff`). The `node_modules` junction was removed as a link; the shared `node_modules` is intact. The worktree diff at the end equals the diff at the start; no repository edit, index change or commit.
