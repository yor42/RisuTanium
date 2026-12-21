# Maintainer answers, 2026-12-21 (lane A)

MC block 14280..14289 (14286..14289 unused). Source: maintainer replies in the lane A session of 2026-12-21, after the autonomy reconciliation (Agents/Findings-2026-12-21-autonomy-reconciliation.md) and MC-14240..14244 (Agents/mc/autonomy.md).

### MC-14280 - Iris v2 plan Q3: attached modules are implicitly in the assistant's read scope; later the agent may open and edit modules with user consent, 2026-12-21

Kind: product ruling

- Tag: decisions. Answers the open Iris plan Q3 (#2374/#2375): modules attached to the target are implicitly in scope for the assistant's reads. Direction: a later stage lets the agent open and edit modules too, always with the user's consent per apply (propose-then-apply, MC-13890/MC-13892 stand). The build timing of module edits is a later stage of #2375; E1b (module/preset/enabledModules reads, MC-14100) now has its scope answer and must merge before E3 advertises the feature.

### MC-14281 - A "notify" exception outcome may post a system notification; amends MC-14040, 2026-12-21

Kind: product ruling

- Answers MC-14244 item 1. A schedule whose exception policy is set to notify (MC-14242) may post one system notification per outcome. MC-14040 ("no system notification", MC-13590) stands for the default; outcomes show as an in-app toast plus the last-outcome line unless the schedule chose notify. Applies when the `onException` member ships (S3b of the Node design, #2454; Scheduled runs tool-bearing stages).

### MC-14282 - Iris is out of unattended-run scope for now, 2026-12-21

Kind: scope cut

- Answers MC-14244 item 2. Deferred, not refused ("Not in this ticket, build later"): unattended Iris app-data writes. MC-13890 Q17 (scheduled and sub-task runs never advertise app-data write tools) and MC-13892 Q5 (every apply is a user tap) stand as they are for now. Follow-up: #2461.

### MC-14283 - A Node assistant's dedicated server-side workspace is a server-owned folder, 2026-12-21

Kind: product ruling

- Answers MC-14244 item 3. The workspace is a server-owned folder (not a virtual store workspace, not a user-granted folder). Sizing and build: #2457 (before or inside S3b #2454). Node file tools address it; device-local, not carried in .bin/.rtb.

### MC-14284 - Node always-on build tickets filed; #2396 closed as shipped; #2111 stays open, 2026-12-21

Kind: scope cut

- Filed from the D0 design (#2395): S0 #2449, S1 #2450, S2 #2451, S3a #2452, S4a #2453, S3b #2454, S4b #2455, S5 #2456, workspace #2457, ledger pruning and approval audit #2458, web push for waiting approvals #2459 (d0design-P4 scope cut), Utility/Hybrid-on-Node readiness #2460, unattended Iris writes #2461. Order S0, S1, S2, S3a, S4a, (#2414 merged), S3b, S4b, S5; each stage plan accounts for MC-14240..14243. #2396 was closed by hand on the maintainer's instruction as shipped (option D #2431 plus B+G #2401); #2111 (slow restore rate on the Fold 7) is not resolved and stays open. Follow-ups #2430 (hidden/boot-started restores) and #2462 (probes F-P1/F0).

### MC-14285 - Option E (resume cursor) deferred, 2026-12-21

Kind: scope cut

- "Not in this ticket, build later" (maintainer). The sizing packet found E does not fix the hidden stop. Deferred part: a resume cursor after a process kill (Tier 2 critical, new durable state, MC-350). Follow-up: #2463.
