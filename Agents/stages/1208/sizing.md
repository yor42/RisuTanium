# #1208 sizing packet: Iris side chat (research stage)

Date: 2026-12-02. Base: origin/main `6fe8be669`. Evidence: `Agents/Findings-2026-12-02-iris-side-chat.md` (sections 1-3 VERIFIED or INFERRED per claim). This packet sizes the later implementation stages; it is the input to each stage's Gate 1, not a plan.

## Mechanism

An opt-in setting shows a side handle in the chat shell (`ShellFloatingButtons.svelte`, `chat-floating-actions`). The handle opens an Iris sheet. The sheet calls `requestChatData(..., 'otherAx')` with:

- risuaccess tools stamped with `mcpURL: 'internal:risuai'`;
- an Iris-owned `toolLoop` whose `advertised` set limits Iris to the tools its stage allows;
- an abort controller whose signal is registered for interceptor suppression;
- `subject` bound to the open character.

Reads run through the MC-3337 choke point (`callMCPTool`). From stage I2 on, writes are proposals that the user applies through the Studio history service.

## Subsystems touched per stage

| Stage | Subsystems (files, from the findings) | Critical contracts | Prerequisite decisions |
|---|---|---|---|
| I0 | `mcp/risuaccess/characters.ts`, `modules.ts`, `utils.ts`, `mcp/toolAuthorize.ts` (action lines), tests | security enforcement; persisted write validity | D9 |
| I1 | `lib/Others/IrisModal.svelte` (or a new sheet), `lib/ChatShell/ShellFloatingButtons.svelte`, a settings page entry, `ts/iris.ts`, `drive/rtb` side store cap, `.bin` leave-out (`binLeaveOut.ts`, `dataLeaveOutSheet.ts`), `request/interceptorSuppression.ts` use, en.ts and 7 locales | security (egress, choke point); format (leave-out, history cap) | D1-D4, D6, D7, D10 |
| I2 | new propose/apply tools under `mcp/risuaccess/`, `toolPermission.ts` classification, `studio/history/studioHistoryService.svelte.ts` callers, sheet cards, en.ts and 7 locales | dirty tracking; persisted write; security (MC-3337 shape) | D5, D8 |
| I3 | Studio `loreListOps.ts`, `regexListOps.ts` callers | persisted write; durability of multi-op steps | D8 |
| I4 | Scripts editor ops (708/745 contracts) | persisted format validity; security (code that runs later) | D8, D9 |

## Size (design estimates, not measured)

I0 about 200-350 lines plus 300-500 test lines. I1 about 350-500 plus 400-600. I2 about 400-600 plus 500-800. I3 and I4 each about 500-1,000 plus a matching test volume.

## Decision-critical product and error behaviour still open

D1-D11 in findings section 8. I1 is blocked on D1-D4, D6, D7 and D10; I2 on D5 and D8. I5 (modules, findings section 6) is optional and not sized here. Error behaviour that is already settled by source:

- a refused or failed tool call returns text to the model, and the loop continues up to 25 rounds (`toolLoop.ts:8`);
- a write approval is once-or-deny (MC-3375, MC-3413).

## Stop conditions

- Do not route Iris writes through the existing `risu-set-*` tools (findings section 5).
- Do not set `toolLoop.workspace` for Iris.
- Do not copy any code from the GPL-3.0 reference plugin.
