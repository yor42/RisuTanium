STATUS: GRILL DONE, 7 QUESTIONS (3 are the plan's OQ1-OQ3, refined)

Scope: product/error behaviour only, no technical review. Read: PLAN-r1.md, sizing Q6/Q9, Agents/mc/1131.md. Dropped as settled: snapshot-first and the notice stating it (MC-6330), silent fallback before the first output byte (MC-6331), held Android descriptor and per-provider rows (MC-6332), partial file kept / killed export no notice / no marker (MC-6333), omission prompts before the writer opens (MC-175/223/774/3074/3076), `.rtb` separate (MC-327), native after native import (MC-328), no resume record (MC-350 spirit, MC-5482 precedent cited in plan).

Q1 (OQ1, refined). After a page reload during `writing`, what does the user see when the job ends?
 Why: Plan "Page outcome, fallback, reload" and Risks 5: the omission list is lost, the file completes, and the plan invents a new sentence.
 a) RECOMMENDED: on `done` show one new sentence ("export finished while the app reloaded; file complete, skipped-items list could not be shown"); on failure the existing backupFailedFileDeleted/Kept texts. Reason: the user started a visible export and a silent end looks like a kill (MC-6333 says kill = no notice, which would then be indistinguishable from success).
 b) No end text (as a kill). Cheapest, but the user cannot tell done from failed.
 c) As (a) but also persist the missing-key list so the full notice returns. Rejected by MC-350/MC-6333 spirit (new stored state).

Q2 (OQ2, refined). When is the database snapshot taken relative to prompts and the save dialog, and what does the user see during the encode?
 Why: Plan step 4 and OQ2. MC-6330 says "at the start of the export" but not before or after the dialog. The encode (late cold pass, possibly hundreds of MB) now precedes the first output byte and the first asset progress.
 a) RECOMMENDED: after dialog and native open succeed; declined dialog costs nothing; show the encode under an existing step label with the current phase text. Reason: no wasted encode on cancel.
 b) Encode before the prompts: the snapshot is older by the dialog time, every declined export pays the encode.
 Sub-question: should the card show a named "preparing database" step, or reuse a current one (links to Q3)?

Q3 (OQ3). Card step order on the native route, and which progress the page shows while it sleeps/polls.
 Why: Plan OQ3: native reaches encode before assets, the card (backuplocal.ts fullBackupCard) lists assets first.
 a) RECOMMENDED: a native card definition with the real order (database, page entries, assets, finish). Reason: a step bar that jumps backwards reads as a bug, and the follow card after reload (Q1) needs a card anyway.
 b) Keep fullBackupCard and let `task.step` jump. Zero new strings, visible out-of-order steps.

Q4. Staging disk space: what happens when the app-private staging file cannot be created or fills up?
 Why: Plan Risks 2: staging needs free space equal to the database entry (can be hundreds of MB), also on Android where MC-6332 chose the held descriptor specifically to avoid a second copy; plan decides ENOSPC after open is a failure, "a reading of MC-6331". But staging is written in step 5, before the first OUTPUT byte, so MC-6331 arguably says fall back.
 a) RECOMMENDED: any staging failure (create or ENOSPC) before the first output byte -> abort job, fall back silently to the JS route (it needs no staging). Reason: consistent with MC-6331 wording "before any byte is written", user gets a working export.
 b) Failure with a message naming free space (plan's current text). Honest but fails an export the JS route could finish.
 c) Pre-check free space and show it up front. New prompt, plan excludes a precheck today.

Q5. A page reload or crash while the job is `open` (before `start`): the export is aborted silently with no card and, on desktop, the picked file removed.
 Why: Plan "Reload" and S7. MC-6333 covers failed and killed exports, not this third case. The user sees an export that just vanished, and on Android a partial/empty document stays in their folder.
 a) RECOMMENDED: abort silently as planned (a kill-equivalent, MC-6333 precedent; the window is short because it ends at `start`, after only encode and pushes). Reason: no resume record allowed.
 b) Abort plus a one-line notice at boot ("an export was interrupted"). New persisted-state-free but needs a flag; shown only if the aborting boot knows it, which it does (status `open`).

Q6. Wording and placement of the MC-6330 sentence.
 Why: Plan step 7 adds it to both the omission notice and the done summary; the wording is user-facing text and the plan does not give it; also whether it shows when nothing changed during the export.
 a) RECOMMENDED: always show on native-route completion, one sentence: "The file reflects your data at the start of the export; changes made while it ran are not included." Reason: simplest, no tracking of whether edits happened.
 b) Show only when something actually changed (needs change tracking, new work).

Q7. Shipping order on Android: stage B (Android native export) before stage C (keep-alive reuse)?
 Why: Plan Risks 6 and sizing Q9 item 7: until C, a reload may briefly stop the dataSync service and a process death mid-export kills a long native job; MC-326 item 4 requires continuing with screen off. Plan Stage table makes B independent of C.
 a) RECOMMENDED: ship A, then B with the existing service behaviour, state the interim in the PR; Android keeps the JS route until B passes Note 9 rows. Reason: device wait blocks only dependent scope, no regression because B ships only after N1-N5 pass.
 b) Hold B until C merges: safer keep-alive, delays Android benefit behind #1033 C.
 Also confirm: desktop ships first alone (stage A), Android users keep the JS route meanwhile.

Not ambiguities (decided by existing behaviour): no Cancel on Tauri apps; failure outcomes deleted/kept/untouched; oversize and missing-asset notices; keys the Keystore cannot decrypt (written empty before the writer opens).
