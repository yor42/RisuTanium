# #654 K1 stage handoff (PR F: colour-ready flip)

## Completed

The K1 lane of the theme rework is complete through these PRs:
- Join work: #965 (J1), #966 (J2a), #967 (J2b), #971 (ref-parity), #983 (J2c), #991 (seam).
- User-setting and docs-only refusal: #1009 (L-J2c-1, MC-5220..5222).
- MC-5119 Home golden names: #1010.
- Origin Navy and Office Sheet full-spec packs: #1016.
- PR F, this PR: `COLOUR_READY_AREAS` flips to chat, studio, settings and home (MC-5223/5224).

## Architectural decisions

- Every pack colour paints only in colour mode, where the user follows the pack's own default scheme. In shape mode every area keeps shapes only and has no base (`activePack.svelte.ts` `coloursOn`).
- A ready area paints its judged canonical text with the base its own verdict chose: light for light-only packs, dark otherwise.
- Settings scheme hosts (MC-5114) still paint the user's scheme inside the host; the judge does not model this. This is deliberate and recorded in THEMING H-7.14.
- The Home drawer escape route stays unnameable, and its ancestors are never safe. Its unpaired `--home-fg-2` sits on the drawer panel.
- The Settings theme-pack help no longer says colours apply on chat only (en plus 7 locales).

## Changed files

- `colourReady.ts`;
- comment-only headers of the six pack-base and light-base CSS files;
- the test census (31 tests in 11 files dispositioned, none weakened) and the new `homeCriticalClosure.test.ts`;
- `en.ts` plus 7 locales;
- `THEMING.md` and `docs/wiki/Theme-Packs.md`.

## Tests

- Targeted runs pass and `pnpm check` is clean.
- Every bundled and download pack (7 + 2) passes the real apply core in all four areas on the post-#1017 archives.
- `packBase.svelte.test.ts` runs in CI only, because oxide is missing locally.

## Unresolved, and the next stage

- Done after PR F: MC-5225 Office Sheet font (#1019); the O2 cleanup and the F4 install notice (MC-5340, MC-5341), in this follow-up PR.
- L-K1-2 stays open (MC-5342): unknown names in colour functions on unjudged slots. This is a judge value-rule change.
- activePack.svelte.test.ts still has one test label saying "a ready studio sheet". It is cosmetic.
