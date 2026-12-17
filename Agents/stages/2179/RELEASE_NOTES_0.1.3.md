# Release notes, RisuTanium 0.1.3 (draft for the maintainer), prepared 2026-12-17

Refs #2179. Draft only; nothing is dispatched, built, tagged or published. Source: the PRs merged since v0.1.2 (target `185d76edbc6f0c47d8d3356cd973073acbb47a97`; `gh pr list --state merged` and `git log --first-parent`, read 2026-12-17). Docs-only, measurement-only and dependency PRs are left out of the user notes on purpose.

## 1. User notes (paste this block as `releaseNotes`)

The block below is written so that it still reads when a dispatch form flattens the line breaks to spaces: every item is one full sentence that ends with a period, and no item depends on a list marker. It is under 2,000 bytes, far below the 262144-byte limit.

```text
RisuTanium 0.1.3 fixes several problems and polishes the chat screen. The Android build is signed with the same key as before, so it installs over the earlier one.

The stop button in the message box now has its progress ring around it, and the ring changes color to show which stage a reply is in. On a computer, hovering over the button also names the stage. Pack themes that skin the message box now match their picker previews, including the send and plus buttons. A stray grey bar at the right edge of the message box is gone on a computer; it has not been checked on Android. The Activity grid on the Home screen now grows to fill a wide window.

On Android, a plugin no longer shows a "slow plugin" warning a few seconds after you return to the app from the background. Restoring a backup on Android now keeps the screen on and says so before it starts, so keep the app in front until it finishes. Restoring a .rtb backup from a file you picked on Android reads ahead and should finish sooner, but it was only measured on one older phone, so how much faster it is on yours may differ. When a chat runs several Lua triggers in a row, the app now stalls in shorter pieces instead of one long one, though the total time is about the same. The Lua runs still happen in the same order.

Custom models can now turn on a setting that sends the model's earlier reasoning back with each reply, which Kimi K3 needs. If you import a backup from the original RisuAI that has a Kimi custom model with its thinking setting on, that model may come in here as "thinking always on" instead, so check it after importing.

This build also adds saved-data fields for the new Assistants feature, which nothing uses yet, so you will not see any change. Backups made by this version leave those fields out of a .bin export and the export warning names the assistant list when you have one.
```

## 2. Maintainer-only section (not for the dispatch input)

1. **A1 saved-data fields (#2166, MC-12550..12558).** Two config-root keys, `utilityAssistants` and `defaultUtilityAssistantId`, and a write-once `assistantId` extra on new Hybrid conversation records. Dormant: no screen creates an assistant. No device row ran for A1 (PR #2166 body: gates and tests only). A saved-data format addition, so MC-350 applies from the first release-signed install on: 0.1.3 installed over 0.1.2 must keep the data; a later build must read it in place. The user notes name it in the last paragraph, in plain words; delete that paragraph if you prefer silence, but do not claim a device test.
2. **Claims in the user notes and their weight.**
   - Keep-screen-on (#2146): its Note 9 row is still owed (PR body "Owed"). The note says what the code does, not that it was seen on a device. Soften or drop if you want only device-seen claims.
   - Restore read-ahead (#2158): measured on a Note 9 picker route, n = 2, 359 and 118 files per second against about 9 before, on a different build than the old arm (MC-12452). The note says "should finish sooner" and states the limit.
   - Slow-plugin warning (#2140, #2155): Note 9 phone 1, debug APKs, 3 of 3 no toast after a 300 s background return; the base showed the toast 3 of 3.
   - Lua yield (#2147): accepted window in the PR: writers the send lock does not cover (manual trigger clicks, message edits) can land between two runs. The user note does not mention it; add one sentence if you want it.
   - Kimi K3 flag (#2119): flag number 1001 and the known `.bin` consequence (an upstream `.bin` whose Kimi custom model carries upstream's 28 reads as "thinking always on" here). The user note says "may read it differently".
   - Stop ring, composer and pack tiles (#2157, #2171, #2173), Activity grid (#2133): PC checks; Note 9 screenshot for #2171 was not taken (PR body).
3. **Left out of the user notes:** #2115 and #2131 (dependency bumps), #2128 and #2129 (measurement and spike tooling, not in a production build), #2163 (spike, docs and patch only), #2164, #2165 (evaluation and bench), and every docs, sizing, findings and records PR.
4. **Changes to the notes after dispatch do not reach the app.** `releaseNotes` is baked into `latest.json` and `latest-android.json` at dispatch (plan 0.1.2 section 1.3); read both in the draft before publishing.
