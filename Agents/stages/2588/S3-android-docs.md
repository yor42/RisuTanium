STATUS: COMPLETE. Read from Android's own pages on 2026-12-28 by the ticket session; page texts in saved outside the repository

[AB] developer.android.com/identity/data/autobackup  [BP] .../privacy-and-security/risks/backup-best-practices
[12] .../about/versions/12/behavior-changes-12  [FGS] .../develop/background-work/services/fgs/timeout

App: targetSdk 36, minSdk 24, manifest sets none of allowBackup, fullBackupContent, dataExtractionRules.

1. CONFIRMED, cloud limit 25 MB per app. [AB] "If the amount of data is over 25 MB, the system calls onQuotaExceeded() and doesn't back up data to the cloud." It checks again later. That an older backup stays is NOT STATED there (AOSP comment only, S2-inv-record.md).
2. CONFIRMED, no-backup and cache directories. Cloud: [AB] "Auto Backup excludes files in directories returned by getCacheDir(), getCodeCacheDir(), and getNoBackupFilesDir()"; "always excluded even if you try to include them". Device transfer without a section: [AB] "that mode is fully enabled for all content except for no-backup and cache directories".
3. CONFIRMED, transfer copies the rest. [BP] "If the <device-transfer> attribute is not set, all the application data will be transferred during a D2D migration." A size limit for transfers is NOT STATED.
4. CONFIRMED, for some manufacturers. [AB] allowBackup="false" "disables cloud-based backup and restore ... but doesn't disable device-to-device transfers for the app". On Android 12+.
5. CONFIRMED, both files are needed. fullBackupContent for devices with Android 11 and lower, dataExtractionRules for 12 and higher when targeting 31+. [AB] "Even if your app targets Android 12 or higher, you must also specify another set of XML backup rules to support devices that run Android 11".
6. Exclude only: default stays "almost all app files"; only an <include> switches the default off [AB]. "If there are no rules for a particular backup mode, such as if the <device-transfer> section is missing, that mode is fully enabled for all content except for no-backup and cache directories" [AB]. So an exclude under cloud-backup alone does not cover a transfer.
7. CONFIRMED, literal paths. [AB] path "does not support wildcard or regular expression syntax"; a directory covers all files and sub folders.
8. Domain root: "the directory on the file system where all private files belonging to this app are stored" [AB].
9. CONFIRMED. dataSync: 6 hours in 24 hours in the background for targetSdk 35+, on Android 15+, shared by all dataSync services of the app; "if the user brings the app to the foreground, the timer resets"; the service must call stopSelf() within seconds of onTimeout [FGS].

Also: a restore runs after the APK is installed and before the first start, also for adb install [AB]. A device can restore its OWN backup, so a reinstall on the same phone counts as a restore too.

Not covered by documentation: how one manufacturer's own transfer app (for example Samsung Smart Switch) treats no_backup. Say so instead of claiming it.
