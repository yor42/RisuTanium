STATUS: fixes applied, ready for Gate 2 round 2

# S4a-2 remediation of Gate 2 round 1

Files: src/ts/drive/sync/pullTree.ts (TargetTree.bigParents, Walk.bigParents), syncPull.ts (locateAll kinds, pullRun catch, module doc), tests/syncPullRows.test.ts (S4a-BIGPARENT, S4a-RUNSTOP, S4a-LEAFNET, P1 stage asserts, PUSHAFTERPULL carry asserts), tests/pullTree.test.ts (bigParents asserts). No Rust change; no S4a-1 leftover file touched. LF kept.

| Finding | Status | Evidence |
|---|---|---|
| S1 kind-2 tooLarge at parent position | met | walker marks `bigParents`; `locateAll` allows only leaf kind there, so kind 2 is damaged/invalid before pull_begin; kind-1 stays header-checked (newer via leafHead). Row failed first ("Expected a stop, got prepared"). Mutant MA110 killed |
| S2 pullRun throws on session open | met | catch maps SyncNativeError/PortableError via stopFromError; crash propagates. S4a-RUNSTOP failed first (SyncNativeError: busy). MA111 killed |
| S3a leaf batching | met | S4a-LEAFNET (600 leaves, last too-new, max request <= 512). MA102a killed |
| S3b stage set | met | P1 asserts stage holds every tree object and fetched leaf and leaves marked staged. MY16, MY17 killed |
| S3c carry rule | met | PUSHAFTERPULL asserts carried leaves (tail set) not staged and not in stage dir. MY19 killed |
| E1 plan contradictions / amendments | recorded here, not in plan | S4a-REQ: classifyRoot refuses non-string req -> `order` before 1.2, MA46 equivalent. RebuildSignal only thrown by Sealer.rot, so T5 `unstable`, BUILDSTOP second arm and MA87 second half are unreachable in a pull. oneClassEach call-site net unreachable (parseBucketBody refuses repeated keys). Amendments: PullDeps extends PushDeps; local decisionBaseOf instead of baseOfRead; noteAndSettle and platform injected as deps |
| E2 module doc | met | names `newer`, and the session-open stop |
| E3 table | partly | S4a-CRASH met with K2, K3, K6, K9 only; no K10 row added (K10 state asserted by other rows). S4a-NET's MA102 claim now backed by LEAFNET (MA102a). d4 deviation 4 resolved by S1 |

Decision on S1 stop code: damaged/invalid (ordinary close), via the existing lie path of locate.

Verification (executed):
- vitest sync + store2 rtb + frame suites: 33 files, 1053 passed, 9 skipped.
- S4-RESTORE guards with localstorage file and --no-file-parallelism: 7 files, 119 passed.
- pnpm check: 0 errors, 9 warnings (existing).
- cargo not run: no Rust change.
- Scratch mutants (6) all killed, restored byte-identical.

Advisories A1-A10 not addressed (non-blocking). Omissions: none else.
