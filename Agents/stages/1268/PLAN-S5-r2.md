STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #1268 S5 plan r2: MCP server UI and the Windows npx spawn scope

Revision of PLAN-S5.md (r1) after the Gate 1 [REJECT] (g1-report.md). Sections unchanged in substance cite r1.

## Summary
1. UI over the merged S1-S2b model; base origin/main 2558dcc5c; no persisted-format change.
2. New: a Windows-only shell scope maps the spawn name `npx` to `npx.cmd` (maintainer ruling this session; #1455 Windows clause; S3S N1). The stored and consent-visible command stays `npx`.
3. Sign in and the LAN toggle use only the stored record, re-read after every await; both are disabled while the draft differs from it.
4. Library Remove revokes LAN consent only after a successful removal that leaves no other holder of the id.
5. Gate 2: opus-reviewer, security boundary (shell spawn scope; LAN consent order).

## Requirements and scope
As r1, plus the #1455 Windows clause for `npx`. Out of scope: module stdio framing and the notification wait (#1455 module half; MC-175, MC-8566/8567); `npm` on Windows (O-3); run path, gate, OAuth flow, Hybrid. The PR body says `Refs #1455`.

## Approach and stages
C0, Windows spawn scope (security boundary; first, its own commit-sized unit):
- Mechanism (REOPENED; tauri-plugin-shell 2.4.0 per the main checkout's Cargo.lock):
  - `Command.create(command, args, {env})` (stdioSpawn.ts:97) sends `command` as the program.
  - `ShellScope::prepare` (commands.rs:140) takes the FIRST allow entry with `name == program` (scope.rs:261). It searches the union of all active capabilities' command scopes (commands.rs:107-113; tauri 2.12.1 ipc/authority.rs:526-550).
  - It spawns that entry's `cmd` via std `Command::new` (scope.rs:317-321, process/mod.rs:167).
  - A capability is active only on its `platforms` (tauri-utils 2.10.1 capability.rs:209-215, resolved.rs:160).
  - 2.4.1 and 2.6.0 use the same `find`.
- Consequence: when two `npx` entries apply on one platform, scope-id order decides, and that order is not a contract. So each platform gets exactly one `npx` entry:
  - `desktop.json`: remove the `npx` entry. node, npm, docker, uvx, kill, stdin-write and fs stay. The Rust `desktop_scope_lists` (folder_fs/command_tests.rs) reads only the fs scope.
  - New `desktop-npx-windows.json`: identifier `desktop-npx-windows`, `local: true`, windows `["main"]`, platforms `["windows"]`, one `shell:allow-spawn` allow `{name: "npx", cmd: "npx.cmd", args: true}`.
  - New `desktop-npx-unix.json`: same shape, platforms `["macOS", "linux"]`, `cmd: "npx"`.
  - `src-tauri/gen/schemas/capabilities.json` mirrors both files (the tracked-schema guard checks it). tauri-build regenerates it from every capability file. The coder hand-mirrors it. If a build runs, first copy the main checkout's gitignored Cargo.lock into the worktree: the worktree has none, and cargo would resolve newer versions.
- Records, hashes and consent text stay the same. The spec hash and the consent cover the stored `npx`, so earlier approvals stay valid. Module stdio also gains the Windows spawn, still behind its own consent; its framing defect stays in #1455.
- Security review:
  - Batch arguments: `npx.cmd` runs through cmd.exe, and with `args: true` every stored argument (user or module) reaches it. CVE-2024-24576 was fixed in Rust 1.77.2: std escapes batch arguments and refuses, with InvalidInput, any argument it cannot escape. The start then fails, which is fail-closed. No rust-toolchain file is tracked; release-desktop.yml:170 and desktop-test-build.yml:87 use `dtolnay/rust-toolchain@stable`; local rustc is 1.98.1. Which characters std refuses: UNCERTAIN (no rust-src installed); P3c records the newline case.
  - Lookup: std searches a PATH set in the env first, then the app directory, the system directories and the parent PATH. A PATH in a server's env already steers every entry; plain env shows in the consent, and PATH is refused as a secret (`code-env`). Not a new class.
  - Kill: Kill ends cmd.exe only (CommandChild::kill -> SharedChild, process/mod.rs:78-80), so npx's node child may outlive it. Unix SIGKILL to `npx` has the same class; Windows now reaches it too (O-4, P3d).
  - CREATE_NO_WINDOW applies to cmd.exe (process/mod.rs:172-173). Android: both new files name their platforms; the existing Android spawn test covers them.
  - uvx, node and docker ship as .exe, which std finds (uvx INHERITED; P3e). `npm` stays unmapped (O-3).

UI (as r1, with these changes):
- Editor Sign in and LAN toggle use the stored record's id, name and URL from `readServerList(DBState.db.utilityMcpServers)`, never the draft:
  - Read the stored record. If `admitServerUrl(stored.url,false)` is `needs-lan` and neither `getAllowPrivate()` nor `hasServerLanConsent(id, stored.url)` holds, call `grantServerLanConsent(id, stored.name, stored.url, alertConfirm)`. A decline stops silently.
  - After each await, re-read. If the record is gone, is no longer `http`, or has a different URL from the consented one, stop with `refusal.changed` and skip `signInServer`.
  - Then call `signInServer(id)`, which re-checks consent on the stored URL (mcpOAuthSignIn.ts:328,339).
  - Sign in and the toggle are disabled while the draft differs from the stored record (hint `editor.saveFirst`). The toggle's grant, revoke and state use the stored URL and name.
- Library Remove: call `removeServerRecord(entry.raw, confirm)`. Call `revokeServerLanConsent(id)` only when the result is `{ok: true}`, `entry.raw.id` is a string, and no element of a fresh `readServerList(...)` holds that raw id. Otherwise revoke nothing. Reason: revoke deletes every grant of the id (mcpServerNetworkConsent.ts:183-187), while removal removes one element by identity (mcpServerModel.svelte.ts:615-656).
- Filesystem folder: trimmed, non-empty and not starting with `-` (`page.folderDash`), because copyStarter passes it as the last argument.
- WorkspaceServers changed row: under `changedNote`, the current target, bidi-escaped: `changedUrl(url)` or `changedCommand(command line)`.

Dispatches, one writer at a time:
- C0 Sonnet: capability files, gen schema, tauriCapabilities.test.ts (U22-U24).
- C1-C3 and the translator as in r1, plus U11b, U11c and the U7 extension in C2, the U8 extension in C1 or C2, and the U15 extension in C3.
- Then targeted tests, `pnpm check`, scratch mutants and Gate 2 (opus-reviewer).

## Expected files
As r1, plus:
- `src-tauri/capabilities/desktop.json` (npx entry removed);
- new `desktop-npx-windows.json` and `desktop-npx-unix.json` in the same folder;
- `src-tauri/gen/schemas/capabilities.json`;
- `src/ts/tauriCapabilities.test.ts`.

No Rust source or Cargo change.

## Invariants and compatibility
As r1 (I-S1 to I-S5), plus:
- I-S6 On each desktop platform, the effective spawn scope holds node, npm, npx, docker and uvx exactly once each, all with `args: true` and none a sidecar. Windows maps `npx` to `npx.cmd`; every other name, and every name on macOS and Linux, maps to itself. Android has none.
- I-S7 LAN check, prompt, grant, revoke and Sign in act only on the stored record's id, name and URL, re-read after each await.
- I-S8 A removal revokes an id's LAN consent only when no entry still holds the id.
- MC-175/223/350: no format change, and stored commands are unchanged. Upstream modules, `.bin` and `.rtb` are unaffected.

## Acceptance scenarios
AS1-AS5 and AS7 as r1, plus: AS3, an unsaved URL edit disables Sign in and the toggle, and consent names the stored origin. AS1, removing one duplicate keeps the survivor's consent, and the folder `-x` is refused.
AS6 (rewritten): Windows desktop starts the Filesystem starter (`npx` through `npx.cmd`), and the consent shows `npx -y @modelcontextprotocol/server-filesystem@2.4.2 <folder>`. macOS and Linux spawn `npx` as before. Android and the web list stdio servers as "Desktop app only" and ask nothing. Unreadable and shared entries show "Needs a newer version".

## Required tests
Base 2558dcc5c. RR rows are DESIGNED, NOT DEMONSTRATED. Classes:
- RR: regression reproducer.
- CG: compatibility guard.
- DX: diagnostic.
- NM: new-behaviour test on new code. On the base it fails only because the module is missing, so it is acceptance evidence, not a reproducer.

Fixtures as r1 (MC-329). Capability tests read the real files through `import.meta.glob`. U1-U21 stay as in r1 except:

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| U7 ext | remove ok: revoke once; decline: none; `changed` refusal: none; one of two same-id entries removed: none, survivor still consented; last one: revoked; id-less: none | NM | n/a | Library, consent mocked |
| U8 ext | folder `-x`, ` -x`: `folderDash`, nothing copied | NM | n/a | Library |
| U11b | stored `http://192.168.1.2`, draft `.3`: Sign in and toggle disabled, `saveFirst`; no check or grant for either origin; after Save the stored URL is used | NM | n/a | Editor |
| U11c | URL rewritten via `writeServerRecord` while the prompt is open; accept: no `signInServer`, `refusal.changed` | NM | n/a | Editor, deferred `alertConfirm` |
| U15 ext | changed http row shows the current URL, stdio row the command line, bidi-escaped | NM | n/a | WorkspaceServers |
| U17 | `min-h-11`, named inputs, `flex-wrap`, `min-w-0 break-words` | CG (source-style guard on new components; no base run; D7 is the real check) | n/a | components |
| U22 | the effective Windows spawn scope (union of capabilities whose platforms include `windows`) maps `npx` to `npx.cmd`, the others to themselves | RR | 2558dcc5c: the assertion fails because `npx` maps to `npx` (desktop.json:29-30) | tauriCapabilities.test.ts, real files |
| U23 | each desktop platform has every SPAWN_NAMES name once, with `args: true` and no `sidecar`; macOS and Linux map each name to itself; desktop-capability names are `node, npm, docker, uvx` (replaces "the desktop capability grants all three with the same program list") | CG before and after, except the updated desktop-capability list | n/a | tauriCapabilities.test.ts |
| U24 | existing guards: schema mirror; no Android spawn; only process-tool shell ids | CG before and after | n/a | existing |

## Mutants to kill
MU1-MU22 as r1. MU19 gains three variants, each killed by U7: revoke after (a) a decline, (b) a refusal, (c) a removal that leaves another holder of the id.
- MU23 Windows file `cmd: "npx"`: U22.
- MU24 `npx` entry left in desktop.json: U23 uniqueness, U22.
- MU25 Windows file without `platforms`: U23 (Linux and macOS get a second `npx`) and the Android spawn test.
- MU26 Unix file missing or mapping to `npx.cmd`: U23.
- MU27 consent check or grant from the draft URL or name: U11b.
- MU28 Sign in enabled while the draft differs: U11b.
- MU29 no re-read after the prompt: U11c.
- MU30 leading `-` folder accepted: U8.
- MU31 changed row without the current target: U15.

## Device rows owed to lane A (synthetic data)
As r1 (D7, D8a, D9b, D8b, S5-U1 to S5-U4), with P3 replaced by these PC rows on Windows desktop (`pnpm tauri dev`), using folders under %TEMP% only:
- P3a (DX, optional): on the base build, the Filesystem starter fails to start because the program is not found.
- P3b: the consent shows `npx -y @modelcontextprotocol/server-filesystem@2.4.2 <folder>`, and the server starts and lists tools. For folders `a b`, `p%PATH%q`, `x&y^z` and one with a trailing `\`, the allowed directory equals the input exactly. Record whether npx resolved 2.4.2.
- P3c: a server argument containing a newline makes the start fail with a notice, and no process is left.
- P3d (O-4): after each of Stop, edit and disable, no `node.exe` naming server-filesystem remains after 10 s. If one remains, stop and report before merge.
- P3e: a `node` server (S3S P1 harness) still starts, and so does a `uvx` synthetic server if uv is installed.

## Risks and trade-offs
As r1, plus:
- cmd.exe parsing relies on std's escaping. Toolchains track `stable`; a toolchain pinned below 1.77.2 would reopen the class.
- On Windows a server's node process may survive a kill until its stdin closes (O-4, P3d).
- Module stdio `npx` now spawns on Windows after module consent, but a standard server may still hang there (#1455 module half).

## Finding dispositions
1. ADDRESSED: C0, I-S6, AS6, U22-U24, MU23-MU26 and P3a-e; Gate 2 goes to opus-reviewer as security-boundary. r1's "no shared cause" claim is withdrawn for the Windows half.
2. ADDRESSED: I-S7, re-read after each await, disabled on a dirty draft; U11b, U11c, MU27-MU29.
3. ADDRESSED: I-S8; U7 extension; MU19 a-c.
4. ADDRESSED: the changed row shows the current target; U15, MU31.
5. ADDRESSED: `page.folderDash`; U8, MU30.
6. ADDRESSED: U17 is labelled CG.
7. No action requested.

## Premises
REOPENED:
- Repository: capability files (desktop, android, migrated); tauriCapabilities.test.ts; stdioSpawn.ts:1-130; mcpServerModel.svelte.ts:586-656; mcpOAuthSignIn.ts:328-339; mcpServerNetworkConsent.ts:112,159,183-187.
- tauri-plugin-shell 2.4.0: commands.rs:99-148; scope.rs:60-120, 240-326; process/mod.rs:78-80, 120-179; the `find` also checked in 2.4.1 and 2.6.0.
- tauri 2.12.1: authority.rs:518-551.
- tauri-utils 2.10.1: capability.rs:207-215; resolved.rs:160; acl/build.rs:217; schema.rs:323-336.
- The main checkout's Cargo.lock (gitignored; absent in the worktree); the workflow toolchain lines; `rustc --version`.
- `gh issue view 1455` (OPEN); S3S N1.

INHERITED: the rest of the r1 premises, and the PLAN.md rulings from sizing.

NOT VERIFIED: which arguments std refuses (P3c); that uvx ships as .exe (P3e); whether node outlives cmd.exe (P3d).

## Open items
- O-1: as r1 (non-blocking; default kept).
- O-2: closed; Gate 1 accepted `workspaceStdioDeclined`.
- O-3 (product/security scope, non-blocking): `npm` on Windows is also a `.cmd`.
  - Recommended: leave `npm` unmapped. The ruling names only npx, no starter uses npm, and it keeps one batch entry out; #1455 keeps the npm note.
  - Alternative: map `npm` to `npm.cmd` in both new files; U22 and U23 gain one name.
- O-4 (stop condition): if P3d shows a surviving process, the fix is a process-tree kill in Rust, outside this plan. Ask the maintainer.
- Gate 2 failure scenarios: a spawn name resolving to an unintended program or platform; cmd.exe argument injection; consent granted for an origin other than the one signed in to.
- Artifacts: this file and PLAN-S5-en-keys-r2.md in %TEMP%\1268-s5-design. Nothing was written in the repository; no location survey is needed.


## Gate 1 round 2 amendments (opus-reviewer [REJECT] F1 substantive, F2-F6 editorial; applied in place, mechanism unchanged)
- STATUS: Gate 1 round 2 [REJECT] answered by these amendments; the orchestrator accepts the editorial/substantive text fixes without a third full round and Gate 2 checks them (F1 targeted check).
- A1 (F1) LAN toggle and Sign in state: after every `grantServerLanConsent`/`revokeServerLanConsent` the UI re-reads `hasServerLanConsent(id, stored.url)`; that reading alone drives the toggle state and the notice. `editor.lanNotSaved` ("Allowed until the app restarts...") shows only when the re-read shows the requested state and `persisted` is false. A grant or revoke whose re-read does not show the requested state shows `editor.failed`. Sign in treats a grant that does not show on the re-read as a failure and does not call `signInServer`. Library Remove's revoke is best effort (id is gone); one line in the PR body. Add U13 rows: `store.write` throwing in loaded mode for grant and revoke, and unwritable mode; mutant MU32 (toggle or notice driven from `persisted` alone).
- A2 (F2) The sheet shows shared (duplicate-id) entries with the library's `page.duplicate` label (no new key), not "needs a newer version"; unreadable entries keep `needsNewer`. AS6 reads accordingly.
- A3 (F3) The coder matches `src-tauri/gen/schemas/capabilities.json` byte for byte with tauri-build output (compact `serde_json`, struct order identifier, description, local, windows, permissions, platforms; scope-entry keys sorted; no trailing newline) or generates it through a build (main checkout's Cargo.lock copied first) and diffs.
- A4 (F4) Wording: the scope order is deterministic by capability identifier but undocumented; one entry per platform stays the design.
- A5 (F5) P3b: if the allowed directory differs from the input, stop and report before merge.
- A6 (F6) The npx capability ruling is recorded as MC-9380 (maintainer, AskUserQuestion this session) in Agents/mc/1268-s5.md and cited in the PR body.
- Reviewer's evidence kept: batch arguments with newline or CR fail closed (InvalidInput); other hostile arguments pass unchanged (probes on rustc 1.98.1).
