# #2214 stage handoff: D1-1b, grant persistence and identity

Campaign: Hybrid Assistant v2 (#2150), D1 stage table in `Agents/stages/hybrid-v2/D1-DESIGN.md` (section 13). Next stage: W2-pre (this PC only, diagnostic), then D1-1c (network lift), serialized on `roots.rs`. Each starts only after this PR merges and after the maintainer is asked (MC-3621, MC-3622).

## Completed
- PR from `claude/d11b`, closes #2214, refs #2150 and #2159. The PR records its number and head SHA.
- Grants file `.folder-roots.grants.json` (schema v1, `deny_unknown_fields` at every level) in the new `src-tauri/src/folder_fs/grants_file.rs`, held on Windows from the pre-webview plugin setup to the exit hook through the new `HeldStore` type in `held_file.rs`, which owns the hold and enforces the three caller duties of the #2185 handoff. Roots keeps its own pattern (moving it onto `HeldStore` is a leftover).
- `remembered` is real: kind `assistant` only, the claim must carry a volume identity, the file is written under both locks before the grant is inserted. Unreadable, newer or not-held file: nothing honoured, bytes kept, Remember answers `not-saved`, only `folder_grants_revoke_all` replaces it. `folder_grants_list.store` and `kept` are real; `folder_grants_revoke_all` answers `io` when its write fails. A failed revoke or narrow write sets a pending rewrite, retried by every later grants write and once at exit.
- Optional per-grant `"auto": {"create": n}` (BATCH-GRANT-DESIGN 3.9, MC-12940, MC-12941): `AUTO_CREATE_MAX = 50` (compile-time assert; never lowered without a version change); `n` outside 1..=50, another key inside `auto`, or `auto` on a row without `create` makes the file unreadable; `"auto": null` loads as off and is written back without the key. Only remembered rows are written with it. No IPC sets it and nothing honours it (BG-1 does both). A narrow that removes Create drops it and bumps `rev`.
- New `ident.rs`: `DirIdent {vol, file: Option}` with Windows FFI (volume serial and `FileIdInfo`) and Unix `st_dev`/`st_ino`; `same_dir` needs both file ids (no derived `PartialEq`); `chain` (at most 64, outside every lock); the class rule over canon text plus the `drive_type` seam. Network grant candidates stay `unusable` until D1-1c.
- Yes-only identity match on the grant create and on the workspace `folder_pick` (MC-12944, MC-091 amendment); protected-root identity bonus (design 6.7 Local part); revalidation at run open (`root-missing`, `identity-changed`, `unverifiable`; D-11 null file honoured with equal `vol`; a null ident is never honoured).
- Remember answers `not-saved` while the roots file is NotHeld (MC-12943).

## Decisions (Agents/mc/d11b.md)
- MC-12940 max 50; MC-12941 auto without Create unreadable; MC-12942 MC-12802 closes only partly (residual); MC-12943 Remember refused while roots NotHeld; MC-12944 workspace-pick identity checks (MC-091 amendment); MC-12945 a loaded `ident: null` row is kept and written back, never originated and never honoured (Gate 1 ruling O11; do not "fix" the writer to drop it).

## Tests and evidence (Windows 11 26300, rustc 1.98.1)
- `cargo test --lib --locked folder_fs`: base 203, branch 270 passed, 0 failed. `cargo check --all-targets --locked`: only the base `sweep_write_temps` warning.
- Windows-only rows ran here (none skipped): N10w, W-I1, W-I2, H1, H2, Q4, N9w. Unix-only rows skip here.
- Mutants (scratch copies only): every plan mutant and MQ4 killed; MP8 first survived on a test defect, fixed and killed; MB11 killed at compile time by the const assert. Gate 2 r1's mutant G2M17 (revoke-subject writes before removal) survived, then killed by the added `folder_grants_n15_revoke_subject_removes_rows_on_disk`.
- Not compiled anywhere yet: the cfg(unix) branches (`real_unix::dir_ident`, non-Windows `classify_canon`, `HeldStore` open/write, `install`, `exit_attempt`, the plugin and the Linux exit-hook call, tests U-I1, N28u and the Unix real-store rows). Linux CI is the first compile; macOS is compiled nowhere.
- Gate 1: r1 REJECT (test gaps on the default store and held-file duties), r2 EDITORIAL. Gate 2: r1 REJECT (one missing on-disk test, no production defect), r2 APPROVE (fresh Sonnet re-check; the fix touches no critical contract).

## Binding for W2-pre and D1-1c
- The class enum already carries Network; lifting it is one match arm in the grant pick. The share key is computed from `canon` (nothing persisted). E4-a..E4-e and D-29 go to D1-1c's plan unchanged.
- `FakeFs` has no `set_drive_type` knob (the fake overrides `grant_class`); D1-1c will likely want one. The workspace-pick identity rows live in `grant_tests.rs`, not `command_tests.rs`.

## Leftovers
- Residual (MC-12942): a grant pick vs an existing workspace root (allow-set roots carry no identity) and a new folder around a remembered grant not yet revalidated since start are not caught by identity.
- Named limitation: a workspace pick while the grants file is NotHeld cannot see remembered grants.
- Unix: inode reuse after delete and recreate can leave a recreated folder undetected; `st_dev` stability across remounts is not guaranteed. Unix is outside ruling 8 (MC-12800).
- Move roots onto `HeldStore` in a no-behaviour-change ticket.
