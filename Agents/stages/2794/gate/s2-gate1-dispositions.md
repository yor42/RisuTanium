# Gate 1 dispositions, RapidCBS S2 plan v1 (#2812)

Verdict: gate1-r1.md [EDITORIAL], 4 checklist items, no maintainer questions. Orchestrator dispositions (applied to the coder brief; no plan revision round):

- F1 accepted: the new legacy row uses `condition: (ctx) => ctx.db.useExperimental === true` (strict, matching the shell section `when` at advancedShellSettingsData.ts:190). T5c then holds as tabled (false for undefined/false/'true', true for true).
- F2 accepted: PR text names every `.bin` writer as covered through the single `exportCopyOf` caller, including the native writer.
- F3 accepted: PR compatibility notes say fork-to-fork sync carries the key, like `irisEnabled` and a full `.rtb` (MC-15704 parity). No code change.
- F4 decided: option 2. S2 does NOT add `src/ts/setting/rapidCbsSetting.ts` or any predicate; S3 plan v1 already defines its own effective predicate (`isRcbsEffective`), so the single predicate lives in S3. T5b moves to S3. M6's "ungated" half is killed at the row by M6d/M6e (T5c). The field JSDoc says "effective only together with `useExperimental === true`", naming no function. T5c, T5d move into a new `src/ts/setting/advancedRapidCbsRow.test.ts`.
- C1 (setValue -> sync() ownership): not S2; recorded for lane A in the S2 handoff (S3 plan proposes S4).
- Advisory 1 adopted: T6b asserts the precondition that the stored database holds `true` before `loadBin`.
- Advisory 2 adopted (copy): help text "Uses RapidCBS, an alternative third-party engine, to process CBS in prompts and chat messages. Some cards may render differently.\n\nRapidCBS is licensed under GPL-3.0-or-later. See the [third-party notices](https://github.com/yor42/RisuTanium/blob/main/THIRD_PARTY_NOTICES.md)." Label "RapidCBS engine (experimental)".
- M6b and M6c are dropped with the predicate; M6a, M6d, M6e, M24, M25, M-L remain.
