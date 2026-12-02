# #1217 Iris I1 stage handoff

Stage I1 of the Iris side chat (parent #1208, findings `Agents/Findings-2026-12-02-iris-side-chat.md`). Branch `claude/1217-i1`, base origin/main `7c9b9b078`. Decisions: MC-6890..6899 in `Agents/mc/1217-i1.md`.

## What shipped

- **Entry.** An opt-in setting, "Iris assistant" (`DBState.db.irisEnabled`, off when absent), in Settings > Input. Its help names what is sent and to which model (MC-6894). It sits beside a "Delete all Iris conversations" action behind a confirm (MC-6899 (5)). When the setting is on, a handle (`data-part="chat-iris-handle"`) appears in the chat shell's floating-action column.
- **Where it shows.** Only the new chat shell shows the handle (MC-6899 (8)). The shell mounts with the chat-shell preview on, the default theme and a single character. The group and no-character path (skill tool only, MC-6899 (2)/(6)) stays as a defensive path with no UI entry.
- **Sheet.** `IrisSheet.svelte` is the default, phone-first chat sheet. `IrisModal.svelte` hosts it and keeps the visual-novel view as an optional in-memory "Novel view" (MC-6897). The sheet shows the model line (MC-6892), Stop, Continue after the round cap, and Reset with a confirm that names the character (closes the MC-4211 leftover).
- **Security path.** A new `internal:iris` client (`src/ts/process/mcp/irisclient.ts`), one `case` in `mcp.ts` and one read table in `toolPermission.ts`.
  - It advertises 7 character and chat reads plus `iris-read-skill`.
  - Every call goes through the MC-3337 choke point (`callMCPTool` → `authorizeToolCall`) with `mcpURL: 'internal:iris'`.
  - The model's `id` is compared with the character bound at send, never used for lookup. Reads resolve through the pinned run subject.
  - Write tools are never advertised.
  - Requests use `requestChatDataMain` (MC-6899 (1)) and one abort signal per run, which is also registered for interceptor suppression (MC-6895).
- **Skills (MC-6898).** `src/ts/iris/skills/cbs-basics.md` is bundled with `?raw`. The system prompt carries only the index. A skill load is a read tool call, capped at 3 loads per reply and cached within a run.
- **History.** One bucket per character, `dialogue:<chaId>`, in the `iris_dialogues` store (MC-6899 (4)).
  - The legacy `current_dialogue` key is the general bucket and is never migrated.
  - A value the build cannot read is kept as an `unreadable:<key>` copy and never overwritten.
  - Cap: 200 lines and 100,000 characters per bucket. At most 40 messages or 16,000 characters are sent.
  - The `.rtb` side section carries every key.
  - A `.bin` export names "Iris conversations" in the leave-out warning before export starts. `irisEnabled` is left out of the `.bin` silently (MC-6899 (3)).
- **Fixes.** `trimDialogueMeta` regex (empty leading alternative). The system prompt no longer embeds the tool schemas.

## Not done here (next stages)

- **I1b (lane A to file).** The remaining skills: generated CBS function reference, triggers and scripts, lorebook, regex, Lua API, app how-to. Also the retirement of `src/etc/airisu.cbs`.
- **I2.** Proposals and writes. Starts only after I1 merges and the maintainer approves (MC-6890).
- **A handle on the legacy chat screen.** Not in I1 (MC-6899 (8)). A follow-up if wanted.
- **I0 (#1216).** Owns `toolAuthorize.ts` and `risuaccess/*`, and neither is touched here. `mcp.ts` and `toolPermission.ts` get additive edits only. Expect a trivial merge if I0 edits the same tables.

## Known limitations (Gate 2 editorial)

- **E3.** The novel skin keeps its own palette, as before.
- **E4.** An `unreadable:<key>` copy is written only once. Fields a later build adds are dropped from read lines. Both affect downgrade or newer-build data only.
- **E5.** If the Iris probe fails to read, the `.bin` export gives no Iris warning. The data stays on the device and is never in a `.bin`.
- **F3.** The in-memory fetch log, which plugins granted `fetchLogs` can read, sees Iris requests, as it sees every model request (MC-6899 (7)).

## Device rows owed (Note 9, not run; synthetic character and chat)

- **I1-1:** at 360 CSS px with the chat-shell preview on and the setting on, the handle shows in the floating column, at least touch size, and covers no header control. With the setting off there is no handle. Screenshots of both.
- **I1-2:** sheet open, composer tapped, soft keyboard up: the composer stays above the keyboard, the newest message stays visible, and Send works.
- **I1-3:** Back with the sheet open closes it. Back during a running reply also stops it, and no reply appears after reopening.
- **I1-4:** Stop during a reply ends the run within about 1 s, drops the question and shows no error alert.
- **I1-5:** a real supported model in OtherAx; ask about the synthetic character's lorebook. The reply quotes the synthetic entry, no approval prompt appears, and the sheet names the model. Then "how do I write an if in CBS?" loads `cbs-basics`. Switching characters shows each one's own conversation. Delete all then leaves both empty.

## Evidence

Plan, gates and reports were kept outside the repository during the session. The PR body carries the test counts, the Gate 2 verdict and the coder deviations.
