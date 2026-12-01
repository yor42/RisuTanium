# #363 light-pack apply cost, re-measured on current main (2026-12-01)

Measurement session, PC only. Verdict: the light-pack premium no longer trips the plan tripwire (median increase of 50% or more) on current `origin/main`. No source change was made. The Note 9 row N9-D2 is not measured and stays owed.

## What changed since the issue was filed
D1's second judgement was an extra judge round. On `origin/main` at `4911bd741` the light proofs (`lightLabel(area)` per area, plus `POPUPS_LIGHT_LABEL`) are jobs in the same single `session.jobs(...)` request as the shape jobs (`judgeVariants` in `src/ts/themePack/apply.ts`), so they cost worker parse time and no extra round trip.

## Method
- Build: production `vite build` (minify oxc) of the real `preparePackSheet` path through `Agents/Tools/apply-cost` (entry bundles the app's own worker chunk), built from the worktree at `4911bd741` with no source change.
- Control: the same build with `wantsLightBase` forced false by a scratch Vite plugin (`NOLIGHT=1`, now in `Agents/Tools/apply-cost/vite.config.mjs`), so the light proof jobs are never queued. Same packs, same worker.
- Why not the harness's `stripLight` argument: it rewrites the descriptor's `modes`, but `prepareVerified` reads `pack.manifest.modes` from the archive, so it changes nothing. A first run with it gave light and "stripped" medians that were equal (236/241 and 132/128 ms); that run is not a control and is not used below.
- Timing: `preparePackSheet({kind:'builtin'})` with a fresh judge session per apply, 2 warm-up applies discarded, 15 timed, median. Two passes, each pass runs control then light build, each pack measured twice per pass. Headless Chrome 158 (`--headless=new`, fresh profile, localhost only, no external host).
- Hardware: Intel i9-13900KF, 31.6 GB free RAM, Windows 11; a best-case lower bound. This times the prepare step (intake, judge, text build), not paint or `selectThemePack` bookkeeping.
- Commands: `NOLIGHT=1 APPLY_COST_WORKTREE=<wt> APPLY_COST_SCRATCH=<scratch> node node_modules/vite/bin/vite.js build --config <scratch>/vite.config.mjs`, the same without `NOLIGHT`, then `node Agents/Tools/apply-cost/drive.mjs <dist> <out.json> 15` per build. Raw: `%TEMP%\risu-363-meas\out-dist*-N.json`.

## Result (median ms, 15 applies per cell)
| Pack | control (no light jobs) | light jobs on | delta |
|---|---|---|---|
| Office Sheet (light) | 104, 107, 102, 107 | 127, 129, 125, 134 | about +23 ms, +22% |
| Scratch White (light) | 226, 224, 220, 233 | 244, 272, 258, 295 | about +40 ms, +18% (noisy, 17 long tasks in every Scratch White run, with and without light jobs) |
| Origin Navy (dark control) | 91, 93, 97, 101 | 90, 93, 94, 93 | none |

Light jobs add roughly 18 to 22 percent on the PC, well under the 50 percent tripwire; the dark pack is unchanged. The issue's own figures (+90 to +103 percent dev build, +150 percent production in the later re-measure) came from earlier trees; the code has moved since (light proofs now ride in the variant request and cover Home, Settings and Studio), and this note does not attribute the difference to a single change.

## Not measured
- N9-D2 (Note 9 cold-start apply, tripwire +150 ms). A rough scaling by the 2.5x phone/PC ratio quoted in the earlier re-measure would put the net premium near 55 to 110 ms, below the tripwire, but that is an extrapolation from a different workload, not a result.
- Pre-D1 base on today's tree: not built; the `NOLIGHT` control isolates the light jobs directly.
