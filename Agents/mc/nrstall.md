# nrstall decisions (#2528)

MC block MC-15330..MC-15339. Asked 2026-12-22 by the nrstall ticket session; lane A folds these entries.

### MC-15330 — The stalled native restore line is "Plain and calm", 2026-12-22

Kind: product ruling. When the native `.rtb` restore copy makes no byte progress for a bounded interval, the notification shows one short line saying the restore is still going and waiting on the file. It does not blame the person and offers no action (no Stop; MC-14444). The maintainer chose this from the options asked: "Plain and calm". Example direction given: "Restore is waiting on the file. It continues when the file responds." Final English: "Restore is waiting on the backup file." (`keepalive_restore_stalled`, all 8 Android values folders). Builds the part MC-14445 deferred and the stalled-copy part of MC-15223.
