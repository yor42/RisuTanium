# #1709 stage handoff: S2a (release builds carry the binary stage, native only)

Date: 2026-12-11. Ticket: yor42/RisuTanium #1709 (parent #1696). Branch `claude/1709`. This PR: "Refs #1709" (S2a of S2a, S2b, S3, S4).

## Completed in this PR

- S2a from plan r3 (budget contract; S2a section unchanged in r4/r4a). Gate 1 passed at round 4 after a senior-advisor escalation (three rejects, one root: a decision taken before an await and used after it); plan r4a (E-1..E-9) is the S2b plan of record.
- Rust: `chunk_stage` is ungated. The JNI exports `stageAvailable`/`stageChunk` are `cfg(target_os = "android")` and exist in every Android build. `stage_commit_chunk` is registered on every target and commits through `commit_staged_with` over `RealOps`: take first, then the data-directory lookup, then `write_chunk_key_with`. The caps are 12 entries / 64 MiB. jni 0.21.1 is a non-optional Android dependency; `measure = []`.
- `src/ts/android/stageContract.json` is the caps and faults parity file (Rust tests A-1/A-2 read it). The page reads it from S2b on.
- `release-absence.mjs` treats the stage exports and `stage_commit_chunk` as release CONTROLS.
- Production page writes stay base64. Only the measure bench calls `stage_commit_chunk`.

## Decisions

- The take runs inside `spawn_blocking` (coder deviation 1, accepted at Gate 2): every answer implies its entry is gone.
- `write_staged_key_with` is a `#[cfg(test)]` adaptor that delegates to `commit_staged_with`, so the #1696 commit tests T4-T10/T22 guard the production commit (Gate 2 G2-1).
- MC entries: `Agents/mc/1709.md` (MC-10200..10209 and three pending ids, MC-1709-PA/PB/PC). Owed from lane A: real ids for PA/PB/PC; an MC superseding MC-10152 (jni no longer optional, stage in release, MC-10151 "dark" no longer covers the Rust stage, MC-10150 Kotlin branch live in release, caps 8/32 MiB -> 12/64 MiB); a follow-up issue for stage F (MC-1709-PC).

## Tests and evidence

- cargo test --lib: 955 pass; --features measure: 992 pass. chunk_stage: 39.
- Android check and release builds pass.
- Mutants (scratch):
  - Rust: MR1..MR4 killed. MG1 offset->0, MG2 last->true and MG3 final_key->None are killed after the G2-1 fix (7, 5 and 2 tests fail).
  - Lib: MA1 killed (release-absence FAILED release on a lib with measure-gated exports).
  - MA2 killed.
- A-R1 reproducer: the #1696 plain lib fails release-absence (FAILED release).
- APKs built from ff83aa9b6 (the G2-1 fix and wording changes alter test code and comments only):

  | APK | sha256 | lib | release-absence | dyn-syms |
  |---|---|---|---|---|
  | PR (pure release) | E517EFD6...D9020A | 82200506...EC913 | OK release | both exports present |
  | RS (`-Measure`, no Rust measure feature) | A1A1E2B3...E717FE | 93BEF4DF...694968 | OK release | both exports present |

- Device rows, Note 9 phone 1, lease r1709-n9f (result `%TEMP%\risu-b715\r1709\device\s2a\result-s2a.md`):
  - DV-a1 (PR, debuggable=False): the probe frame got ack -3 with its own seq. A 1 MiB stage plus `stage_commit_chunk` read back exactly.
  - DV-a2 (3 runs): after a reload, the old-id commit got exactly "no staged chunk for this write id and offset", with no file, no temp and the same pid, at about 26 s.
  - DV-a3 (2 runs): after an abort, a late commit got the same fault.
  - DV-a4: `writeStaged` 64 MiB (8 chunks, depth 2) read back exactly in 647 ms. 8 bench acks, and 0 acks in a 30 s idle window. That window is a proxy for "production posts no frames"; the static fact is that only the bench calls the stage.

## Incidents

- During S2a coding, the coder's relative-path PowerShell edit changed the main checkout's `src-tauri/src/lib.rs`. The coder reverted it, and `git hash-object` equals the HEAD blob.
- Lost lease tokens. r1709-n9a earlier, then r1709-n9e (phone 2, granted 2026-12-11T01:25Z): the token file was not on disk after the acquire, so the lease stayed stranded until its TTL ran out. Fix used since: write the token with `[IO.File]::WriteAllText`, verify it, and only then acquire.

## Known limitations

- K3: an orphan stage of up to 64 MiB stays until the next put after 60 s or a page load. This now applies in release.
- K4: CI does not build Android, JNI, Kotlin or `measure`.
- G2-2: `rust-check.yml` does not trigger on `src/ts/android/stageContract.json`. This fails closed, and S3 edits Rust in the same PR.
- `StageBridgeTest.kt` keeps "measurement-only" wording and was not run (the Kotlin diff is comments only).
- R8 keep rules are inherited, and DV-a1's ack shows they hold.

## Next stage (S2b, page production writer)

- Start from plan r4a (`%TEMP%\risu-b715\r1709\plan\plan-r4a.md`, sha256 9C838DF36D40506D9ACBF642082A76D7D4603E54ACE7F112CA3FF217B18D8C5E; Gate 1 round 4 result 667224EE...), only after this PR merges.
- Route contract RC-1..RC-9 and budget contract BC-1..BC-6; tests B-*, MP52..MP62, the B-LA guard.
- Then S3 (batch routes) and S4/DV-s4 (the store2 bridge-share measurement for MC-10207, before the store2 batch stage is built).
- Ask the maintainer before starting the next stage (MC-3621).
