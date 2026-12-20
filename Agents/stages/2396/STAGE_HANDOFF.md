# #2396 stage handoff: sizing packet (branch `claude/rtbguardsize`)

Refs #2396, #2111 (no closing keyword). Docs only; no application code, no device touched. Base `origin/main` `c482f7915`.

## Completed

- `SIZING.md`: mechanism, options B to G with tiers, probe rows P1 to P8, six product questions. `TRACE-js.md`, `TRACE-native.md`: the two investigator traces (source-only).

## Key finding

The restore already starts the keep-alive foreground service (busy token) and a screen-on hold (#2145). Whether the service ran in the measured Note 9 and Fold 7 stalls is UNMEASURED; the foreground service does not by itself keep a page running.

## Next stage (after the maintainer answers lane A's questions)

1. Note 9 probe pass P1 to P5 (device session), then choose C or D from the evidence.
2. Tier 1 ticket B+G (restore-specific notice, 2 h token gap, hidden-state line, 8 locales) can start without waiting for the probes.
3. No MC rulings were made in this session; no `Agents/mc/rtbguardsize.md`.
