STATUS: PLAN READY

# Plan v1: RapidCBS S2, experimental setting, persistence and backup rules (#2812)

Base: worktree C:/Projects/RisuAI/.claude/worktrees/rcbs2 at 286b3e12a (`git log -1` checked). Tier 2, critical contract save-format. Gate 2 by opus-reviewer (DESIGN.md:352). Changed contract: the `.bin` export shape (one more silently deleted key) and the settings-only `.rtb` allowlist (must stay without the key). Failure scenarios: the key leaks into an upstream `.bin`, or a settings-only `.rtb` turns the engine on.

## Summary
- Add `Database.rapidCbsEngine?: boolean`. There is no `prepareDatabase` default, so an absent field means off (MC-350, no migration).
- Add one pure predicate: `rapidCbsEngineOn(db)` = `useExperimental === true && rapidCbsEngine === true`. It is the single read S3 and S4 consume.
- Add one check row `adv.exp.rapidCbs`, gated on `useExperimental`, on the legacy Advanced list and as a `plain()` row in the shell section `adv.experimental` (MC-15703). It uses `bindKey` only; S3 adds `setValue` -> `sync()`.
- The `.bin` export deletes the key silently beside `irisEnabled` (MC-15704). The key is not added to `SETTINGS_FIELDS`, and a full `.rtb` carries it with no code change.
- en.ts gets 2 keys (label and help). The help text is a Markdown link to `THIRD_PARTY_NOTICES.md` on GitHub (MC-15707). The translator writes the 7 locales (MC-058).
- Tests: 6 reproducers (T5a-d, T6a, T7a; T6a is red on 286b3e12a itself), 3 compatibility guards (T6b, T7b, T8) and 2 existing guards. 9 mutants.
- No open product questions. There are 2 coordination items for the Orchestrator (S3 must import the predicate and must create the notices file at the linked path).

## Requirements and scope
- R1 [MC-15703]: one checkbox, off by default, in Advanced > Experimental. It shows only while "Use experimental" is on. The label names the engine and says it is experimental.
- R2 [MC-15704]: `.bin` export leaves the field out silently, with no export-warning line. An upstream import leaves it off. A full `.rtb` carries it. It is not in the settings-only `.rtb` field list.
- R3 [MC-15707]: the help text links the new third-party notices file. Legal.svelte stays untouched.
- R4 [MC-350, I11]: absent means off, with no migration and no `prepareDatabase` default.
- R5 [I1, I10]: no field upstream reads changes. `.bin` export and import of existing fields are unchanged (MC-175/223/774). The stored bytes of a profile that never touches the row are unchanged, because the key stays absent.
- Out of scope: the loader, `sync()`, the engine and the wasm (S3/S4); THIRD_PARTY_NOTICES.md itself (S3); any `src/styles.css` or theme-part change; Legal.svelte.

## Approach and stages
One stage, one coder (sonnet-coder) plus the translator for the 7 locales. The coder writes en.ts and the tests; the translator writes the locales afterwards in the same worktree, serially (one app writer per checkout).

1. **Field.** In src/ts/storage/database.svelte.ts, add `rapidCbsEngine?:boolean` with a JSDoc in the irisEnabled style (:1083-1084), placed next to `useExperimental` (:1128). Proposed doc: "Turns on the experimental RapidCBS engine; read only through `rapidCbsEngineOn`, which also needs `useExperimental`. Absent means off; fork-only, never in a `.bin`." No `prepareDatabase` line (:96-) and no `setDatabase` change (:810-813).
2. **Predicate (new file, DC).** Add src/ts/setting/rapidCbsSetting.ts. It exports `rapidCbsEngineOn(db: Pick<Database, 'useExperimental' | 'rapidCbsEngine'>): boolean` with strict `=== true` on both fields (precedent: lorePlus at index.svelte.ts:1596, and the strict iris condition pinned by irisSettingsRows.test.ts:53-56). It has a type-only `Database` import and nothing else, so it stays import-pure: no platform.ts, no stores. Why it belongs in S2: DESIGN S2 (:117) defines "effective on". Owning it here gives S3/S4 one read and makes the "ungated" half of M6 testable. See Open items O1.
3. **Legacy row.** In src/ts/setting/advancedSettingsData.ts, add this row after `adv.exp.cachePoint` in the first experimental block (:156-164):
   `{ id: 'adv.exp.rapidCbs', type: 'check', labelKey: 'rapidCbsEngine', bindKey: 'rapidCbsEngine', condition: (ctx) => ctx.db.useExperimental, helpKey: 'rapidCbsEngine', showExperimental: true, classes: 'mt-4' }`
   It follows the shape of the `adv.exp.cachePoint` row at :162-163, and `showExperimental` adds the flask Help icon (SettingCheck.svelte:37). There is no `setValue`; `bindKey` writes the field.
4. **Shell row.** In src/ts/setting/advancedShellSettingsData.ts, append `plain('adv.exp.rapidCbs')` to the `adv.experimental` rows (:186-198), after `relabelled('adv.exp.cachePoint', ...)`. It is plain, not relabelled: one label key serves both pages, as `plain('adv.streamingDisplayOpt')` does. There is no `hintKey`, because the Help button carries the text and no other experimental row has a hint. The existing guard `unplacedLegacyAdvancedIds()` (advancedShellSettingsData.test.ts:77) forces this placement.
5. **.bin.** In src/ts/drive/backuplocal.ts `exportCopyOf`, directly after `delete plain.irisEnabled` (:390-391), add `delete plain.rapidCbsEngine` with the comment: "The RapidCBS switch is a fork-only device preference: left out silently, so an import ends with it off." Nothing goes into the leave-out summary or the confirm. `exportCopyOf` has exactly one caller (:128), so every `.bin` export path (SaveLocalBackup :1861, SavePartialLocalBackup :2284, exportThisTabBackup :2315) is covered.
6. **Settings-only .rtb.** No edit. settingsFields.ts:99-100 states "A new `Database` field is excluded until it is added here". `readSettingsPayload` drops any key without a rule (settingsPayload.ts:586-590). `buildSettingsRecords` iterates only `SETTINGS_FIELDS` (:445). Do not add the key to `EXCLUDED_BY_NAME` either (:207-): that list documents credentials, connections, references and GUI, not device preferences. `lastHomeMode`, a device preference, is excluded only by absence too (settingsExcludesLastHomeMode.test.ts:28-30).
7. **Full .rtb.** No edit. The store keeps every unlisted config field (rtbPersonaRoundTrip.test.ts:5-6). T7b guards it.
8. **Copy.** en.ts needs 2 new keys, written by the coder:
   - Top-level label `rapidCbsEngine` near `automaticCachePoint` (:4590): **"RapidCBS engine (experimental)"**.
   - `help.rapidCbsEngine` inside `help:` (:1448-), near `automaticCachePoint` (:1638): **"Uses RapidCBS, a faster third-party engine, to process CBS in prompts and chat messages. Some cards may display differently.\n\nRapidCBS is licensed under GPL-3.0-or-later. See the [third-party notices](https://github.com/yor42/RisuTanium/blob/main/THIRD_PARTY_NOTICES.md)."**

   Copy rationale (ui-copy skill): it states the outcome and names the established term (CBS). It leaves out the silent fallback, because the copy rules say not to narrate internal safeguards (MC-15706 makes the fallback silent). "Some cards may display differently" accurately describes the recorded Tier C limitation (MC-15780). The Gate 2 copy review may drop it if judged redundant next to "(experimental)".
   - Neither string contains `{`, `}` or "RisuAI", which keeps localeParity's placeholder set empty and productName.test.ts:16 (`/risu ?ai/gi`) green.
   - The translator writes both keys in ko, cn, zh-Hant, vi, de, es and ja. They keep "RapidCBS", "GPL-3.0-or-later", "CBS" and the Markdown link target byte-for-byte; only the link text is translated. LF line endings in every locale file (checked: en.ts and ko.ts are LF).
9. **Link mechanics (REOPENED).**
   - The Help button calls `alertMd(language.help[key])` (Help.svelte:2). AlertComp renders it through `ParseMarkdown` (AlertComp.svelte:571-576). The markdown renderer has `linkify: false` (parserRender.ts:16), so a bare URL stays plain text, as the existing help texts are (en.ts:1453, :1517). A Markdown `[text](https://...)` link becomes an anchor.
   - The sanitizer hook keeps an http(s) `href` and sets `target="_blank"` (parser.svelte.ts:182-186), but blanks a relative href (:187). So a relative path to the notices file cannot work.
   - On Tauri the app's linkRouter opens `_blank` http(s) anchors (linkRouter.ts:1-25).
   - The smaller target, per DESIGN:762, is therefore the absolute GitHub URL on `main`. Bundling the file into the app would need a `?raw` import of a file S3 creates, which would break the S2 build if S2 lands first.
   - If S2 merges before S3, the link returns a GitHub 404 until S3 merges. Nothing in the app breaks, and the row has no effect before S3/S4 ship the loader and the engine.

## Expected files
| File | Change |
|---|---|
| src/ts/storage/database.svelte.ts | 1 optional field with JSDoc |
| src/ts/setting/rapidCbsSetting.ts (new) | `rapidCbsEngineOn` |
| src/ts/setting/advancedSettingsData.ts | 1 row |
| src/ts/setting/advancedShellSettingsData.ts | 1 `plain()` row |
| src/ts/drive/backuplocal.ts | 1 delete with comment |
| src/lang/en.ts | 2 keys |
| src/lang/{ko,cn,zh-Hant,vi,de,es,ja}.ts | 2 keys each (translator) |
| src/ts/setting/rapidCbsSetting.test.ts (new) | T5b-T5d |
| src/ts/storage/tests/databaseRapidCbsDefault.test.ts (new) | T5a |
| src/ts/drive/tests/exportIrisHistory.svelte.test.ts | T6a appended; header sentence widened |
| src/ts/drive/tests/binImportAssistants.svelte.test.ts | T6b appended in the per-arm describe |
| src/ts/drive/tests/rtb/settingsExcludesRapidCbs.test.ts (new) | T7a |
| src/ts/drive/tests/rtb/rtbRapidCbsRoundTrip.test.ts (new) | T7b |
| Agents/stages/2812/STAGE_HANDOFF.md, Agents/mc/rcbs2.md | session records, if any (not the coder's) |

Not touched: settingsFields.ts, settingsPayload.ts, storeImport.ts, importTree.ts, chatRowInertKeys.ts, settingDefaults.ts, themePack/areaParts.ts, src/styles.css, Legal.svelte, package.json.

Registry check (REOPENED; Grep over src/ts for `irisEnabled`, `assistantPersona`, `ltmEngine`, `googleClaudeTokenizing`, `automaticCachePoint`, `Record<keyof Database` and `in keyof Database]`):
- No registry requires every Database key to be classified.
- `SETTINGS_FIELDS` is an allowlist, so an absent key is excluded.
- `INERT_SETTING_KEYS` (chatRowInertKeys.ts:20-) is an exemption list. The key must stay out of it, because S4 changes chat-row output, and an absent key forces a row rebuild (:4-6).
- `DISPLAY_DEFAULTS` (settingDefaults.ts:11) covers Display fields only, so this row gets no changed-from-default dot, like `adv.exp.cachePoint`.
- storeImport's page carry (storeImport.ts:915-918, :1021) carries `ltmEngine` and must not carry this key: MC-15704 says an import leaves it off.
- No data-parts literal is added.
- Coverage: PARTIAL. Server-side and Svelte-component registries were not searched beyond `src/lib` help and row rendering.

## Invariants and compatibility
- I1/R5: while the key is absent or false, or `useExperimental` is not `true`, `rapidCbsEngineOn` is false. S2 adds no reader that changes behaviour.
- I10:
  - Upstream fields are unchanged.
  - The `.bin` has one more silently deleted fork-only key. The page keeps its value, because `plain` is a shallow copy (backuplocal.ts:341-342).
  - Upstream -> fork import is unchanged: the imported tree has no key, so the engine is off.
  - Fork -> upstream needs no warning (MC-15704, MC-774: no upstream equivalent, device preference).
- I11/MC-350: no migration. An Android MVP profile without the key reads off.
- MC-175: characters, modules, presets and plugins are untouched. MC-3074/3076 (connection keys) are untouched.
- Parity with irisEnabled: a crafted `.bin` whose database holds `rapidCbsEngine: true` keeps it on import, as a crafted `irisEnabled` does. A fork export never writes it. This is accepted parity with MC-15704 "like irisEnabled", not a new rule.

## Acceptance scenarios
- A8a: a `.bin` export of a page with the key on has no key in its database entry, names nothing, and the page keeps `true`.
- A8b: an upstream-shaped `.bin` imported over a page with the key on ends with the key absent (off).
- A8c: a full `.rtb` round trip keeps `true`.
- A8d: a settings-only `.rtb` neither writes nor reads the key.
- S2-1: a fresh or loaded profile without the key reads off, with `useExperimental` true or false.
- S2-2: the row exists once on each page, is hidden while `useExperimental` is not `true`, sits in `adv.experimental`, and is bound to the field.
- S2-3: the English and all 7 locale help texts hold the notices link. The label names RapidCBS and, in English, says experimental. localeParity passes.

## Required tests
Convention (DESIGN.md:427): for a new rule, the pre-fix base is the S2 implementation with the named mutant applied. Every reproducer below is DESIGNED, NOT DEMONSTRATED until the scratch mutant run shows the failure. Missing-export and import failures on 286b3e12a (T5a-T5d) do not count as red.

| id | scenario | class | pre-fix base, expected failure | fixture |
|---|---|---|---|---|
| T5a `databaseRapidCbsDefault.test.ts` "a tree without the key loads without it and reads off" | S2-1 | reproducer | S2+M6a: `Object.hasOwn(getDatabase(),'rapidCbsEngine')` is true and `rapidCbsEngineOn(getDatabase())` is true for a tree with `useExperimental: true` | real `setDatabase`/`getDatabase` with the mocks of databaseEmotionMethodDefault.test.ts:13-101. Cases: `{}`, `{useExperimental:true}`, and stored `false`/`true` kept as saved (a guard row) |
| T5b `rapidCbsSetting.test.ts` "on only when both are exactly true" | S2-1, I1 | reproducer | S2+M6b: `{rapidCbsEngine:true, useExperimental:false}` gives true. S2+M6c: `{rapidCbsEngine:'true', useExperimental:true}` or `{rapidCbsEngine:1, useExperimental:true}` gives true | table over undefined/false/true/'true'/1 for both fields; only (true,true) is on |
| T5c `rapidCbsSetting.test.ts` "the row is a check bound to the field, gated, once on each page, in adv.experimental" | S2-2 | reproducer | S2+M6d: `condition(ctx({useExperimental:false}))` is true or the condition is undefined. S2+M6e: `advancedSectionOfRow('adv.exp.rapidCbs')` is `'adv.gates'` | real advancedSettingsItems and ADVANCED_SHELL_SECTIONS. platform.ts mocked as in advancedShellSettingsData.test.ts:9-12 (never imported for real in node). Asserts type `check`, bindKey, no setValue, condition false for undefined/false/'true' and true for true, shell row `toBe` the legacy object, the id appears exactly once in `advancedShellRowIds()` |
| T5d `rapidCbsSetting.test.ts` "the label names the engine; every help text links the notices file" | S2-3, R3 | reproducer | S2+M-L: the English or any locale `help.rapidCbsEngine` lacks `](https://github.com/yor42/RisuTanium/blob/main/THIRD_PARTY_NOTICES.md)` | the 8 locale modules imported directly, as localeParity.test.ts:12-19 does. The English label contains `RapidCBS` and `/experimental/i`; each locale label contains `RapidCBS` |
| T6a in exportIrisHistory.svelte.test.ts, new describe "the RapidCBS switch over a .bin export", test "the key is absent from the written database, nothing is named or asked, and the page keeps true" | A8a | reproducer; also red on 286b3e12a itself | S2+M24, and 286b3e12a unchanged: `Object.hasOwn(written,'rapidCbsEngine')` is true, because origin/main copies every page key into `plain` | real `SaveLocalBackup` over the file's fake fs and command (:380-404). `page({ rapidCbsEngine: true, useExperimental: true })` (extend `PageFields` :324-328); `run({ askLeaveOut })` captures the summary. Asserts `status` 'saved', the summary has no entry, no `alertConfirm` text contains "RapidCBS", the written key is absent, and the page holds `true` |
| T6b in binImportAssistants.svelte.test.ts, per-arm describe (:324), "guard: an upstream-shaped .bin leaves the RapidCBS switch off" | A8b | compatibility guard (passes before and after) | none. Optional demonstration mutant M24i (storeImport carries the page's value like `ltmEngine`) is not required: it costs an edit across storeImport, importStream and importTree | real `saveDb` store2 loop; `pageHolds(page,{rapidCbsEngine:true,useExperimental:true})`, then `loadBin(page, await binWith(page,{}))`. That file entry is a block-format save of a db without the key, built like the real producer (MC-329; :398-405). Asserts `stored.rapidCbsEngine` is undefined and one reload. Both arms run, and the arm-agreement test (:506) covers it |
| T7a `settingsExcludesRapidCbs.test.ts` "the allowlist does not name the key; records built over a db holding it carry neither key nor value and never read it; a file carrying it sets nothing" | A8d | reproducer (passes on 286b3e12a; red only on S2+M25) | S2+M25: `SETTINGS_FIELDS` includes 'rapidCbsEngine', the records contain the key, `reads` contains it, and `readSettingsPayload({values:[{key:'rapidCbsEngine',value:true}]}).fields` holds `true` with `dropped` 0 | as settingsExcludesLastHomeMode.test.ts: `realisticDb`, `sourceOf`, `buildSettingsRecords`, the same two module mocks. Read side: real `readSettingsPayload`, asserting `fields` has no key and `dropped` is 1 |
| T7b `rtbRapidCbsRoundTrip.test.ts` "a full .rtb keeps the RapidCBS switch on" | A8c | compatibility guard (passes before and after) | none | a copy of rtbPersonaRoundTrip.test.ts:1-97: `buildSmall(2)` plus `rapidCbsEngine:true`, `useExperimental:true`; real `runRtbExportGuarded`, `planRestore`, `commitRestore`. Asserts the restored `rapidCbsEngine` and `useExperimental` are `true`. It may also assert `rapidCbsEngineOn(restored)` (the import is pure) |
| T8 localeParity.test.ts | S2-3 | compatibility guard (existing) | none | existing |
| G1 advancedShellSettingsData.test.ts:73-78 and :135-144 | S2-2 | compatibility guard (existing): unplaced ids stay `[]`; label key is a non-empty English string | none | existing; fails if step 4 is skipped |
| G2 productName.test.ts | copy | compatibility guard (existing) | none | existing |

Commands: `pnpm exec vitest run src/ts/setting/rapidCbsSetting.test.ts src/ts/storage/tests/databaseRapidCbsDefault.test.ts src/ts/drive/tests/exportIrisHistory.svelte.test.ts src/ts/drive/tests/binImportAssistants.svelte.test.ts src/ts/drive/tests/rtb/settingsExcludesRapidCbs.test.ts src/ts/drive/tests/rtb/rtbRapidCbsRoundTrip.test.ts src/ts/setting/advancedShellSettingsData.test.ts src/ts/setting/settingsSearch.test.ts src/lang`, then `pnpm check`. T6a's red on 286b3e12a can be shown by running the new test against an unmodified backuplocal.ts in a scratch copy.

## Mutants to kill
Scratch only: a copy under %TEMP%, outside every repository, run with `node <copy>/node_modules/vitest/vitest.mjs run <file>` (no pnpm through a junction). Restore and check the copy after each mutant. Each mutant breaks one rule.

| Mutant | Edit (scratch) | Breaks | Killed by |
|---|---|---|---|
| M6a | `prepareDatabase`: `data.rapidCbsEngine ??= true` | default off / absent reads off | T5a |
| M6b | `rapidCbsEngineOn` returns `db.rapidCbsEngine === true` | gated by useExperimental | T5b |
| M6c | `rapidCbsEngineOn` uses truthiness for both fields | strict `=== true` | T5b |
| M6d | legacy row without `condition` | row only while experimental is on | T5c |
| M6e | `plain('adv.exp.rapidCbs')` moved into `adv.gates` | row in the gated section | T5c |
| M24 | remove `delete plain.rapidCbsEngine` | `.bin` omits the key | T6a |
| M25 | add `'rapidCbsEngine'` to `SETTINGS_FIELDS` (for example in `IRIS_FIELDS`) with rule `bool` | settings-only `.rtb` excludes the key | T7a |
| M-L | English help without the link; then, separately, one locale (ko) without it | help links the notices file | T5d |
| M24i (optional) | storeImport carries the page's `rapidCbsEngine` like `ltmEngine` | import leaves it off | T6b (guard; kill not required) |

## Risks and trade-offs
- Until S3 merges, the link target 404s. Accepted: the row has no effect before S3/S4, and DESIGN:762 lets the coder pick the smaller target. If S3 moves the file, T5d pins the URL and fails only on a help-text change, not on S3's path; O2 covers it.
- Adding the predicate file widens the S2 file list by one pure file. Without it, S3 and S4 each re-derive "effective on", and the "ungated" mutant has no target. If S3 also defines a predicate in parallel, the two collide in meaning, not in files (O1).
- Placing T6a and T6b in the existing Iris/assistant harnesses saves about 300 lines of duplicated export/import mocks, at the cost of topical purity. Each file's header gains one sentence. The coder may instead create sibling files if the harness extracts cleanly; the assertions stay identical.
- Copy: "Some cards may display differently" may be judged a new caveat. It describes the existing MC-15780 limitation, and the Gate 2 copy review decides.
- Help text goes through `ParseMarkdown`, which may run CBS over it. The proposed text has no braces.

## Premises
| Premise | Status |
|---|---|
| `irisEnabled?:boolean` at database.svelte.ts:1084; `useExperimental:boolean` at :1128; no `useExperimental`/`irisEnabled` default in `prepareDatabase` | REOPENED (grep) |
| Experimental rows at advancedSettingsData.ts:156-164 and :200-208, condition `ctx.db.useExperimental` | REOPENED |
| Shell section `adv.experimental` at advancedShellSettingsData.ts:186-198; `plain`/`relabelled` at :30-37; platform import at :12 | REOPENED |
| `delete plain.irisEnabled` at backuplocal.ts:391 in `exportCopyOf`, single caller :128 | REOPENED |
| `SETTINGS_FIELDS` at settingsFields.ts:103-112, an allowlist; unknown keys dropped on read (settingsPayload.ts:586-590) | REOPENED |
| Help renders via `alertMd` -> `ParseMarkdown`; `linkify:false`; http(s) href kept with `_blank`, relative blanked | REOPENED |
| Full `.rtb` keeps unlisted config fields (rtbPersonaRoundTrip.test.ts:5-6) | INHERITED (test header; T7b re-checks) |
| storeImport does not carry `irisEnabled` from the page on `.bin` import | REOPENED (storeImport.ts:1021 list) |
| yor42/RisuTanium is publicly readable on GitHub, so the link resolves for a reader | INHERITED (an existing help text links it, en.ts:1517); not checked over the network |
| THIRD_PARTY_NOTICES.md lands at the repo root in S3 | INHERITED FROM SIZING (DESIGN:145, :758) |
| S1/S2/S3 files are disjoint | INHERITED FROM SIZING (DESIGN:358); S2 adds rapidCbsSetting.ts, which is not in S3's list (:365) |

## Open items
- O1 (coordination, DC, no MC entry): S3's loader `sync()` and S4's dispatch should read `rapidCbsEngineOn` from src/ts/setting/rapidCbsSetting.ts rather than re-deriving it. The Orchestrator tells the S3 session. If S3 lands first with its own predicate, S2 imports that one instead, and T5b moves with it.
- O2 (coordination): S3 must create the file at exactly `THIRD_PARTY_NOTICES.md` in the repo root on `main`, as T5d pins the URL. If S3 chooses another path, the S2 help text and T5d change together.
- O3: when S3 adds `setValue` -> `sync()` to the row, the existing guard advancedShellSettingsData.test.ts:96-111 keeps holding (`plain` reuses the legacy object). T5c's "no setValue" assertion must be updated in S3's PR, because it is an S2 fact, not an invariant.
- No open product questions. MC-15703, MC-15704 and MC-15707 (Kind: product ruling) settle every product and error-behaviour choice here. No new MC entry is proposed.

Artifacts: this file only. No repository writes, no git operations, no scratch probes.
