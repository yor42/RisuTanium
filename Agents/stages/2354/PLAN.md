STATUS: PLAN READY

# Plan #2354, revision 2: assistant avatar UI (icon picker, status-image editor, chat and Quick Chat rendering, run-state seam) [avui-design2]

## Summary

- Base: worktree `C:\Projects\RisuAI\.claude\worktrees\avatarui` at eb5df4fe7 (origin/main; `git status --short` shows only `?? Agents/mc/avatarui.md`). Source reads plus two host tool probes (below); no tests run. Replaces `PLAN.md` after Gate 1 round 1 `[REJECT]` (`g1-r1-report.md`).
- Three stages, one application writer at a time: S1 run-state seam (owner-scoped wait/tool counters, pure status function), reason mapper, shared image component, every en.ts key, then the translator; S2 editor; S3 chat face, Utility icon, Quick Chat chibi. Stage split and design direction unchanged.
- Main change from revision 1 (F1): the tool-call hook wraps `callTool` (mcp.ts), not `callMCPTool`. The gated `callMCPTool` text stays byte-identical, the inventory's security slice is untouched, and the one source pin that names `callTool` gets a named, strengthened edit plus behavioural falsifiers for a wrapper that skips the gate.
- N4 (F2) now stores a 16-frame 1024x1024 animated WebP into `default` and is valid only after the stored bytes are shown equal to the source (a flattened still is re-encoded and can never match).
- Status table: compaction now maps to `thinking` (E4), and the approval/tool rows only count while a run or preparation is live (closes the post-run flicker window).
- Gate 2: one Gate 2 for the ticket (gates.md:5), split into an Opus half on the critical files and a Sonnet half on the UI (E9).

## Finding dispositions (Revision 2 dispositions)

| Finding | Disposition | Change made |
|---|---|---|
| F1 (a) guards not named | ADDRESSED | T14 now lists `gateBypassInventory.test.ts`, `callMCPToolHooks.test.ts`, `approvalSlotDispatch.test.ts`, `risuaccessGate.test.ts`, `budgetGate.test.ts`, `dispatchGate.test.ts`, `playgroundUserCall.test.ts`, plus the source-text tests that read the other seam files (`turnScopeSource`, `memoryBoundary`, `memoryImports`, `utilityCallerScan`). Each row says why it stays valid. |
| F1 (b) where the checked body goes | ADDRESSED by the review's simpler path | The hook wraps `callTool` (S1a, "Why `callTool`"). `callMCPTool` is not edited, so the slice at `gateBypassInventory.test.ts:44` and the `dispatchToClient(` count of 3 hold unedited. Only the pin at `:206-208` (a regex requiring `callTool`'s body to be `return await callMCPTool(`) changes, and the edit is specified (T14a) and stricter: the body calls only `toolCallStartOf`, `callMCPTool` and `endCall`, `callMCPTool(` occurs once, and the call is `return await callMCPTool(methodName, args, ctx)` inside a `finally`-closed try. |
| F1 (c) skip-authorization mutant | ADDRESSED | Mutants M33-M35: `callTool` returns `[]`, calls `dispatchToClient` directly, or calls `callMCPToolByUser`. Each names the inventory test and the T5 case (authorization refusal: stub client never called; normal run: client result returned) that must go red. |
| F2 N4 can measure a still | ADDRESSED | N4 uses an animated WebP (`animated-too-large` is loud for WebP), stored into `default`, and is valid only after (1) the bytes the face loads equal the source's SHA-256, (2) two screenshots of the face differ, and (3) a 17-frame control is refused with the MC-13761 text. Size, canvas, frame count and per-frame rectangle are recorded. |
| E1 every-wait claim | ADDRESSED | S1a wording narrowed to waits through `keepAlive.wait`; the uncounted prompts (stdio approval, OAuth consent and code, Google Search key, sub-task approval waits) are listed as R8 and as PR-body known limitations. |
| E2 M1 description | ADDRESSED | M1 is killed only by T3's `activity === null` assertion (kept in every T3 case); with the new row guard it has no status effect at all after a run. |
| E3 Compact now | ADDRESSED | T3 expects `thinking` during and `done` after, on a fixture whose last turn is an assistant turn in `done` and that has at least `COMPACT_NOW_MIN_TURNS` (4, `compaction.ts:14`) turns. |
| E4 compaction announced as tool use | ADDRESSED | Compaction maps to `thinking`: the old row 3 is removed and the run row covers both Compact now and the automatic compaction. Recorded in the decided list. "Using tools" now describes only tool calls. |
| E5 begin outside the try | ADDRESSED | `beginRunActivity` is the first statement inside `runSend`'s `try`; the `finally` ends it (`activity?.end()`) before `keepAlive.finish`. `countWaits().wait()` swallows a throw from the counting start or end and returns the keep-alive's end. Mutants M27, M31. |
| E6 proxy, binding, undefined loop | ADDRESSED | S1a states: every count change reads and writes through `holder.activity`, never a kept literal; `wait`, `toolCall` and `end` (and `countWaits`' `wait`) are closures with no `this`; `toolCallStartOf(undefined)` returns a no-op end. Mutants M26, M32; T2 and T5 cases. |
| E7 premise list and bound | ADDRESSED | Premise now cites all six model call sites (`anthropic.ts:1189`, `google.ts:857,1106`, `openAI/requests.ts:848,1144`, `openAI/responses.ts:384`), all through `callTool`. Still-canvas bound recomputed for 23 rows plus tiles (about 7 MiB). |
| E8 N1 still-frame check | ADDRESSED | N1 now checks that an animated GIF and an animated WebP preview show a non-blank still and animate only while focused. `AssistantImage` sets `available = false` when `drawStillFrame` returns false for any reason other than its own abort. T8 case and mutant M28. |
| E9 Gate 2 rounds | ADDRESSED | "Gate 2 routing" under Approach: one Gate 2, two reviewers, Opus scope listed file by file. |
| Advisory 1 flicker window | ADOPTED | Rows 1 and 2 require `runId !== null \|\| preparing` (pre-send questions run while `preparing` is true, `utilityConversation.svelte.ts:1517-1524`, `prepareSend` `:1271-1441`). Mutant M24. |
| Advisory 2 visible surface wins | ADOPTED, bounded | Claims carry a tier (active preview 3, Quick Chat chibi 2, screen face 1); highest tier wins, most recent within a tier. Mutant M30. "Not while covered" is not adopted (no cheap covered signal; the tier covers the reported cases). |
| Advisory 3 two alts during fade | ADOPTED as a simpler shape | The accessible name sits on the fixed outer box (`role="img"` plus `aria-label`); both fade layers are decorative (`alt=""`, canvas `aria-hidden`). Mutant M29. |
| Simpler path (MC-777) | ADOPTED for the hook site | No structural cause is claimed, so no MC-697 rewrite alternative is added. |

## Requirements and scope

In scope (issue #2354, MC-13760, MC-13761, brief items 1-8):
1. Icon picker in `manager-assistant-avatar-slot` for every assistant: pick, preview, replace, clear, inline notice on refusal.
2. A status-image editor for every assistant: 7 fixed rows (`default`, then `ASSISTANT_STATUS_NAMES`), stored names beyond those as more rows, each empty slot showing what it falls back to.
3. A reason-to-text mapper for all 16 `AssistantImagePick` refusals.
4. The run-state seam: a pure status function plus runtime-only, owner-scoped counters (MC-13760).
5. Hybrid full-chat status image, Utility-mode icon (still), Quick Chat upper-right chibi.
6. Animation policy: one live animated image at a time, editor previews animate only on hover or focus, reduced motion stills everything, still frames come from a canvas (MC-13761).
7. Theme parts for the manager and Quick Chat; updated census.
8. A frame-memory bound and one Note 9 measurement on a file proven to be stored animated.

Out of scope: engine and format changes, including a GIF-flattened signal (accepted in MC-13761). Avatars in assistant list rows (follow-up candidate). Status during another owner's scheduled run (R6). Waits that do not go through the run's keep-alive (R8). Theme-pack guards (MC-3638).

## Approach and stages

### S1: seam, mapper, shared image component, keys

Writer: coder (Opus for the seam files). Then the translator for the locales.

**S1a: run activity (MC-13760)**

New `src/ts/process/utility/runActivity.ts` (about 80 lines, pure, no Svelte):
- `interface RunActivity { readonly owner: string; waiting: number; tools: number }`; `interface ActivityHolder { activity: RunActivity | null }`.
- `beginRunActivity(holder, owner): ActivityHandle` assigns `holder.activity = { owner, waiting: 0, tools: 0 }`; a previous owner is replaced.
- `handle.wait()` and `handle.toolCall()` each return an end. The count rises only if `holder.activity?.owner === owner` at the start (the call "counted"). The end is idempotent and lowers the count only if the call counted, the owner still matches and the count is above 0. `handle.end()` sets `holder.activity = null` only if the owner matches.
- Proxy rule (E6): `utilityConversation` is a deep `$state` proxy, so after the first read the proxy's sources win and a mutation of the raw literal is invisible (Svelte 5.57.3 `proxy.js:170-203`, per the Gate 1 evidence). Every read and every increment or decrement goes through `holder.activity.waiting` / `holder.activity.tools` at the moment of the change; no reference to the assigned literal is kept.
- Binding rule (E6): `wait`, `toolCall` and `end` are closures over `holder` and `owner` with no `this`, because they are passed unbound (`toolLoop.onToolCall = activity.toolCall`).
- `countWaits(keepAlive, handle): RunKeepAlive` returns an object that delegates `start`, `settled` and `finish` explicitly (never by spread). Its `wait` (also a closure, since `toolLoop.onUserWait = keepAlive.wait` is passed unbound at `:1691`) calls `keepAlive.wait()` first, then the counting start inside a try/catch (a throw means "uncounted"). It returns one idempotent end that runs the counting end inside a try/catch and then the keep-alive end in a `finally`. The keep-alive's own `wait` and end behaviour, including any throw of its own, passes through unchanged; only the counting part is swallowed (E5, RA5).

`src/ts/process/utility/utilityConversation.svelte.ts` (CRLF; preserve):
- `UtilityConversationState` (`:154-219`): add `activity: RunActivity | null`, documented "Transient: runtime only, never persisted; written only through runActivity". Initializer (`:223-246`): `activity: null`.
- `runSend` (`:1494-1508`), E5 shape: after the busy refusal, create the owner id and `createPageRunKeepAlive()` as today; declare `let activity: ActivityHandle | null = null`. The first statement inside the existing `try` is `activity = beginRunActivity(utilityConversation, owner)`; `runSendWith` then receives `countWaits(keepAlive, activity)` as its keep-alive and `activity` as one more parameter. In the existing `finally`, call `activity?.end()` immediately before `keepAlive.finish(...)` with no await between (reset site R-1). The raw keep-alive's `finish` is the one called (same object the wrapper delegates to).
- What is counted (E1 wording): every wait that goes through the run's `keepAlive.wait`: the pre-send cap question (`:1371`) and delete-oldest question (`:1426`) via `whileAsking` (`:1481-1490`), the tool approval via `toolLoop.onUserWait = keepAlive.wait` (`:1691`, read by `toolAuthorize.ts:713`), and the in-run cap question (`:1791`). Other prompts are not counted (R8).
- Tool loop setup (`:1688-1691`): add `toolLoop.onToolCall = activity.toolCall`.
- `clearOpenConversation` (`:1060-`): `utilityConversation.activity = null` next to `runId = null` (R-2; covers New `:2352`, delete of the open conversation `:2503`, delete-all `:2520`).
- `openUtilityConversation`: `utilityConversation.activity = null` next to `runId = null` (`:2441`) (R-3).
- `compactUtilityNow` (`:2256-2327`) begins no activity; it sets `runId` (`:2288`), so it reads `thinking` (S1b).
- `reloadOpenConversation` (`:2402`) needs no reset: it acts only when `runId === null && !preparing`, and the owner check covers anything left.

`src/ts/process/request/toolLoop.ts` (CRLF; preserve):
- Optional `onToolCall?: () => () => void` on `ToolLoopState`, documented like `onUserWait` (`:83-87`): display only, never changes the call, any throw ignored.
- Exported `toolCallStartOf(loop: ToolLoopState | undefined): () => void` next to `dispatchGateOf` (`:426`): `undefined` loop gives a no-op end (E6); otherwise reads `rootOf(loop).onToolCall` (`:309-311`) so a sub-task's calls count on the root; the start is in try/catch; the returned end is idempotent and swallows throws.

`src/ts/process/mcp/mcp.ts` (CRLF; preserve): **only** the import line (`:17`, add `toolCallStartOf` to the existing `../request/toolLoop` import) and `callTool` (`:686-689`). `callTool` becomes: `const endCall = toolCallStartOf(ctx?.toolLoop)` synchronously first, then `try { return await callMCPTool(methodName, args, ctx) } finally { endCall() }`. Update the stale "Currently just a wrapper" comment to state the invariant (counts the call for display, then is `callMCPTool`). `callMCPTool` (`:413-456`) and `callMCPToolByUser` (`:532-535`) are not edited; the Gate 2 checks that `git diff` of mcp.ts has no hunk inside them.

Why `callTool`, not `callMCPTool` (F1, from source):
- `callTool` is the only non-test caller of `callMCPTool` (grep `callMCPTool\b` over `src`: non-test hits are the definition `mcp.ts:413`, `callTool` `:688`, and comments; the only other hit is a test mock key in `PlaygroundMCP.noSelectionModuleWait.svelte.test.ts:68`).
- Every model request path calls `callTool`: `anthropic.ts:1189`, `google.ts:857,1106`, `openAI/requests.ts:848,1144`, `openAI/responses.ts:384` (grep `[^.]\bcallTool\b`, non-test; the other hits are client methods `.callTool` or plugin typings).
- Wrapping `callTool` leaves the gated body byte-identical, so the inventory slice (`gateBypassInventory.test.ts:44-46`), the 3-call count (`:42`) and the five suites that drive `callMCPTool` directly (`budgetGate`, `dispatchGate`, `approvalSlotDispatch`, `callMCPToolHooks`, plus `risuaccessGate`'s gate-then-client path) remain exact guards of an untouched function. Wrapping `callMCPTool` would move the gated body and force an edit to the slice itself.
- Cost: the pin at `:206-208` must change (T14a), and a future direct caller of `callMCPTool` would not be counted. That is display-only, and the strengthened pin makes `callTool` the documented entry.
- Ordering: `toolCallStartOf` runs synchronously before `callMCPTool`, which runs synchronously into `budgetGate`; nothing new is awaited before the budget gate.
- No test mocks the `toolLoop` module (grep `vi.mock(...toolLoop...)`: 0 hits), so the new import cannot be undefined under existing mocks. The 20+ tests that mock `mcp/mcp` replace `callTool` itself and are unaffected.

**S1b: status function**

New `src/ts/process/utility/assistants/assistantStatus.ts` (about 45 lines, pure). `assistantRunStatus(s: Pick<UtilityConversationState, 'runId' | 'preparing' | 'turns' | 'activity'>)` (type-only import) returns an `AssistantStatusName`. Let `live = s.runId !== null || s.preparing`. First match wins:

| # | Condition | Status |
|---|---|---|
| 1 | `live && activity !== null && activity.waiting > 0` | `waiting-approval` |
| 2 | `live && activity !== null && activity.tools > 0` | `working` |
| 3 | `live` (includes Compact now and automatic compaction) | `thinking` |
| 4 | last turn is assistant, `state === 'failed'` (including `capped`) | `error` |
| 5 | last turn is assistant, `state === 'done'` | `done` |
| 6 | anything else (no turns, `stopped`, last turn a user turn, stale `streaming`) | `idle` |

`live` on rows 1-2 closes the window between `runId = null` (`:2093-2095`) and `activity.end()` after `runSend`'s await resumes (advisory 1); all counted waits occur while `preparing` (`:1517-1524`) or `runId` is set. `done` stays until the next send or New. Opening a saved conversation yields `done`, `error` or `idle`.

**S1c: reason mapper** (unchanged)

New `src/ts/manager/assistantImageText.ts` (about 60 lines): `assistantImagePickText(reason): string | null`, exhaustive `switch` with a `never` default.
- `container`, `absent`, `preset-gone`, `limit`, `deleting` → existing `assistantRefusalText` (`assistantRefusalText.ts:12-27`).
- `unreadable` → new `imageUnreadable`: from an image setter it means the icon or state value is unreadable while the record is readable (`assistantStore.ts:214-217, 245-252`); a record that is itself unreadable closes the editor (`ManagerAssistantDetail.svelte:40-45`).
- `bad-key`, `bad-name`, `save-failed` → `saveFailed`.
- `state-limit` → `stateLimit(MAX_ASSISTANT_STATE_IMAGES)`.
- `source-too-large` → `sourceTooLarge(formatByteLimit(SOURCE_MAX_BYTES))` (15 MiB, `chatCardReadGate.ts:17`).
- `unsupported`, `too-many-pixels`, `animated-too-large`, `undecodable` → own keys.
- `aborted` → `null`.

**S1d: playback policy and shared image component**

- New `src/lib/Utility/assistantImagePlayback.svelte.ts` (about 70 lines):
  - A `$state` list of claims `{ id, tier }`. `claimLive(tier: 1 | 2 | 3): { readonly live: boolean; release(): void }`; tiers: 3 active editor preview, 2 Quick Chat chibi, 1 screen face. The live claim is the highest tier, most recent within a tier; `release` is idempotent. A component's claim effect reads the list inside `untrack` (no effect loop).
  - `imagesStill()` = `motionPrefs.lowPower || resolveReducedMotion(motionPrefs.reducedMotion, motionPrefs.systemReduced)` from the reactive `motionPrefs` (`motionPrefs.svelte.ts:103-106`, installed at `src/main.ts:27`); `reducedMotionActive()` (`:92-101`) reads the DOM and is not used. Low power stills images as it turns off card motion (`:72-80`).
- New `src/lib/Utility/assistantImageStill.ts` (about 70 lines), the still-frame seam that tests mock: `drawStillFrame(src, canvas, boxCss, signal): Promise<boolean>`: `new Image()`, set `src`, await `decode()`, size the canvas to the contain-fit inside `boxCss × devicePixelRatio` never above natural size, `drawImage`, then `img.src = ''`. A module promise queue runs one decode at a time. Returns false on error, abort, or `getContext('2d') === null`. `getAvatarThumbSrc` is rejected (null for animated sources, `avatarThumb.ts:709, 908`, and it persists a localforage cache).
- New `src/lib/Utility/AssistantImage.svelte` (about 135 lines), no `data-part`:
  - Props: `imageKey: string | null`, `mode: 'live' | 'preview' | 'still'`, `active = false` (preview only), `tier` (live claims), `size` (CSS px), `alt`, `fade = false`, bindable `available`.
  - Resolves `getFileSrc(imageKey)`, keeping only the newest request (sequence counter). `''` or `onerror` → `available = false`, nothing rendered.
  - A `jpg` key is always a plain `<img>` (stills are re-encoded only to png or jpg; passthrough keeps gif, webp or png/APNG, `assistantImages.ts:129-131, 184-190`). Any other extension may be animated.
  - Animates (renders `<img>`) only when `!imagesStill()` and its claim is live; `live` claims on mount at its `tier`, `preview` claims at tier 3 while `active`. Otherwise a `<canvas>` drawn by `drawStillFrame`. If `drawStillFrame` returns false and the component's own abort signal has not fired, `available = false` (the header hides instead of showing an empty box) (E8).
  - Accessibility (advisory 3): the fixed-size outer box carries `role="img"` and `aria-label={alt}` when `alt !== ''`, else `aria-hidden="true"`. Inner layers are decorative: `<img alt="">`, `<canvas aria-hidden="true">`. One accessible name during a cross-fade.
  - Live → still redraws from the URL; still → live re-mounts the `<img>` (restarts at frame 0).
  - `fade`: `{#key resolvedKey}` with `in:fade`/`out:fade`, 150 ms, 0 when `imagesStill()`. Both layers `absolute inset-0` in the fixed box. Cross-fades only when the resolved key changes.
  - `<img decoding="async" draggable="false" class="h-full w-full object-contain">`.

**S1e: en.ts keys** (unchanged): under `language.utility.manager.images` (nested like `connection`, `en.ts:6633`); 28 keys, see Copy. The translator adds the 7 locales right after S1, so localeParity is green before S2 (MC-058).

### S2: editor (`src/lib/Manager`) (unchanged)

Writer: coder (Sonnet). Starts after S1 and the translator.
- New `src/ts/manager/assistantImagePick.ts` (about 50 lines). `runImagePick(slot: 'icon' | stateName, id, deps)`: `deps.choose()` = `selectSingleFileObject(['png','apng','jpg','jpeg','gif','webp'])` (`util.ts:103`); `null` → `{ kind: 'cancelled' }`, nothing busy. Only after a file arrives (`busyActions.ts:7-9`): `beginBusy('imageAdd')`, `pickAssistantIcon` / `pickAssistantStateImage` (`assistantImages.ts:289-296`, default deps, no abort signal), `busy.end()` in `finally`. Returns `{ kind: 'ok' } | { kind: 'refused', text: string | null }`. `clearImage(slot, id)` calls `setAssistantIcon(id, null)` / `setAssistantStateImage(id, name, null)` (`assistantStore.ts:293-305`), refusal mapped the same way. No abort on unmount.
- New `ManagerAssistantIcon.svelte` (about 110 lines) in the slot (`ManagerAssistantDetail.svelte:116`): 72 px square tile `button`, `rounded-lg bg-darkbg risu-focus-ring`, `aria-label` `chooseIcon`/`changeIcon`; `AssistantImage mode="preview"` active on hover or focus; `ImagePlus` when empty, `ImageOff` when set but unavailable; `Remove` text button (`min-h-11`, `text-sm text-textcolor2`, `aria-label=removeIcon`) when set; `view.icon === null` (unreadable, `assistantModel.ts:83, 97-102`) → disabled tile, `ImageOff`, `iconUnreadable` line under the subtitle row.
- New `ManagerAssistantStatusImages.svelte` (about 170 lines), a section after persona and before the default switch, `border-t border-darkborderc pt-4`: heading `statusHeading`, help `statusHelp`; rows `default`, `idle`, `thinking`, `working`, `waiting-approval`, `error`, `done`, then other stored names in stored order, labelled verbatim. Row: 64 px `AssistantImage mode="preview"` (active on hover or focus-within; one `activeRow`), label, one source line, actions. Source line from `resolveAssistantImage` (`assistantModel.ts:124-134`): own image → no line, solid `border-borderc`; falls back to `default` → `usesDefault`, dashed `border-darkborderc`, image `opacity-50`; falls back to icon → `usesIcon`, same; nothing → `noImage`, dashed empty tile with `ImagePlus`. The `default` row falls back to icon, then nothing. Actions `chooseImage`/`changeImage` (outlined markup as `UtilityScreen.svelte:579-584`); `Remove` only with an own image; `aria-labelledby="{buttonId} {labelId}"`. `view.states === null` → only `statesUnreadable`. One `imageNotice: { slot, text } | null` shared through the detail component, rendered as the manager-alert box (`rounded-md border border-draculared p-2 text-draculared`, `role="alert"`) under the refusing row or tile, cleared at the next pick or remove. `picking: slot | null` set only after a file arrives; while set every pick and remove is disabled and the active tile gets `aria-busy="true"` and `opacity-60`; the existing delete `busy` (`:36`) disables everything.
- `ManagerAssistantDetail.svelte`: mount both (about 15 lines); slot class `flex w-20 shrink-0 flex-col items-center gap-1`; update the seat comment at `:114`.
- Theme parts: `areaParts.ts` `MANAGER_PART_NAMES` (`:148-163`) gains `manager-assistant-icon-pick`, `-icon-remove`, `-icon-unreadable`, `manager-assistant-images`, `-images-heading`, `-images-help`, `-images-unreadable`, `manager-assistant-image-row`, `-image-preview`, `-image-label`, `-image-source`, `-image-actions`. `registries/manager.ts` `MANAGER_REACH` (`:14-21`): move `manager-assistant-avatar-slot` in, add `-icon-pick`, `-icon-remove`, `manager-assistant-images`, `-image-row`, `-image-actions`; replace the comment at `:12-13`. Final lists are whatever `managerParts.test.ts:75-85` recomputes from the markup.

### S3: chat and Quick Chat rendering

Writer: coder (Sonnet).
- `UtilityScreen.svelte` header (`:415-421`), about 25 lines: `status = $derived(assistantRunStatus(utilityConversation))`. Hybrid with a bound readable view (`boundView` `:149`): `faceKey = resolveAssistantImage(boundView, status)`; when not null, an `h-16 w-16 sm:h-24 sm:w-24` box between Back and the `h1` holding `AssistantImage mode="live" tier={1} fade alt={status label}`, `class:hidden` while `!available`. Utility mode with a bound view whose `icon` is a key: `h-8 w-8` `AssistantImage mode="still"`, `alt={assistantLabel(boundView)}`. Unbound: nothing. Header keeps `flex-wrap` and `pl-14`. No theme parts on UtilityScreen (none today, not in a themed area, `areaParts.ts:13-72`).
- `QuickChatCompact.svelte` header (`:124-131`), about 20 lines: chibi and close in one `flex shrink-0 items-center gap-2` group, the header's last child, chibi first. Close keeps `min-h-11 min-w-11`, test id, `aria-label`. Chibi `h-16 w-16`, `pointer-events-none`, `data-part="quick-chat-compact-chibi"`, only when `faceKey !== null`, hidden while unavailable, `AssistantImage mode="live" tier={2} fade alt={status label}`. Quick Chat always enters Hybrid (`compactController.svelte.ts` `enterHybrid`). `QUICK_CHAT_COMPACT_PARTS` (`areaParts.ts:177`) gains `quick-chat-compact-chibi`.
- Live claims: the chibi (tier 2) is live over the screen face (tier 1) whatever the mount order, including a face re-mounted under `{#key chatSurface.remountEpoch}` (`App.svelte:357-359`). Closing Quick Chat releases tier 2 and the face resumes. Quick Chat runs in the main window's webview (`quick_chat_window.rs:1-66`), so one claim list serves both.

### Gate 2 routing (E9)

- One Gate 2 for the ticket (gates.md:5: stage contexts do not create additional gates), with two fresh reviewers.
- Opus half (critical contract: run lifecycle, MC-13760, and the tool-dispatch path's security guard): `runActivity.ts`, `assistantStatus.ts`, the `utilityConversation.svelte.ts` hunks, `toolLoop.ts`, `mcp.ts` (import plus `callTool` only), the `gateBypassInventory.test.ts` edit (T14a), and T1, T2, T3, T5 with mutants M1-M12, M24-M27, M31-M35. Failure scenarios: a leaked counter leaving a stuck status, a double decrement, an abort mid-approval, a conversation switch mid-run, a `callTool` that reaches a client without `callMCPTool`. May run when S1 is complete; S2 and S3 must not touch those files (checked by `git diff --stat <S1 commit>..HEAD -- <files>` being empty at PR time).
- Sonnet half: everything else (mapper, playback, `AssistantImage`, keys and locales, S2, S3, census) on the final diff.
- Rounds continue the count across both halves; a plan-level finding returns to the designer.

### Copy (en.ts, `utility.manager.images`; ui-copy: sentence case, American English, outcome plus remedy) (unchanged)

| Key | English |
|---|---|
| chooseIcon | Choose icon |
| changeIcon | Change icon |
| removeIcon | Remove icon |
| iconUnreadable | This icon has a format this version can't read, so it can't be changed. |
| statusHeading | Status images |
| statusHelp | Shown in Hybrid chats and Quick Chat. |
| statesUnreadable | These status images have a format this version can't read, so they can't be changed. |
| status.default | Default image |
| status.idle | Idle |
| status.thinking | Thinking |
| status.working | Using tools |
| status.waitingApproval | Waiting for approval |
| status.error | Error |
| status.done | Done |
| chooseImage | Choose image |
| changeImage | Change image |
| remove | Remove |
| usesDefault | Uses the default image |
| usesIcon | Uses the icon |
| noImage | No image |
| imageUnreadable | This image has a format this version can't read, so it can't be changed. |
| saveFailed | Couldn't save the image. Try again. |
| stateLimit(max) | `An assistant can have up to ${max} status images. Remove one to add another.` |
| sourceTooLarge(limit) | `This file is too large. Use an image under ${limit}.` |
| unsupported | This file type isn't supported. Use a PNG, JPEG, GIF or WebP image. |
| tooManyPixels | This image has too many pixels. Use a smaller one. |
| animatedTooLarge | This animated image is too large. Use a smaller or shorter one, or a still image. (MC-13761, fixed) |
| undecodable | Couldn't read this image. Try another file. |

Status labels double as the face's accessible name. With compaction mapped to `thinking`, "Using tools" is shown only for tool calls. `statusHelp` is the only help line: the section shows for every assistant but only Hybrid and Quick Chat display the images. "Waiting for approval" also covers the cap and delete-oldest questions.

### Design: tokens, wireframes, alignment (unchanged)

| Role | Classes |
|---|---|
| tile or preview surface | `bg-darkbg` |
| own image frame | `border border-borderc` |
| fallback or empty frame | `border border-dashed border-darkborderc`, fallback image `opacity-50` |
| glyphs and secondary text | `text-textcolor2` |
| labels | `text-textcolor` |
| refusal | `rounded-md border border-draculared p-2 text-draculared` (manager-alert) |
| buttons | `border-darkborderc text-textcolor2 hover:bg-darkbg risu-focus-ring min-h-11` |
| focus | `risu-focus-ring` on every control, tile included |
| chat face and chibi | no border, shadow or background; `object-contain`; `rounded-lg` for the face only |

Editor identity header (360 px):
```
+--------+  Ari  (2xl bold)
| icon   |  Preset name   (Default)
| 72 px  |  [iconUnreadable line, only if unreadable]
+--------+
 [Remove]
```

Status section, one column of rows, no cards:
```
-------------------------------------------- (hairline)
Status images
Shown in Hybrid chats and Quick Chat.  (sm, textcolor2)
+------+ Default image
| img  | [Choose image] [Remove]          <- solid frame: own image
+------+
+- - - + Idle
: img  : Uses the default image (sm)       <- dashed frame, image at half opacity
+- - - + [Choose image]
   [alert: refusal text, under the row that refused]
+- - - + Waiting for approval
:  +   : No image                          <- dashed empty tile with glyph
+- - - + [Choose image]
```

Hybrid full chat header (360 px):
```
[<-] +------+ Hybrid             [chip]
     | face |
     | 64px |
     +------+
```

Quick Chat (420x640, `quick_chat_window.rs:63-64`):
```
+------------------------------------------------------+
| Ari (lg bold, truncate)  [chip] [Open full] [chibi][X]|
+------------------------------------------------------+
| turns ...                                            |
```

Alignment: editor tile and previews share a left edge; row text aligns to the preview top (`items-start`); a row's buttons share a baseline (`flex flex-wrap gap-2`); the chat face is vertically centred; chibi and close form one right-aligned group; editor spacing gap-2/3/4. Motion only on an image-changing status change (150 ms cross-fade) and on hover or focus of an editor preview; under `imagesStill()` nothing moves and fades take 0 ms.

Design choices kept from revision 1: list rows whose frame shows own/fallback/none instead of a card grid; a square `object-contain` tile so chibis are not cropped; no visible status caption under the face; `aria-labelledby` instead of per-status aria keys; the chibi beside close instead of floating over turns.

## Expected files

| Stage | File | Change | Lines |
|---|---|---|---|
| S1 | `src/ts/process/utility/runActivity.ts` | new | ~80 |
| S1 | `src/ts/process/utility/assistants/assistantStatus.ts` | new | ~45 |
| S1 | `src/ts/process/utility/utilityConversation.svelte.ts` | field, R-1..R-3, begin in try, wait wrapper, onToolCall | +25 |
| S1 | `src/ts/process/request/toolLoop.ts` | `onToolCall`, `toolCallStartOf` | +30 |
| S1 | `src/ts/process/mcp/mcp.ts` | import name; `callTool` wrapper and comment | +6 |
| S1 | `src/ts/process/mcp/tests/gateBypassInventory.test.ts` | T14a: pin at `:206-208` replaced by the stricter `callTool` body check | ~+12 |
| S1 | `src/ts/manager/assistantImageText.ts` | new | ~60 |
| S1 | `src/lib/Utility/assistantImagePlayback.svelte.ts` | new | ~70 |
| S1 | `src/lib/Utility/assistantImageStill.ts` | new | ~70 |
| S1 | `src/lib/Utility/AssistantImage.svelte` | new | ~135 |
| S1 | `src/lang/en.ts` | 28 keys | +40 |
| S1-T | `src/lang/{ko,cn,de,es,ja,vi,zh-Hant}.ts` | translator | +40 each |
| S2 | `src/ts/manager/assistantImagePick.ts` | new | ~50 |
| S2 | `src/lib/Manager/ManagerAssistantIcon.svelte` | new | ~110 |
| S2 | `src/lib/Manager/ManagerAssistantStatusImages.svelte` | new | ~170 |
| S2 | `src/lib/Manager/ManagerAssistantDetail.svelte` | mount, notice routing | +20 |
| S2 | `src/ts/themePack/areaParts.ts`, `registries/manager.ts` | parts, reach | +10 |
| S3 | `src/lib/Utility/UtilityScreen.svelte` | header face or icon | +25 |
| S3 | `src/lib/QuickChat/QuickChatCompact.svelte` | chibi group | +20 |
| S3 | `src/ts/themePack/areaParts.ts` | Quick Chat part | +1 |

Tests: about 650-850 lines across 9 new files and 5 edited ones (T9, T13, T14a, T11 constants via S2). The four touched engine files and the inventory test are CRLF: preserve.

## Invariants and compatibility

Run-activity contract (Opus half of Gate 2):
- **RA1 Runtime only.** `activity` lives only in `utilityConversation`; never written to a conversation record, DB, store2, `.bin` or `.rtb`. Turns are persisted field by field (`persistSettled` `:1625-1645`); `utilityConversation` is never serialized whole (Gate 1 grep: 0 hits for spread, snapshot, stringify, structuredClone, Object.keys/entries/assign or for-in of it in `src` non-test).
- **RA2 One owner.** Only the current owner's ends change counts; ends are idempotent; counts never go below 0. Counts change only through `holder.activity` (proxy rule).
- **RA3 Every created owner ends** in `runSend`'s `finally`; begin is inside the `try`, so no statement that can throw sits between begin and the `try`. Covers refused-after-begin (stale, cannot-save, prepared refusal), unavailable, connection refusal, `startUtilityRun` null, normal end, stop, abort, throws and a failed turn.
- **RA4 Leaving the open conversation** clears activity synchronously with `runId` (R-2, R-3).
- **RA5 Hooks never change behaviour.** A throwing `onToolCall` (start or end) is ignored and the call proceeds unchanged. The wait wrapper preserves `RunKeepAlive` semantics exactly (wait order, end idempotence, `start`/`settled`/`finish` delegation, the keep-alive's own throws) and swallows only counting throws. `callMCPTool` and `callMCPToolByUser` are byte-identical; `callTool` calls exactly `toolCallStartOf`, `callMCPTool` and `endCall`, and awaits nothing before `callMCPTool`.
- **RA6 Precedence and liveness:** waiting-approval, then working, then thinking, then error, done or idle (S1b); rows 1-2 only while `runId !== null || preparing`.

Other invariants:
- **Storage and format:** none. Pick, set and clear go only through the reviewed engine APIs (MC-13641). `.bin`/`.rtb` behaviour untouched (MC-175, MC-223, MC-350).
- **Security inventory:** `dispatchToClient(` stays confined to `mcp.ts` with exactly 3 occurrences; the `callMCPTool` slice still shows `authorizeToolCall(` before `dispatchToClient(`; the slice and count assertions are not edited.
- **Animation:** at most one `<img>` of a non-jpg assistant key app-wide (the single live claim); none when `imagesStill()`. Editor previews and icons animate only while active, one at a time (MC-13761).
- **Accessibility:** every control labelled and at least 44 px; focus visible; one accessible name per face (outer box), status label for chat and chibi, `alt=""` box for editor previews (the row label sits beside them), assistant label for the Utility icon; focus activates previews as hover does.
- **Census:** `AssistantImage.svelte` renders no `data-part`; manager parts only under `src/lib/Manager` (`managerParts.test.ts:93-104`).
- **Import graphs:** no static import of `UtilityScreen.svelte` (`utilityEagerGraph.test.ts`); `runActivity.ts` imports nothing from the utility conversation module and `assistantStatus.ts` only its type, so the closures in `memoryBoundary.test.ts` and `memoryImports.test.ts` are unchanged; `toolLoop.onToolCall` does not match `turnScopeSource.test.ts`'s writer pattern (`advertised|folder|grants`).

## Acceptance scenarios

- **A1** During a live Hybrid run, status moves thinking → working (tool call) → waiting-approval (approval card) → working → thinking → done. After the run nothing stays at waiting-approval or working, including the frame between `runId = null` and `activity.end()`.
- **A2** Every exit path (stop, abort mid-approval, throw, refusal, New, open other, delete open) leaves `activity === null`; a late end from the old run changes nothing.
- **A3** Status derivation follows S1b for every row; compaction reads `thinking`.
- **A4** All 16 refusal reasons map to defined text (`aborted` to no notice); `animated-too-large` is the MC-13761 sentence exactly.
- **A5** Editor: picking an icon shows it; replace and Remove work; a refusal shows under the tile; a cancelled chooser changes nothing and leaves nothing busy; an unreadable icon or states value shows its line and offers no action.
- **A6** Status rows show own, uses-default, uses-icon and no-image correctly; extra stored names show as rows; `state-limit` shows under that row.
- **A7** At most one animated image renders, the highest tier wins; editor previews are still until hovered or focused; reduced motion or low power stills everything.
- **A8** Hybrid header shows the resolved status image, Utility header the still icon; unbound shows nothing; `''`, a load error or a failed still draw renders nothing; one accessible name per face.
- **A9** The Quick Chat chibi sits left of close; close stays the header's last control; the chibi takes no pointer events; 44 px targets hold.
- **A10** Census lists equal the markup; locale parity passes.
- **A11** The frame-memory delta of a status image proven stored animated (bytes equal the source) is reported on the Note 9 against the computed bound.
- **A12** The model tool path still cannot reach a client without `authorizeToolCall`: the inventory holds unedited for `callMCPTool`, and `callTool` reaches clients only through `callMCPTool`.

## Required tests

No test qualifies as a regression reproducer: every scenario is new behaviour, and on eb5df4fe7 the new modules do not exist (a missing-export failure does not count). New-behaviour tests are **diagnostic (new behaviour)**, each falsified by listed mutants that must turn it red before the real code turns it green (MC-239 discipline). Existing suites that must stay green are **compatibility guards (CG)**, passing before and after. All of this is DESIGNED, NOT DEMONSTRATED.

| id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| T1 `assistantStatus.test.ts` | A3: one case per row; precedence pairs (waiting with tools → waiting-approval); `compacting` with `runId` → thinking; `preparing` with waiting → waiting-approval; counts > 0 with `runId === null && !preparing` and a done last turn → done; capped failed turn → error | diagnostic; M9 M10 M24 M25 | n/a (new); on a mutant the named case fails | plain objects shaped like `utilityConversation` |
| T2 `runActivity.test.ts` | A2 core: idempotent end; owner scoping; `end()` only for its owner; no negative; detached `const { toolCall, wait, end } = handle` work; `countWaits` calls keep-alive wait first, both ends once, delegates `start`/`settled`/`finish`, its detached `wait` works; a holder whose `activity` read throws during counting start or end still yields a working keep-alive end called exactly once and no throw | diagnostic; M4 M5 M11 M27 M31 M32 | n/a | plain holder (and a throwing-getter holder); fake `RunKeepAlive` spies |
| T3 `tests/utilityRunActivity.svelte.test.ts` (modeled on `utilityRunKeepAlive.svelte.test.ts`, same mocks) | A1/A2 through the real engine and the real `$state` `utilityConversation`. The request script calls `toolCallStartOf(arg.toolLoop)` and `arg.toolLoop.onUserWait` as `callTool` and `toolAuthorize` do. It reads status once while thinking before each tool call, so the proxy has a source. Cases: done; failed request; stop mid-stream; abort mid-approval (wait left open, request settles on abort); pre-send cap question; delete-oldest question; in-run cap question; busy/empty/missing-preset/throwing preparation (no activity); stale; New mid-approval; open other mid-run; delete open mid-run; late end after New; Compact now (thinking during, done after, activity null throughout). Every case asserts status during the run and `activity === null` after it | diagnostic; M1 M2 M3 M6 M26 | n/a (counter absent). M1 fails only the `activity === null` assertions (status falls through to the turns once the run is not live) | existing harness: `requestChatDataMain` mock, real engine and writer, synthetic preset; Compact now fixture has ≥ 4 turns, last an assistant turn in `done` |
| T4 (in T3) | RA1: after a run with a tool call and an approval, the saved conversation record's JSON has no `activity`, `waiting` or `tools` key | CG (passes before and after) | passes on base | record written by the real writer (MC-329) |
| T5 `mcp/tests/toolCallHook.test.ts` (modeled on `dispatchGate.test.ts`, real `mcp.ts`) | A1 tool side and A12, all through `mcp.callTool`: the hook starts before `budgetGate` (order list); ends exactly once on budget stop, authorization refusal, slot refusal, dispatch-gate stop, client throw and normal run; authorization refusal returns the refusal and the stub client is never called; normal run returns the client's `fs-ran` result with order budget → authorize → client; a child loop counts on the root; a throwing hook start or end changes neither result nor steps; `ctx` undefined or without `toolLoop` runs with a no-op | diagnostic; M7 M8 M12 M33 M34 M35 | n/a | stub client and stub authorization as in `dispatchGate.test.ts` |
| T6 `assistantImageText.test.ts` | A4: the hand-written list of 16 reasons equals the union (type `satisfies` plus runtime); exact text per reason; MC-13761 sentence; `aborted` → null | diagnostic; M13 | n/a | none |
| T7 `assistantImagePlayback.svelte.test.ts` | A7: two claims of one tier → only the most recent live; release hands back; release idempotent; a tier-1 claim made after a tier-2 claim stays not live; a tier-3 claim beats both; `imagesStill` true for reducedMotion on, system reduced and lowPower | diagnostic; M14 M15 M30 | n/a | `setReducedMotion`, `setLowPower` |
| T8 `AssistantImage.svelte.test.ts` (jsdom) | A7/A8: `''` → nothing, `available` false; `onerror` the same; jpg key in still mode → `<img>`; gif key in still mode → canvas, still seam called, no `<img>`; still seam resolves false → nothing, `available` false; live plus live claim → `<img>`; live under reduced motion → no `<img>`; two live instances → one `<img>`; the box has `role="img"` and the label, and no inner element carries a non-empty `alt` or `aria-label` | diagnostic; M14 M16 M17 M28 M29 | n/a | `getFileSrc` mocked to a data URL; still seam mocked; keys `assets/<64 hex>.gif` and `.jpg` as `saveAsset` makes them (MC-329) |
| T9 `ManagerAssistants.svelte.test.ts`: edit the slot guard (`:217-232`) | the slot is still the identity header's first child and now holds the icon pick button before the title block | CG (edited; named in the PR) | the old "slot empty" assertion is replaced | existing harness |
| T10 new `ManagerAssistantImages.svelte.test.ts` | A5/A6: pick succeeds (the mocked `pickAssistantIcon` calls the real `setAssistantIcon` with a real-form key) and the tile shows it; each refusal's text under the right row; cancel → no busy, nothing written; other buttons disabled while picking; Remove writes null; unreadable `icon: 42` and `states: []` show lines with no actions; source lines for default-set, icon-only, none; an extra stored name shows as a row; focusing a row's button makes its preview the live claim | diagnostic; M18-M21 | n/a | records written by the real store; `selectSingleFileObject` and the pick module mocked |
| T11 `managerParts.test.ts`, `areaParts.test.ts`, `packEffects.test.ts` | A10 census | CG (constants updated by S2) | red until the lists are updated (intended check) | markup |
| T12 new `UtilityScreen.assistantImage.svelte.test.ts` | A8: Hybrid bound with states shows the image for the status driven through the seam (`runId`, `turns`, `activity`) and changes with it; Utility bound → still icon; unbound → nothing; `''` → nothing | diagnostic; M22 | n/a | `utilityConversation` seam as in `QuickChatCompact.svelte.test.ts` |
| T13 `QuickChatCompact.svelte.test.ts` (edited) | A9: chibi present and not a button; close last and outside the chibi; chibi `pointer-events-none`; close keeps `min-h-11 min-w-11`; the parts guard (`:236-244`) renders with an image and equals the set | diagnostic (new rows), CG (existing rows) | existing rows pass on base | bound assistant with a state key |
| T14a `gateBypassInventory.test.ts` (edited, named in the PR) | A12. Unedited: `dispatchToClient(` callers = `mcp.ts`, count 3, `callMCPTool` slice has `authorizeToolCall(` before `dispatchToClient(`. Edited: the test "the model-driven request paths reach tools through callTool" slices `callTool` from `export async function callTool(` to the first `\n}` after it and asserts: exactly one `\bcallMCPTool\(`; contains `return await callMCPTool(methodName, args, ctx)`; contains `finally`; the set of identifiers followed by `(` in the body, excluding the declared name in the signature, equals `{toolCallStartOf, callMCPTool, endCall}` (so `if`, `dispatchToClient`, `callMCPToolByUser`, `callOnClient` or any other call fails it) | CG for the unedited assertions (pass before and after); the edited assertion is a strengthened guard (red on base, where `callTool` has no `toolCallStartOf`; this is the intended edit, not a reproducer) | unedited parts pass on base | `mcp.ts` source text |
| T14b existing `callMCPToolHooks.test.ts`, `approvalSlotDispatch.test.ts`, `budgetGate.test.ts`, `dispatchGate.test.ts`, `risuaccessGate.test.ts`, `playgroundUserCall.test.ts`, `toolAuthorize` suites | RA5 on the gated path. They drive the untouched `callMCPTool` (or the gate and client directly), so they stay exact guards; they do not exercise `callTool`, which T5 covers | CG | pass before and after | existing |
| T14c existing `utilityRunKeepAlive.svelte.test.ts`, `runKeepAlive.test.ts`, `UtilityScreen.header.svelte.test.ts`, `utilityEagerGraph.test.ts`, `turnScopeSource.test.ts`, `memoryBoundary.test.ts`, `memoryImports.test.ts`, `utilityCallerScan.test.ts` | RA5 keep-alive and header behaviour; source-text and import-graph rules over the edited engine files | CG | pass before and after | existing |
| T15 `src/lang` localeParity | A10 | CG | red until the translator adds the locales | locales |
| T16 `pnpm check` | types | CG | n/a | n/a |

Commands for the coder: `node node_modules/vitest/vitest.mjs run <files>` (no pnpm through a junction scratch).

### PC rows

Node-server build on the scratch port (live-checks recipe; plain `pnpm dev` has no storage) for the editor and full chat; the synthetic Tauri desktop profile for Quick Chat; viewports 360x740 and 1280x800.
- **P1** Editor, empty assistant: tile glyph, 7 dashed rows with source lines, focus ring on Tab.
- **P2** Pick a still PNG icon, an animated GIF for `default`, an animated WebP for `thinking`: frames solid or dashed; previews show a non-blank still; hover or Tab-focus animates exactly one.
- **P3** Refusals: a 5 MiB animated WebP gives the MC-13761 text under its row; a 20 MB PNG gives sourceTooLarge; a `.txt` renamed `.png` gives unsupported or undecodable.
- **P4** Hybrid chat with the mock model (plain-fetch mock): thinking while streaming, working during a tool call, waiting-approval during the approval card, done after; cross-fade only when the image changes; a screen reader query of the face during a fade finds one name.
- **P5** Reduced motion On: every image still, swaps without fade.
- **P6** Utility mode bound: 32 px still icon.
- **P7** Quick Chat at 420x640 and the narrowest window: chibi left of close, close clickable, chibi animates while the screen face is still; close Quick Chat and the face resumes.

### Note 9 rows

Synthetic data only, phone 1 per lane rules.
- **N1** Editor at 360 CSS px: no clipping, all targets at least 44 px, tap-to-pick through the Android chooser, Remove. Still-frame check (E8, R3): an animated GIF and an animated WebP preview each show a non-blank still frame (screenshot of the row: not empty, not the dashed placeholder) and animate only while focused (two screenshots 1 s apart differ only while the row's button has focus).
- **N2** Hybrid chat header face with the status sequence (as P4, mock model).
- **N3** System reduced motion on: still.
- **N4** Memory (MC-13761), F2 shape:
  1. Make the file on the host under `%TEMP%` with the installed ffmpeg 8.1.1 (probe: `ffmpeg -encoders` lists `libwebp_anim`): 1024x1024, exactly 16 frames, a full-frame gradient that changes every pixel each frame (for example the `gradients` lavfi source), `-c:v libwebp_anim`, lossy, `-loop 0`. Require file size ≤ 4,194,304 B (`ANIMATED_STATE_MAX_BYTES`). Record with a scratch RIFF parser (no repository code): byte size, VP8X canvas 1024x1024, `ANMF` chunk count 16 (16 × 1 Mi = 16 Mi frame-pixels, exactly `ANIMATED_STATE_MAX_FRAME_PIXELS`), each `ANMF` rectangle, and the SHA-256. Make a 17-frame control the same way.
  2. Through the app's own pick (MC-329), store the 16-frame file into `default` of a synthetic assistant with no icon and no other state images (every status resolves to it). Pick the 17-frame control into `thinking`: it must show the MC-13761 sentence and store nothing (the frame cap is live and the measured file sits at it).
  3. Validity checks before measuring, all required: (a) on the Hybrid screen the face renders an `<img>`; in the page (CDP), fetch that `<img>`'s `currentSrc`, hash it with `crypto.subtle.digest('SHA-256')` and compare with the source hash; equal bytes prove passthrough (a flattened still is re-encoded to png or jpg and cannot match); record the asset path's extension (`webp`) when the URL shows it. If the in-page fetch is refused, read the stored file with `adb exec-out run-as` on a debuggable build; if neither is possible the row is BLOCKED, never PASS. (b) Two screenshots of the face 1 s apart differ (animation live on screen).
  4. Snapshots with `Agents/Tools/device/meminfo-snapshot.ps1` (app plus WebView sandbox PSS, Graphics row): on the Hybrid screen bound to an assistant with no image; after 30 s of live animation; after Reduced motion On; after leaving the screen. `heap-read.mjs` as the JS-heap control. Report deltas against the bound below, with the recorded size, frame count and hash. Soft bar ("perf bars are soft"): exceeding it is reported to the maintainer and does not stop work.

Computed bound (MC-13761 caps; E7):
- Live status image, every decoded frame kept: 16 Mi px × 4 B = 64 MiB. Icon 4 Mi × 4 B = 16 MiB, never live together (one live claim).
- One transient still decode: at most 1024² × 4 B = 4 MiB, one at a time (queue).
- Still canvases at DPR 4, never above natural size: editor rows up to 7 fixed + 16 stored names = 23 × (64·4)² × 4 B = 23 × 256 KiB ≈ 5.75 MiB; icon tile (72·4)² × 4 B ≈ 324 KiB; chat face at `sm` (96·4)² × 4 B = 576 KiB (256 KiB at 64 px); Quick Chat chibi still 256 KiB; Utility icon 64 KiB. Sum ≈ 6.9 MiB (the chat stays mounted under the manager, `App.svelte:356`, so editor and face can coexist).
- Worst total ≈ 64 + 4 + 7 ≈ 75 MiB. A typical still screen stays under 8 MiB.

## Mutants to kill

| id | Mutation (breaks one rule) | Test that must fail |
|---|---|---|
| M1 | drop `activity?.end()` from `runSend` `finally` | T3 `activity === null` assertions (every case); no status assertion, by design |
| M2 | drop the reset in `clearOpenConversation` | T3 "New mid-approval" |
| M3 | drop the reset in `openUtilityConversation` | T3 "open other mid-run" |
| M4 | end lowers the count without the idempotence guard | T2 "double end", T3 "abort mid-approval" |
| M5 | end ignores the owner check | T2 "late end after replace", T3 "late end after New" |
| M6 | keep-alive not wrapped (`countWaits` removed) | T3 approval, pre-send and in-run question cases |
| M7 | `endCall()` moved out of `finally` in `callTool` | T5 "client throw" |
| M8 | `toolCallStartOf` reads `loop.onToolCall` instead of `rootOf` | T5 "child counts on root" |
| M9 | swap rows 1 and 2 | T1 "waiting with tools" |
| M10 | a failed turn maps to idle when `capped` | T1 "capped failed is error" |
| M11 | `countWaits` skips the keep-alive end when the counting end runs first | T2 "both ends called" |
| M12 | the hook's throw propagates | T5 "throwing hook" |
| M13 | `animated-too-large` maps to `tooManyPixels` | T6 MC-13761 text |
| M14 | every claim reports `live = true` | T7 "two claims", T8 "two live, one img" |
| M15 | `imagesStill` ignores `lowPower` | T7 lowPower row |
| M16 | still mode renders `<img>` for a gif key | T8 "gif still has no img" |
| M17 | `''` renders `<img src="">` | T8 "empty src" |
| M18 | busy set before the chooser resolves | T10 "cancel leaves no busy" |
| M19 | refusal notice at the section end, not under the row | T10 "refusal under its row" |
| M20 | fallback caption computed from the icon before `default` | T10 "default-set source lines" |
| M21 | Remove shown on a fallback row | T10 "Remove only on own image" |
| M22 | Utility mode renders the live status image | T12 "Utility shows still icon" |
| M23 | chibi placed after close | T13 "close is last" |
| M24 | rows 1-2 without the `runId !== null \|\| preparing` guard | T1 "counts after the run read done" |
| M25 | compaction maps to `working` (old row 3 restored) | T1 "compacting is thinking", T3 "Compact now" |
| M26 | the handle mutates a kept reference to the assigned literal instead of `holder.activity` | T3 tool-call case (status stays thinking after the proxy has a source) |
| M27 | `countWaits().wait` lets a counting-start throw propagate | T2 "counting start throws" |
| M28 | `drawStillFrame` returning false leaves `available` true | T8 "still draw fails hides" |
| M29 | inner `<img>`/canvas carries the label as `alt`/`aria-label` | T8 "one accessible name" |
| M30 | claim tier ignored (most recent wins) | T7 "tier-1 after tier-2 stays not live" |
| M31 | the combined wait end lets a counting-end throw propagate | T2 "counting end throws" |
| M32 | handle methods use `this` (class methods), breaking unbound use | T2 "detached handle methods", T3 tool-call case |
| M33 | `callTool` returns `[]` without calling `callMCPTool` | T5 "normal run returns client result", T14a identifier set (and exactly one `callMCPTool(`) |
| M34 | `callTool` calls `dispatchToClient(...)` directly, skipping `callMCPTool` | T14a unedited count `toBe(3)` (becomes 4) and identifier set; T5 "authorization refusal: client never called" |
| M35 | `callTool` calls `callMCPToolByUser(...)` (no authorization, budget or dispatch gate) | T14a `callMCPTool(` count 0 and identifier set; T5 "authorization refusal", "budget stop", "dispatch-gate stop" |

Note on M35: `gateBypassInventory`'s `callMCPToolByUser` caller list is file-based and already contains `mcp.ts`, so it does not catch M35; T14a and T5 do.

## Risks and trade-offs

- **R1 Critical file.** Small edits to the run lifecycle in a 2524-line engine file. Mitigation: owner tokens, begin inside the `try`, three reset sites, RA1-RA6, Opus half of Gate 2.
- **R2 Tool-dispatch path.** The only security-path edit is `callTool` (import plus a 5-line wrapper); `callMCPTool` is untouched and its inventory assertions are unedited. The one edited guard assertion becomes stricter (T14a), and M33-M35 falsify a wrapper that skips the gate.
- **R3 Still frame.** Canvas `drawImage` of an animated image gives the default or first frame by spec; not yet observed in Android WebView or desktop WebView2. P2 and N1 check it. If it fails, the fallback is `createImageBitmap(await (await fetch(src)).blob())`, a second seam implementation of the same size. A failed draw hides the image (E8).
- **R4 Memory.** The 64 MiB live worst case is a bound; N4 measures it on a file proven stored animated. N4's in-page fetch of the asset URL is DESIGNED, NOT DEMONSTRATED; its fallbacks and the BLOCKED outcome are stated.
- **R5 Fixed extension list in the picker.** The Android chooser accepts `*/*` and the filter silently drops other types: a no-op, not a notice. Accepted; matches existing pickers.
- **R6 Scheduled runs.** During another owner's run on the open conversation, status shows idle or done (`runId` stays null). Accepted limitation.
- **R7 Data-URL fallback.** Data URLs use a png MIME for gif or webp bytes (`globalApi.svelte.ts:195, 332`); browsers sniff. Non-Tauri, non-route path only. Accepted, not tested.
- **R8 Uncounted prompts (E1).** Prompts that do not go through the run's `keepAlive.wait` show `working` or `thinking` while open: the stdio launch approval `alertConfirm` (`stdioApproval.ts:148`), the OAuth consent and code prompts (`mcplib.ts:755, 821`; `library/mcpOAuthSignIn.ts:46`), the Google Search key and engine prompts (`googlesearchclient.ts:65, 70`), and sub-task approval waits (`toolAuthorize` reads `info.toolLoop.onUserWait`, not the root's, and the child loop is built without it; Gate 1 cites `subRun.ts:51`; sub-tasks are offered only the pure tools, so this is unlikely to be reachable). Listed one line each as known limitations in the PR body.
- **R9 Future direct callers of `callMCPTool`** would not be counted (display only). T14a makes `callTool` the documented model entry.
- **Trade-off: `done` never decays.** Simpler and pure; a timer back to idle needs a clock in the seam.
- **Trade-off: picks are not aborted on unmount.** The user's choice stands; no orphan bytes beyond what the engine already allows.
- **Trade-off: compaction reads `thinking`.** It is a model request, not a tool call; a separate image for compaction would need a new state name and is not asked for.

## Rewrite alternative

Not required: the Gate 1 "Simpler path" offers a smaller hook site (adopted), not a structural cause, and the brief does not ask for one (MC-697 point 1, MC-777 point 2).

## Premises

| Premise | Source | Mark |
|---|---|---|
| `callMCPTool` order: budget, authorization, slot check, dispatch gate, dispatch | `mcp.ts:413-456` | REOPENED |
| `callTool` is the only non-test caller of `callMCPTool`; `callMCPToolByUser` is the Playground path | `mcp.ts:532-535, 686-689`; grep `callMCPTool\b` in `src` | REOPENED |
| Every model tool call goes through `callTool` | `anthropic.ts:1189`; `google.ts:857, 1106`; `openAI/requests.ts:848, 1144`; `openAI/responses.ts:384` (grep `[^.]\bcallTool\b`, non-test) | REOPENED |
| The inventory slices `callMCPTool` to `callMCPToolByUser`, counts 3 `dispatchToClient(`, and pins `callTool` to `return await callMCPTool(` | `gateBypassInventory.test.ts:36-46, 205-208` | REOPENED |
| No test mocks the `toolLoop` module; tests mocking `mcp/mcp` replace `callTool` | grep `vi.mock(...toolLoop...)`: 0 hits; 20+ `mcp/mcp` mocks | REOPENED |
| Source-text tests over the seam files check other patterns (writers of `advertised/folder/grants`, import closures, caller lists) | `turnScopeSource.test.ts:25-58`; `memoryBoundary.test.ts:84-145`; `memoryImports.test.ts:17, 107-110`; `utilityCallerScan.test.ts:30-56` | REOPENED |
| `rootOf` follows one parent link; `dispatchGateOf` pattern; `onUserWait` doc | `toolLoop.ts:83-87, 309-311, 426-436` | REOPENED |
| `toolAuthorize` reads `info.toolLoop?.onUserWait`, swallows hook throws, ends in a finally | `toolAuthorize.ts:709-723` | REOPENED |
| `RunKeepAlive.wait` is idempotent and valid before `start` | `runKeepAlive.ts:30-39` | REOPENED |
| `runSend` shape; keep-alive created outside the `try`; `finally` calls `finish` | `utilityConversation.svelte.ts:1494-1508` | REOPENED |
| Pre-send and delete-oldest questions run inside `prepareSend` while `preparing` is true | `utilityConversation.svelte.ts:1271-1441, 1371, 1426, 1517-1524` | REOPENED |
| `onUserWait = keepAlive.wait` passed unbound; in-run cap question via `whileAsking` | `utilityConversation.svelte.ts:1691, 1791, 1481-1490` | REOPENED |
| `runId` cleared in the inner finally; outer finally persists and settles | `utilityConversation.svelte.ts:2088-2109` | REOPENED |
| Compact now sets `runId` and `compacting`; minimum 4 turns | `utilityConversation.svelte.ts:2288-2324`; `compaction.ts:14` | REOPENED |
| Passthrough stores gif, webp or png(APNG) bytes unchanged; stills are re-encoded to png or jpg; an over-cap non-GIF animation refuses `animated-too-large`, an over-cap GIF falls to a still | `assistantImages.ts:129-140, 160-247` | REOPENED |
| Caps: state side 1024, animated bytes 4 MiB, frame pixels 16 Mi (`<=`), header probe 1 MiB | `assistantImages.ts:47-58, 135-141` | REOPENED |
| WebP frame count is walked from the whole file | `imageHeader.ts:310-319` | REOPENED |
| Host has ffmpeg 8.1.1 with `libwebp_anim` | `ffmpeg -version`; `ffmpeg -encoders` | REOPENED (host probe) |
| `getFileSrc` on Tauri returns the store's URL or `''` | `globalApi.svelte.ts:291-335` | REOPENED |
| Record shape, status names, 16 state names max | `assistantModel.ts:31-52` | REOPENED |
| Uncounted prompts (stdio, OAuth, Google Search) | `stdioApproval.ts:148`; `mcplib.ts:755, 821`; `mcpOAuthSignIn.ts:46`; `googlesearchclient.ts:65, 70` | REOPENED |
| Sub-task child loop built without `onUserWait`; sub-tasks offered pure tools only | Gate 1 evidence (`subRun.ts:51`, `delegateclient.ts`) | INHERITED FROM GATE 1 REVIEW (not reopened) |
| Svelte 5.57.3 proxy: sources win after the first read | Gate 1 evidence (`proxy.js:170-203`) | INHERITED FROM GATE 1 REVIEW |
| The resolver chain: state, default, icon, null | `assistantModel.ts:124-134` | INHERITED FROM REVISION 1 (REOPENED there) |
| Refusal unions (16), setter `unreadable` meaning, reactive motion state, avatar thumb limits, census mechanics, chooser null, 15 MiB source cap | revision 1 premises table | INHERITED FROM REVISION 1 (REOPENED there; Gate 1 confirmed) |
| A GIF over the caps is flattened silently | sizing Q1; MC-13761 | INHERITED FROM SIZING |
| Quick Chat test structure and `App.svelte` mount order | sizing Q4; Gate 1 evidence | INHERITED FROM SIZING |
| Canvas draws an animated image's first or default frame | HTML spec (`drawImage`); not run | UNVERIFIED (R3, P2, N1) |

## Open items

- No maintainer question raised by Gate 1. These are recommended defaults, not MC rulings; the Orchestrator decides whether any needs an AskUserQuestion. None blocks S1's seam:
  - Utility mode shows the icon only, always still.
  - Low power stills images (card-motion precedent).
  - `done` persists until the next send or New.
  - Compaction reads `thinking`; `working` ("Using tools") is tool calls only (E4).
  - Quick Chat gets one part; UtilityScreen gets none.
  - Live-claim tiers: active preview over Quick Chat chibi over screen face.
  - List-row avatars left for a follow-up.
- Routing: Gate 2 as in "Gate 2 routing" (Opus half for the seam and the `callTool`/inventory edit; Sonnet half for the UI). S1's seam files to an Opus coder.
- Translator dispatch after S1 for the 28 keys (MC-058).
- The PR names the edited guard tests T9, T13 and T14a, and lists R8's uncounted prompts as known limitations.
- N4's in-page asset fetch is unproven on Android; the device runner reports BLOCKED rather than PASS if neither the fetch nor `run-as` read works.

Artifacts: this file only (`C:\Users\yor42\AppData\Local\Temp\risu-avatarui\PLAN2.md`). Host probes run, read-only: `python -c "import PIL"` (12.3.0, user site; absent under `-I`), `ffmpeg -version`, `ffmpeg -encoders`. No repository writes, git writes or index changes.

## Gate 1 outcome and orchestrator arbitration

- Round 1 (Opus): [REJECT] F1 (callMCPTool guard and skip-authorization falsifier), F2 (N4 could measure a flattened still); E1-E9 editorial. Revision 2 closes all of them.
- Round 2 (fresh Opus): [EDITORIAL], approve. Two editorial items, decided by the orchestrator:
  - E-A (cross-fade mounts two live images for up to 150 ms): the status image fades in only; the outgoing layer is removed immediately (no `out:` transition), so "at most one live `<img>` of a non-jpg assistant key" holds literally and the memory bound needs no transient term. T8 asserts one `<img>` also during a status change.
  - E-B (T14a pin admits non-call statements): T14a pins the whole whitespace-normalized `callTool` body (`const endCall = toolCallStartOf(ctx?.toolLoop); try { return await callMCPTool(methodName, args, ctx); } finally { endCall(); }`), in addition to the identifier-set and single-call checks; the identifier regex `/([A-Za-z_$][\w$]*)\s*\(/` allows whitespace before `(`.
