[APPROVE]

# Gate 2 re-check, round 2: #3107, the root query on Android

Read: the uncommitted change of `SafTreeOps.kt`, `SafTreePolicy.kt` and `SafTreePolicyTest.kt` on db6afd8d5. It equals `code5.diff`.

## Summary
- No finding. The change does what it says, and I found no path where the newly reachable answer deletes, overwrites, releases a permission or forgets a folder.
- All three questions of the core rule: no.
- **Still owed:** device row N6 on a build with this change. Everything below about a real phone is reading, not a run. Run 4 used a build of db6afd8d5, without the change, so it does not count for N6.

## Findings
None.

## 1. Cause and the separation of cases
The cause fits. In the android-36 source, `DocumentsProvider.query` turns `FileNotFoundException` into a null cursor. `enforceTree` returns early for the tree's own document, so nothing else answers first. The old code made `io` of a null cursor, which is what N6 showed.

| Case | What Android does | Answer now | Before |
|---|---|---|---|
| Folder renamed, card out | provider answers null | `not-found`, so `Missing` | `io` |
| Provider absent or disabled | no client | `io` | `io` |
| Provider dies during the query | `DeadObjectException` | `io` | one silent retry, then `io` |
| Grant revoked | `SecurityException`, from the acquire or the query | `security`; Rust then reads the grant list and says `Revoked` or `Denied` | same |
| Other provider error | its exception | `io`; `IllegalArgumentException` stays `not-found` | same |
| Empty cursor | no row | `not-found` | same |

In Rust, a missing grant is found before the root query, in `AndroidTreeIo::root` and in `Authority::check`.

## 2. Consumers
Only `Link::query_root` uses the verb `rootInfo`. It has two production callers: `Authority::check` and `AndroidTreeIo::root`. `root_answers`, `proven_absent` and `confirm_empty_root` ask through the verb `query`, which did not change. A missing root is still `io` there, never "the file is absent".

| Consumer | With `Missing` | Loss |
|---|---|---|
| `SafSink::open` | `root-missing`; no sink exists, so no list, write or delete runs | none |
| Session open | `access-lost` before the marker is read, before `bind`, before the base file is touched | none |
| Slot commands (list, set up, publish, prune) | `access-lost` before the body runs, so no key file is deleted | none |
| Pull, push, check, repair, sweep | all need an open session. A root lost later in a session still gives `io` | none |
| `Authority::check` | returns a code; changes no row and releases no grant | none |
| `checked_read` | `root-missing` outranks what the body said, also a `not-found` | none |
| `checked_write` | refused before a verb runs. No write verb asks for the root, so `Missing` never claims "nothing changed" after a change. A finished write only loses its "verified" | none |
| Binding clean-up at app start (`reconcileSafBindings`) | drops a binding only on `not-consented` | none |
| Undo journal | `resolveHeld` stops at the failed root check, and `root-missing` is an abort code: entries and copies stay | none |
| Undo | refused with "The folder can't be found. Choose it again." | none |
| Tool gate, runs, schedules | the call is refused, reason `folder-missing`, the same reason as before | none |
| Sync page | `access-lost` is "unchanged" for pull and push; the message has the button "Choose a folder" | none |

- When the folder comes back under its name, the same record opens without a new choice. The Rust test for this passes, and N6 step 2 showed it on the phone.
- A permission is released only if the person presses the button and picks another folder. That is the known path of MC-17361. The old folder's files stay.

## 3. Android versions, lifetime, blocking
- `acquireUnstableContentProviderClient(Uri)` (API 16), the 5-argument `query` (API 5) and `close()` (API 24) all exist at minSdk 24.
- The cursor closes before the client, and the client closes in `finally`. If the acquire throws, there is no client to close.
- The call runs on the same plugin worker as before, and Rust's time limit is the same. Neither the old nor the new call passes a cancellation signal. The client's own time-out is off by default.
- An unstable client does not take the app down when the provider dies.

## 4. Tests
I compiled `SafTreePolicy.kt` and its test file outside the tree and ran them with JUnit (Kotlin 2.0.21, JDK 21).

| Variant | Result |
|---|---|
| As it is | 30 passed |
| My mutant: the client is closed only after a row | killed, 2 tests |
| My mutant: a failed ask (dead provider) counts as a missing document | killed, 1 test |

- The second mutant is the dangerous mix-up, so the decision is held. The coder's three mutants cover the other branches; I did not repeat them.
- The use of the client inside `rootInfo` is held by no JVM test, because it needs Android. N6 is its check.
- Rust, program built from 42aac6dca with the mutant switch off: `saf_tree::` and `sync_folder::`, 939 passed, 0 failed, 4 ignored. Since then only a comment in `sync_folder/mod.rs` changed.
- Not run: `pnpm check` and TypeScript tests (no such file changed), Gradle in the worktree, any device.

## Known limitations (one line each, no fix asked)
- A provider process that dies during the root query now gives `io` once instead of a silent retry. Rare; the next press works.
- A provider that dies between the query and the read of its row makes `moveToFirst` answer false, which reads as a missing folder. The old code did the same. Very rare; nothing is lost, the text only names the wrong cause.
- A folder that goes away in the middle of a Sync still shows the "Couldn't read or write" text. The next press shows the lost-access text.

## Corrections to the coder's report
None. Its open items 1 to 4 are accurate. Android 10's own source is not in this SDK, and I did not read it either.

## Maintainer questions
None.

## Artifacts
`C:/Users/yoonc/AppData/Local/Temp/risu-b715/syncsaf3/scratch/g2r2/`: `run.py`, `kt.log`, `rs.log` and one folder per variant. Nothing was written in the repository.
