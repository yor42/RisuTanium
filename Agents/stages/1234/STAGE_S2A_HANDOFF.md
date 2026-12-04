# STAGE_S2A_HANDOFF #1234 PR A (staged open of the headers)

PR: from `claude/1234-s2a` (Refs #1234, no closing keyword). Base origin/main add410f1f. Decisions: MC-7590..7591 (`Agents/mc/1234-s2a.md`); plan MC-7570..7573.

## What changed
- `frameStager.ts`: option `endFrame` (read after each step; true ends the frame loop, more work still requests the next frame).
- `StudioPresetTemplate.svelte`: `OPEN_WAVE` 16; item-positional `opening` set (remapped on move/remove); `openWave()` self-registers opened positions in `deferred`/`colourPending`; `stageStep` runs waves, then bodies, then colour; `toggleAll` collapse branch `allOpen || opening.size > 0`, Stage 1 path for 16 or fewer closed; `toggleOpen` drops the position from `opening`; label/icon follow the same condition. No card, LongTextField, `en.ts` or storage change.
- Tests: staging suite C1-C24 adjusted, W1-W20b added (each titled reproducer or guard); `frameStager.test.ts` S-1/S-2. Spec `docs/design/studio/PRESET_TEMPLATE_SPEC.md` 4.2.

## Evidence
- Gate 2 (fresh native Sonnet adversarial-reviewer): [APPROVE], two EDITORIAL notes (W15 covered by C11; cosmetic label on stale-only `opening` during a drag, plan risk 11). Reviewer re-ran M19, M22, M26, M33 mutants: each killed.
- Coder (not evidence): new reproducers fail on origin/main code (20 failed of 58 incl. guards whose expectations changed); mutants M19-M35, M38-M40 killed.
- Orchestrator runs: 184 files / 4301 tests across Studio, source-scan set (areaParts, StudioPresetAdvancedForm.provider, localeParity, fieldRegistry, studioTokens, frameStager) pass except one GreetingCards window test that timed out at 20 s under load and passed alone (4/4); svelte-check 0 errors.
- Stage 0 (PC, diagnostic, base add410f1f; `%TEMP%\risu-b715\1234-s2a\stage0-report.md`, not committed): `content-visibility:auto` + `contain-intrinsic-size:auto 44px` halves the 4x first-frame task (about 200 to 72 ms) but not the click task (script flush 45-120 ms), largest first task about 198 to about 101 ms, and it changes the closed-list scroll extent until cards render: staging stays. The header-open flush is 60-75% chevron icon swap (`{#if open}` ChevronDown/Right in StudioPromptItemCard); the plan's chevron lever needs a ruling and a Gate 1 addendum (PR B territory), not done.

## Device
See the S12 section appended by the session (Note 9, NORMAL build, rule R by phase, MC-7590).

## Unresolved
Bar outcome under rule R; chevron lever decision if S12 misses on body/colour-phase gaps; PC 1x/6x before/after owed (diagnostic).

## Device: Note 9 S12 (phone 1, NORMAL release build of 7c5f80afb, APK sha256 E4F1176A9EAD42521E8D38F6EAFAB19FB310F8D3FF16CDFB082DF82A213FD4D0, test key; runner result `%TEMP%\risu-b715\1234-s2a\s2a-d1-result.md`, not committed)
Setup: fresh profile, 112 plain cards, all collapsed per run, raw `adb input tap`, rAF sampler with expanded/textarea/overlay counts, longtask observer. Leases: android-build then note9 phone 1; reset helper `end` released clean; Wi-Fi off throughout; battery 28.2-28.4 C.

| Run | Wave-phase largest | Body/colour largest (offset) | Body/colour second | First longtask | Tap to 112 expanded | Tap to last body | Tap to last overlay | Collapse all gap (record only) |
|---|---|---|---|---|---|---|---|---|
| 1 | 41.1 ms (click-frame gap 64 ms longtask) | 157.8 ms (5970.7, colour phase; longtask 152) | 69.7 | 64 ms at 14.5 | 224.0 ms | 3765.9 ms | 6273.5 ms | 162.6 |
| 2 | 58.4 ms | 358.8 ms (8709, after last overlay; longtask 286) | 94.8 | 51 ms at 7.3 | 238.4 ms | 3954.1 ms | 6214.3 ms | 187.5 |
| 3 | 47.6 ms | 77.8 ms | 75.3 | 62 ms at 226.6 | 199.2 ms | 3625.5 ms | 5822.0 ms | 162.9 |

(Orchestrator classification by rule R from the saved frame lists; wave gaps are the 7 frames whose expanded count changed, offsets of run files are frame-end times.) Gaps over 50 ms: 6 / 17 / 13. All 112 expanded within 199-238 ms; final counts [112, 107, 107].
- Reading under rule R (MC-7590): wave-phase clause met in all 3 runs (max 58.4 ms against 120 ms; the first task fell from 174-206 ms to 51-64 ms). Body/colour-phase clause: runs 1 and 2 miss (157.8 and 358.8 ms), run 3 passes; two misses in the first three runs = fail, no runs 4-5. This is the PLAN-3 PR B trigger (body/colour outliers recur); per the ticket brief the session stops and reports to lane A; PR B is not built. The 358.8 ms gap in run 2 lies after all counts were final; its cause is unknown (sampler polls ran then; run 2 of batch E also had an unexplained mid-stage 300 ms outlier).
- Left on the phone: Studio (preview) switch on, character "Unnamed", preset P-E1234 with 112 items (no pm clear).
