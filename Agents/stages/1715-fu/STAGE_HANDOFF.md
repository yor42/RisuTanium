# #1715 follow-up: STAGE_HANDOFF (2026-12-11)

**Completed:** measurement-only PR (`Refs #1715`, the issue stays open): `Agents/Findings-2026-12-11-1715-clicktovisible-longtasks.md`, `Agents/mc/1715-fu.md` (MC-10480, MC-10481), this file. No application code.

**What was decided/learned (architectural):** nothing decided. Findings: heavy-chat click-to-visible 2.4 s cold / 1.9 s warm (painted, sidebar tap; Note 9 phone 1); the 1.0-1.3 s long tasks (two per heavy send, 12 of 12 sends) are script-bound chains of per-message Lua edit calls and display processing, Lua wasm about 41 % of main-thread samples in a send (TL-1's 16 % used the wrong denominator); an open is Svelte flush, sanitize and message display, Lua about 1 %.

**Changed files:** the three documents above only. Raw data stays in `%TEMP%\risu-b715\1715fu\` (not committed).

**Tests:** none (docs-only; CI skips Markdown and `Agents/**`).

**Unresolved / limits:** the open probe reads `innerText` per frame, inflating post-open busy sums (not reported); cold-from-home n = 1; profile runs not aligned to LoAF entries; function roles inferred from minified chunk text.

**Proposed follow-up tickets (not filed; the maintainer decides):**
1. Yield between per-message Lua edit calls (`editOutput`/`editDisplay`, 1.5-2.1k calls per send) so each 1.1 s chain becomes short tasks; Tier 1-2, needs a before/after profile on the same fixture. Touches the Lua trigger runner (critical-contract review if it changes call order or commit timing).
2. Read the per-message edit call sites and decide whether unchanged messages are recomputed each send (cache or skip); investigate first (investigator), no code yet.
3. Re-size TL-3 (Lua Worker, #1651) with Lua at about 41 % of send main-thread samples and the JS glue at 26 %: Worker for the VM alone versus VM plus glue; measure the structured-clone cost per call.
4. Chat-open path (2.4 s cold): profile-led look at sanitize (DOMPurify) and message display processing for a 400-message chat; includes a lighter probe (no `innerText`) to re-measure click-to-visible and a home-screen cold-open repeat (n >= 3, needs a state with no restored chat).
5. Attribute the unexplained 1.1 s of the click-handler long frames (LoAF lists about 0.1 s of scripts): align the profile clock with `performance.now()` and match entry by entry.

**Device rows owed:** none (the rows ran: phone 1, lease `r1715fu-n9`, released clean by the reset helper's end step).

**Next stage:** none scheduled; starts only after the maintainer is asked.
