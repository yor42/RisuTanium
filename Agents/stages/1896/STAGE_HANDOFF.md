# #1896 stage handoff

## Completed
- Branch `claude/1896`, base origin/main 293ec7ffa. Closes #1896. Tier 1.
- `src/ts/parser/parser.svelte.ts`: `chara?.image` in the `needsSourceAccess` block (and the no-op `if(chara.image){}` line removed, which read a property and did nothing).
- Tests: `src/ts/parser/parser.noCharacterSource.test.ts` (jsdom; red before the guard with `TypeError ... reading 'image'`; two selected-character compatibility guards: image resolves, no image gives empty) and `src/ts/parser/tests/toggleDefaults.noCharacter.svelte.test.ts` (compatibility guard: `engineToggleDefault` with no subject and nothing selected reads the prompt-template default and does not throw).
- Records: `Agents/mc/1896.md` (MC-11080; 11081..11089 unused), this handoff.

## Evidence
- `engineToggleDefault`: traced from source, no throw with an undefined owner (see MC-11080). Not a defect, so no guard.
- Equivalence for selected-character input: `src/ts/parser` suite 59 files, 731 passed, 2 skipped, after the change; the new selected-character guards pass before and after.
- svelte-check: 0 errors (11310 files). Gate 2: fresh Sonnet adversarial-reviewer [APPROVE]; guard-removal mutant failed the reproducer with the TypeError reading image.

## Owed rows
- None on a device. A phone check of "Error while parsing chat message" in Home/Utility/Hybrid with a `{{source::char}}` text is optional and not run.

## Next stage
None.
