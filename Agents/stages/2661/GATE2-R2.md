[APPROVE]

# #2661 Gate 2 r2 (incremental, editorial remediation)

Snapshot: worktree sse2661 on 1a581ccc3; `git diff -- src | sha256sum` prefix 58f521a974db7da1 at start and end. rem1-full.diff prefix matches.

1. Delta (rem1-delta.diff, read in full): non-test source changes are comments only. geminiStreamTransform.ts: the `halted` comment now names the blank line while a line is held. nativeReply/streamReplay.ts: the replayGeminiStream doc is rewrapped. The rest is test headers and test rows (geminiStreamJoin T27, chatStreamJoin T32 and header, chatStreamLineSyntax header). OK.
2. G2-E1 resolved (T31 dropped from the header). G2-E2 resolved (T27 and T32 compare with the frozen transform at 'one' and 'line'; the driver takes a factory; this is also the r1 suggestion). G2-E3 resolved: the comment was fixed and the `'\r'` branch left unchanged. r1 called that branch harmless and equivalent and asked only for a comment/readability fix, so no code change was requested and the non-change is justified. G2-E4 resolved (rewrapped).
3. Mutants reapplied in-tree and reverted (cmp against backups in scratch confirmed restored). M23 (Gemini flush passes io.onSignature): geminiStreamJoin T27 fails. M28 (chat flush also calls emitDone): chatStreamJoin T32 fails with "one: expected 1 to be +0". Both killed.
4. `NODE_OPTIONS=--no-experimental-webstorage npx vitest run` over the touched suites, streamReplayJoinParity, streamReplayParity, streamTransformEquivalence and src/ts/nativeReply: 30 files, 522 tests passed.
5. frozenStreamReadersPre2661.ts: the delta has no hunk for it. Unchanged.

Findings: none. Scratch: $S/r2/*.bak (backups). No repository changes remain.
