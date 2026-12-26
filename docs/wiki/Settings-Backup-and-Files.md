# Settings: Backup & Files

This page belongs to [[Settings]]. To open it, go to **Settings → Backup & Files**.

The `.rtb` backup format (also with an optional password) is described on [[Backups in the .rtb format|Encrypted Backups rtb]]. This page does not cover it.

Fork difference: Upstream calls this tab "Account & Files". It has a Risu Account section with sign-in, an account-sync toggle, and a logout. This fork has no account sign-in and no account sync. So that section is gone. To move data from an upstream install, see [[Migrating from upstream]].

## Controls, in order

| Control | What it does |
|---|---|
| **Save Backup Locally** | The page always shows it. The app asks you to accept ("Save a backup?"). Then it writes a full local `.bin` backup. The backup holds all assets, all cold-storage payloads, and the database. The app strips any `account` field. It leaves out the data a `.bin` file has no place for, such as workspaces and task presets, and names it in a warning first. Assets come from the appdata `assets/` folder on Tauri, and from the keys of the Node server storage on other builds. The process ends with a Markdown list of skipped or missing assets, or with "Backup saved to the location you chose." (on a Node server page: "Download started. Your browser saves the file to your downloads and may first ask you to confirm or keep it."). |
| **Save RisuTanium Backup (.rtb)** | The page always shows it. It writes an `.rtb` backup. See [[Backups in the .rtb format\|Encrypted Backups rtb]]. |
| **Save Partial Backup Locally (Excluding Character Assets)** | The page always shows it. The app asks one outer confirm and two more confirms. The backup keeps the database, the images of profiles, personas, folders, and presets, and cold storage. It excludes emotion images, additional assets, VITS voice files, and character-card (CC) assets. |
| **Load Backup Locally** | The page always shows it. The app asks two confirms ("Restore from a backup? All current data will be lost.", then "Continue with the restore? All current data will be lost."). Then it restores from a `.bin` or `.rtb` file that you pick. The app reads the content of the file to tell which one it is. For the full restore behavior, see [Load Backup Locally](#load-backup-locally) below. |
| **Load Internal Backup** | The page always shows it. The app asks the same two confirms as **Load Backup Locally**. Then it lists the earlier saved versions of your data (restore points), newest first. Old numbered backups that the app still holds follow, marked "Old:". Pick one to load it. The version that you had before is kept in the list. The app shows "The earlier version was restored. The version you had before is kept in the list. Refreshing your app." and reloads. If there is nothing to list, you see: "There is no earlier saved version to go back to yet. Your changes are saved automatically, and an earlier version is kept at most once every 5 minutes." |
| **Clean Up Unused Files** | Shown only when the app stores its data in the new file store (Tauri app or Node server). It lists the files in the asset folder that nothing uses any more, asks you to confirm with the count and size, and then deletes it. On a Node server, a file is deleted only after repeated clean-ups at least a day apart, so the first run may delete nothing. See [Files left by an interrupted import](#files-left-by-an-interrupted-import). |
| **Export Save as Dataset** | The page always shows it. It asks no confirm. It downloads a `dataset.json`. The file has one `{name, description, chats, lorebook}` entry for each saved chat of each character that is not a group. A character with three chats gives three entries. |

<!-- src/lib/Setting/Pages/UserSettings.svelte:12-61; src/ts/drive/backuplocal.ts:22-189; src/ts/process/coldstorage.svelte.ts:437-446; src/ts/storage/exportAsDataset.ts:1-29; src/ts/globalApi.svelte.ts:3141-3191; src/lang/en.ts:1771 -->

## Restoring is refused while work is running

**Load Backup Locally** and **Load Internal Backup** refuse to run while any work is in progress: a chat reply, an import or export, an image or asset being added, a clean-up, or a plugin request. You see this error: "Something is still running (a chat reply, an import or export, an image or asset being added, a clean-up, or a plugin request), so the backup was not loaded. Wait for it to finish or stop it, then try again. Reloading the page also ends all work."

The app checks at these times:

- **Both buttons:** When you click, before the two confirms.
- **Load Backup Locally:** Again when the load starts, again after you pick a file, and once more just before the app writes the database. The last check comes after the file scan and after the check for other tabs (described below). So a send that starts while those run still stops the restore.
- **Load Internal Backup:** At the start, and again right before the app installs the restored database.

Suppose the refusal comes at the last check of Load Backup Locally. Then the app does not write the database. But the assets and cold-storage entries that the app already read from the file stay in storage. This is the same as for the other early exits of that restore. This refusal and the check for other tabs are separate checks.

<!-- src/ts/drive/backupWorkGuard.ts:12-18; src/ts/process/chatOrigin.ts:1042-1044; src/lib/Setting/Pages/UserSettings.svelte:33-55; src/ts/drive/backuplocal.ts:385,400,448-457,628-635; src/ts/globalApi.svelte.ts:3146,3188; src/lang/en.ts:775 -->

## Load Backup Locally

1. You get two confirms, as the controls table above lists them.
2. A file picker (`.bin` or `.rtb`; the Android app shows every file) opens. If you cancel without a file, nothing happens. The steps below describe a `.bin` file. For `.rtb`, see [[Backups in the .rtb format|Encrypted Backups rtb]]. A file that is neither shows "This file is not a backup this app can restore (an upstream RisuAI .bin or a RisuTanium .rtb backup), or it is cut short. Nothing was restored. Your current data was not changed."
3. The app scans the file for the RisuAccount encryption marker. It shows "Checking the backup... (NN%)". If the app cannot read the file, you get "Couldn't import the backup because the file was unreadable."
4. **If the app finds the marker**, it refuses the restore: "This backup was saved on risuai.xyz, which encrypts its full backups so that only risuai.xyz can restore them. It cannot be read here. Nothing was imported. ..." The message has a link to the migration guide. See [[Migrating from upstream]]. In this case, the app writes nothing.
5. **Guard across tabs**: The app skips it entirely on Tauri. Tauri has a single instance, so there is nothing to guard against, and the app gives no warning either way. On a Node server page:
   - Suppose your browser does not support Web Locks (`navigator.locks`). Examples are a plain-HTTP LAN address and an older browser. Then the app cannot check whether another tab is open. You get a confirm: "Your browser can't check whether another tab of this app is open before restoring. If another tab of this app is open, it can overwrite the data you're restoring with its own older data the next time it saves -- even if that tab has no unsaved changes of its own. Close every other tab of this app first, then continue. Continue anyway?" Cancel writes nothing. Continue restores without any check of tabs.
   - Otherwise, the app shows "Checking for other open tabs of this app before restoring..." while it tries to get an exclusive lock (2 seconds). If it cannot get the lock, you get this message: "Restore didn't start. Close any other tabs running this app and try again." **Close every other tab of this app before you restore. Otherwise the app refuses the restore.**

A file that is cut short, or that holds entries but no database, is refused before the app writes anything: "This file looks cut short or incomplete. Nothing was imported. If you saved it to Download on Android, copy it with My Files or move it to Documents and try again."

6. The backup streams in. The app shows "Restoring the backup... (NN%)". The app writes assets and cold-storage entries to storage as it reads them. This happens before the app knows that the restore fully succeeded.
   - If an encrypted part turns up partway through the stream, the import stops: "This backup contains an encrypted part and the import stopped. Some images or cold-storage entries may already have been added or replaced. Your current database was not changed."
7. If the backup has incomplete cold-storage data, you get one more confirm about that.
8. The app repairs the ids of the restored database and saves it as your current data.
9. **On success**: The app shows a wait message, "The backup was imported. The data you had before is kept in the list of earlier saved versions, where it ages out like any other. Refreshing your app." Then the app reloads itself. The desktop app relaunches. The Android app and a Node server page reload.
   - Suppose the write succeeded, but the app could not reload on its own. Then you get: "Your backup was restored and saved, but the app could not reload automatically. Reload the page (or restart the app) to finish."
10. **If the write of the restored backup fails**, you get: "The backup could not be saved. Your current data was not changed."
11. **If the import fails before any write happens**, you get: "Restore failed."

**Load Backup Locally** also unlinks every workspace folder and forgets saved "always" answers, so you have to choose each folder again. **Load Internal Backup** does not. See [[Hybrid Folder Tools]].

Note: **Load Internal Backup** (in the controls table above) does not go through this streaming restore path.

<!-- src/lib/Setting/Pages/UserSettings.svelte:32-48; src/ts/drive/backuplocal.ts; src/ts/storage/storageTabLocks.ts:120-171,283-436 -->

## Files left by an interrupted import

On Android, when you pick a backup file, a store2 import copies the backup's asset files with a fast native copy before it changes the database. If the app is force-stopped or killed during that copy, the files already copied stay in the asset folder, unused. The database is not changed, and no data is lost. The cost is disk space, up to the total size of the backup's assets.

To free that space, use **Settings → Backup & Files → Clean Up Unused Files**. On Tauri, the automatic clean-up also removes the files: its first pass records them, and a later pass at least 24 hours after that deletes them. It runs by itself only for up to 50,000 asset files; above that, use the button. Running the same import again reuses the files that are already there.

<!-- Agents/Findings-2026-12-01-1089-orphan-files.md Q1-Q3; src/lib/Setting/Pages/UserSettings.svelte:53-57; src/ts/storage/cleanUpUnusedFiles.ts:15-21; src/ts/storage/store2/sweep/params.ts:8; src/lang/en.ts:4699 -->

