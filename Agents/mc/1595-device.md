### MC-9670 — #1595 device: statics reuse hold measurement on Note 9 phone 2, 2026-12-08
- Tag: measurement, #1589, #1612, #1595, MC-9519, MC-7895

**Ruling.** Measured on a scratch build (current main with #1612, plus `claude/1581-s1` head `6922716be`, plus the seeding patch and a timing probe), Note 9 phone 2 only, synthetic data. Unchanged-pass `splitFinishFixedMs` medians (n=12) at 0 / 2,000 / 8,500 / 15,000 / 29,960 daily keys were 1.5 / 1.5 / 1.3 / 1.5 / 1.4 ms (D1 before #1612: 1.8 / 46.3 / 112.8 / 153.2 / 224.9 ms). Numbers and method are in `Agents/Findings-2026-12-08-1589-statics-device.md`. No acceptance judgement is made here.

### MC-9671 — #1595 device: per-turn and verify-pass numbers, 2026-12-08
- Tag: measurement, #1589, #1612

**Ruling.** One chat turn through the mock route cost summed fixed ms of 1.4 / 34.7 / 73.3 / 189.3 / 437.8 over the statics-writing passes at 0 / 2,000 / 8,500 / 15,000 / 29,960 keys, with 290 to about 928,000 statics bytes written per pass (1 or 2 such passes per turn). The first plan at least 60 s after the last full read cost 2.7 to 248.7 ms fixed (fresh profile), about the pre-#1612 unchanged-pass figure. All of these are n=1 per count.

### MC-9672 — #1595 device: effect 6a and install-over, 2026-12-08
- Tag: measurement, #1589, #1595

**Ruling.** Effect 6a (the generic top-level deep snapshot in `dbChangeEffects.svelte.ts`) ran about 28 to 207 ms per run, of which the `statics` snapshot was 0.2 to 187 ms, growing with the key count; it re-ran after unrelated settings writes as often as after statics writes and is outside the save-pass meter (n=1 per condition). Installing the measurement APK (and the older D1 APK first) over an existing install with 29,960 seeded keys left members (29,960), day-value sum (149,805,460) and usage keys (29,963) unchanged.

### MC-9673 — #1595 device: not run and incidents, 2026-12-08
- Tag: measurement, disclosure

**Ruling.** Not run: PC leg, phone 1, Tab S9, any release-signed build, real-finger turns, long or streamed replies, CPU-zone thermal gating, repeat turns or verify windows (n=1). Incidents: phone 1 left `needsReset` after a lease detour and phone 2 released `needsReset` after `pm clear`; one runner printed a lease token (lease released since, token dead); an early window-template bug and a guard refusal for an unlisted own port were fixed and rerun. The source-scan tests were not run because the PR is docs-only.
