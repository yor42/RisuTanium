### MC-9140 — #1532, 2026-12-08: The roots file is created at startup when missing

To close the first-creation race of `.folder-roots.json` (R-first, MC-9065), the app holds the file open from startup, so the file must exist then. When it is missing at desktop startup the app writes the empty v1 file, `{"v":1,"roots":[]}`, and holds it. The format is unchanged (MC-8870); the file now exists even for a user who never picked a folder. Asked by the #1532 session with AskUserQuestion; answer "Create at start (Recommended)" over "Create on first pick only".

### MC-9141 — #1532, 2026-12-08: A roots file the app cannot hold fails closed for the session

If the app cannot take its exclusive hold on `.folder-roots.json` at startup (another program has it open past the retries, a read-only attribute, a permission failure, a directory at the path, or a failed creation), the roots act like an unreadable file for that session: nothing in the file is honoured, its bytes stay untouched, new picks are kept in memory only with a not-kept reply, and forget-all clears memory and reports a failure without writing. Asked by the #1532 session with AskUserQuestion; answer "Fail closed (Recommended)" over "Continue unprotected, log" and "Read-only hold if possible".

### MC-9142 — #1532, 2026-12-08: Other programs cannot open the roots file while the app runs

While the app runs on Windows, antivirus, backup and indexing programs get a sharing violation when they open `.folder-roots.json`. The read side of #1269 (T6-2b) reads the file through the held handle, never by name. Asked by the #1532 session with AskUserQuestion; answer "Accept (Recommended)" over "Don't accept".

### MC-9143 — #1532, 2026-12-08: A roots write never leaves the file unheld (amends MC-9063)

On Windows a roots write renames the held old file aside to a roots temp name through its own handle, then renames the held new temp into the vacated name and keeps that handle as the new hold; the old file is deleted through its handle. This amends MC-9063's rename "replacing an existing file". A crash or power loss between the two renames, or a failed rollback, leaves no roots file: the next start creates an empty one and the user picks the folders again. Asked by the #1532 session with AskUserQuestion; answer "Never unheld (Recommended)" over "Never unheld + restore" and "Drop then rename".

### MC-9144 — #1532, 2026-12-08: The hold and the creation at startup are Windows only

The 8.3 short-name race exists only on Windows. Creation at startup (MC-9140) and the hold apply on Windows only; Linux and macOS keep today's behaviour, with no file until the first pick. Asked by the #1532 session with AskUserQuestion; answer "Windows only (Recommended)" over "All desktop".

### MC-9145 — #1532, 2026-12-08: Keep the hold over refusing short-name spellings

Gate 1 of #1532 offered an alternative: the fs guard refuses any page path with an 8.3-shaped component, closing the alias channel for every deny entry without holding the file, at the cost of refusing genuine `NAME~1.EXT` names in granted folders and a new design round. The maintainer kept the hold. Asked by the #1532 session with AskUserQuestion; answer "Keep the hold (Recommended)" over "Switch to alias refusal" and "Both".
