# MC entries from homecard (#2219, Home run card for Hybrid runs)

Block MC-13270..MC-13279; this file uses MC-13270. Lane A folds it into Maintainer-Context. Stage handoff: `Agents/stages/2219/STAGE_HANDOFF.md`.

### MC-13270 — The Home run card takes the Home's mode; a Hybrid Home shows a live Hybrid run, 2026-12-18

- Tag: **ticket-session implementation decision** under MC-12834 (Hybrid parity with Utility on Home). Related: MC-12830..MC-12837, MC-12894, MC-10639, #2219, #2150.

`HomeRunCard` takes a required `mode` prop (`utility` or `hybrid`) and shows only a run (or send being prepared, or compaction) of the open conversation in that mode. `HomeUtility` passes `utility` and `HomeHybrid` mounts the card with `hybrid`. Test ids follow the mode (`hybrid-home-run-card`, `-open`, `-stop`); the Utility ids are unchanged. No new strings: status, step and Stop reuse the Utility copy. Stop calls the same `stopUtility`. A Hybrid question surfaced over Home would extend MC-10639 and is not done here.
