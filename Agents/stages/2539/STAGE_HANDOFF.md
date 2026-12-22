# Stage handoff #2539: soft LRU cap on the shared vector cache

- Delivered: PR from `claude/vcap` (Closes #2539). Single stage; no next stage.
- Decisions: MC-14960 (512 MiB soft cap, boot-time eviction), MC-14961 (least recently used), MC-14962 (cap covers every entry). See Agents/mc/vcap.md.
- Changed: `src/ts/process/memory/hypaVectorCache.ts` (new wrapper, device-local `hypaVectorAge` raw IndexedDB index, boot sweep), `hypamemory.ts`, `hypamemoryv2.ts` (use the wrapper; hypav3 inherits), `bootstrap.ts` (detached sweep on a writable page), three new test files.
- Unchanged: stored keys and values of `hypaVector`, the `.rtb` side.hypa-vector section, `.bin`.
- Gates: Gate 1 round 1 REJECT (S1-S3), round 2 EDITORIAL; Gate 2 EDITORIAL (F1-F3 applied). 39 new tests plus the bootstrap and embedding suites pass; mutants killed by execution (reports kept outside the tree).
- Known limitations: size is an estimate, not on-disk size; the first boot after landing indexes legacy entries at the oldest age, so they evict first (re-embed cost, paid for remote models); no periodic sweep for long-lived Android processes; skipped plan items G2, G5, a direct hypav3 test (covered in part by G1, G3 and the producer tests), accepted at Gate 2.
- Next: none. Lane A merges.
