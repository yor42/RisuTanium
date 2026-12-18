### MC-13120 — Startup resume preference is device-local, 2026-12-18
2026-12-18, asked by the A3 session (#2238, Hybrid v2 #2150). Answer: "Device-local". The opt-in startup-resume setting is stored per device, like the Enter mode and chat sort, and never in the profile database, `.rtb` or `.bin`; backups and upstream export are unchanged and no migration is needed. Consequence accepted: on a restored profile or another computer the setting starts off.

### MC-13121 — A3 is built now with its switch hidden until a default assistant exists, 2026-12-18
2026-12-18, asked by the A3 session. No UI sets a default assistant yet (MC-12820). Answer: "Build now, hidden". A3 ships the launch logic, tests and the switch; the switch shows only when a default assistant exists, so it is invisible until the default/chips slice lands. A3's device rows move to that slice.

### MC-13122 — Startup resume wins over the last-character restore, 2026-12-18
2026-12-18, asked by the A3 session. Answer: "Resume wins". Launch precedence is notification target, then startup resume, then last-character restore; a resume that will open claims the launch so the restore does not run.

### MC-13123 — The startup resume switch lives in Settings, Display, 2026-12-18
2026-12-18, asked by the A3 session. Answer: "Settings > Display". The switch sits after the Home-mode switches, shows only while Hybrid is visible (and, per MC-13121, a default assistant exists), and is labelled as applying on this device.