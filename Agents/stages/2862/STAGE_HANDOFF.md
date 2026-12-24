# #2862 stage handoff (single stage)

Branch `claude/gpl2862`, base 34f043794. PR: see the branch's pull request.

## Decisions
- Rulings MC-16080 to MC-16082 (`Agents/mc/gpl2862.md`). The maintainer approved the `release-desktop.yml` change (new `attach-source` job and header comments) as shown.
- Every build emits `RAPIDCBS-LICENSE.txt` from the installed package next to `THIRD_PARTY_NOTICES.md`.
- The source archive and its pin are `third_party/rapidcbs/`; `util/rapidcbsSource.mjs` composes it once per version bump.

## Changed files
`git diff --stat 34f043794` on the branch.

## Tests
Seven named vitest files pass; Gate 2 [EDITORIAL], its wording fix applied. The rebuild from the pinned commit (rustc 1.100.0, `--locked`, `+simd128`, cargo-home path remap) matches npm's wasm except the code, data and name sections; code has equal length and name differs in crate disambiguators.

## Unresolved
- The attach and re-run behaviour is proven against a fake API only; the next release run is the first real proof.
- #2857 deletes `src/ts/parser/rcbs/`, where `pin.json` lives; `checkRcbsDist.mjs` and two `util` tests read it, so #2857 must move it.

## Next
On a RapidCBS version bump: run `node util/rapidcbsSource.mjs` (arguments in its header), update the notice and the pin.
