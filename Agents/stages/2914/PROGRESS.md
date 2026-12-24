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

## Running

- `rel014rows-p1a`, `rel014rows-p2a`: replace the debug build with the published 0.1.3 and record which ways of reading a release build work (`p1a\result.md`, `p2a\result.md`).
- `rel014rows-inv1`: where v0.1.3 stores each kind of data and how to make and count it (`inv\result.md`).

## Next

1. Write the profile briefs from the investigation, build the profiles (rows 2, 5, 6, 7, 8, 10, 11, 12, 13), take the census, export the `.bin` and three `.rtb` files and pull them to the PC.
2. Stop, message nobody, wait for lane A.
