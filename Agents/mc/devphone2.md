### MC-11750 — devphone2: one device window on phone 2 for #1842, #1867 and #1932 on two release builds of origin/main 8ca3aeb8b, 2026-12-14

- Tag: session decision, no maintainer question (build choice, live-checks "Builds"; batching, live-checks "Batching device work per lease"). Date: 2026-12-14. Related: MC-10710, MC-10715, MC-7895, `Agents/Findings-2026-12-14-devphone2.md`.

**Decision.** One normal release APK of origin/main `8ca3aeb8b` (unsigned `02D74A08...1E7B`, test-signed `F732A2CB...676A`) served the B2/B4 rows and #1867 in one `note9` lease on phone 2; a second build of the same revision with a scratch-only patch of `src/ts/characterMetaMemo.ts` (idle commit 3,600,000 ms, `blur` and `dispose` commit nothing; unsigned `3E9086A4...9A9A`, test-signed `1F9CF5DF...6AFC`) served #1932 and was never committed (patch reverted in the scratch worktree, which was removed afterwards). Both builds ran under one `android-build` lease and heavy slot B; the phone lease ended clean and the normal APK was reinstalled before the end helper's `pm clear`.

### MC-11751 — devphone2: the #1867 and #296 rows answered with the text-free native-post log line, and the model URL was changed through the app's own UI, 2026-12-14

- Tag: session decision. Date: 2026-12-14. Related: #1867, #296, #1869, `Agents/Findings-2026-12-14-devphone2.md`.

**Decision.** The first window could infer a native post only from notification line counts; this window read `logcat -d -s NativeReplyNotices:I` for the `Reply notice posted natively` line (one constant line after each native post, success or failure alike; a failed send in run C1 produced one line in attempt A and none in attempt B, so it is not one line per send). The scene fixture bakes port 6271, which a phone-2 run may not use; run C1b changed the Custom API URL to its own port 6315 through Settings > Chat Bot > Model URL (a normal user edit, not a hand edit of stored state). Reply notifications and Response Streaming were set per leg and restored to their start values.

### MC-11752 — devphone2: the PR says Refs, not Closes; lane A closes by hand, 2026-12-14

- Tag: session decision. Date: 2026-12-14. Related: `Agents/Findings-2026-12-14-devphone2.md`, MC-10822.

**Decision.** #1867's question and #1932's only owed row ran with a decisive result, but the brief says lane A closes a tracker by hand once its only owed rows ran and passed with no blocker, so the PR carries no closing keyword. #1842 keeps open rows (W5, D6, #289 DV1/DV2/DV5/DV6, "Save as .txt", #296 DV5a/b/c, DV6, DV7). Follow-ups P1 to P3 are listed in the findings and not filed.
