# #2338 design note: manager UI theming (assistants view, preset pin, samplers, assistant editor)

Base: origin/main 2c71d8c8e. Branch `claude/mgrtheme`. Tier 2 (7 Svelte components, two registries, one census test). No engine, format or behavior change.

## Sizing

| Component | Lines | Parts today | Role |
|---|---|---|---|
| ManagerAssistants.svelte | 51 | none | assistants view router (M3) |
| ManagerAssistantList.svelte | 62 | none | list (M3) |
| ManagerAssistantCreate.svelte | 71 | none | create form (M3) |
| ManagerAssistantDetail.svelte | 193 | none | one-record Utility/Hybrid editor with persona (M4) |
| ManagerStartupResume.svelte | 58 | none | startup switch inside the editor (M4) |
| ManagerPresetConnection.svelte | 134 | none | preset pin (M2) |
| ManagerPresetSamplers.svelte | 156 | none | sampler rows (M2) |

All seven are already in the ManagerScreen import closure, so `managerParts.test.ts` recomputes their parts once they carry any. Out of scope: ManagerScreen, PresetList, PresetEditor (already parted, #2287), ManagerCover, DuplicateDialog, the notes view (B1c mounts) and the avatar picker (#2336, later session).

## Constraints

- Colours only from the theme tokens (`textcolor`, `textcolor2`, `bgcolor`, `darkbg`, `darkbutton`, `selected`, `borderc`, `darkborderc`, `draculared`), opacity modifiers allowed. No new fonts: the app face carries the type.
- Every `data-testid`, role, label association, `aria-*`, handler, `{#if}` branch and DOM order of interactive controls stays. Wrappers are added around existing nodes; no control is removed, merged or reordered, except Duplicate/Delete keep their order and only gain spacing.
- No new `en.ts` keys (so no translator round). Every visible word already exists.
- Phone-first: Note 9 is 360 CSS px wide; every control this change touches keeps or gains `min-h-11` (the sampler "Use global" checks gain it through `className`; the untouched Temperature and Max response tokens checks in ManagerPresetEditor stay as they were); nothing relies on hover.
- B1c mount points (`manager-assistant-notes`, `manager-assistant-list-anchor`, `manager-assistant-memory`) stay empty and untouched apart from gaining no classes.

## Direction

The manager is a workbench for a few long-lived records, not a feed. So: quiet structure, one emphasized element. The emphasized element is the **identity header** of the assistant editor: avatar slot, name, preset, default badge. Everything else is grouped by what it does, separated by hairline `border-darkborderc` dividers (`border-t pt-4`), not boxed into identical cards. Boxes are kept for things that are a state the user must notice: alerts (`border-draculared`), and the switches.

Information encoding, not decoration:
- **Overridden sampler = left accent rule.** A sampler row that overrides the global value gets `border-l-2 border-borderc pl-3`; a row on "Use global" has a transparent rule of the same width, so nothing shifts when toggled. Scanning the column shows which values the preset pins.
- **Default assistant = pill badge** in the row and the identity header (`rounded-full border border-borderc px-2 text-sm`), instead of a third grey text line.
- **Warning states = the damaged-preset alert box** already used in PresetEditor (`rounded-md border border-draculared p-2 text-draculared`): pin mismatch/missing, "choose a preset" in the editor, create/editor refusal notices.
- **Destructive separation:** Duplicate left, Delete right (`justify-between`), so Delete is never the button next to the thumb's last tap.

## Wireframes (360 px)

Assistant list (the Default badge follows the preset name on the second line, so the row's text order is unchanged)
```
[ New assistant ]                  9/10
┌──────────────────────────────────────┐
│ Name (bold)                          │  selected: border-borderc bg-selected/30
│ Preset name (textcolor2)  (Default)  │
└──────────────────────────────────────┘
┌──────────────────────────────────────┐
│ ...                                  │
└──────────────────────────────────────┘
2 assistants can't be read. (sm, textcolor2)
```

Assistant editor (detail)
```
[slot] Name (xl bold)
       Preset name   (Default)
──────────────────────────────────────
Name                (label above field)
[ input                             ]
Preset
[ select                            ]
  ┌ alert: choose a preset ┐ (when unresolved)
──────────────────────────────────────
Persona
[ textarea                          ]
help (sm)
──────────────────────────────────────
[ Default assistant           (o ) ]
[ Resume at startup           (o ) ]
help / reason (sm)
──────────────────────────────────────
(memory mount, empty)
[ Start Hybrid      (primary)       ]
[ Start Utility     (outlined)      ]
reason (sm)
──────────────────────────────────────
┌ alert: notice ┐
[ Duplicate ]                [ Delete ]
```
The slot is an empty `div` with `empty:hidden`, so it takes no space until the picker session fills it; the header is `flex items-start gap-3`, which then lays the picker left of the name with no change here.

Samplers (inside the preset editor)
```
Samplers (heading, textcolor2)
| Top P                    [x] Use global      <- rule transparent
| Top K                    [ ] Use global      <- rule borderc
| [ 40            ]
```
Label left, check right on one line (`flex flex-wrap items-center justify-between gap-2`), value below. The three select rows (thinking type, adaptive effort, DeepSeek) use the same row.

Pin (inside the preset editor)
```
Connection (heading)
status line (sm, textcolor2)  | or alert box (draculared)
[ select connection         ]
[ Use global setting ] (outlined)
  proxy group: Request model [input] / Format [select]  (border-l rule, like an override)
```

## Parts (MANAGER_PART_NAMES additions; reach marked R)

Shared: `manager-switch` (R), `manager-switch-track`, `manager-switch-thumb`, `manager-badge`, `manager-alert`, `manager-section` (R where it holds controls; one name, the census decides), reuse of `manager-field`, `manager-field-label`, `manager-start`, `manager-start-mode`, `manager-start-reason`.

Assistants: `manager-assistants` (R), `manager-assistant-list` (R), `manager-assistant-list-head` (R), `manager-assistant-count`, `manager-assistant-empty`, `manager-assistant-items` (R), `manager-assistant-item` (R), `manager-assistant-row` (R), `manager-assistant-row-name`, `manager-assistant-row-preset`, `manager-assistant-unreadable`, `manager-assistant-create` (R), `manager-assistant-create-title`, `manager-assistant-actions` (R), `manager-assistant-detail` (R), `manager-assistant-identity`, `manager-assistant-avatar-slot`, `manager-assistant-title`, `manager-assistant-subtitle`, `manager-assistant-persona-help`, `manager-assistant-persona-unreadable`, `manager-assistant-default` (R), `manager-startup-resume` (R), `manager-startup-resume-help`, `manager-startup-resume-reason`.

Pin: `manager-pin` (R), `manager-pin-heading`, `manager-pin-state`, `manager-pin-proxy` (R).

Samplers: `manager-samplers` (R), `manager-samplers-heading`, `manager-sampler` (R), `manager-sampler-head` (R), `manager-sampler-label`.

The final names and the reach list are whatever `managerParts.test.ts` recomputes from the markup; the list above is the intent. The avatar slot is not reach today (empty); the picker session adds it to MANAGER_REACH when it puts a control inside.

## Required tests

1. `src/ts/themePack/managerParts.test.ts` (census: names and reach recomputed from markup), `src/ts/themePack/areaParts.test.ts` and `src/ts/themePack/packEffects.test.ts` (E7 iterates MANAGER_PARTS), green. The settings census is not touched by the manager closure.
2. Existing behavior tests unchanged and green: `ManagerAssistants.svelte.test.ts`, `ManagerPresetEditor.svelte.test.ts`, `ManagerPresetPin.svelte.test.ts`, `ManagerScreen.themeSurface.svelte.test.ts`, `ManagerCover.svelte.test.ts`. A test edit is allowed only where it pins a class string, and must be named in the PR.
3. `src/lang` localeParity (no key added; run as a guard).
4. `pnpm check`.
5. Note 9 screenshots, synthetic data, phone 1: assistant list (with a default and a selected row), create view, editor (top and bottom), preset editor pin and sampler rows with one override; light/dark not required (tokens only).

## Risks

- Census: a wrapper that holds a control is reach; wrong classification fails the test, which is the intended check.
- Layout: the identity subtitle repeats the preset name also shown in the select; acceptable (header summarizes, select edits). It uses the list's existing `assistantChoosePresetRow` text when the preset is gone.
- Tests querying `getByText(presetName)` may hit the subtitle as a second match; fix by scoping in the test only if that happens, and record it.

## Gate outcomes

- Gate 1 round 1 ([EDITORIAL], `%TEMP%\mgrtheme-g1-r1-report.md`): F1 badge stays after the preset name (no text reorder); F2 the editor's preset summary is a pure derived string with the list's fallback text; F3 labels stay above fields; F4 title block `min-w-0 grow`; F5 sampler checks `min-h-11`; F6 structural guard test for the avatar slot added to `ManagerAssistants.svelte.test.ts`, test list corrected; F7 ManagerDuplicateDialog is intentionally out of scope (it renders the shared `modal-*` parts).
- Gate 2 round 1 ([EDITORIAL], `%TEMP%\mgrtheme-g2-r1-report.md`): E1 this note's stale wording, fixed here. E2 and E3 are leftovers (see the stage handoff).