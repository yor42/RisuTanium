# Findings 2026-12-11: the 360-390 ms "IDBRequest.onsuccess" task at about 1.5 s (#1731, ticket A of #282)

Docs only. Refs #1731; no application code changed, no maintainer decision, no MC entries. Raw files stay in `%TEMP%\risu-1731\run\` (not committed): `prf-1..3.json` (marks, long tasks, LoAF, timer gaps), `prf-1..3.cpuprofile` (CPU profile, 1 ms sampling, from attach to page time 3.6 s) with the source text of every chunk the profile names (`prf-N.cpuprofile.<chunk>.js`), `an*.mjs` (analysis scripts), `resultA.md`, `resultB.md`. Labels: MEASURED = read from those files; INFERENCE = reasoned.

## Conditions

- Phone: Note 9 phone 2 (`2ac80128013f7ece`), lease `r1731-a`, Wi-Fi off, synthetic 485-character profile `m2-mix18k.bin` imported through the first-run restore (phone 1 was held by #1715). Build: the MEASURE release APK of origin/main `340202b1d` (unsigned sha256 `F0406929...C56E`, re-signed `5EE7ED32...C0EE`) from #282, so the code is the one #282 measured; main has moved since; this finding is about that build.
- Method: three cold starts (`am force-stop`, `am start -W`), one WebSocket to the original page, `Profiler.start` right after the first evaluation (page time 415-473 ms), stop at 3.6 s, the probe of #282 for long tasks, LoAF and marks. All three landed on Home. The page-time axis of a profile is the profile time plus the start offset (`profileStartPage`, 473 ms in start 2). A profile slows the page a little (the long tasks here sit 0.3-0.4 s later than in #282's unprofiled starts on phone 1; phone 2 is another device), so durations are upper bounds on the unprofiled ones.

## 1. Result

MEASURED, all 3 starts (page time, ms):

| | start 1 | start 2 | start 3 |
|---|---|---|---|
| LoAF `IDBRequest.onsuccess`, `sideStoreConfig-*.js` char 12746: start / duration / blocking | 1900 / 432 / 380 | 1907 / 433 / 381 | 1985 / 424 / 370 |
| marks `vault-wait-start` -> `loadedStore-set` (start 2) | 1888 -> 1909 | | |
| mark `home-first-frame` (start 2) | 2395 | | |

The task starts at `loadedStore-set` (within 2-5 ms) and ends 55-77 ms before `home-first-frame`. Its callback is localforage's `keys()` cursor: character 12746 of the `sideStoreConfig` chunk lies in `ge(e)` (`openKeyCursor`, `a.onsuccess` pushing keys, and `e(o)` when the cursor ends), and nothing else in the chunk sits there.

**What the 430 ms is.** The CPU profile of the task window (profile time 1434-1880 ms, 446 ms busy, start 2) holds no read and no deserialisation. The localforage frames in the task window total 1.1 ms; across the whole 0-3.6 s window each call site is 1-5 ms. The task's time is Svelte flush work: the microtask continuation of the settled boot promise runs `loadedStore.set(true)` and then Svelte's `flush` mounts the whole Home tree synchronously (`ae -> Pt -> flush -> #m -> bn -> ti -> Zr` frames in the `shared` chunk hold 359-365 ms of the 446 ms). Largest self times in the window (ms): `se` in the entry chunk 53 (`SidebarRail.svelte`'s viewport read, called at mount from the rail binding: it reads `scrollTop` and `clientHeight` and calls `he`/`_e`, a forced style/layout inside the mount), garbage collection 21, `Oe` in the entry chunk 11-41 (a per-cell loop over a `cV` shape/shader table, likely the ambient or card effect), the `database.svelte` getter chain `h/i/s/r` 41 inclusive plus a `lang` getter 9 self, Svelte's own `Zr`/`get`/`yt` about 14 each. Inclusive: the page switch frame (`index:105`) 115 ms, `UU` (the Home root component) 72, `sideStoreConfig`-chunk code 1.1 ms.

So the "IDB callback" is only the entry of the task. The vault wait (`applyStaging` -> `applyRestoredKeys`: `store.keys()` of the empty `risutanium-restored-keys` store, then `unwrapAllForBoot`) settles inside an IDB cursor `onsuccess`; `beginVaultBoot` resolves `loadedStore` there, and the code awaiting it (bootstrap sets `loadedStore`, which mounts Home) runs in the same task. LoAF therefore attributes the Home first render to the IDB callback. INFERENCE for the exact chain (`vaultReady` resolution order); MEASURED for the timing (task starts 2-3 ms after `loadedStore-set`) and for the content of the task.

## 2. Decision

Nothing to defer or shrink on the read side: the read is an empty key listing of about 1-2 ms. The fix would be on the render side (the first Home mount, about 0.43 s in one task), which is UI work, not a small change here: it needs a choice of what Home may mount after the first frame (the rail's viewport read, the ambient effect, the grid) and a first-frame/layout check on the device. It touches no persisted format, read order, durability or boot repair, so it needs no maintainer ruling, but it is not the bounded fix the ticket assumed. No code is built under this ticket.

## 3. Follow-up proposals (none filed)

| # | Ticket | Tier | Why |
|---|---|---|---|
| F1 | Split the Home first mount: mount the shell and the first row of the grid in the `loadedStore` task and the rail and the rest after the first frame; check the `SidebarRail` viewport read (`scrollTop`/`clientHeight` reads at mount) for a forced layout that can wait for the first frame | 1-2 (UI mount order; a first-frame check) | The 0.43 s task is the largest on the path after module evaluation; 53 ms self in the rail's viewport read plus layout, 21 ms GC |
| F2 | Attribute the 11-41 ms `Oe` loop (which component, which condition) and skip it until after the first frame | 1 | A per-cell loop in the first render |
| F3 | The `vaultReady`/`loadedStore` chain: if a render must not share a task with an IDB callback, yield once (`scheduler.yield`/`setTimeout 0`) before `loadedStore.set` so the callback ends first and the long task is only the render | 1 | Does not shorten the render; improves attribution and lets input run between the callback and the mount (not shown) |

## 4. Limits

One phone (phone 2, 485 characters), one build revision, n=3, profiled (a profile slows the page). Function names are minified; they were mapped to source by the chunk text the profile names and by `SidebarRail.svelte` (the `purple-700/20` colour map and the viewport-read function), not by a source map. `Oe` and the exact component of the `se` frame beyond that were not identified. The causal chain of the promise resolution is read from code and timing, not from an async stack trace.
