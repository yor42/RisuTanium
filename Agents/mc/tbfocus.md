# MC entries for #372 (tbfocus session, block 12100-12109)

## MC-12100: tbfocus, 2026-12-15: #372 is parked as a known limit; no native accessibility-focus bridge

**What the maintainer chose.** After Note 9 reps (two baselines, five web-layer interventions in six reps, one swipe) showed TalkBack's accessibility focus null in every reading after the import preflight picker return and never on Cancel, the maintainer chose to park #372 as a known limit (not a Tier 2 native bridge, not announce-only with the issue left open). Applies the 2026-11-28 issue ruling ("if no web-layer option moves focus, choose between announce-only, a Tier 2 native bridge, or park after the evidence").
**Evidence.** `Agents/Findings-2026-12-15-372-talkback-focus.md`.
**How to apply.** Do not retry web-layer focus tweaks for this symptom. A future native bridge needs its own Tier 2 ticket and a new sighting.
