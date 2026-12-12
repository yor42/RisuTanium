# Stage handoff: device batch devbatch-1212 round 2, 2026-12-13 (docs only)

PR from branch `claude/devbatch-1212-r2`, "Refs #1726, #1709, #1860, #1899, #1859, #1762, #296, #349" (no closing keyword).

## Completed
- Two builds of origin/main `71ae287a4` (RS bench `22CAE828...52FE`, debug `B6E965F4...C5C2`) under one build lease; four runs B1..B4 on Note 9 phone 2 (lease `db1212r2-n9`, ended clean). Results: `Agents/Findings-2026-12-13-devbatch-round2.md`; evidence `evidence-r2/`; MC-11383, MC-11384 in `Agents/mc/devbatch-1212.md`.

## Changed files
`Agents/Findings-2026-12-13-devbatch-round2.md`, `Agents/mc/devbatch-1212.md` (appended), `Agents/stages/devbatch-1212/STAGE_HANDOFF_R2.md`, `Agents/stages/devbatch-1212/evidence-r2/**`. CI skips `Agents/**`.

## Unresolved
- Round 3 (lane A order): at-scale `.rtb`/`.bin` rows (#1634 S-A/S-D/S-E, #1786 D1-D5, #1740 re-measure against 418 ms, DV11) with regenerated fixtures and ONE maintainer-assisted Save-tap session; then plain-HTTP rows (#1798, #1795 D3). Add #1956 (20k-asset Additional Assets table) and #1964 (library sort) to the round 3 MEASURE build, which must come from an origin/main containing #1968 and #1969.
- DV-s5h UI-save half NOT RUN; #296 DV2b notice text not read.

## Next
Round 3 starts with a MEASURE build and fixture generation; lane A assigns the maintainer session for Save taps.
