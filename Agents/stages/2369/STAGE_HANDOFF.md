# Stage handoff: #2369 HV-TTS-03 assistant Voice editor and manual reply controls

Status: Gate 2 passed [EDITORIAL] at round 4.
- Rounds 1 to 3 were REJECTs.
- After round 3 a senior advisor chose the focus mechanism, and remediation round 3 built it.
- Gate 1 passed on the designer plan (`PLAN.md`; the first draft is `PLAN-r0.md`).
- The work is Tier 2 and lands as one PR. Base: 575e23cf7.

## What it is
- **Manager:**
  - `ManagerAssistantVoice` is a Voice section in `ManagerAssistantDetail`.
  - `ManagerVoicesDialog` is the device voices dialog, holding the connection and profile forms.
  - `ManagerVoiceConfirm` confirms a switch to a network destination or another origin (MC-13850..13854).
  - `src/ts/manager/voiceEdits.ts` writes `consent/voice-profiles.json` v1.
  - `allowPrivate` is set per connection.
  - The new parts are registered in `MANAGER_PART_NAMES`, `MANAGER_REACH` and themePack `areaParts`/`registries/manager`.
- **Typed-example preview:** `previewVoice` in `readAloud.ts`. It creates no chat, memory or run.
- **Utility:**
  - `UtilityReadAloud` is the per-reply Read aloud button for completed Hybrid replies.
  - `UtilityReadingBar` holds the global Stop and the owner-scoped Stop.
  - `readAloudState.svelte.ts` is the single owner of UI state and focus.
- **Speech modules** in `src/ts/process/utility/speech/`: `voiceAdapters`, `readAloudText` (trimmed first part; code and URLs dropped), `manualReader`, `readAloud`, `voiceView` and `voiceUiEntry`. They are loaded lazily, and module load is Node-safe (`speechNodeLoad.test.ts`).
- **Copy:** 113 `utility.voice.*` keys in all 8 locales, and localeParity passes. The copy says voices stay on this device (on a Node-hosted page, on the server) and that a restore does not carry them.

## Focus contract (adv1, binding for later work on these files)
- **R1:** one persistent button per reply.
- **R2:** an accepted start moves focus to the starting reply's button only when focus is on another read-aloud control.
- **R3:** before the bar or a notice is removed, focus inside it moves to its reply's button.
- **R4:** every move is synchronous at the state write, uses preventScroll and is skipped when the target is absent. There is no stored target and no focus code in a component.
- **`finish()` guard:** a reading that ends while another reply's start owns the UI posts no notice and no Stopped status (test T4).

## Decisions
MC-13910..13917 in `Agents/mc/hvvoiceui.md`, each with a Kind line.
- MC-13917 is a product ruling: speech credentials use the existing connections vault key, and #2369 stays keyless.
- The scope cuts are 13910, 13911, 13912 and 13916.

## Verification
- **Targeted suites:** `src/lib/Utility`, `src/lib/Manager` and `src/ts/process/utility/speech` pass, 1966 tests. svelte-check reports 0 errors.
- **Gate 2 reports:** reviewer mutants and probes are in scratch (g2r1 to g2r4).
- **PC desktop pass (Tauri debug build, synthetic data, CDP inside the app WebView):**
  - The Voice section at wide and 360 px, in LTR and RTL.
  - The dialog by keyboard: focus trap, Escape and focus return.
  - Device Test voice plays and Stop ends it.
  - The network confirm takes focus, and a cancel leaves the file unchanged.
  - The saved shape matches MC-13914.
  - The server Test voice sends no auth header.
  - Read aloud input drops code and URLs, and the bar fits at 360 px.
  - Not run: the repair path.

## Leftovers
- **Device rows not run (Note 9):** Web Speech and AudioContext in the Android WebView. The UI shows the device voice as unavailable when absent.
- **#2370/#2371 integration:** Read aloud is not wired to the merged segmenter (#2370) or player (#2371) (MC-13911). The owner-scoped device Stop waits on #2371 (MC-13916).
- **Keyed speech servers (MC-13917):** they use the existing vault key and have no follow-up issue yet. Tracked under #2373.
- **E4 (accepted limitation):** a Test voice that resolves after teardown is stopped in the same tick.
- **Tests not pinned (Gate 2 round 4 editorial):**
  - Mutant M11, the R2 notice clause for a start from another reply (probe N1).
  - Reviewer mutants A9 and A14.
  - These are non-blocking test additions for the next ticket on these files.
- **Engine leftovers:** those from #2367 and #2368 are unchanged.

## Next stage
- Wire Read aloud to the #2370 segmenter and the #2371 player, and replace the thin seam in `readAloud.ts`/`manualReader.ts`.
- Add the owner-scoped device Stop.
- Run the Note 9 device rows.
