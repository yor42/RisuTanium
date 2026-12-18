# Stage handoff: D1-1c network-share lift (#2229, campaign #2150)

Branch `claude/d11c` from `origin/main` `45903c15b`. One PR, one stage. Tier 2, critical contract: security-boundary (the native folder picks). Decisions: `Agents/mc/d11c.md` (MC-13030..MC-13035).

## What landed

- **Native (`src-tauri/src/folder_fs`).** Network grant candidates are allowed (the lift). Both picks (`Ctx::pick` for workspaces, `grant_pick`/`grant_create` for grants) now apply, in order: class `unusable`; WSL host -> `wsl-folder`; this-PC host (loopback, own names, WebDAV `@...` suffix stripped) -> `this-pc`; unreadable network identity -> `unverifiable`; volume serial equal to any mounted local volume (enumerated by volume GUID plus Local-type letters; fail closed) -> `this-pc`; network env dir (home, app data, app local data) on another share -> `profile-share`; under the locks, after the overlap test, another share key than any counted network root in memory -> `other-share`. Share key = the whole first component of the canon (`\\?\UNC\server\share`), case-folded. Loopback, own-name and WSL roots do not count as the share in use (MC-13031). Nothing is persisted; grants file, roots file, `.bin` and `.rtb` unchanged.
- **Codes.** 29 -> 33: `other-share`, `this-pc`, `wsl-folder`, `profile-share` (the 33rd is a deliberate deviation from D1-DESIGN section 2's 32, MC-13030/MC-13034). TS twin `folderBackend.ts` in order.
- **TS.** `folderShare.ts`: `networkShareOf`, `shareInUse` (null when counted bindings span two shares), `profileShareOf`, `workspacePickRefusal`. `WorkspaceManager.svelte` names the share in the refusal; on `other-share` it auto-drops every orphan binding (workspace gone) whose folder is on a counted network share, on any share, because TS cannot see the refused candidate's share, and retries the pick once, which reopens the folder chooser (MC-13033, extends MC-11352).
- **Strings.** 6 keys under `utility.workspaces` in en.ts and all 7 locales; `unverifiable` and `overlap` keep the generic text until D1-2 (MC-13032).

## Instructions for later stages

- **D1-2:** owns the specific workspace texts for `unverifiable` and `overlap`; the boot retain reconcile also clears an allow-set root that has no binding (Gate 1 advisory A4: today it gives the unnamed `other-share` text with no remedy).
- **D1-4 (grant UI):** must word all four new codes, including `profile-share` ("your user or app data folder is on that share"), and should name the share in use from grants too (TS cannot list grants before D1-4, so today the unnamed text shows when only a grant holds the share).
- **D1-5:** use a clean synthetic profile; legacy allow-set roots are not re-checked (MC-011).

## Known limitations

- RES-1..RES-3 as in D1-DESIGN, with RES-2 per MC-13035.
- Unobserved live: an unreadable mounted volume and a folder-mounted volume (covered through the `VolumeSteps` seam only). An elevated `mountvol` probe is optional (MC-13035).
- If home, app data and app local data sit on two different shares, every network candidate is refused `profile-share` and the text names only one (Gate 1 A3; rare).
- A remote-letter canon (`\\?\Z:`, never observed) is not named by TS; the unnamed text shows.
- After an orphan drop the retry reopens the native folder chooser with no notice, so the user picks the same folder again (the page cannot hand a path to the native pick by design). A later stage could add a one-line notice.
- The share name in the refusal texts is not passed through `escapeBidiControls` (display only).
- A host-less root (remote-letter canon, never observed) counts as a share in use by rule; the FFI-to-`Err` conversion of a failed mount-point read is covered by reading and the seam only.
- cfg(unix) is first compiled by Linux CI.

## Evidence

See the PR body for gate verdicts, test commands and mutant results.
