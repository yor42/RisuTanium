# S4a-2 part d5 implementation report (pullClasses)

Status: DONE (API deviations below). Worktree RisuTanium-sync4a, HEAD 3efe3952e, S4a-2 uncommitted. No git writes. LF, ASCII (file(1)).

## Files
New `src/ts/drive/sync/pullClasses.ts` (417 lines), new `src/ts/drive/sync/tests/pullClasses.test.ts` (550 lines). No tracked file touched by d5 (`git diff --numstat` unchanged from d4: inlayPlain.ts 32/17, syncPush.ts 57/15, tests/inlayPlain.test.ts 42/1, frame.ts 26/9). Pre-existing edits (d1-d4) preserved.

## API (for syncPull.ts)
- Key set: `probeSetOf({platform, assetKeys, omittedAssets, local})` -> sorted P (rule 1 admits, not in L); `probeTargetKeys(native, token, P)` -> `{folder, cannotHold}` sets (a failing native call rejects with its own error; the caller maps io/session-gone/busy, T11); `keySetViolations({platform, assetKeys, omittedAssets, inlayIds, local, folder, cannotHold})` -> `KeyEntry[]` `{origin, kind, ref, reasons}`, sorted origin/kind/ref (plain code-unit order, so `local` precedes `target`), reasons in fixed order store, fold, folder; `count` = array length; `foldKey`.
- `hashBindViolations(kId, assets)` -> keys whose oid is not their name oid (caller: damaged/invalid, T10 row 2).
- `classifyAssets(run, targets, fullListing)`, `classifyInlays(run, targets, {has(metaKey), legacyIds})`, `classifySides(targets, localSides)` -> `{sides, ignored}`, `preSidesOf(localSides)`, `oneClassEach(targets, classified)` (MA22 net), `preOmittedOf(run, {omitted, listing, inlayIds, sides, targetSideIds})` -> `{omitted: PullOmitted[], ignored}`. `ClassifiedRef = {kind, ref, cls: additive|equal|replacing, preOid, targetOid, size}`; preOid only on replacing (null when this PC has no oid: legacy-only inlay, unreadable local value).

## Red / green
Red: `node node_modules/vitest/vitest.mjs run src/ts/drive/sync/tests/pullClasses.test.ts` with pullClasses.ts moved aside: `Cannot find module '/src/ts/drive/sync/pullClasses'`, no tests run (behaviour absent). Green: same file, 49 passed (50 after one added net row; run inside the folder run). `vitest run src/ts/drive/sync`: 22 files, 482 passed. `NODE_OPTIONS=--max-old-space-size=8192 pnpm check`: 0 errors, 9 warnings (same count as d4's baseline, all pre-existing).

## Mutants (scratch edits applied to the file, run with pullClasses.test.ts + syncVectors.test.ts, restored; git status shows no stray change)
KILLED: MA35 (rule 1 skipped), MA35b (inlay meta rule skipped), MA65, MA82 (KEY_CAP check dropped in syncNative.ts scratch: killed by S4a-KEYS 4,096/4,097 arm), MA51, MA52, MA53, MA54, MA56, MA57, MA58, MA59, MA67 (folder answers dropped), MA71 (no rule-1 filter), MA71b (no listing filter), MA105 (cannot-hold dropped), MA105b (cannot-hold as folder), MA38, MA5 (basename hash rule), MA89 (unreadable literal equal), MA89b (unreadable inlay equal), MA30, MA41 (class cached by oid; first draft of the mutant did not store, redone), MA16, MA17, MA44, MA18, MA22 (duplicate outcome).
SURVIVED, equivalent: MA22b (target-uniqueness check of `oneClassEach` dropped: the `got.size === classified.length` check already rejects duplicate targets with equal outcomes).
Not mutable in this part: MA48 (stop shape/count/discard close) and MA55 (omitted refs at the key-set level is MA65, killed) - the stop, its `count` and the discard close belong to syncPull.ts; here `count` is `entries.length` (asserted 5, 3, 2). MA55 is covered by the omitted-arm rows and MA65.

## MC-329 table per row (this part's arms)
| Row | Met |
|---|---|
| S4a-KEYS (five keys store reason, sorted, count 5; none probed; 4,096 ok / 4,097 refused; omitted ref arm; sound target not stopped) | met at `keySetViolations`/`probeSetOf`; stop shape, "before any write" and close assertions NOT met here (syncPull) |
| S4a-KEYSET (fold pair posix/windows, folder-case, bucket+omitted, NFC/NFD, 3-key group, a/a/b.png and A/a/b.png, target-local both directions with origin local, `:` store+fold, not-stopped list; one real-push arm) | met at function level; "before pull_begin" and close assertions are syncPull's |
| S4a-KEYFOLDER (class arms: empty folder, temps-only folder, file/absent not named, each alone, key under empty folder not stopped, probe set exact, cannot-hold -> store, rule-4 + rule-5 together, folder+fold key once, failing probe rejects, empty set asks nothing) | met via the fake FolderModel; no `pullBegin` log, close assertions and io/session-gone mapping are syncPull's |
| S4a-HASHBIND (honest passes; lying named; literal never judged) | met at function level; the damaged/invalid stop with nothing written is syncPull's |
| S4-LITERAL class arm, T12 | met (equal size other bytes replacing at own oid; unreadable: replacing, preOid null) |
| S4a-INVREF (K1 equal/K2 additive; both additive; K2 other bytes replacing with own preOid; two sides one differing) | met |
| S4a-UNREF / -HASHRULE (class arms) | met: full listing decides; `assets/sub/<hex>.png` literal |
| S4a-LEGACY class arm | met (legacy-only replacing null; failed listing is the caller's, `legacyIds` is its input) |
| S4a-SIDEIDS class arm | met (ignored + counted) |
| S4a-A1C6 | met: unreferenced present asset/inlay at local oids, absent/unreadable null, unit not recorded, side from pre.sides, synced side in neither map recorded |
| MA22 net | met (`oneClassEach`) |

## Deviations and assumptions
1. Platform input: `keySetViolations`/`probeSetOf` take `platform: FilePlatform` and call `probeKeyViolation(key, platform)` and the tauri rules directly, instead of an injected `deps.keyViolation`. Plan text says rule 1 is bound through `deps.keyViolation`; syncPull's deps must provide the platform (or I can add a `keyViolation` function input on request).
2. `omittedAssets` and `local` are inputs; syncPull builds them from `tree.omitted` (kind asset) and the full `listSized()`.
3. Omitted side refs outside `SYNCED_SIDE_IDS` are not recorded in `pre.omitted` and are counted in `ignored` (plan silent).
4. Replacing side with an unreadable local side: preOid null.
5. Rule 4 pairs: a key in both T and L is the target's; local-local pairs are not named; entries per pair name both keys with reason folder.
6. Classification is sequential per literal key (one `hashAssets` request each, as `localOidOf` does); `buildLocal` still batches.
7. `hasMeta` and listing rejections propagate from `classifyInlays`; mapping to `io` is syncPull's.
