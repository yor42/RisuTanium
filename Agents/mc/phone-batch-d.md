### MC-7490 — Adb touch on the Android system picker allowed for pushed synthetic fixtures on phone 2, this session, 2026-12-04

- Tag: maintainer decision (asked by the phone-batch-d session with AskUserQuestion; answer "Yes, adb taps on picker"). Date: 2026-12-04. Exact times: UNKNOWN. Related: `MC-7330`, `Agents/Findings-2026-12-04-phone-batch-d.md`.

**Decision.** Runners of batch D may `adb input tap` or swipe on the system file picker, only to import a pushed synthetic fixture into the app on phone 2, and only for that one fixture row by exact name; the ruling does not extend past this session. It was used for the `m2-mix18k.bin` import (#282 prerequisite); the guard `file-chooser` verb exited 7 on every attempt and the `pick` verb had left PICK-LOCK after a no-match on a different fixture in an earlier run (the import run made no `pick` call).

### MC-7491 — Sonnet runners for the UI-heavy Note 9 rows of batch D (routing deviation), 2026-12-04

- Tag: maintainer decision (asked with AskUserQuestion; answer "Sonnet runner (Recommended)"). Date: 2026-12-04. Exact times: UNKNOWN. Related: `docs/workflow/routing.md`, `Agents/Findings-2026-12-04-phone-batch-d.md`.

**Decision.** The policy route for a device dispatch is the Haiku `device-runner`. Two such dispatches stopped before any row (setup of Studio, a V1 character and a Utility workspace through the UI), so the maintainer allowed Sonnet runners (dispatched under the `sonnet-coder` route with the device-runner brief, guard rules and lease handling unchanged, observations only). **Why:** the rows need multi-step UI setup that the Haiku runner abandoned. **How to apply:** a later device session with UI-heavy setup can cite this; routine scripted rows stay on the policy route.

### MC-7492 — Phone batch D judgements and candidates, 2026-12-04

- Tag: finding (no maintainer decision). Date: 2026-12-04. Exact times: UNKNOWN. Related: `#1240`, `#282`, `#195`, `#1264`, `#931`, `Agents/Findings-2026-12-04-phone-batch-d.md`.

**Recorded.** SC-12 rows 1, 3 (CharacterJS) and 5 PASS, row 2 PARTIAL (in-page File substitute, DOM clicks at 360 px); SC-11 M3 PASS (an effect move adds one History entry), row 3 PARTIAL (IME doubling not reproduced), row 5 PASS, row 6 PARTIAL (D16 NOT RUN); #282 boot window recorded on the reload-after-attach route (not a true cold start); #195 six cycles (gaps 238-745 ms) all quit promptly; SC-12 row 3 PASS applies to the CharacterJS field here; #1264 row 2 PASS; #931 NOT RUN (no CDP Input driver). **Candidates for the maintainer, not decided:** the sticky Error toast with no auto-dismiss, the field labels not spoken on explore focus (Lua, CharacterJS, 배경 HTML), and a transient wrong alert sentence (25 rounds) before the 5-errors sentence on the error-cap path.
