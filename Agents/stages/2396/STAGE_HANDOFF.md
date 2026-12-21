# #2396 stage handoff

## Stage 1: sizing (PR #2400, merged)
See SIZING.md, TRACE-js.md, TRACE-native.md. Key finding: the restore already started the foreground service (busy token) and a screen hold; whether the service ran in the measured stalls is UNMEASURED.

## Stage 2: guard B+G (branch `claude/rtbguard`, Tier 1)
Refs #2396, #2111 (no closing keyword; the Note 9 probe pass and any C/D decision follow). MC-14020..MC-14023 in `Agents/mc/rtbguard.md`.

Changed: `inFlightWork.ts` (new `restore` kind), `busyActions.ts` (`backupLoad` takes a `restore` token, 24 h ceiling), `keepAliveService.ts` (restore title, hidden line on `visibilitychange`, limit line after the system timeout and the next show), `en.ts` + 7 locales (3 keys), tests `keepAliveService.test.ts` (new describe) and `busyActions.restoreToken.test.ts`. No native (Kotlin/Rust) change, no persisted state, `restoreKeepAppInFront` untouched.

Tests: red on the base, green after (restore-title, hidden line, limit line, token 2 h gap); localeParity 7/7. Mutants/pnpm check/Gate 2 and device rows: see PR.

Not done (by ruling): partial wake lock (C), audible page (D), resume cursor (E), native loop (F). Unresolved: P1+P2 on a leased Note 9 with this build; P3..P8 are the other session's.

Gate 2 (fresh adversarial-reviewer, dispatch rtbguard-g2): [EDITORIAL], no substantive finding. E1 (vacuous test for the `includes('restore')` guard) fixed and killed by a mutant (unconditional `systemLimited = true` now fails it). E2 (the flag clears only when nothing is in flight, so a second restore overlapping a long reply after a time-limit event may show the limit line) accepted as a cosmetic limitation. Not tested: v1-host title, restore begun while hidden (by reading both work). cn/zh-Hant hidden line is slightly more definite than en; maintainer may edit.

## Stage 3: audible restore, option D (branch `claude/rtbaudible`, Tier 2)
Refs #2396, #2111. MC-14140..MC-14143 in `Agents/mc/rtbaudible.md`; follow-up #2430 (hidden/boot restores).
Changed: new `src/ts/android/restoreTone.ts` (counted holds, one shared element, Android-only, failures swallowed, pagehide releases); `busyActions.ts` (`backupLoad` takes the tone beside the screen hold, released in `end()` and the test reset). No copy, locale, write path or format change.
Tests: `busyActions.restoreTone.test.ts`, `restoreTone.wiring.test.ts`; red on a no-op stub (assertions), green after.
Gate 1: [EDITORIAL] (5 findings folded in). Device rows and Gate 2: see PR.
Device rows (2026-12-21, Note 9 phone 2, build D = head 47476cb5): see `Agents/Findings-2026-12-21-2396-rtbaudible-device.md`. Writes never stopped hidden or screen-off; notification text, focus release and a `.bin` tone check read; no no-tone control on that phone.
