STATUS: 15/15 killed (M14 equivalent in the plan's sense, see note; M14 as first run was a crash artifact)

# #2796 reads epoch: mutant run

Scratch copy C:/Users/yor42/AppData/Local/Temp/irisepoch/mut/copy (src, docs/design, patches, util, root configs; node_modules junction, removed with non-recursive rmdir). Base: worktree irisepoch at db212c173 plus the uncommitted implementation. Unmutated copy on the 8 target files: 8 files, 231 tests, all green. Every mutant ran all 8 target files; the restored file was byte-compared against the worktree file after each (all identical). Worktree: git status --short and sha256 of `git diff` identical before and after (14ADD8D1...31CC); readsEpoch.ts hash equals the copy's. C:/Projects/RisuAI/node_modules intact, no `_patch__` files under monaco-editor. Raw logs: mut/log-M*.txt, res-M*.json, runlog.txt, scripts run-mutants.ps1 and run-m14.ps1.

| Mutant | Exact change (scratch copy only) | Killed by | Result | Notes |
|---|---|---|---|---|
| M1 | assistantStore setter: `withReadsSwitch(found.record, on)` -> `on ? withReadsSwitch(...) : {...found.record, readsAppData: on}` (off does not mint) | assistantStore R9 (distinct tokens; two copies differ), builtinIris R10 | KILLED (3 tests) | plan also named R1; R1 was not among failures here, because R1 builds its peer list with the real setter and a stale-epoch grant still drops on the on-mint. R9/R10 carry the kill |
| M2 | same, `!on ? withReadsSwitch : {...}` (on does not mint) | ffAssistantGrants R13, assistantStore R9 | KILLED (2) | |
| M3 | prepare.ts hook: `reading.get(id) === readsEpoch` -> `reading.has(id)` | ffAssistantGrants R1, R2, R3, R13 | KILLED (4) | |
| M4 | conversationGrantsOf drops `&& held.readsEpoch === readsEpoch` | appDataSessionGrants R8, appDataRun "grant read and made under the epoch the run started with" | KILLED (2) | |
| M5 | recordConversationGrant merges on assistant only (drops epoch compare) | appDataSessionGrants R8 | KILLED (1) | |
| M6 | utilityConversation `allowed: () => readsAppDataFor(assistantId)` | hybridAppDataRun R4, R5, R6, R7, R7b | KILLED (5) | |
| M7 | readsEpochHeld captures the epoch at its first call (lazy `lazyEpoch`), not at start | hybridAppDataRun R5 | KILLED (1) | only R5 kills it, as planned. The mutant changes the held check only; grantKey keeps the start epoch |
| M8 | builtinIrisImport flip: `withReadsSwitch(raw,false)` -> `{...raw, readsAppData:false}` | importTree R11, (b), (d) | KILLED (3) | |
| M9 | seedBuiltinIris: `if (options.readsAppData)` -> `if (false)` (toggle seed does not mint) | assistantStore R12, builtinIris R12, E2-T1, R10 | KILLED (4) | |
| M10 | readsEpoch.ts: mint is `String((Number(raw.readsEpoch)\|\|0)+1)` (counter) | assistantStore R9 (both), builtinIris R10 | KILLED (3) | two-copies test is what a counter fails |
| M11 | assistantRead: non-string epoch reads `''` instead of `null` | ffAssistantGrants R14, assistantModel G3 | KILLED (2) | |
| M12 | assistantRead: absent epoch reads `null` instead of `''` | 45 tests (hybridAppDataRun legacy-record runs, assistantModel G3 and more; list in runlog.txt) | KILLED (45) | plan named G1; the legacy-record runs fail first because null starts no app-data run (PQ-1 A) |
| M13 | utilityConversation `stillWanted: () => readsAppDataFor(assistantId)` | hybridAppDataRun R7b | KILLED (1) | R7 alone does not kill it, as Gate 1 E4 said; R7b does |
| M14 | scopeOf reads grants under the live epoch instead of grantKey.readsEpoch | none (survives) | EQUIVALENT | first attempt (import findAssistant into appDataRun.ts) failed 31 tests, but as a crash (every call returned the generic FAILED text), not a behavioural kill, so it is not counted. Clean variant (optional `liveEpoch` getter on GrantKey, read only in scopeOf, supplied by utilityConversation): 0 failures. Equivalent by source: every client call path runs `stillAllowed(loop)` before `scopeOf(loop)` (appDataClient.ts calls at lines 198 and 270 precede the scopeOf uses), `allowed` fails on any epoch change, and the latch sets `revoked`, which makes scopeOf skip conversation grants. A differing live epoch is therefore unreachable at a scope read |
| M15 | seedBuiltinIris: `if (options.readsAppData)` -> `if (true)` (boot seed mints) | assistantStore R12, builtinIris R12 | KILLED (2) | |

Tally: M1-M13 and M15 killed (14); M14 survives as equivalent, so 15/15 are either killed or justified. Strictly killed: 14/15.

## Notes and test-gap observations
- M1: R1 is named by the plan but did not fail under M1. Reason from source: R1 produces the peer list with the real setter; with the off un-minted, the on still mints a new token, so the grant under the old epoch still drops. This is not a gap, since R9/R10 kill M1 (an off-only write minted vs not is what they assert). An off-only landing (peer off, no on) is covered for the grant by existing off tests (grant dropped as not reading).
- No repository test was edited; no test gap found among M1-M15.
- Incident: the runner's first launch failed on a PowerShell array-precedence bug in my script (no file written); the first rmdir of the junction failed on a slash path and was repeated with backslashes.
