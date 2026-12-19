# #2338 stage handoff: manager UI theming

Ticket #2338 (parent #2150). Branch `claude/mgrtheme`, one PR (`Closes #2338`, `Refs #2150`). Single stage; this file is the handoff for the next session that touches these screens (the avatar/icon picker on #2336).

## What was done

Restyled and parted, with theme tokens only and no behavior, format or engine change:

- Assistants view (M3): `ManagerAssistants`, `ManagerAssistantList`, `ManagerAssistantCreate`.
- One-record Utility/Hybrid assistant editor with persona (M4): `ManagerAssistantDetail`, `ManagerStartupResume`.
- Preset pin and samplers (M2): `ManagerPresetConnection`, `ManagerPresetSamplers`.

Design: the editor's identity header (avatar slot, name, preset summary, Default badge) is the one emphasized element; the rest is grouped by hairline dividers. Overridden sampler rows carry a left accent rule; warning states use the bordered `draculared` alert box the damaged-preset notice already used; Delete sits apart from Duplicate. Detail and wireframes: [design-note.md](design-note.md).

## Architectural decisions

- 41 new manager parts registered (29 before, 70 after) in `MANAGER_PART_NAMES` (`src/ts/themePack/areaParts.ts`); 18 of them are reach in `MANAGER_REACH` (`src/ts/themePack/registries/manager.ts`). Shared names: `manager-section`, `manager-switch` / `-track` / `-thumb`, `manager-badge`, `manager-alert`; existing `manager-field`, `manager-field-label`, `manager-start*` reused.
- No new `en.ts` keys, so no translator round; every visible word already existed.

## Avatar/icon picker seat (for the #2336 screens session)

`ManagerAssistantDetail.svelte` renders `data-testid="manager-assistant-identity"`, a `flex items-start gap-3` row whose first child is `data-testid="manager-assistant-avatar-slot"` (`data-part="manager-assistant-avatar-slot"`, `shrink-0 empty:hidden`). Mount the picker inside the slot; the title block next to it is already `min-w-0 grow`. When the slot holds a control:

1. move `manager-assistant-avatar-slot` into `MANAGER_REACH` (the census test `managerParts.test.ts` fails until you do);
2. update the guard test "the identity header keeps an empty avatar slot as its first child" in `src/lib/Manager/ManagerAssistants.svelte.test.ts`, which asserts the slot is empty.

The list rows have no avatar seat; adding one is that session's design call.

## Tests and evidence

- `node node_modules/vitest/vitest.mjs run src/ts/themePack/managerParts.test.ts src/ts/themePack/areaParts.test.ts src/ts/themePack/packEffects.test.ts src/lib/Manager src/lang`: 25 files, 522 passed (before the origin/main merge; rerun after it, see the PR).
- `pnpm check` (8 GB heap): 0 errors, 9 warnings, all in files this change does not touch.
- Note 9 phone 1 (29f3cde9193f7ece), debug APK of 84eecd5d3 (SHA-256 B8F5DEBCFAADD80CE96F85A2E10522F420961A55504B5E1A57FC411DB48A938D), synthetic data, rows R1-R4 all ran; screenshots and result in `%TEMP%\mgrtheme-dev1` (list, create, editor top/default/bottom, long-name editor, pin, samplers). No clipping or overflow at 360 CSS px.
- Gate 1 and Gate 2: [EDITORIAL] each, round 1; reports `%TEMP%\mgrtheme-g1-r1-report.md`, `%TEMP%\mgrtheme-g2-r1-report.md`; dispositions in the design note.
- Limitation: the shared `node_modules` was one dependabot step behind origin/main (vite 8.3.5 vs 8.3.7, semver 7.8.5 vs 7.8.6) during local runs; CI runs the real lockfile.

## Leftovers

- E2 (follow-up candidate): the Temperature and Max response tokens rows in `ManagerPresetEditor` keep their old layout and differ from the new sampler rows; out of this ticket's scope (pin and sampler components only).
- E3 (known limitation, MC-3638): a theme pack may hide or restyle safe parts such as `manager-alert` and `manager-assistant-title`; reach parts cannot be hidden. No guard by design.
- The proxy request-model/format group of the pin (`manager-pin-proxy`) was not screenshotted (needs a reverse-proxy connection); it is covered by the census and `ManagerPresetPin.svelte.test.ts`.
- ManagerDuplicateDialog is intentionally unstyled here (shared `modal-*` parts).

## Next stage

None for this ticket. The avatar/icon picker session starts when #2336 merges (pre-approved by the issue) and reads the seat section above.
