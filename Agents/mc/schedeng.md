# MC entries from schedeng (scheduled-run engine, #2345)

Block MC-13930..MC-13939 (lane A). Lane A folds this file into Maintainer-Context.

### MC-13930 — A scheduled-run notice is shown at least once; a crash may repeat it, never lose it, 2026-12-20

**Maintainer ruling.** Asked what happens if the app is killed between showing a run's failure notice and marking it shown, the maintainer chose "Show again (Recommended)". The engine shows, then marks. A crash in that window can show one outcome twice; it never loses one (sizing D1).

### MC-13931 — Only failed, skipped and missed outcomes are reported; done is not, 2026-12-20

**Maintainer ruling.** Asked which outcomes get a notice, the maintainer chose "Failed, skipped, missed (Recommended)". A finished run is not reported, since the reply is the signal. The engine filters `done` out of the native path too, which today emits it at boot (sizing D5, F-N2).

### MC-13932 — The switch may be turned on before the Android host answers; the engine exposes a typed runner status, 2026-12-20

**Maintainer ruling.** Asked whether the switch may go on while the host has not answered or gave up, the maintainer chose "Allow, expose a status (Recommended)". The switch writes on. The engine exposes a typed runner status (waiting for host, running, gave up, no host) for the UI ticket (#2393) to show (sizing D7).

### MC-13933 — A set-back clock stays a documented limit; no floor reset on re-confirm (L3), 2026-12-20

**Maintainer ruling.** Asked whether Edit or Turn on again should let a stalled run resume after the clock was set back, the maintainer chose "Documented limit, no change (Recommended)". The run waits until the clock catches up and the existing `clock-changed` event tells the person. No new port op, no Kotlin change (sizing D4).

### MC-13934 — Session decisions on the smaller sizing questions, 2026-12-20

**Orchestrator record** (not maintainer rulings; each takes the sizing recommendation and is open to change). D2: at most two unshown reports per run (the latest outcome and one `prior`); a third pushes the oldest out, delivered once best effort. D3: unshown reports of a deleted run are dropped silently (the scan is keyed by existing run ids). D6: a failed ack never blocks a run; the report stays pending and is retried on the next load. D8: this ticket adds no system notifications; outcomes stay typed events (MC-13590).

### MC-13935 — Runner status values: running means boot ended with a port; a failed registration or boot is gave-up, 2026-12-20

**Maintainer rulings** (two answers, recorded together). Asked what the status values mean, the maintainer chose "Running = boot done (Recommended)": `no-host` only without the Tauri store, `running` once boot ends with a claim port on desktop and Android alike, and background ability is read from the port kind. Asked what a failed native registration or a throwing boot shows, the maintainer chose "gave-up (Recommended)": a typed `gave-up`, with no silent fallback to the state-file runner (sizing D7, plan O1 and O3, Gate 1 F4).

### MC-13936 — Entries written before this build may show up to two old outcomes once, 2026-12-20

**Maintainer ruling.** Asked about entries with no shown mark, the maintainer chose "Accept (Recommended)". The first boot of this build may show up to two stored outcomes per run once. No cutoff member is added (plan O2).

### MC-13937 — Device rows DV-1..DV-6 stay with the UI ticket; nothing can fire until the switch is unlocked, 2026-12-20

**Orchestrator record** (not a maintainer ruling; follows MC-13591 and MC-13670). The run switch is a disabled checkbox until #2393 and there is no production report listener, so no run can fire on a device and no report can be shown. Hand-seeding state was ruled out (MC-13591). The rows (DV-1..DV-6, definitions in `Agents/stages/2193/DESIGN.md`, plus switch-off in flight and a native-owned outcome with the page closed) move to the first session after #2393 merges. The engine exposes what they need: events, `runnerStatus()`, `activeClaimPort()`, and the `reported` member of the ledger entry. A native row needs its own Wi-Fi grant (MC-13804 covered PR-B only); DV-5's Stop notification is UNVERIFIED.
