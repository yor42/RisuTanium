# #1271 stage handoff: close-out (device rows D1-D9, SA4, no-character display fix)

## Completed

- Branch `claude/1271`, base origin/main 9bd6f811e. Closes #1271.
- The 2026-12-12 brief asked for a new sizing packet. #1271 was already sized and built (plan #1357, S0 #1361, S1 #1375, S2 #1408), so the maintainer turned the session into this close-out (MC-10970). There is no new sizing packet and no `Agents/Findings-2026-12-12-1271-hybrid-sizing.md`.
- Application code: one guard in `runScriptPass` (`src/ts/process/scripts.ts`): an `editdisplay` pass with no run subject skips the display trigger while no character is selected, instead of reading `.type` of undefined (MC-10972). New test `src/ts/process/scripts.noCharacterDisplay.test.ts`.
- Records: `Agents/mc/1271.md` (MC-10970..10972; 10973..10979 unused) and this handoff.

## SA4 (owed from the S2 handoff)

Covered on main by #1268. `src/ts/process/utility/tests/utilityServerListing.svelte.test.ts`, describe "T32 Hybrid is the same send": a Hybrid send with a workspace lists on its own loop state, offers the server tools, and leaves every run client closed (`getRunServerClient` null, every transport closed). A Hybrid send without a workspace lists nothing. Gating in Hybrid uses the same approval slot, with `mode: 'hybrid'` (`src/ts/process/mcp/tests/approvalSlot.test.ts`). No new test needed.

## Device rows (Note 9, synthetic data, Wi-Fi off)

Builds (release, re-signed with the persistent test key by `sign-install.ps1`): PRE 6eec4ec2f (S1 merge, `RUNNABLE_MODES = ['utility']`), unsigned SHA-256 41EAF694...0D10. CUR d5d523069 (origin/main at build time), unsigned SHA-256 482FA567...8C92. The fix commit is not in these builds. `src/ts/process/scripts.ts` did not change between d5d523069 and the branch base.

Briefs, results and screenshots are kept outside the repository under `%TEMP%\risu-b715\1271` (brief-runA/B/C.md, `device\run1\result-A.md`, `result-B.md`, `device\run2\result-C.md`). Each run ended with the reset helper `end`: pm clear, an end census equal to the baseline, and a clean release.

| Row | What | Result |
|---|---|---|
| D8 | PRE install, 2 presets, 1 workspace, 2 saved Utility conversations, then CUR installed in place | PASS: counts and titles equal, both badges "Utility", Resume opens Utility (MC-350). The PRE build already showed the Home pill with Hybrid, but it could not run Hybrid, so the data was Utility only |
| D1 | Home pill Roleplay / Hybrid / Utility. `hybrid-home-new` opens the screen titled Hybrid. The Utility option switches Home in place | PASS. The S2 row named `hybrid-card`; #1581 S5/S6 replaced it with the Hybrid Home, so the row was corrected from source |
| D2 | Home modes "Hide unused modes" with Hybrid unchecked: pill option gone, Utility kept, saved Hybrid conversation still listed and resumable, `.bin` export wording | PASS. Not run on a device: the plus sheet hiding Hybrid while it is unchecked (run B had no plus sheet, and run C ran with every mode visible). That leg rests on the PlusSheet and hybridEntry unit tests (S2 U10, U12) |
| D3 | Persona textarea after Instructions, help text, live count for Latin and Korean, `aria-labelledby`/`aria-describedby` wiring, value survives a restart | PASS. TalkBack's spoken read was not run |
| D4 | No-workspace note (also the #1265 S6 "Hybrid no-workspace hint"), a Hybrid request sent with `stream:true` (only the request flag: the reply finished before a screenshot could show partial text), History badge "Hybrid", restart plus Resume, usage row "Hybrid"; the note is gone with a workspace | PASS |
| D5 | Persona-less note. The mock log shows the persona read live per send (`[]`, then `PERSONA-ALPHA`, then `PERSONA-BRAVO`). With a workspace whose remembered preset is DVTaskA: Utility applies DVTaskA, Hybrid keeps DVPersA (MC-7889b) | PASS (the Utility control leg in run C) |
| D6 | Switch locked after a turn ("Start New to switch."), New keeps Hybrid, the no-presets button creates exactly one preset on tap | PASS |
| D7 | New chat screen plus sheet lists Utility and Hybrid; Hybrid opens the Hybrid screen. During a streaming Utility reply the ask appears, No leaves the run (reply saved) and the chat open. No ask when idle | PASS (run C, with "New chat screen (preview)" on; the plus sheet exists only on that screen) |
| D9 | V3 plugin body interceptor that marks the request body. Role-play: marker 1, later 3. Hybrid without and with a workspace: no marker. Utility with a workspace: no marker. Utility without a workspace: marker 2 (not suppressed, as designed) | PASS (run C, OpenAI-compatible channel). Every positive control was a streamed (string) body; the non-streamed legs are null with no object-body positive control on the device |

Run notes:
- Run A first stopped on `INSTALL_FAILED_VERSION_DOWNGRADE` (the phone held a newer build). After a guarded uninstall of the test app, whose data had already been cleared, PRE installed.
- Run A changed no setting. Run B turned on "Response Streaming" and, for the Home modes rows, "New Settings screen (preview)" (turned off again afterwards). Run C turned on "Response Streaming" and "New chat screen (preview)". All through the app UI, on synthetic profiles.
- Run B's D9 control failed because the streamed OpenAI body reaches a body interceptor as a JSON string, so the first probe's object marker was lost. Run C's probe parses the string and writes the marker back.
- The Gemini channel of D9 was not run on the device: the mock serves only `/v1/chat/completions`. The S0 unit tests pin it.
- Run B hit "Error while parsing chat message ... reading 'type'" once, with the V3 probe plugin enabled and a role-play chat open before. Run C tried twice on the unfixed build, before its plugin was installed, and did not reproduce it. Those were not the same conditions. That a role-play row re-parsed at `selectedCharID` -1 is the triage's reading (medium confidence). The fix rests on its unit reproducer.

## Gate record (application code)

- Tier 1. The in-session plan was the guard plus a reproducer.
- Implementation by a native Sonnet coder. The test failed on the unguarded line with `TypeError ... reading 'type'` and passed after the guard. The coder ran 13 targeted files (the new test plus 12 suites that use `processScriptFull`; 130 tests). The other files importing it run in CI. `pnpm check` reported 0 errors.
- Gate 2: a fresh Sonnet adversarial-reviewer returned [EDITORIAL]. The guard-removal mutant failed for the right reason and was restored byte for byte. Behaviour with a selected character is unchanged. The script cache key is built from the post-trigger input, so no stale result can be served. No change was required.

## Leftovers

- Known limitation, follow-up issue #1896: `src/ts/parser/parser.svelte.ts` reads `getCurrentCharacter().image` when the text carries the CHAR/USER source markers, which throws with no selected character (Gate 2 reasoning, not executed). `engineToggleDefault` (`src/ts/parser/toggleDefaultsLive.svelte.ts`) passes an undefined owner when there is no subject; whether `toggleDefaultsFor` tolerates that is not traced.
- PLAN.md Leftovers still stand: the picked-scope reader (MC-7882), the Iris revisit, ChroMemory on need, the fetch-log exemption and the per-mode remembered preset.
- TalkBack's spoken read of the persona field (D3) was not run.
- Hybrid Home with 0 presets showed no `hybrid-home-create-preset` (run B). Triage reads that as intended: the button shows only while workspaces and persona presets are both empty, and workspaces existed. Not observed on a device.
- Labels: the result files say PASS-CANDIDATE, and the PASS verdicts in the table are this session's judgement. Some screenshots (D5, D7) were not opened; their values come from DOM reads taken at the same moment. D7's ask appeared on the fourth attempt, through an in-page timed sequence.

## Next stage

None. #1271 closes with this PR.
