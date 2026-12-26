# Proof runs of the `tabfolder` steps (#2928), 2026-12-26

Test app: `io.github.yor42.risutanium.measure` 0.1.5 (1005), SHA-256 `557f514fb32c34468d1fc6a08698d9927e9f6973ed2836a3f34c301376824ff2`, built from 388322221 plus the save screen fix of 629e36b3e without its `.risutl` entry (added after the build, unit-tested only). Guard: commit e3540d5da. Synthetic data only.

## Tab S9 (Android 16, landscape, no lock screen), asked and approved by the maintainer

| Step | Result |
|---|---|
| `start` | done; no lock screen set, no old debt |
| `install` (update in place), `start` | done, done |
| `grant`, `workspace` | done, done |
| `save --format rtb` | **6 `element`**: the app opened the old Settings screen, because its "New Settings screen (preview)" switch was off. The maintainer turned it on |
| `start`, `save --format rtb`, `get`, `rm` | done, 20253 bytes, same hash on the PC |
| `save --format bin`, `get`, `rm` | done, 7992 bytes, same hash on the PC |
| `put` and `import` of a `.bin` from the Note 9, `check` | done, `present` (a character made on the Note 9 that day) |
| `grant`, `workspace` | done, done |
| `put` and `import` of the tablet's own `.bin`, `check` | done, `absent` |
| `put` and `import` of a `.rtb` from the Note 9, `check` | done, `present` |
| `grant`, `workspace`, `end` | done, done, done |

27 calls, 26 with exit 0. The log for the tablet's serial holds only `TABFOLDER` lines and no lease token. No file screen was left open. No step was impossible on Android 16. Lease released clean. Why the switch was off is not known; the plan recorded it as on after the first visit.

Not run on the tablet: aborted steps, portrait, a set lock screen, a save or import from an open chat.

## Note 9 (Android 10)

- First run, old app build: every step ran; three killed or aborted grants were settled by `start`; another app in front gave 93; Android refused an install whose package name did not match. `.rtb` saves opened in Downloads, which led to MC-16811.
- Second run, build above: `.rtb` saved into the test folder 4 of 4 times, the first before any `.bin` save. `save` after `save`, `import` after `save` and `save` from an open chat worked. Ordinary stops: 4 `file` while an export of the same day was still there, 88 `folder-key` for `workspace` after imports (run `grant`), 6 `not-home` with a chat open.
- Not run: a lock screen set to Swipe (live-checks forbids opening those settings).
