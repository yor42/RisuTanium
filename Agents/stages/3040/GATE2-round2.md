[EDITORIAL]
Commit read: 5c5b3812833af00298eb436e3ae4102115de959e (fix diff ff1871644..5c5b38128; change diff 160e51bcb..7dd3d7de1).

## Summary
F1 is closed and the `layersNeedChat` gap is closed. No blocker. The only items are known limitations for the PR body. CI unit shards 1 to 6 and the runner image were still pending at my last look, so the merge still waits for them.

## Findings (none blocking, no code change asked)
- EDITORIAL, known-limitation: a click on a Hybrid or Utility reply notice closes the manager, and text typed in an unsaved manager form is lost. This covers the create-from-character preview (edited persona parts and state labels), the blank-create name, and other per-mount form fields such as the voice profile form and status image name.
  - Steps: a reply runs, the user opens the manager, types in such a form, then clicks the notice.
  - Likelihood: rare. Loss: unsaved typed text. Saved data is not touched: the preset editor writes to the preset as typed, and the persona field saves per input.
  - Evidence (read, not run): `openFullChat` -> `closeManager` -> `ManagerCover` unmounts `ManagerScreen`, whose `createAssistantNav()` state is per mount. The manager's own Back drops the preview draft with no question (`AssistantNav.toStep`), and the desktop waiting-question notice already takes the same `openWaitingQuestions` route.
  - Smallest fix if wanted: none for this ticket.
- EDITORIAL, known-limitation: a character-reply notice clicked while the side-chat or Quick Chat compact layer is shown opens the chat underneath the layer, so nothing seems to happen until the layer is closed.
  - Likelihood: rare to occasional (a reply for another chat must finish while a layer is open). Nothing is lost.
  - Evidence (read, not run): the toast stack stays above the layers (`pausesToasts: false`, toast z 61, layer z 60). Nothing on `openNoticeChat` hides a layer. Before this change the click only focused the window.
- EDITORIAL, PR text: the body still says "Gate 2: pending" and lists no known limitations. Add the lines above and round 1's before merge.

## Answers
1. F1 is closed.
   - PR head 5c5b38128: "Check, build and release check" passes (3m52s, job 160895185405).
   - `doingChat` is declared `Readable<boolean>`. `as Writable<boolean>` is a legal downcast, and the file's module mock supplies `writable(false)`, so `.set` exists at run time. It is confined to that test and hides no product type error.
   - The two `chatViewShowing: missing(...)` entries match the new export. They are stand-ins used only if the leaf fails to import.
2. Yes, the new cases kill `layersNeedChat`: 2 failed, 22 passed. Each case also kills its own single-layer mutant (1 failed, 23 passed each).
   - The comment is true in source. The layers are siblings after the screen chain in `App.svelte`, outside its `inert` wrapper, at `--pattern-z-layer: 60`. They lie above Settings, Studio, the manager, the phone sidebar layer (z-30) and the Realm frame (z-50).
3. No product file changed. `git diff --name-only 7dd3d7de1 5c5b38128` outside `Agents/` lists only the four test files. The merged main side (160e51bcb..628a8873e) is `Agents/` only.
4. Yes for unsaved form fields, no for saved data: see the first finding. I found no other defect that normal use reaches.

## Runs
- lightrun, `--maxWorkers=2`, the four changed test files: 4 files, 98 tests passed, exit 0 (`gate2b/base.log`).
- Mutants through a load hook (`gate2b/vitest.mutant.config.mjs`, `utilityReplyNotice.svelte.test.ts`):

| Mutant | Result |
|---|---|
| layersNeedChat | killed, 2 |
| compactNeedsChat | killed, 1 |
| sideNeedsChat | killed, 1 |

- `gh pr checks 3049`: check job, server smoke test and build image pass; unit shards 1 to 6 and runner image pending; JVM and Linux write guard skipped.
- `git status` in the worktree stayed clean.
- Scratch written, all in `gate2b/`: `GATE2B.md`, `vitest.mutant.config.mjs`, `my-mutants.mjs`, `base.log`, `m-*.log`.

## Not checked
- CI unit shard results (pending).
- No local `pnpm check` or build (machine rule).
- No Windows or Node run: real notification click, minimized or covered window, focus. The PR's Windows rows are pending.
- Round 1's other mutants were not re-run; the product code they target is unchanged.
- Round 1 rebuttals: none were made.
