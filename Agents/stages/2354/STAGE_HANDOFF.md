# #2354 stage handoff: assistant icon and status-image UI

Single stage. Builds on the #2336 image engine (PR #2351). Refs #2150.

## Result

- Branch `claude/avatarui`. Commit 0515323c6 (implementation), then a merge of origin/main at 036474ca2, then this handoff. The PR number and head sha are in the PR.
- Delivered:
  - icon picker in the assistant editor header slot;
  - status-image editor for default, idle, thinking, working, waiting-approval, error and done;
  - a 64 px face in the Hybrid chat header;
  - a chibi at the Quick Chat upper right, to the left of the close button.

## Decisions

- MC-13760 (`Agents/mc/avatarui.md`): every assistant gets the picker and editor, and the record gains no field. `working` and `waiting-approval` come from runtime-only counters in `utilityConversation.svelte.ts`.
  - The counters are fed by a `callTool` wrapper in `mcp.ts` and by the approval wait in `toolLoop.ts`.
  - `callMCPTool` is unchanged.
- MC-13761: one live animated image at a time.
  - Priority: active editor preview, then Quick Chat chibi, then the chat face.
  - Previews are still unless hovered or focused. Reduced motion and low power keep everything still.
  - Images fade in only.
  - Memory bound: about 64 MiB for decoded status-image frames and about 16 MiB for icon frames.
  - `animated-too-large` copy: "This animated image is too large. Use a smaller or shorter one, or a still image."
  - An oversized GIF is flattened silently (accepted).
- The Gate 1 arbitration is recorded in `PLAN.md`, "Gate 1 outcome and orchestrator arbitration":
  - fade-in only;
  - T14a pins the whole normalized `callTool` body;
  - the identifier regex allows whitespace before `(`.

## Changed files

- **New engine-side helpers:**
  - `src/ts/process/utility/runActivity.ts`
  - `src/ts/process/utility/assistants/assistantStatus.ts`
  - `src/ts/manager/assistantImageText.ts`
  - `src/ts/manager/assistantImagePick.ts`
- **New UI:**
  - `src/lib/Utility/AssistantImage.svelte`
  - `src/lib/Utility/assistantImagePlayback.svelte.ts`
  - `src/lib/Utility/assistantImageStill.ts`
  - `src/lib/Manager/ManagerAssistantIcon.svelte`
  - `src/lib/Manager/ManagerAssistantStatusImages.svelte`
- **Edited:**
  - `utilityConversation.svelte.ts`
  - `toolLoop.ts`
  - `mcp.ts` (`callTool` only)
  - `ManagerAssistantDetail.svelte`
  - `UtilityScreen.svelte`
  - `QuickChatCompact.svelte`
  - `areaParts.ts` and `registries/manager.ts`, which add the parts and reach
  - `en.ts` plus the 7 locales
- **Guard test edited:** `gateBypassInventory.test.ts`. T14a pins `callTool`'s whole body; T9 and T13 slice the checked body by name.
- **New tests:**
  - runActivity
  - utilityRunActivity
  - assistantStatus
  - toolCallHook
  - assistantImageText
  - assistantImagePlayback
  - AssistantImage
  - ManagerAssistantImages
  - UtilityScreen.assistantImage
  - QuickChatCompact (extended)

## Gates and evidence

- **Gate 1:**
  - r1 [REJECT]: the plan never covered the gate-bypass inventory guard.
  - r2 [EDITORIAL]: the T14a pin is too loose; fixed as above.
- **Gate 2:** both halves [EDITORIAL], no substantive defect.
  - Opus half: the seam and the guard.
  - Sonnet UI half: the UI, copy and locales.
- **Tests:**
  - Targeted vitest and `pnpm check` passed before commit.
  - After the merge of origin/main, targeted vitest passed: 371 files and 7359 tests (Manager, Utility, QuickChat, mcp tests, utility, manager, lang). svelte-check found 0 errors in 11914 files.
  - Mutants M33-M35 on the `callTool` pin turn red.
  - localeParity passes: 17 files, 356 tests.
- **PC rows P1-P7** (desktop build, synthetic data): all PASS.
  - P5 used emulated reduced motion.
  - P7 used an event stand-in for the key chord.
- **Note 9 rows N1-N4:** phone 1, Android 10, WebView 156, pinned debug APK sha256 cfb603e7…6ac66, synthetic profile, Wi-Fi off. The session judged these from the report and the screenshots.
  - **N1 PASS.** Editor at 360 CSS px (emulated): no control under 44 px and no clipping.
    - Picking, removing and inheriting images work as specified.
    - A tile is still unless hovered or focused: 0 changed pixels when idle, about 500 when focused.
  - **N2 PASS.** The face steps through Idle, Thinking, Using tools, Waiting for approval, Using tools, Thinking and Done, fading in at each step. It is a role=img element named by the status text.
  - **N3 NOT MET as written; the supplement PASSES.**
    - Setting the three system animation scales to 0 did not make this WebView report `prefers-reduced-motion`, even after a page reload. The face kept animating.
    - With the app's own Reduce motion On, the face became a still canvas.
    - This PR reads the app's existing motion setting. "Follow system" depends on what the WebView reports, so this is a platform limitation, not a defect in this change.
  - **N4 PASS.** Validity checks: the shown bytes have the same SHA-256 as the source file, and two frames differ.
    - Live animation of the 16-frame 1024x1024 WebP adds 16.5 MiB to app PSS and 13.1 MiB to Graphics, against the bound of about 64 MiB.
    - The 17-frame file is refused with the exact sentence.

## Known limitations and leftovers

- The `working` image is never visible for tools that finish within one frame (observed 20-30 ms at opacity 0). Accepted as is.
- Some waits are not counted as `waiting-approval`: stdio approval, OAuth, the Google Search key prompt and sub-task approvals.
- The chat face is fixed at 64 px; there is no small-screen enlargement.
- Avatars in list rows are a possible follow-up.
- Gate 2 Opus E1-E3: some test names claim more than the test isolates. Editorial only, left as is.
- Mutants M8-M25 and M27-M31 were not all run.
- On the Note 9 WebView, the system animation scales do not reach `prefers-reduced-motion` in a running app; a cold restart was not tested. The app's own Reduce motion setting works.
- Left on phone 1 from the device run:
  - in /sdcard/Download: still.png, anim.gif, anim.webp, n4-16.webp, n4-17.webp;
  - the synthetic app profile, which the next reset clears.
  - The run's allowed forms included no `rm`.
- The controller recorded dispatch avui-n9r2 as failed: it was finished without `--status completed`. The run itself completed.
- The utilityConversation "remembered library zip" timeout is a load flake, unreproduced in 9 runs. CI arbitrates.

## Next stage

None planned. After merge, close #2354 and move its card. Any list-row avatar follow-up needs its own ticket.
