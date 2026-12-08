### MC-9810 — #1619 S1 device row: eager bytes are measured from the build, not from the page's resource list, 2026-12-09

- Tag: ticket-session measurement ruling (no product choice). Related: `Agents/Findings-2026-12-09-1619-s1-device.md`, MC-9770.

**Ruling.** A boot reads 237 JS resource entries because the page's Resource Timing buffer holds 250 entries by default; later requests (the saved locale table) are not recorded. T0a's 236 may be capped the same way and is not compared with 237. Eager bytes for T1 and T2 come from `index.html` modulepreload plus the entry chunk of three `vite build`s (`VITE_RISU_MEASURE=1`) of the state before T1-T3, after T2 and T3, and after all three; request counts are not compared across builds.

### MC-9811 — #1619 S1 device row: T1 first-paint language is proved by the absence of an English Home state, 2026-12-09

- Tag: ticket-session method ruling. Related: PLAN.md A3, MC-9725.

**Ruling.** Because the locale chunk's own resource entry is not visible on device (MC-9810), the device row polls the page text from attach and records every state change in three cold boots with the saved language set to Korean. Pass condition: the full Home text appears only in Korean and the English Home strings never appear. The load-order claim itself stays with the unit tests.

### MC-9812 — #1619 S1 device row: T3 has no phone baseline and is reported without a verdict, 2026-12-09

- Tag: ticket-session scope ruling (no product choice). Related: `#1627`, F9 of the bottleneck hunt.

**Ruling.** No pre-T3 APK was built; the phone profiles show the post-fix `getComputedStyle` share (0-1.2 ms of 1.9-6.2 s busy). The finding says "measured at a negligible share" and names a pre-T3 APK row as the way to prove an improvement, instead of comparing with the PC 4x figure as if it were a baseline.
