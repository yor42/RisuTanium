# #3058 L49 plan: how late a missed run may start

Date 2026-12-28, base 007500a2c. Rulings: MC-17085, MC-17480 (no maximum, 0 = always), MC-17481 (minutes field), MC-13230, MC-13144, MC-17060.

Path keys: S = `src/ts/process/utility/schedules`, K = `src-tauri/gen/android/app/src/main/java/io/github/yor42/risutanium`.

## Size tier

Tier 1: a sixth limit of the known kind, `lateMinutes`, in the stored `caps`. No shape, version, write order or reader of an older version changes. Gate 2 goes to an `opus-reviewer`, because the claim of a run changes.

## Stored value

`caps.lateMinutes`, where the other limits are (`consent/schedule-state.json`, `save/__schedule-state.json`, a copy in Android's `due-v1.json`). Exactly 0 is no limit, missing or not finite is 15, the rest is rounded down and at least 1. Only the Limits card writes it. It is in no database, preset, card or backup.

Releases 0.1.4 (5c72b686f), 0.1.5 (038304591) and 0.1.6 (85fd31b75) read only their five names. Saving and resetting the limits there copies `caps` and touches only those five; the native sync merges by name. So they use 15 minutes, keep the value, and it is in force again after an update. 0.1.3 never reads the file.

## Which missed run

One rule on both sides: of one schedule's slots at or before now, above the arm and above the last recorded slot, only the latest counts. If that one is too late, already looked at or put off, no earlier one takes its place.

- Page and server: `dueSlot` does this already.
- Android: `SchedTarget.candidates` drops every due slot but the latest before any other test. The prepared entry lists the latest past slot, when it is in time, and the coming ones.
- The claim reads the setting in the same locked step as the ledger, on both sides. A lowered value refuses the claim (`late`), a raised one lets it through.

- A slot that already ran and comes round again after a move to a zone further west (MC-13604) starts only within the stricter of the set time and 15 minutes (`lateMinutesFor`, Gate 2 F1). Otherwise every finished one-time run would repeat after a flight.

## What a long time would break

- **A second run on Android.** Reported claim rows were dropped after 8 days. Without its row a one-time schedule that ran would look missed and would run again. The newest row of each schedule id now stays.
- **Battery.** While a run is due the backstop alarm fires every minute; offline that would go on for days. For a run more than 15 minutes late it fires every 15 minutes, or at the next coming slot when that is earlier. The job itself still starts as soon as the system lets it.
- **Overflow.** Minutes are cut before they are multiplied on Android.
- **The search window.** 8 local days hold the latest slot of every repeat type there is; a one-time slot has no window. L46 (monthly) must widen it.

`CLOCK_SKEW_MS` stays 15 minutes: it judges a recorded time that lies in the future, not lateness.

## Texts

The field says what 0 means, that only the latest missed run starts, and that missed runs can start and cost money as soon as the app opens or scheduled runs are turned on. From 60 minutes on it shows the time in days, hours and minutes. `capMinutesOff` and `nodeRunnerOffline` name the set time.

## Tests

Shared caps vectors; the claim at the edge, at 0 and with a huge value on both sides; a value changed between the pass and the claim; the Android choice among several missed slots, also when the latest was looked at or put off; pruning keeps the newest row, and a one-time run is not repeated; the backstop; the prepared slots; save, reset and unknown members; the card.
