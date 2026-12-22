# Device guard follow-ups #2423 and #2439 rulings (2026-12-22)

Source: maintainer AskUserQuestion answers and one typed note in the guard-fu ticket session, 2026-12-22. MC block 14610..14619 (14616..14619 unused).

### MC-14610 — import-bin is ported to the guard's pick and tap in the #2439 batch, 2026-12-22

Kind: product ruling

- Tag: device-guard, import-bin. Question: the #2439 gate refuses import-bin's raw dump plus coordinate tap in the system picker; scope cut or port now?
- Ruling (maintainer, "Port it in this batch"): import-bin's picker step uses the guard's `pick --name` then `tap`. The menu taps and both ConfirmTap taps stay, through the guard; a guard refusal (90 or 93) ends the run as `ui-tap-refused`.
- Applies at: Agents/Tools/device/import-bin.ps1, lib.ps1.

### MC-14611 — The picker gate does not cover sendevent, 2026-12-22

Kind: product ruling

- Tag: device-guard. Question: gate raw `sendevent` too?
- Ruling (maintainer, "No, leave it out"): the gate covers the `input` pointer commands and the guard verbs only.
- Applies at: Agents/Tools/device-guard/adbg.mjs.

### MC-14612 — ConfirmTap keeps its two taps, 2026-12-22

Kind: product ruling

- Tag: device-guard, import-bin. Question: one confirm tap, two, or a probe-guarded second?
- Ruling (maintainer, "Keep two taps"): two taps 3 s apart. The app's restore flow has two confirms before the chooser, so the picker opens after the second.
- Applies at: import-bin.ps1.

### MC-14613 — MC-2273 narrowed: swipe and hold over a picker need a pick locate, 2026-12-22

Kind: product ruling

- Tag: device-guard, security. Question: narrow MC-2273 (swipe/hold allowed with a picker in front) to pick locates?
- Ruling (maintainer, "Yes, narrow it"): on the two Note 9 serials, tap, tap-home, swipe and hold on a locate that is not a pick locate are refused (93) while a picker is visible; an unreadable probe is 90. Pick-labelled locates keep the MC-2273 behaviour.
- Applies at: adbg.mjs.

### MC-14614 — Compound shell strings are an accepted residual, 2026-12-22

Kind: product ruling

- Tag: device-guard, security. Question: restrict coordinate input to one plain command per call, or accept the compound class as a residual?
- Ruling (maintainer, "Accept as named residual"), with the maintainer's note that the Note 9s are empty playground phones (no SIM, no data) and the guard only keeps agents off contacts and unrelated online services: no failproof guard is wanted. Compound or wrapped shell texts, races, device-built strings and adj below 300 as a proxy are named residuals, not work.
- Applies at: adbg.mjs header, device-guard README, live-checks.md.

### MC-14615 — The file-chooser Download hint leaves exit 7 and the cap counting unchanged, 2026-12-22

Kind: scope cut

- Tag: device-guard, #2423. Decided only to bound the ticket: both MC-2724 roots stay; a page read-back rejection of a `/sdcard/Download` file adds a hint naming the app files directory. Dropping the Download root is deferred and not wanted at present.
- Applies at: adbg.mjs, live-checks.md.
