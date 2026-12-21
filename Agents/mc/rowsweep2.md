# MC entries from rowsweep2 (Note 9 device-row sweep 2, 2026-12-21)

Block MC-14530..MC-14539. Lane A folds these into Maintainer-Context.

### MC-14530 — The Android 11+ `<queries>` row of the TTS bridge (D13) stays owed to the maintainer's Tab S9, 2026-12-21

Kind: scope cut

The sweep ran on Note 9 phones (Android 10) only. Android 11+ package visibility for `android.intent.action.TTS_SERVICE` is observable only on an Android 11+ device, and the Tab S9 is a personal device asked per use (MC-2776), so the row was not run and nothing was asked. Deferred part: D13 of `Agents/stages/2514/PLAN.md`. Follow-up: #2555.

### MC-14531 — D10 and D14 of the TTS bridge are owed because the guard refuses `pm disable-user` and the phone had no may-duck source, 2026-12-21

Kind: scope cut

D10 (engine disabled, then re-enabled while the app is hidden) needs `pm disable-user` on the TTS engines; the guard refused it with exit 89 (DZ-6) and the row stopped without a variant. D14 (ducking) needs a sounding may-duck request; a posted notification was silent (ringer mode mutes the notification stream) and raised no focus request, so the premise "CAN_DUCK is delivered to the app" stays UNVERIFIED. Deferred: both rows, until a guard form or a sound source exists. Follow-up: #2555.

### MC-14532 — DV-9 was recorded under a forced deep idle, the plain screen-off variant stays unrun, 2026-12-21

Kind: scope cut

The Doze delay row ran with `dumpsys deviceidle force-idle` (the guard allowed it) for the whole wait; a natural screen-off variant needs real idle time (hours) and was not run. Deferred part: natural Doze. Follow-up: #2555.
