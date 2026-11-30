# Native copy vectors

`vectors.bin` and `vectors.json` are the shared fixture of the native `.bin` import copy (#1033 Slice 1, `Agents/stages/1033/PLAN.md`). One file serves the TypeScript planner and the JS route today, and the Rust engine later (read through `CARGO_MANIFEST_DIR`).

| Part | Content |
|---|---|
| producer-shaped entries | hash-named assets (one over 1 MiB), an inlay part, a cold unit, the database last, framed as the container frames them |
| hand-placed entries | names the exporter never writes: a name with a leading byte-order mark (the importer routes it as `bom.png`), an NFC/NFD pair and a case pair with different bytes each (so an order mutant changes the surviving bytes), a leading-dot name the store refuses, a theme pack name, a name whose listed size differs |
| `plan` / `planNoJudge` | what the planner (`src/ts/drive/nativeImportPlan.ts`) answers per entry, with a held listing and without one, fold groups included |
| `expected` | what the JS route leaves over the vectors: counts, skip report, stored bytes by SHA-256 |

The expectations in `src/ts/drive/tests/nativeCopyVectors.ts` are written by hand, not derived from the planner or the importer. The suite test `src/ts/drive/tests/nativeImportPlan.test.ts` regenerates the bytes and compares them with the committed files (T3 and T4 of the plan). Regenerate only when the vector set is meant to change:

```
NATIVE_COPY_WRITE=1 node node_modules/vitest/vitest.mjs run src/ts/drive/tests/nativeImportPlan.test.ts
```

The producer-shaped entries use the exporter's header layout and `encodeRisuSaveLegacy` for the database entry, not a full `SaveLocalBackup` run: the real export needs the whole harness of `Agents/Tools/save-gen/binGoldens.harness.ts`, and the framing is pinned by T3, which imports the file through the real importer.

SHA-256 of `vectors.bin` (1050007 bytes): `4F6AB44EE876EE6B5F8C39FB9C935C6E78908B58F23E5ECCEBBA90FFBBEA9476`.
