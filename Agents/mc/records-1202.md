# MC entries: records PR 2026-12-01 (block 6440..6449)

### MC-6440 — #1140 D1: run rows R1, R2 and R4 on a MEASURE build at the next device run, 2026-12-01

- Tag: maintainer answer (AskUserQuestion D1 of section 7 of `Agents/Findings-2026-12-01-android-byte-transport.md`, relayed in the records brief from lane A's session). Date 2026-12-01; exact time UNKNOWN. Related: `#1140`, `MC-6380`.

Option chosen: "Yes, R1+R2+R4 (Recommended)". The three Note 9 rows (R1, R2, R4) run on a MEASURE build at the next device run. Not chosen: also R3a/R3b now, and no measurement.

### MC-6441 — #1140 D2 and D3: binary WebMessage channel is a spike only, with a written go rule, 2026-12-01

- Tag: maintainer answers (AskUserQuestion D2 and D3 of the same section, relayed in the records brief). Date 2026-12-01; exact time UNKNOWN. Related: `#1140`, `MC-6380`, `MC-328` item 1.

D2: a binary WebMessage channel for page-born bytes is a spike only (rows R3a/R3b), decided after the result; planning it is not approved. D3: the go rule is that the binary channel (option B of the findings doc) proceeds only if R3b is at least 3 times the best serial R2 rate and no 4 MiB message blocks the main thread for more than 50 ms.

### MC-6442 — #1140 D4: #1145 filed for native sources of picked asset saves, not staged until after the chunk-size slice, 2026-12-01

- Tag: maintainer answer (AskUserQuestion D4 of the same section, relayed in the records brief). Date 2026-12-01; exact time UNKNOWN. Related: `#1140`, `#1145`, `#1033`.

The ticket for option D (Rust copies and hashes the picked file) is filed as #1145 and is not staged until the chunk-size slice has landed.

### MC-6443 — #1140 D5: the Android chunk ceiling follows the R2 measurement up to 8 MiB, 2026-12-01

- Tag: maintainer answer (AskUserQuestion D5 of the same section, relayed in the records brief). Date 2026-12-01; exact time UNKNOWN. Related: `#1140`, `MC-6440`.

Option chosen: follow R2 up to 8 MiB. Not chosen: cap at 4 MiB, and stay at 1 MiB.

### MC-6444 — #1033 closed by hand with D4 a known gap; follow-ups #1154 and #1155, 2026-12-01

- Tag: maintainer decision (closing an issue by hand, relayed in the records brief; the close comment is on #1033). Date 2026-12-01 (the issue shows closed at 04:55 UTC). Related: `#1033`, `#1154`, `#1155`, `#1153`.

Stages A0, A, B, C and D are merged and #1033 is closed. Known gaps named in the close comment: row D4 (USB unplugged, screen off) was not measured because the unplug was declined, `am kill` did not end the process through the guard so kills were seen only through force-stop, rows D3 and D7 need a measure build, and stage D PC rows P1 and P3 to P6 are still owed on the PC. Follow-ups: #1154 (native import copy slows to about 0.1 MiB/s with 150,000 tiny assets) and #1155 (Samsung My Files does not offer RisuTanium for a .bin backup).
