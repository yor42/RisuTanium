# MC entries from s1sync (#410 stage S1, sync folder grant and sink)

Block MC-13050..MC-13059 (lane A). Lane A folds these into Maintainer-Context. Design: `Agents/stages/410/DESIGN.md`; stage handoff: `Agents/stages/410/S1_HANDOFF.md`.

All entries below: source is the maintainer's answer through AskUserQuestion in the s1sync session, 2026-12-18; binding. Question and option text is quoted from the ask.

### MC-13050 — The sync folder pick refuses folders inside or around the app data folders, 2026-12-18

Asked: "when you pick the sync folder, which folders should the app refuse? The design only names 'inside app data'. The S1 plan also refuses any folder that CONTAINS the app's data (for example your user profile or the AppData folder itself), because a sync client would then carry the live store. USB drive roots like E:\ stay allowed." Answer: "Inside and around (Recommended)": "Refuse a folder inside the app data folders and any folder that contains them (profile, AppData). Drive roots and mount points are allowed."

Rejected: "Inside only" (the design text of DESIGN.md row G-r). Amends DESIGN.md rows G-r and X15 for the pick refusal set; the overlap with a workspace still only warns (MC-12974).

### MC-13051 — The page is denied the sync records both in app local data and anywhere in its scope, 2026-12-18

Asked: "the page must not read or write the sync records (.sync-folder*, sync-base-*, sync-cache, sync-stage). The plan denies these names both in the app's local data folder AND under any path the page can reach (AppData, Downloads, folders you grant), the same over-deny already accepted for .folder-roots (MC-8862)." Answer: "Anchored + anywhere (Recommended)": "16 deny entries: each name in the local data folder and under **/ anywhere. Covers 8.3 short-name and duplicate path spellings; same as .folder-roots."

Rejected: "Anchored only" (8 entries, no over-deny, alternate path spellings not covered). Accepted consequence: the page cannot touch any file named like `sync-base-*` or `.sync-folder*`, or any folder named `sync-cache` or `sync-stage`, anywhere in its fs scope. Widened by MC-13052 to names starting with `sync-cache` / `sync-stage`.

### MC-13052 — The sync-cache and sync-stage denies match names starting with those words, 2026-12-18

Asked (after Gate 1 round 1 showed a Windows trailing-dot bypass, `sync-cache.\x` landing inside `sync-cache`): "deny names STARTING with sync-cache / sync-stage (sync-cache*), as .folder-roots* already does. This slightly widens your MC-13051 over-deny." Answer: "Widen to sync-cache* (Recommended)": "Deny names starting with sync-cache / sync-stage; closes the trailing-dot/space bypass. No app code uses such names."

Rejected: keep the exact names and accept the residual. Amends MC-13051's entry forms for the two directory families.

### MC-13053 — A drive-root sync folder replies an empty label plus a driveRoot flag, 2026-12-18

Asked: "when you pick a drive root (E:\) as the sync folder, its label is empty (no folder name), and the page must never see the full path. What should the pick reply carry?" Answer: "Empty label + flag (Recommended)": "Reply label \"\" plus driveRoot:true; the S7 UI words it as 'the root of a drive'. Full path never reaches the page."

Rejected: the drive letter as the label (the whole path for a drive root; stretches MC-8005).

### MC-13054 — A sync folder the page can reach is allowed with a warning at pick, 2026-12-18

Asked: "a folder the app page itself can reach (for example Downloads\RisuSync, which the page may read, write or delete) could be picked as the sync folder. What should pick do?" Answer: "Warn at pick (Recommended)": "Allow with a warning flag, like the workspace-overlap warning (MC-12974). Contents are sealed anyway."

Rejected: refuse; no check.

### MC-13055 — Floor folders (.ssh, .gnupg, .aws, .git, .docker) are allowed as the sync folder, 2026-12-18

Asked: "should pick allow sensitive 'floor' folders like .ssh, .gnupg, .aws, .git or .docker as the sync folder? (The workspace pick refuses them; your MC-13050 named only the app data folders.)" Answer: "Allow (Recommended)": "Allow; sync folder contents are sealed, and assistant-tool reads are guarded separately."

Rejected: refuse as the workspace pick does.
