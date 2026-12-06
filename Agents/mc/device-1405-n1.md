### MC-8270 — Note 9 batch #2: the restore leg was run on phone 2 with a pre-fix comparison, because the pool granted that phone, 2026-12-06

- Tag: orchestrator ruling in the device-1405-n1 session (not a maintainer decision). Date: 2026-12-06. Related: #1405, #1416, MC-8080, MC-8082, `Agents/Findings-2026-12-06-n1-restore.md`.

**Ruling.** The brief asked to reset phone 1 first (MC-8082). `lease-acquire` on pool `note9` granted phone 2 (the pool prefers a phone last released clean), and no verb picks a member, so the batch ran on phone 2 after the helper's `start` baseline and ended with the helper's `end` (released clean). Phone 1 is still owed its reset by its next holder. To answer the question whether a pre-fix export still fails, the ed4e59d11 MEASURE APK was installed first, its native export was observed (picker `0 B`, refused), and the fixed build was then installed in place over the same data.

### MC-8271 — Note 9 batch #2: restore need not probe the descriptor size for the default flip, 2026-12-06

- Tag: orchestrator recommendation (the maintainer decides). Date: 2026-12-06. Related: #1405 limitation E4, MC-011, MC-8170.

**Ruling (recommendation).** A natively written file from the fixed build lists its real size and restores (4.48 GB, Characters (20)); only a file already exported by a pre-fix build, still listed `0 B`, is refused by the fixed build as well. The fork has never shipped and pre-fix exports exist only on test phones (MC-011), so the restore does not need to read the descriptor size instead of `File.size` before the Android default flip.

### MC-8272 — Note 9 batch #2: the picker row for the restore was tapped by the maintainer after the guard's name pick failed on a duplicate name, 2026-12-06

- Tag: maintainer ruling by AskUserQuestion in this session ("You tap it by hand"), following the live-checks line that a native file-picker tap is the maintainer's. Date: 2026-12-06.

**Ruling.** Stale picker rows under deleted names made two rows carry `local-20261206.bin`, `pick --name` returned `no-match` (PICK-LOCK) and the run stopped. The maintainer tapped the 9:30 AM row (4.48 GB) while the runner kept the picker open and watched; the restore then ran to the end. No coordinate tap and no rename of the file were used.
