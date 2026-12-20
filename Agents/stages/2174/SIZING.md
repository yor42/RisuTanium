# #2174 sizing: shell/spawn capability, consent-first hardening and disclosure (L1 from Hybrid v2 D1-0)

Docs-only sizing packet. Date 2026-12-20. Base `origin/main` 492b6609b. Session `claude/shellsize`. No application code was changed and no product question is decided here.

Authority: issue #2174 (body; no comments); MC-12702 (consent over blocking, best-effort disclosure, do not break genuine use); D1-DESIGN D-02 and leftover L1 (`Agents/stages/hybrid-v2/D1-DESIGN.md`); MC-883 (CHORE-550, the existing stdio consent); MC-8040 (workspace security is best effort with a disclaimer; warn rather than restrict); MC-9380 (Windows `npx.cmd` scope); MC-350 (no unreadable-data loss once an Android MVP is installed); MC-058 (all 7 locales). Per `docs/workflow/gates.md` ("Product restrictions", "MC-8040 check") every restriction below names those and is flagged as unconfirmed until the maintainer rules.

Labels: **VERIFIED** = read in source at the base above (file:line given); **UNVERIFIED** = inferred, not run or not traced.

## 1. What exists today (VERIFIED unless labelled)

1. **The capability.** `src-tauri/capabilities/desktop.json` (window `main`, platforms macOS/windows/linux) grants `shell:allow-spawn` for `node`, `npm`, `docker`, `uvx`, each `"args": true`, plus `shell:allow-kill` and `shell:allow-stdin-write`. `desktop-npx-windows.json` (`npx` → `npx.cmd`) and `desktop-npx-unix.json` (`npx`) add `npx` the same way. `android.json` has no shell grant. The Rust side registers `tauri_plugin_shell::init()` (`src-tauri/src/lib.rs:891`) and has **no custom spawn command**; the page talks to the plugin directly. `tauri.conf.json` has `"withGlobalTauri": false` and `"csp": null` (lines 62, 84).
2. **Only two spawn sites, both in TS.** `Command.create` is called once, in `spawnStdioClient` (`src/ts/process/mcp/stdioSpawn.ts:97`). Callers: module stdio (`src/ts/process/mcp/mcp.ts:210`, reached only through `ensureMCP(url, stdioAdmitted)`) and workspace stdio (`src/ts/process/mcp/workspaceStdio.ts:189`, with a `beforeCreate` recheck). Web and Node-server builds and Android refuse before any prompt (`stdioSpawnRefusal`, `stdioSpawn.ts:14-20`). The Node server has no spawn path (`server/node` hits for `child_process` are `nodeVersionCheck.cjs` and `proxyPolicy.cjs` only; **UNVERIFIED** that those two are benign, not read).
3. **Consent already exists and is TS-only.** CHORE-550 (MC-883): `admitStdio` (`stdioApproval.ts:177`) for modules and `admitWorkspaceStdio` (`:232`) for workspace servers. Both key the approval on a hash of what runs: command, args and env for a module (`stdioSpecHash`, `stdioSpec.ts:81`), definition plus secret values for a workspace server (`workspaceSpawnHash`, `:97`). The prompt (`formatStdioConsent`, `formatWorkspaceStdioConsent`, `stdioSpec.ts:122,152`) shows the program, every argument and each environment entry, and says "a program you start can read and change files on this device" (`en.ts:1075`, `:1079`). Today's model is **yes/no only**: accept stores the hash permanently in `consent/mcp-stdio-approvals.json` (v1, `stdioApproval.ts:12-14`, device-local, never in the database, `.bin` or `.rtb`); decline is remembered for the page only (MC-883 Q2). There is **no Once and no Session choice**. The audit log already has `once` and `always` decision values (`toolAudit.ts:50`); the stdio dialog writes only `always` or `deny` (`:776`).
4. **Saved configuration is not consent today.** A saved workspace server record whose approval row is absent still asks at first spawn (`admitWorkspaceStdio`: approved row → admitted; otherwise ask). So "grandfather the saved config" in ticket item 2 means "do not invalidate existing approval rows or change the hash"; nothing is silently relaxed today. Restore/import clears the rows (D-06, `deviceConsentClear`, MC-883 era `clearWorkspaceStdioApprovalsForRestore`).
5. **Folder grants are a different guarantee.** D1 folder grants are native (Rust registry under `src-tauri/src/folder_fs/`, with arming and Once settle in `arming.rs`). A spawned `node`/`docker`/`uvx` runs with the user's own rights and is outside them. The ticket asks for that to be said plainly.
6. **Disclosure today.** The prompt sentence above is the only statement. `docs/wiki/Utility-Mode.md:112-126` describes the Program (stdio) type and the Filesystem starter and says nothing about the folder-grant boundary (**UNVERIFIED** by a full read of the wiki beyond those lines). Where the user "grants spawn rights": the two prompts above, and the saving surfaces `src/lib/Utility/McpServerEditor.svelte` (stdio type), `McpServerLibrary.svelte` (Filesystem starter, `mcpStarters.ts:33`) and `WorkspaceServers.svelte`; approvals are reviewable/revocable in `src/lib/Setting/Pages/Advanced/WorkspaceToolGrants.svelte` (**UNVERIFIED** that it lists stdio approvals specifically; the file name and the `stdioApproval` import in `WorkspaceServers.svelte` are what was seen).

## 2. Threat statement (ticket item 1)

The consent gate bounds **the model and TypeScript bugs**: a model cannot name a command (it calls tools of a started server) and the TS spawn path asks first. It does **not** bound code that can call the Tauri IPC itself.

| Path in | Attacker | Reaches spawn? | Status |
|---|---|---|---|
| Model-driven (prompt injection steers tool calls) | Untrusted text steering the model | Only through `ensureMCP`, which refuses a stdio URL not admitted by the gate (`mcp.ts` `ensureMCP`, `stdioAdmitted`). The model supplies no command or argv; a server record is created by the user in the editor or imported with a module. A hostile **module/character import** that carries a `stdio:` MCP URL reaches the prompt, which shows full argv and env. | Covered by existing consent; the residual is the user approving a prompt they cannot judge (see Q3). VERIFIED for the gate, **UNVERIFIED** that no tool or plugin API lets the model create a server record (grep of `saveServer`/`addServer` in `src/ts/process/mcp/*.ts` found none; the plugin API v3 surface was not traced). |
| Compromised page (script injection: a sanitizer bypass in rendered chat HTML, or a user-installed plugin) | Arbitrary JS in the `main` window | Yes, by the page's own IPC call to the shell plugin with any `args` for the five allowed names, bypassing every TS gate and the folder grants. With `"csp": null` nothing narrows script injection once it exists. | **Concrete only if a script-injection path exists.** The chat HTML goes through DOMPurify (MC-239 tests) and V2.1 plugin execution is retired (MC-349); whether any remaining path runs attacker script was **not traced** here. Plugin API v3 plugins are user-installed code (trusted by the user's own act). |
| Hostile local process or remote content | Not via this capability | No: capability is `local: true` for window `main` | Out of scope. |

Ticket item 1 asks: if no concrete path exists, record the residual risk instead of building mitigation. Whether a script-injection path exists is a security-assessment question beyond this packet; Q1 asks the maintainer how to treat it.

## 3. Mechanisms considered

| Id | Mechanism | Stops compromised page? | Breaks genuine use? | Size |
|---|---|---|---|---|
| M1 | Disclosure only: prompt/editor/starter/docs copy says stdio programs run with the user's rights and sit outside folder grants | No | No | Tier 0 |
| M2 | Once / Session / Remember on the existing stdio prompts (same model as folder grants), approvals keep today's hash keys and file | No (TS-only) | No (existing rows keep working) | Tier 2 (consent lifecycle) |
| M3 | Approval keyed by command + argument **pattern** instead of exact hash | No | Reduces re-prompts; new persisted shape | Tier 2, new format |
| M4 | Hard refusal for impossible-legitimate argv (protected root, app key material) | Only partly, in TS | Risk of the heuristic trap named in the ticket | Tier 1/2 |
| M5 | Narrow the capability scope (validators on `args`) | Partly | **Yes**: `node`/`npm`/`docker`/`uvx`/`npx` take free-form arguments by design; user-configured servers and the Filesystem starter pin their own flags | Rejected on its face |
| M6 | Native spawn: remove the page's `shell:allow-spawn`; a Rust command spawns, owns stdin/stdout/kill/idle (MC-8565) and verifies a **native** consent record (native dialog or token the page cannot forge), modelled on the folder_fs registry | **Yes** | Not if the transport keeps MCP stdio framing (MC-8566/8567) and every behaviour is kept | Large, Tier 2 critical (security enforcement + Tauri platform config) |

M6 sub-parts (not split into stages unless the maintainer wants it): native spawn/kill/stdin/close events and the idle timer; Windows `npx.cmd` resolution (MC-9380); a native consent record and prompt; removing the capability entries and the `fs_boundary_tests.rs` capability-directory test (`:1119`, reads `capabilities/`); rewriting `spawnStdioClient` for both branches; restore/import clearing (D-06) against a native store; device rows on a Windows desktop. **UNVERIFIED** estimate: comparable to a D1 stage group, not a single stage.

## 4. Proposed stages (each independently shippable; only S1 is needed to meet items 4 and 5 of the ticket)

| Stage | Content | Tier | Kind | Gate notes |
|---|---|---|---|---|
| S1 | Disclosure: reword `mcpStdioConsentQuestion`/`mcpWorkspaceStdioConsentQuestion` to say "outside the folder-access guarantee"; one note in the stdio editor and the Filesystem starter; wiki page `Utility-Mode.md`; threat/residual record. All 8 `src/lang/*.ts`; `localeParity`. | 0 for copy and docs; the editor/starter note is UI | Engine copy: this session or a `sonnet-coder`. UI placement: **separate Opus frontend-design session** | `ui-copy` skill; translator for 7 locales (MC-058); doc-verifier on the docs claims |
| S2 | Once / Session / Remember for stdio. Engine: `stdioApproval.ts` tri-state, Session set in memory, Once not stored, audit `once`/`always`; Remember = existing v1 rows (no new key, no format change). UI: three-choice prompt replacing `alertConfirm`. | 2 (engine: security-enforcement lifecycle) | Engine **and** UI; UI goes to the Opus frontend-design session | designer plan + Gate 1; opus-reviewer at Gate 2 (consent lifecycle); depends on Q2, Q3 |
| S3 | Pattern-keyed approvals. | 2 (persisted format, MC-350 migration) | Engine | Only if Q4 chooses it; otherwise dropped |
| S4 | Hard refusals. | 1 or 2 | Engine | Only if Q5 chooses it; each refusal needs the product-restriction statement (gates.md) |
| S5 | M6 native spawn. | 2 critical, opus-reviewer, senior-advisor challenge before implementation (expensive to reverse) | Rust engine plus TS transport; no new UI beyond the native dialog text | Only if Q1 chooses it; own sizing and stage split before any code |

S1 and S2 are independent of S5. If S5 is later built, S2's Session/Once semantics move to the native record; S2 should therefore keep the choice logic behind one function so S5 can swap the store (design note for the plan, not a decision).

## 5. Security failure scenarios (for the plans and tests)

1. Hostile page calls the shell plugin IPC directly with `node -e …`: **not** stopped by S1-S4 (stated in the disclosure; only S5 stops it).
2. Consent bypass in the TS gate: a stdio URL reaching `Command.create` without `admitStdio`/`admitWorkspaceStdio` (S2 must keep `ensureMCP(url, stdioAdmitted)` and the `beforeCreate` recheck; a test that no path reaches `Command.create` unadmitted).
3. Once leaks into Remember: a Once or Session answer written to the approvals file, or a decline stored as an approval.
4. Hash drift: any change to `stdioSpecHash`, `workspaceSpawnHash`, argument order, case folding or the `risu-mcp-stdio/1` and `risu-mcp-spawn/1` prefixes silently invalidates every saved approval and re-prompts or, worse, collides. (This is the main "no existing setup broken" risk of S2/S3.)
5. Unreadable approvals file: today `unwritable` mode keeps stored bytes and works in memory (`stdioApproval.ts:81-117`); S2 must not start overwriting it (MC-350).
6. Restore/import seal races: a prompt open while a restore clears rows must not re-add an approval (`workspaceSealed`, `:259`); S2's new Session set must be cleared by the same seal.
7. Consent text spoofing: argument or env text with quotes, bidi or zero-width characters hiding what runs (`quoteForConsent` covers this today; any reworded or pattern-based prompt must keep it).
8. S4 false-refusal: a genuine server whose argument contains an app-data-like path or key-file extension is blocked (the heuristic trap the ticket warns about).
9. S5: a native record forged or replayed by the page, a child outliving its owner on quit/restore, `npx.cmd` mapping lost on Windows, loss of MCP stdio framing.
10. Disclosure that overpromises: wording that implies a guarantee the code does not give (scenario 1).

## 6. Tests required (labels per gates.md)

- S1: `localeParity` (compatibility guard); a source/render test that the new strings are present in the consent prompt output (regression reproducer: fails on the old text); doc-verifier on the wiki claims.
- S2: unit tests on `stdioApproval` — Once not persisted; Session cleared at page end and by the restore seal; Remember writes the **same v1 row** (compatibility guard with a golden `consent/mcp-stdio-approvals.json` from before the change); existing saved approval still admits with no prompt (regression guard for ticket item 5, with a representative saved config: the Filesystem starter spec and one workspace server record); decline stays page-session (MC-883 Q2); hash golden values for `stdioSpecHash` and `workspaceSpawnHash` (mutant: change the prefix, test fails). Component test for the three-choice prompt in the UI stage.
- S3 (if chosen): migration test from v1; forward-read of a newer file kept unwritten.
- S4 (if chosen): a table of allowed vs refused argv including genuine MCP launches.
- S5 (if chosen): Rust command tests like `folder_fs` (`command_tests.rs`), a negative test that the capability files no longer grant `shell:allow-spawn`, desktop device rows.
- Mutants named per plan; local `pnpm check`; CI is the full run (this packet is docs-only and CI skips it).

## 7. File overlap with open work

| Open work | Overlap with #2174 | Evidence |
|---|---|---|
| #2349 / PR #2356 (R-1b, `claude/r1b`, open) | `src/ts/process/mcp/mcp.ts`, `toolCapability.ts`, `src/lang/{en,ko,ja,de,es,cn,vi,zh-Hant}.ts` | VERIFIED from `gh pr diff 2356 --name-only`. `mcp.ts` is S2's file; `en.ts` and every locale file are shared by S1/S2. Serialize on them (rebase after R-1b merges). |
| #2192 (reminder tool, parent of #2349) | Same as above | VERIFIED via the PR it contains. |
| #2344 (B-2b2 scheduled runs, page side) | UNVERIFIED: no open PR found by `gh pr list --search`; likely `en.ts`/locales and `.bin` leave-out files, not the stdio files | Re-check the branch when it exists. |
| #2354 (avatar UI) | UNVERIFIED: no PR found; UI session in `src/lib/Utility`/Quick Chat; likely `en.ts`/locales only | Re-check. |
| #2358 (manager layout follow-ups) | UNVERIFIED: no PR found; `WorkspaceManager.svelte`-area; S2's prompt UI is not in the manager, but `WorkspaceServers.svelte` may be adjacent | Re-check. |

No S1-S4 file is shared with the D1 stages (those are Rust `folder_fs` and the folder TS). S5 would touch `src-tauri/capabilities/*`, `src-tauri/src/lib.rs` (command registration) and `fs_boundary_tests.rs`, which D1/desktop-shell work also touches (`git log` on `desktop.json` shows `s1shell` last).

## 8. Questions for the maintainer (numbered; recommended option first; none decided here)

1. **Compromised-page path (the core scope question).** Today page script can start `node`, `npm`, `docker`, `uvx` and `npx` with any arguments, bypassing the consent prompt. Do we (a) disclose only and record this as a residual risk (S1+S2, recommended: matches MC-12702 and MC-8040, nothing breaks), (b) also build native spawn enforcement (S5: removes the page's spawn right, Tier 2 critical, a large separate effort), or (c) do nothing beyond S1? Keeps current scope: (a)/(c).
2. **Three-choice consent (ticket item 2).** Add Once / Session / Remember to the stdio prompts? Today it is yes (stored forever) or no (declined until reload). Consequence: Once and Session leave nothing stored; Remember behaves exactly like today's accept; existing approvals keep working. Recommended: yes, with Remember as the default highlighted answer.
3. **Prompt content.** The prompt already shows the program, every argument and each environment value. Should it add anything (e.g. the server's source: module name or workspace) or stay as is? Recommended: stay as is plus the new disclosure sentence.
4. **Approval granularity.** Keep approvals keyed on the exact spec (today) or approve "command + argument pattern" (ticket wording)? A pattern changes the persisted file and needs a migration (MC-350) and a definition of "pattern" the user can understand; the exact spec re-prompts when any argument changes. Recommended: keep exact spec for now, revisit if re-prompt noise is reported. Keeps current scope: exact.
5. **Hard refusals (ticket item 3).** Refuse any argument at all? Candidates: an argument that names the app's own data folder or key material. A refusal that blocks a genuine launch is exactly the trap the ticket names. Recommended: none; disclose instead.
6. **Saved configuration as consent (ticket item 2 "grandfathering").** Today a saved server still asks at its first start. Keep that (existing approval rows grandfather automatically), or treat a record saved by the user in the editor as consent and skip the first prompt? The second removes a prompt for configs the user typed themselves but also for configs arriving via import/restore. Recommended: keep asking at first start.
7. **Where the disclosure appears.** The prompts and the Filesystem starter (recommended), plus the stdio editor, plus the wiki page; anything else (an Advanced settings line)?
8. **Wording and tone of the disclosure.** One plain sentence that stdio programs run with the user's own rights and outside the folder-grant guarantee, best effort, no guarantee; confirm this is the intended level, to be drafted by the `ui-copy` skill.
9. **Revocation.** Where does the user see and revoke saved stdio approvals today (UNVERIFIED which panel)? Should S2 add a "remembered programs" list, or is the existing approvals surface enough?
10. **UI routing.** Confirm the three-choice prompt and the editor/starter note go to a separate Opus frontend-design session, with the engine stage landing first behind the current `alertConfirm`.

## 9. Recommended path (an input, not a decision)

S1 now (cheap, meets ticket items 4 and 5 and records the residual); S2 as one Tier 2 plan after Q2-Q4 are answered; S3 and S4 dropped unless the maintainer chooses them; S5 only on an explicit "yes" to Q1(b), with its own sizing.
