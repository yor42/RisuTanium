### MC-7580 — Adb touch on the Android system picker allowed for pushed synthetic fixtures on the leased phone, phone-batch-f, 2026-12-04

- Tag: maintainer decision (asked by the phone-batch-f session with AskUserQuestion; answer "adb taps on picker (Recommended)"). Date: 2026-12-04. Exact times: UNKNOWN. Related: `MC-7490`, `Agents/Findings-2026-12-04-phone-batch-f.md`.

**Decision.** Runners of phone batch F may `adb input tap` or swipe on the system file picker, only to import the pushed synthetic fixtures (the >64 MiB avatar card PNGs for #255 and `m2-mix18k.bin` for #282) by exact name on phone 1; the ruling does not extend past this session. Used for the four avatar imports, one refused avatar attempt and the one backup import; the guard `pick`/`file-chooser` verbs were not used.
