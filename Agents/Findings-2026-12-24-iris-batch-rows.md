# Findings 2026-12-24: Note 9 rows owed from PR #2818 (Iris v2 follow-ups batch)

Refs #2789, #2766, #2770 (closed by PR #2818). Docs only; nothing closed here. Source record: `%TEMP%\risu-b715\rowsIris\run1\result.md` (exact guard commands, `adb-commands.log`, `notes.md`, `shots\`; scratch, not committed). Dispatch `rowsiris-run1` (device-tester, Sonnet), brief `%TEMP%\risu-b715\rowsIris\brief-run1.md`. The earlier harness and traps are in `Agents/Findings-2026-12-23-note9-owed-rows.md`.

## Verdict

| Row | Issue | Result |
|---|---|---|
| N9-1 Undo toast above the side-chat layer, create (chat view) | #2789 | **PASS** (observed, screenshots read) |
| N9-1 delete (chat view) | #2789 | **PASS** for the first card (toast, real-touch Undo, row "Moved Test Rin to the trash, then restored it"); a second delete card could not be applied, see observation 2 |
| N9-1 novel view, create | #2789 | **PASS** (observed). Novel delete: not run (3-try limit spent on setup) |
| N9-1 control, toast left alone | #2789 | **PASS**: toast gone after about 6.0 s, the decided row carries no Undo of its own |
| N9-1 TalkBack note | #2789 | **NOT RUN**: the brief's guard forms did not include the `settings put secure` forms |
| N9-2 delete card busy line while the target's reply is being written | #2766 | **PASS** (observed): line shown, wraps cleanly at 411 px, gone after the reply without remount |
| N9-3 read-only line | #2770 | **BLOCKED**: no allowed route to a format-read-only conversation. **Owed** |
| Quick Chat compact toast row | #2789 | Desktop PC CDP row, not run here |

No FAIL, so no issue was filed.

## Build identity and setup

- Commit: `origin/main` cb442498444eb409dc6e7fcd7cf851d5f596245f (merge of #2831; contains #2818's merge db212c173), worktree `.claude/worktrees/rowsIris`, branch `claude/rowsIris`. Build-time `git status` showed only the known `AndroidManifest.xml` and `gradlew` eol churn; `git diff --ignore-cr-at-eol` was empty (0 bytes; `%TEMP%\risu-b715\rowsIris\git-status.txt`, `diff-ignore-eol.txt`).
- `Agents/Tools/device/build-apk.ps1 -Kind debug`, `app-universal-debug.apk` SHA-256 `5D60ABFE40F57A74406C51EC7710B2C94EBA9B6ABFA10644B912CCD77983500F`; the device `base.apk` read back equal (`apk-readback match=yes`). App 0.1.3 (versionCode 1003). Phone 1 (SM-N960N `29f3cde9193f7ece`), WebView 156.0.8078.47, Android 10.
- Build path: lease `rowsiris-build` (android-build) plus heavy-job slot A (22.5 GB free RAM at start), both released after the APK hash was recorded. The worktree got its own `pnpm install --frozen-lockfile` (`@panpka/rapidcbs` present). Only the two gitignored generated Android files (`proguard-tauri.pro`, `.../generated/`) were copied in, from the old `rowsN9` tree, to satisfy the preflight; no source was copied.
- Leases: phone 1 `rowsiris-phone`; no MC-3874 uninstall was needed (same signer). Helper `end`: status ok, census equal to baseline, `pm clear` run, lease released, `needsReset` false. Wi-Fi off throughout (`net-status` off/no/no at start and end), no Wi-Fi window, own ports 6282 (CDP) and 6283 (mock reverse), both removed at the end.
- Ports: the leased CDP port 6280 was held by a stale `node mock2.mjs 6280` (PID 4408, started 2026-12-21, not ours). It was left running and the run used 6282/6283, which are in the same lease range. Someone should stop that process.
- Fixture through the app's own UI: character "Test Rin", Settings > Accessibility: "Iris assistant" and "New chat screen (preview)" on, a Custom endpoint to `mock-openai.mjs` (`--tool-call iris-propose-character-create|delete`).

## N9-1 (#2789): the Undo toast is visible and usable above the layer

Observed on the phone, screenshots read by this session (`shots\N91a3-toast.png`, `N91c2-toast.png`, `N91b-after-undo.png`):

- Create, chat view: after Apply by a real touch (`locate-css` then guard `tap`) the toast "Created a new character" with an "Undo" button is drawn over the layer's composer. CDP reading: `toast-host` z-index 61, the layer 60 (the base run measured 59 under 60), `elementFromPoint` at the Undo centre is `BUTTON toast-action` inside the host. Undo by real touch 1.6 s after Apply: the row reads "Created Test Nova Three, then moved it to the trash" and a success toast "Moved the new character to the trash" shows.
- Create, novel view: same (Apply to Undo 1.9 s; row "Created NovaSeven, then moved it to the trash"; the toast is over the composer at the bottom of the novel stage).
- Delete card, chat view: Apply by real touch, toast "Moved 1 character to the trash" with Undo mounted 1.3 s after the tap, real-touch Undo, row "Moved Test Rin to the trash, then restored it" and toast "1 character is back from the trash".
- Control: with no press the toast disappeared after 6.0 s and the decided row has no Undo.

Observations (not defects claimed):

1. The toast covers the side-chat composer (textarea and part of the Send row) for its 6 s while it is shown. Undo is reachable, the textarea behind it is not.
2. A first Apply screenshot taken about 0.6 s after the tap showed no toast on two tries; the toast mounted about 1.3 s after the tap. A second delete card for Test Rin, made after the first Undo restored the character, did nothing on Apply and read "Open this character to apply the suggestion" with an "Open" button; Test Rin was no longer the open character after the first Apply deselected it. That reads as the intended open-character guard; the "Open" button showed no visible change on a real touch (one try), which is not judged here.
3. The side chat accepts only 1 pending create card by default (Settings > Iris limits); later create replies made no card, which cost the novel view four tries.

## N9-2 (#2766): the busy line

Setup: a pending delete card for Test Rin in the side chat; Test Rin's main chat sent "tell me a slow story" to a mock answering after 20 s; the layer reopened 1.9 s later. Screenshots read (`shots\N92c-streaming.png`, `N92c-after.png`):

- While the reply is being written the card's info panel shows a third line, "A reply is being written for this character. Moving it to the trash stops it." (`iris.hybridCardDeleteWriting`), wrapped over two lines with no clipping inside the red-framed card. Move to trash and Discard both stay enabled. Widths: turns container 406 = 406, card 355 = 355, document 411 = innerWidth 411 (no horizontal scroll).
- After the reply ended (about 20 s, layer kept open): the line is gone, the info panel shows the two original lines, widths unchanged. No remount (`side-chat` element present throughout).
- Apply was not pressed, as briefed.

## N9-3 (#2770): BLOCKED, owed

`readOnlyReason` (`src/ts/process/utility/conversations/conversationModel.ts`) keys on `record.mode`, `record.req` and turn fields. No generator in `Agents/Tools` writes a conversation with an unknown mode or req token (the one `save-gen` harness that mentions it asserts `readOnlyReason` is null), and hand-writing a record is not allowed. The in-app route tried: a blank assistant "TempAsst" was created, but the side-chat "Side chat assistant" select snapped back to "Iris (Built-in)" after three DOM-event tries, so no conversation of TempAsst existed to orphan; selecting through the native popup needs a coordinate tap the brief does not allow. Also, deleting an assistant yields the "assistant no longer exists" read-only reason, which may not be the `readOnlyReason` case the line keys on. Not claimed either way.

Suggested follow-up (not filed): a `save-gen` option that writes a Hybrid conversation with a pending card and an unknown `record.mode` into a `.bin` or `.rtb`, or a PC unit-level look at 411 px via a seeded CDP page.

## Limits

- n = 1 per row, one phone, Android 10, debug build, mock provider; Note 9 numbers are Note 9 only. The Undo timings are from scripted real touches, not a person.
- Screenshots the runner marks "not opened" are not evidence. Verdicts rest on the DOM readings and the screenshots named above, which this session opened.
- N9-1 TalkBack, the novel-view delete, and N9-3 stay owed. The Quick Chat compact row is a desktop PC row.
- Disclosures: the lease token appeared once in the runner's tool output (not written anywhere; the lease is released). A hidden `pwsh -File` mock start hung one foreground call; scripts were then started with `Start-Process`. No stray input, no incidents with other apps.
