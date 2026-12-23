# Stage handoff: RapidCBS S4 (#2814), display engine, tiers, backstop, cache, breaker, differentials

- Deliverable: PR from `claude/rcbs4` (Closes #2814; Refs #2725, #2794). Base origin/main 88eba0c0d. Tier 2.
- Seeded from `DESIGN.md` (S4), `STAGE_HANDOFF.md` and the S1-S3 handoffs. Decisions: MC-15820 (Kind: scope cut) and MC-15821 (Kind: product ruling), both in `Agents/mc/rcbs4.md`.

## What S4 built
- New engine-chunk modules in `src/ts/parser/rcbs/`: `refusal.ts` (refusal kinds and stages), `host.ts` (the host callbacks; `utcOffset` refuses `date-family`; unimplemented keys refuse `unsupported`; message lists with no chat refuse `no-chat`; every write refuses in S4), `route.ts` (the Tier B literal rows, including `DENIED_NAMES`), `backstop.ts` (the kept-registered-tag backstop on the engine output, overlapping opener scan), `negativeCache.ts` (LRU 256, cacheable kinds only), `breaker.ts` (3 engine errors in 10 minutes trips and drops the engine), `diag.ts` (MEASURE-only counters). `engine.ts` holds the attempt (64 MiB budget), re-entry and the hook install and drop.
- `parser.svelte.ts`: read-only exports `isRegisteredCbsName` and `CBS_BLOCK_NAMES`, and the `engineGroup` marker type. `cbs.ts`: exports for the target context and the persona chat, so the host reuses the fork's own helpers. `displayParseOptions.ts` and the `editdisplay` passes in `scripts.ts` set `engineGroup: 'display'`. v3 plugin and Lua parses carry no marker and stay on JS (MC-15702).
- Owed row L2 (from S2/S3) is done: the `adv.exp.rapidCbs` and `adv.useExp` rows call the loader `sync(db)` from `setValue`. The hook path syncs on dispatch. The hookless path (setting off) is unchanged and does no extra work.

## Decisions
- MC-15820 (scope cut): the T33 prompt-options column and the T35 `runVar` half move to S5 (#2815). Noted on both issues.
- MC-15821 (product ruling): an assembled no-argument `getglobalvar` is a recorded Tier C limitation. Its written-out forms are routed by `DENIED_NAMES = ['getglobalvar']`, which the T33 whole-table differential found (the O1 notice). DESIGN's Tier C list and the upstream request draft name the case.
- Design changes found in implementation: the `no-chat` refusal kind, never cached (Gate 1 r1 F1); the backstop scans overlapping openers (T34 found `{{{// c}}`).

## Gates (records in `gate/s4-*`)
- Plan: designer, `s4-plan-v2.md` (v1 kept in session scratch).
- Gate 1: fresh adversarial-reviewers. r1 [REJECT] F1 no-chat cached (`s4-gate1-r1.md`); r2 [EDITORIAL] E1-E2, applied in the coder brief (`s4-gate1-r2.md`). The policy routes a non-critical-contract plan review to Sonnet.
- Implementation: sonnet-coder W1, test-warrior T1, sonnet-coder W2 (the two T1 findings).
- Gate 2: opus-reviewer under the maintainer escalation (the staging brief), r1 [REJECT] F1 (needed MC-15821), F2-F3 editorial (`s4-gate2-r1.md`); fresh adversarial-reviewer re-check r2 [PASS] (`s4-gate2-r2.md`).

## Test results
- Orchestrator runs: W1 scope 57 files and 747 tests passed; the parser, `studio/longText`, setting and process suites, where every failure in the combined run was a load timeout in an unrelated inventory test and passed when rerun alone or at `--maxWorkers=4`; Gate 2 r2 ran the rcbs and T33/T34 files: 17 files and 520 tests passed.
- `pnpm check`: 0 errors (W1, T1, W2 runs).
- Red-before-green: T5c and T9b fail on 88eba0c0d (T1, scratch export); the W2 route cases fail before the fix; T33 and T34 failed before W2 and pass after.
- Mutants, scratch only: 32 by T1 and further ones by W1 and the Gate 2 reviewer, all killed (tables in `s4-gate2-r1.md` and the T1 report). M19 is killed only by the host unit test, because no parse reaches `isCharGroup`.
- Owed row L3: a local `pnpm build` plus `node util/checkRcbsDist.mjs` gave 6 of 6 checks ok. Check (g) stays ok, and the rcbs host code is only in the engine chunk.

## Unresolved / owed
- L4 (owed row, S6 #2816): a PC `pnpm dev` run with the setting ticked must load the engine chunk (one `rcbs-*.wasm` 200, loader state `ready`). Add `optimizeDeps.exclude` only on an observed failure. Every S4 engine run was in node with mocked stores; S6's PC row is the first real-browser run.
- S6 may time a mid-render host refusal on the Note 9: each one makes the SDK build a new wasm instance synchronously (speed only).
- Non-blocking: the first test in `eligibility`, `cache`, `install` and `breaker` cold-imports the parser graph (about 5 s alone, 11 s under load, inside the 20 s budget). A `beforeAll` warm-up with `src/ts/tests/coldTransform.test-helpers.ts` would remove it. Rerun the job if one of them times out in CI.
- S3 leftovers L1, L5 and L6 are unchanged.

## Next
- Lane A merges on green CI at the reviewed head. S5 (#2815) starts from this file, DESIGN S5, MC-15820 (it owns the T33 prompt column and the T35 `runVar` half) and the S4 refusal kinds (`no-chat` is reusable).
