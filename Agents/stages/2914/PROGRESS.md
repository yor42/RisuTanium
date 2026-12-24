# #2914 progress: install 0.1.4 over a published 0.1.3 with data

Session `rel014rows`, branch `claude/rel014rows`, MC block 16280 to 16289. Raw evidence: `%TEMP%\rel014rows\` on the PC (not committed). Newest state first in each section.

## State

- Stage 1 started 2026-12-25 07:03 KST. Stage 2 waits for lane A's message that the private v0.1.4 draft exists and passed its own checks.
- Both phones are leased by this session: `rel014rows-p1` (phone 1, `29f3cde9193f7ece`) and `rel014rows-p2` (phone 2, `2ac80128013f7ece`). Tokens: `lease\p1.token`, `lease\p2.token`. The heartbeat is `lease\renew.mjs` (it stops after 115 minutes and must then be restarted).
- WARNING for a successor: do not run `workflow-device-reset.mjs end` before stage 2 is done. It runs `pm clear` and deletes the profiles. A lapsed lease owes a reset, which clears the app too, so keep the heartbeat running.

## Done

| Step | Result |
|---|---|
| Published 0.1.3 APK downloaded | 330257973 bytes, sha256 `8a72f208d022a3d7d6bcefd5ae4f7131e62535f080bd58ce66809a86507693f0` (recomputed, equal to the ticket) |
| Its signer, read on the PC with `apksigner` | certificate SHA-256 `c8619986a8e1d0a782c35d7d5104bb9354b7d68064949d8ef2afc4b623ecb2e0`, versionCode 1003, versionName 0.1.3 |
| What was on phone 1 | debug build of 0.1.3 (`5f90f675...4e0a`, #2816 run `rcbsrows-v5`), data folder empty: 0 files, 4 KB, read with `run-as`; that run's end record shows its `pm clear` |
| What was on phone 2 | debug build of 0.1.3 (`27fe5715...581d`, #2816 run `rcbsrows-v2`), data folder empty: 0 files, 4 KB; that run's end record shows its `pm clear` |
| Base library fixture | `fx\base2914.bin`, `synth-bin-gen.mjs --seed 2914 --scale small`, 289904799 bytes, sha256 `4f8983954be41b9fcfd9c6b131001688d91417264157cc354c269839985f718b`, with its manifest |

| Published 0.1.3 on both phones | the debug builds were refused as a signer mismatch and uninstalled (empty, see above); `install -r` then succeeded; `apk-readback` equal on both, `DEBUGGABLE` absent, Wi-Fi off |
| Reading a RELEASE build | seen on both phones: WebView debugging works on the published 0.1.3 (the `devtools` feature is compiled in, and still is on main); screenshots, UI dumps and `logcat --pid` work; `run-as` is refused |
| Source facts for the rows | `inv\result.md` (source reading only); the four premises below were checked again by the session where marked |

## Row premises that do not hold on 0.1.3

- Row 12, unsent composer text: it is kept in memory only in 0.1.3 and in the candidate (`composerDrafts.svelte.ts`, unchanged between the two; checked). It cannot survive a kill on either version. An open message edit is saved and is tested.
- Row 5, assistant: 0.1.3 has no way to create one (`createAssistant` has no caller outside tests; checked). Not testable.
- Row 6, general Iris history: 0.1.3 has no screen that makes one. The entry is written into the page's store by the run and is disclosed as such.
- Row 9: the asset clean-up only deletes files that an age record at least 24 hours old already names, so one session after the update cannot show a wrong deletion of assets. The row will say so.

## Plan for the phones

- Phone 1, main profile: rows 2, 3, 4, 5, 6, 9, 10, 11, 13, 14, 15, 16.
- Phone 2, Iris-off profile: rows 8, 12, 17 and the large embedding cache of row 10. Then a rebuild on 0.1.3 for row 7 from phone 1's full `.rtb` (it carries the Iris history).
- The cut-off reply of row 12 is made last, just before the install. How long the app keeps one was not established.
- Census: `tools\dump.mjs` copies the saved files, hashes every asset and reads the page databases, all read-only, so before and after are compared by content. Exports are also checked with `synth-bin-verify.mjs`.

## Running

- `rel014rows-p1b`: import of the base library on phone 1. Next `p1c\steps.md`.
- `rel014rows-p2b`: the Iris-off profile on phone 2 (`p2b\steps.md`).

## Next

1. Judge both profiles, check the exports on the PC.
2. Stop, message nobody, wait for lane A.
