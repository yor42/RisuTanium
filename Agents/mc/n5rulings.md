### MC-13330 — #2260 N5-Q1: Utility and Hybrid stay hidden on Node-hosted pages until a runner exists, 2026-12-18

- Tag: maintainer ruling (AskUserQuestion, recommended option selected). Date: 2026-12-18. Related: MC-3370, `Agents/stages/2260/INVESTIGATION.md` section 8 (Q1).

**Ruling.** Question: "Should Utility and Hybrid be offered on Node-hosted (browser) pages? Today MC-3370 hides them there." Selected: "Keep hidden until a runner exists (Recommended)": nothing changes for browser users; reopen when a server-side or headless runner is chosen. MC-3370 stands.

**Open.** Which runner, if any, is chosen is not decided; the question is reopened when one is.

### MC-13331 — #2260 N5-Q2: a headless Chromium on the server host counts as a page under MC-9732, 2026-12-18

- Tag: maintainer ruling (AskUserQuestion, recommended option selected). Date: 2026-12-18. Related: MC-9732, `Agents/stages/2260/INVESTIGATION.md` section 8 (Q2).

**Ruling.** Question: "If a headless Chromium runs on the server host as the runner, is that 'a page' or 'a server process' under MC-9732 (scripts run in the page's Worker, never in a server process)?" Selected: "Counts as a page (Recommended)": existing page code, script and key rules apply unchanged; the server only hosts the browser.

**Open.** Whether a headless runner is built is not decided (see MC-13330).

### MC-13332 — #2260 N5-Q3: unattended Node-hosted runs take model keys only from the enrolled page's saved settings, 2026-12-18

- Tag: maintainer ruling (AskUserQuestion, recommended option selected). Date: 2026-12-18. Related: `Agents/stages/2260/INVESTIGATION.md` section 8 (Q3).

**Ruling.** Question: "Where may an unattended Node-hosted run get its model keys? /api/env-secret currently returns RISU_*_KEY and _TOKEN to any enrolled client." Selected: "Keys from the enrolled page's own saved settings only (Recommended)": no new key store on the server; the runner uses what an enrolled client already holds.

**Open.** Whether `/api/env-secret` itself changes is not decided here.

### MC-13333 — #2260 N5-Q4: Raspberry Pi measurements for the Node runner wait until a runner design exists, 2026-12-18

- Tag: maintainer ruling (AskUserQuestion, recommended option selected). Date: 2026-12-18. Related: `Agents/stages/2260/INVESTIGATION.md` section 8 (Q4).

**Ruling.** Question: "Which hardware should the Raspberry Pi measurements for the Node runner use?" Selected: "Pi 4 class later, skip now (Recommended)": defer Pi measurement until a runner design exists; PC numbers are best-case lower bounds and say so.

**Open.** The Pi hardware is not chosen beyond "Pi 4 class later".

### MC-13334 — #2260 N5-Q5: #2235 counts as resolved for investigation; any second store2 writer is re-checked at its own Gate 1, 2026-12-18

- Tag: maintainer ruling (AskUserQuestion, recommended option selected). Date: 2026-12-18. Related: MC-13206, `Agents/stages/2260/INVESTIGATION.md` section 8 (Q5).

**Ruling.** Question: "#2235 merged with limits L1-L4 and one open item N1. Does that count as resolved for MC-13206 (no added storage writers until #2235 is resolved)?" Selected: "Resolved for investigation, re-check at implementation (Recommended)": design and spike work may proceed; any actual second store2 writer is re-checked against L1-L4 and N1 at its own Gate 1.

**Open.** L1-L4 and N1 are not declared fixed or accepted by this ruling.

### MC-13335 — #2263: a Hybrid question that waits for the user also appears over Home, as Utility's does, 2026-12-18

- Tag: maintainer product ruling (AskUserQuestion, recommended option selected; extension of MC-10639). Date: 2026-12-18. Related: MC-10639, #2219 (PR #2261), follow-up ticket #2263.

**Ruling.** Question: "Hybrid runs now show a Home run card (#2261). Should Hybrid questions that wait for you (a token-cap question or a tool approval) also appear over Home, as Utility's token-cap question does under MC-10639?" Selected: "Yes, same as Utility (Recommended)": a waiting Hybrid question appears over Home so a hidden run is not stuck unseen; Stop and answer stay available.

**Open.** Implementation is the follow-up ticket #2263; nothing is built by this entry.
