import { flushSync, tick, untrack } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../database.svelte'
import { MESSAGE_CHUNK_SIZE, markIdentitySeen, registerDbChangeEffects } from '../dbChangeEffects.svelte'
import type { DbChangeEffectOptions } from '../dbChangeEffects.svelte'
import type { RisuModule } from '../../process/modules'
import type { toSaveType } from '../risuSave'
import { coldStorageHeader } from '../../process/coldstorageData'
import { toAssetList } from '../assetList'
import { ASSET_FOLDER_KEY, ASSET_RETAINED_KEY } from '../../studio/assets/assetOwnerKeys'
import { resetNetSignalsForTest, type NetSignalHandle } from '../netSignalMeter'
import { moduleStubOf } from '../store2/moduleStubMatch'
import type { ModuleEntry } from '../store2/format'
import { topLevelChangeCount } from '../topLevelChanges'
import { carryCovered, chatCovered, narrowRun, ready, runOf, type RunCover } from '../treeCover'
import { WHOLE } from '../characterSaveMarks'
import { existingRecordOf } from '../svelteStatePatch'

// Guards for registerDbChangeEffects()'s preset effect
// (src/ts/storage/dbChangeEffects.svelte.ts): it must deep-read via
// `$state.snapshot(DBState.db.botPresets)`, not shallowly via
// `botPresetsId`/`.length` -- an in-place mutation of a preset object that
// changes neither the id nor the array length must still be flagged dirty,
// or `saveDb()` skips re-encoding the preset block and the change is
// silently absent after a reload.
//
// Of the eight tests below, the five that exercise in-place preset mutations
// (rename, element-write self-reassign, same-id reselect, image, nested
// promptTemplate) are the guards for that invariant. The other three --
// whole-array reorder, the first-run markChanged(false) check, and the
// effect-6 character/chat coverage -- are plain coverage unrelated to it, as
// noted in their own comments below.

//#region module mocks

// dbChangeEffects.svelte.ts only reaches into DBState/selectedCharID from
// stores.svelte, but that module also re-exports (transitively, via
// process/modules and globalApi.svelte) the full app dependency graph —
// Tauri plugins, AI providers, drive sync, etc. Replace it with a minimal
// stand-in, matching the mocking pattern in
// src/ts/parser/tests/chatVar.svelte.test.ts and
// src/ts/process/mcp/risuaccess/tests/modules.test.ts.
//
// Unlike those two files, the object here has to be genuinely reactive
// (built with $state) rather than a plain object literal, because the code
// under test is a set of $effects that must actually re-run on mutation.
vi.mock(import('../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
    } as typeof import('../../stores.svelte')
})

// The chat key lookup is the real one unless a row switches it off: a family whose chat has no key notes no part.
const noKey = vi.hoisted(() => ({ on: false }))
vi.mock(import('../svelteStatePatch'), async (importOriginal) => {
    const original = await importOriginal()
    return { ...original, existingRecordOf: (node: unknown) => noKey.on ? undefined : original.existingRecordOf(node) }
})
//#endregion

import { DBState, selectedCharID } from '../../stores.svelte'

function makePromptItem(text: string) {
    return { type: 'plain', type2: 'main', text, role: 'user' }
}

function makePreset(name: string) {
    return {
        name,
        mainPrompt: '',
        jailbreak: '',
        globalNote: '',
        temperature: 1,
        maxContext: 4096,
        maxResponse: 500,
        frequencyPenalty: 0,
        PresensePenalty: 0,
        formatingOrder: [],
        promptPreprocess: false,
        bias: [],
        ooba: {},
        ainconfig: {},
        image: '',
        promptTemplate: [makePromptItem('a'), makePromptItem('b'), makePromptItem('c')],
    }
}

function installDb() {
    DBState.db = {
        botPresetsId: 0,
        botPresets: [makePreset('Preset 0'), makePreset('Preset 1')],
        modules: [],
        loadouts: [],
        plugins: [],
        pluginCustomStorage: {},
        characters: [],
    } as unknown as Database
}

function makeTracker(): toSaveType {
    return {
        character: [],
        chat: [],
        botPreset: false,
        modules: false,
        loadouts: false,
        plugins: false,
        pluginCustomStorage: false,
    }
}

let cleanup: (() => void) | undefined

afterEach(() => {
    cleanup?.()
    cleanup = undefined
    selectedCharID.set(-1)
})

describe('registerDbChangeEffects — botPreset deep-read guards', () => {

    test('renaming a preset in place dirties botPreset', () => {
        installDb()
        const tracker = makeTracker()
        const markChanged = vi.fn()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        tracker.botPreset = false
        markChanged.mockClear()

        // botPresetsId and botPresets.length are both unchanged by this mutation.
        DBState.db.botPresets[1].name = 'renamed'
        flushSync()

        expect(tracker.botPreset).toBe(true)
        expect(markChanged).toHaveBeenCalledWith(true)
    })

    // THE IMPORTANT ONE. This models saveCurrentPreset() in
    // src/ts/storage/database.svelte.ts, which does an
    // element write followed by a self-assignment of the same array
    // reference:
    //
    //   db.botPresets[db.botPresetsId] = savedPreset   // element write
    //   db.botPresets = pres                           // same reference; notifies nothing
    //
    // Real call sites of that exact shape: downloadPreset()'s opening
    // `saveCurrentPreset()` call (database.svelte.ts), and
    // changeToPreset() whenever the target id equals the current id (see the
    // dedicated same-id test below for that path in full, including the
    // no-op `botPresetsId` assignment).
    test('saveCurrentPreset-style element write + self-reassignment dirties botPreset', () => {
        installDb()
        const tracker = makeTracker()
        const markChanged = vi.fn()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        tracker.botPreset = false
        markChanged.mockClear()

        const pres = DBState.db.botPresets
        const newPresetObject = { ...pres[DBState.db.botPresetsId], mainPrompt: 'edited prompt', temperature: 2 }
        pres[DBState.db.botPresetsId] = { ...newPresetObject }
        DBState.db.botPresets = pres
        flushSync()

        expect(tracker.botPreset).toBe(true)
        expect(markChanged).toHaveBeenCalledWith(true)
    })

    // Models re-selecting the ALREADY-active preset: changeToPreset(id) with
    // id === db.botPresetsId, reached from a preset hotkey
    // (initHotkey()'s keydown handler in src/ts/hotkey.ts, the ctrl+1..ctrl+9
    // switch cases calling changeToPreset(N), e.g. ctrl+1 while already on
    // preset 0) or from clicking the already-selected row in
    // src/lib/Setting/botpreset.svelte's preset-row onclick handler
    // (`changeToPreset(i)`). changeToPreset() always runs
    // saveCurrentPreset() first (the element write + self-assign above), then
    // does `db.botPresetsId = id`. Svelte skips no-op assignments via
    // Object.is equality, so that last assignment notifies nothing when id is
    // unchanged -- it is not what dirties botPreset here; the deep snapshot
    // of the mutated array is.
    test('re-selecting the already-active preset (element write + self-assign + no-op id) still dirties botPreset', () => {
        installDb()
        const tracker = makeTracker()
        const markChanged = vi.fn()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        tracker.botPreset = false
        markChanged.mockClear()

        const currentId = DBState.db.botPresetsId
        const pres = DBState.db.botPresets
        pres[currentId] = { ...pres[currentId], mainPrompt: 'edited before reselecting same preset' }
        DBState.db.botPresets = pres
        DBState.db.botPresetsId = currentId // no-op: same value, Svelte does not notify
        flushSync()

        expect(tracker.botPreset).toBe(true)
        expect(markChanged).toHaveBeenCalledWith(true)
    })

    test('setting a preset image in place dirties botPreset', () => {
        installDb()
        const tracker = makeTracker()
        const markChanged = vi.fn()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        tracker.botPreset = false

        DBState.db.botPresets[0].image = 'data:image/jpeg;base64,/9j/4AAQ...'
        flushSync()

        expect(tracker.botPreset).toBe(true)
    })

    // Guards that the effect snapshots deeply, not just one level down (i.e.
    // not e.g. only `$state.snapshot(DBState.db.botPresets[i])` for each
    // preset without recursing further).
    test('editing a nested promptTemplate entry dirties botPreset', () => {
        installDb()
        const tracker = makeTracker()
        const markChanged = vi.fn()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        tracker.botPreset = false

        ;(DBState.db.botPresets[0].promptTemplate[2] as { text: string }).text = 'changed'
        flushSync()

        expect(tracker.botPreset).toBe(true)
    })

    // Coverage only — not a guard for the deep-read invariant above.
    // movePreset() (movePreset() in src/lib/Setting/botpreset.svelte) builds
    // a brand-new plain array and assigns it wholesale, which changes
    // db.botPresets' identity. Even a shallow `.length`/id read observes a
    // new array reference, so this passes regardless of whether the effect
    // deep-reads -- it does not exercise the in-place-mutation invariant
    // tested above.
    test('reordering via whole-array reassignment dirties botPreset via the new array reference', () => {
        installDb()
        const tracker = makeTracker()
        const markChanged = vi.fn()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        tracker.botPreset = false

        const original = DBState.db.botPresets
        const reordered = [original[1], original[0]]
        DBState.db.botPresets = reordered
        flushSync()

        expect(tracker.botPreset).toBe(true)
    })

    // Invariant: on the very first flush, every effect's markChanged call
    // must report `false` (not dirty), since there is nothing to save yet.
    //
    // With installDb()'s default fixture (`characters: []`, selectedCharID
    // defaults to -1), 8 effects call markChanged on the first flush --
    // confirmed by reading the whole of `registerDbChangeEffects`:
    //   1. the preset effect
    //   2. modules slot effect (zero elements here, so no holder and no reader)
    //   3. loadouts
    //   4. plugins
    //   5. pluginCustomStorage
    //   6. 6a (generic top-level loop)
    //   7. 6b-front (runs even with no character selected -- `if (char)`
    //                 only guards its body, not its `markChanged` call)
    //   8. 6b-char outer (same -- runs unconditionally)
    // The identity tracker is a NINTH effect but calls `markChanged` ZERO
    // times on an unseeded first run with zero characters: its loop body
    // never executes (`len` is 0), so neither the "missing from seed"
    // branch nor `markChanged` is reached -- it is not one of the 8.
    //
    // With a selected character populated (not exercised by this test, see
    // the equivalence/rebuild-count suites below), the count grows: one MORE
    // markChanged call per string key except `chats` and `chatPage` on the
    // character (a field child), one for the chats-shape effect, one per
    // chat (a per-chat child), and one per message in each chat whose
    // `message` is an array (a per-message child).
    test('first run reports markChanged(false) for every effect', () => {
        installDb()
        const tracker = makeTracker()
        const markChanged = vi.fn()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()

        expect(markChanged).toHaveBeenCalledTimes(8)
        for (const call of markChanged.mock.calls) {
            expect(call[0]).toBe(false)
        }
    })

    // 6b-front (the generic per-key loop plus character/chat tracking) is
    // not exercised by the tests above: installDb() sets `characters: []`
    // and selectedCharID defaults to -1, so
    // `DBState?.db?.characters?.[selIdState]` is never truthy there. Cover
    // the populated-character path directly.
    test('6b-front populates tracker.character and tracker.chat for the active character', () => {
        installDb()
        DBState.db.characters = [
            {
                chaId: 'char-0',
                chatPage: 0,
                chats: [{ id: 'chat-0', message: [], note: '', name: '', localLore: [] }],
            },
        ] as unknown as Database['characters']
        selectedCharID.set(0)

        const tracker = makeTracker()
        const markChanged = vi.fn()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()

        expect(tracker.character[0]).toBe('char-0')
        expect(tracker.chat[0]).toEqual(['char-0', 'chat-0'])
    })
})

// Equivalence suite for the modules partition (a slot effect that reads the
// container, its length and every index; a holder per index that creates the
// deep reader of a truthy slot's body; and that reader): pins that it tracks
// every mutation class a single deep-read effect over the whole `modules`
// array would, so nothing is under-tracked. The slot effect owns identity
// and the marks of slot writes, the holders own each slot's reader, and the
// readers own depth. The proof tests below additionally pin that a leaf
// write to module k, or a write of slot k, does not deep-read every other
// module; see their own comments for how that is verified.

//#region modules fixtures (Stage B)

// RisuModule's shape lives in src/ts/process/modules.ts, with nested
// loreBook/customscript/triggerscript types in database.svelte.ts and
// process/triggers.ts. Every field is given a real, present value, mirroring
// src/ts/process/tests/moduleUpdateDeps.svelte.test.ts's makeModule(), so
// that "field absent" is never an accidental variable in these tests.
type LoreBookEntry = NonNullable<RisuModule['lorebook']>[number]
type CustomScriptEntry = NonNullable<RisuModule['regex']>[number]
type TriggerEntry = NonNullable<RisuModule['trigger']>[number]
type AssetEntry = NonNullable<RisuModule['assets']>[number]

function makeModule(seed: string): RisuModule {
    const lorebookEntry: LoreBookEntry = {
        key: `key-${seed}`,
        secondkey: `secondkey-${seed}`,
        insertorder: 100,
        comment: `lorebook-comment-${seed}`,
        content: `lorebook-content-${seed}`,
        mode: 'normal',
        alwaysActive: false,
        selective: true,
    }
    const regexEntry: CustomScriptEntry = {
        comment: `regex-comment-${seed}`,
        in: '/foo/',
        out: 'bar',
        type: 'editinput',
    }
    const triggerEntry: TriggerEntry = {
        comment: `trigger-comment-${seed}`,
        type: 'manual',
        conditions: [],
        effect: [],
    }
    const assetEntry: AssetEntry = [`asset-name-${seed}`, `asset-path-${seed}`, `asset-ext-${seed}`]

    return {
        name: `Module ${seed}`,
        description: `Description for module ${seed}`,
        lorebook: [lorebookEntry],
        regex: [regexEntry],
        trigger: [triggerEntry],
        id: `module-id-${seed}`,
        assets: [assetEntry],
    }
}

function moduleWithAssetList(seed: string): RisuModule {
    const mod = makeModule(seed)
    mod.assets = toAssetList(mod.assets!)
    return mod
}

// installDb() (above) sets `modules: []`, which the count-based first-run
// test above requires (see the CRITICAL CONSTRAINT note below). Populate
// modules separately, after installDb(), rather than changing its default.
function installDbWithModules(modules: RisuModule[]) {
    installDb()
    DBState.db.modules = modules
}

function freshTrackerAndMarker() {
    const tracker = makeTracker()
    const markChanged = vi.fn()
    return { tracker, markChanged }
}

//#endregion

describe('registerDbChangeEffects — modules partition equivalence suite', () => {

    // CRITICAL CONSTRAINT: none of the tests below assert a markChanged call
    // COUNT for a first-run or shape flush, because with N modules populated
    // and no character selected, the first flush calls markChanged 8+N times:
    // the 7 non-module effects, the slot effect, and one deep reader per
    // truthy slot take the place of a single deep-read modules effect. The
    // child creator and the slot holders never mark. (Separately, a modules
    // *shape-change* flush -- push/splice/whole-array replacement -- calls
    // markChanged N+1 times just for the modules effects: the slot effect
    // plus every recreated reader.) The slot-write count is pinned by the
    // G23 and G7 tests below. Only tracker.modules and, where first-run
    // semantics matter, the markDirty ARGUMENT of every call are asserted.

    test('leaf write on modules[k].name marks dirty', () => {
        installDbWithModules([makeModule('a'), makeModule('b')])
        const { tracker, markChanged } = freshTrackerAndMarker()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        tracker.modules = false

        DBState.db.modules[1].name = 'renamed'
        flushSync()

        expect(tracker.modules).toBe(true)
    })

    test('nested leaf write on modules[k].lorebook[i].content marks dirty', () => {
        installDbWithModules([makeModule('a'), makeModule('b')])
        const { tracker, markChanged } = freshTrackerAndMarker()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        tracker.modules = false

        DBState.db.modules[0].lorebook[0].content = 'changed content'
        flushSync()

        expect(tracker.modules).toBe(true)
    })

    test('nested leaf write on modules[k].regex[i].out marks dirty', () => {
        installDbWithModules([makeModule('a'), makeModule('b')])
        const { tracker, markChanged } = freshTrackerAndMarker()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        tracker.modules = false

        DBState.db.modules[0].regex[0].out = 'changed-out'
        flushSync()

        expect(tracker.modules).toBe(true)
    })

    test('nested leaf write on modules[k].trigger[i].comment marks dirty', () => {
        installDbWithModules([makeModule('a'), makeModule('b')])
        const { tracker, markChanged } = freshTrackerAndMarker()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        tracker.modules = false

        DBState.db.modules[0].trigger[0].comment = 'changed-trigger-comment'
        flushSync()

        expect(tracker.modules).toBe(true)
    })

    // Holds for a plain list: a module added to the live database at runtime, or
    // any module while an enabled V2.1 plugin keeps the lists plain. An installed
    // `AssetList` is not tracked this way (see the two tests below).
    test('nested leaf write on a plain modules[k].assets[i][0] marks dirty', () => {
        installDbWithModules([makeModule('a'), makeModule('b')])
        const { tracker, markChanged } = freshTrackerAndMarker()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        tracker.modules = false

        DBState.db.modules[0].assets[0][0] = 'changed-asset-name'
        flushSync()

        expect(tracker.modules).toBe(true)
    })

    test('guard: replacing an installed AssetList marks the modules block dirty', () => {
        installDbWithModules([moduleWithAssetList('a'), moduleWithAssetList('b')])
        const { tracker, markChanged } = freshTrackerAndMarker()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        tracker.modules = false

        DBState.db.modules[0].assets = toAssetList([['changed-asset-name', 'asset-path-a', 'asset-ext-a']])
        flushSync()

        expect(tracker.modules).toBe(true)
    })

    // Documents why every editor change replaces the list: a leaf write on an
    // installed `AssetList` reaches no effect, so nothing is scheduled to save.
    test('guard: a leaf write on an installed AssetList is not tracked', () => {
        installDbWithModules([moduleWithAssetList('a'), moduleWithAssetList('b')])
        const { tracker, markChanged } = freshTrackerAndMarker()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        tracker.modules = false

        DBState.db.modules[0].assets[0][0] = 'changed-asset-name'
        flushSync()

        expect(tracker.modules).toBe(false)
    })

    // Diagnostic: the same holds for a splice, which is why a Studio asset write assigns a new list.
    test('diagnostic: an in-place splice of an installed AssetList saves nothing', () => {
        installDbWithModules([moduleWithAssetList('a'), moduleWithAssetList('b')])
        const { tracker, markChanged } = freshTrackerAndMarker()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        tracker.modules = false

        DBState.db.modules[0].assets!.splice(0, 1)
        flushSync()

        expect(tracker.modules).toBe(false)
    })

    // The module a Studio asset write assigns carries the folder document and the retained field under their own keys.
    test('replacing the module element with new folder and retained values marks the modules block dirty', () => {
        installDbWithModules([moduleWithAssetList('a'), moduleWithAssetList('b')])
        const { tracker, markChanged } = freshTrackerAndMarker()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        tracker.modules = false

        const live = DBState.db.modules[0]
        DBState.db.modules[0] = {
            ...live,
            assets: toAssetList([['changed-asset-name', 'asset-path-a', 'asset-ext-a']]),
            [ASSET_FOLDER_KEY]: { v: 1, additional: { order: ['F'], of: [] } },
            [ASSET_RETAINED_KEY]: [['asset-name-a', 'asset-path-a']],
        }
        flushSync()

        expect(tracker.modules).toBe(true)
    })

    test('replacing only the retained field, or only the folder document, of a module marks the modules block dirty', () => {
        for (const key of [ASSET_RETAINED_KEY, ASSET_FOLDER_KEY] as const) {
            installDbWithModules([moduleWithAssetList('a'), moduleWithAssetList('b')])
            const { tracker, markChanged } = freshTrackerAndMarker()

            const stop = $effect.root(() => {
                registerDbChangeEffects({ tracker, markChanged })
            })
            flushSync()
            tracker.modules = false

            DBState.db.modules[1] = { ...DBState.db.modules[1], [key]: key === ASSET_RETAINED_KEY ? [['n', 'p']] : { v: 1 } }
            flushSync()

            expect(tracker.modules).toBe(true)
            stop()
        }
    })

    test('element replacement modules[k] = {...} marks dirty', () => {
        installDbWithModules([makeModule('a'), makeModule('b')])
        const { tracker, markChanged } = freshTrackerAndMarker()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        tracker.modules = false

        DBState.db.modules[1] = { ...DBState.db.modules[1], name: 'replaced' }
        flushSync()

        expect(tracker.modules).toBe(true)
    })

    test('push marks dirty', () => {
        installDbWithModules([makeModule('a')])
        const { tracker, markChanged } = freshTrackerAndMarker()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        tracker.modules = false

        DBState.db.modules.push(makeModule('b'))
        flushSync()

        expect(tracker.modules).toBe(true)
    })

    test('splice marks dirty', () => {
        installDbWithModules([makeModule('a'), makeModule('b'), makeModule('c')])
        const { tracker, markChanged } = freshTrackerAndMarker()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        tracker.modules = false

        DBState.db.modules.splice(1, 1)
        flushSync()

        expect(tracker.modules).toBe(true)
    })

    test('unshift marks dirty', () => {
        installDbWithModules([makeModule('a')])
        const { tracker, markChanged } = freshTrackerAndMarker()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        tracker.modules = false

        DBState.db.modules.unshift(makeModule('z'))
        flushSync()

        expect(tracker.modules).toBe(true)
    })

    test('in-place reorder (index swap) marks dirty', () => {
        installDbWithModules([makeModule('a'), makeModule('b')])
        const { tracker, markChanged } = freshTrackerAndMarker()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        tracker.modules = false

        const modules = DBState.db.modules
        const first = modules[0]
        const second = modules[1]
        modules[0] = second
        modules[1] = first
        flushSync()

        expect(tracker.modules).toBe(true)
    })

    // The real call-site pair in the remove-module button's onclick handler
    // in src/lib/Setting/Pages/Module/ModuleSettings.svelte:
    //   DBState.db.modules.splice(index, 1)
    //   DBState.db.modules = DBState.db.modules
    // Assert that this pair marks dirty. Do NOT invert this into
    // "self-assign alone does not mark" -- a negative assertion there would
    // enshrine under-marking as a spec.
    test('ModuleSettings.svelte splice + self-assign pair marks dirty', () => {
        installDbWithModules([makeModule('a'), makeModule('b'), makeModule('c')])
        const { tracker, markChanged } = freshTrackerAndMarker()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        tracker.modules = false

        DBState.db.modules.splice(1, 1)
        DBState.db.modules = DBState.db.modules
        flushSync()

        expect(tracker.modules).toBe(true)
    })

    test('whole-array reassignment marks dirty', () => {
        installDbWithModules([makeModule('a')])
        const { tracker, markChanged } = freshTrackerAndMarker()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        tracker.modules = false

        DBState.db.modules = [makeModule('x'), makeModule('y')]
        flushSync()

        expect(tracker.modules).toBe(true)
    })

    // The first-run guard is NOT "tracker.modules stays false on the first
    // run" -- it does not: `opts.tracker.modules = true` is set
    // unconditionally on every run, including the first, independent of any
    // ranOnce flag. The actual guard is that every markChanged() call's
    // argument is false on this first flush; markChanged(false) never means
    // "mark clean", so tracker.modules legitimately starting `true` after
    // mount is not a contradiction. The existing 'first run reports
    // markChanged(false) for every effect' test above covers the same
    // argument contract with installDb()'s empty modules array (and asserts
    // a call COUNT, which only survives because there are zero modules --
    // see the CRITICAL CONSTRAINT note); this is the same contract with
    // modules actually populated, asserted without a call count.
    test('first run sets tracker.modules unconditionally, but every markChanged call still receives false', () => {
        installDbWithModules([makeModule('a'), makeModule('b'), makeModule('c')])
        const { tracker, markChanged } = freshTrackerAndMarker()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()

        expect(tracker.modules).toBe(true)
        expect(markChanged.mock.calls.every((call) => call[0] === false)).toBe(true)
    })

    test('mutating a module that is NOT the most recently touched one still marks dirty', () => {
        installDbWithModules([makeModule('a'), makeModule('b'), makeModule('c')])
        const { tracker, markChanged } = freshTrackerAndMarker()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()

        // Touch module 2 first (making it the "most recently touched"
        // module), then clear and mutate module 0 instead.
        DBState.db.modules[2].name = 'touched-last'
        flushSync()
        tracker.modules = false

        DBState.db.modules[0].name = 'touched-earlier-module'
        flushSync()

        expect(tracker.modules).toBe(true)
    })

    test('empty modules array does not throw, and a subsequent push marks dirty', () => {
        installDbWithModules([])
        const { tracker, markChanged } = freshTrackerAndMarker()

        expect(() => {
            cleanup = $effect.root(() => {
                registerDbChangeEffects({ tracker, markChanged })
            })
            flushSync()
        }).not.toThrow()

        // tracker.modules is set unconditionally on every run, including
        // the first, so it is already true here; reset
        // it before the push so the assertion below is meaningful.
        tracker.modules = false

        DBState.db.modules.push(makeModule('a'))
        flushSync()

        expect(tracker.modules).toBe(true)
    })

    // "Hole/undefined entry": an explicit `undefined` element (a present
    // own property whose value is undefined), not a true sparse-array hole
    // -- but a genuine hole (e.g. `[a, , c]` assigned into a $state array)
    // behaves identically here: reading an absent index through the state
    // proxy still creates an UNINITIALIZED source that gets subscribed, so
    // the slot effect and that slot's holder both see a later fill. This
    // exercises the same defensive case: registration must not throw, and a
    // leaf write on a REAL neighbouring entry must still mark dirty.
    test('modules array containing an undefined entry does not throw, and a leaf write on a present entry still marks dirty', () => {
        installDbWithModules([makeModule('a'), undefined as unknown as RisuModule, makeModule('c')])
        const { tracker, markChanged } = freshTrackerAndMarker()

        expect(() => {
            cleanup = $effect.root(() => {
                registerDbChangeEffects({ tracker, markChanged })
            })
            flushSync()
        }).not.toThrow()
        tracker.modules = false

        DBState.db.modules[2].name = 'renamed-c'
        flushSync()

        expect(tracker.modules).toBe(true)
    })

    test('db.modules.length = 0 truncation marks dirty', () => {
        installDbWithModules([makeModule('a'), makeModule('b')])
        const { tracker, markChanged } = freshTrackerAndMarker()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        tracker.modules = false

        DBState.db.modules.length = 0
        flushSync()

        expect(tracker.modules).toBe(true)
    })

    // LOAD-BEARING. Under the modules partition, a container or length change
    // tears down and recreates every holder and reader, while a slot write
    // recreates only that slot's reader. A leaf mutation to a PRE-EXISTING
    // module (present before the shape change) must still mark dirty
    // afterwards -- this is the exact mechanic the whole design depends on,
    // and no existing test or benchmark in this repo exercises a $effect
    // created inside a re-running $effect. A single effect that deep-read
    // the whole array regardless of prior shape changes would pass this test
    // trivially, so it only has teeth against the partitioned design.
    test('post-shape-change leaf mutation on a pre-existing module still marks dirty', () => {
        installDbWithModules([makeModule('a'), makeModule('b')])
        const { tracker, markChanged } = freshTrackerAndMarker()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()

        // Shape change: push a third module.
        DBState.db.modules.push(makeModule('c'))
        flushSync()
        expect(tracker.modules).toBe(true)
        tracker.modules = false

        // Leaf mutation on a PRE-EXISTING module (index 0, present before
        // the push) must still mark dirty after teardown/recreation of the
        // per-slot holders and readers.
        DBState.db.modules[0].name = 'renamed-after-shape-change'
        flushSync()

        expect(tracker.modules).toBe(true)
    })
})

describe('registerDbChangeEffects — modules partition narrow-read proof', () => {

    // Proves a leaf write to module k does not deep-read module j: the
    // modules partition (a slot effect, a holder per index and one deep
    // reader per truthy slot) means a leaf write to module k only re-runs
    // module k's own reader. A write of slot k re-runs only that slot's
    // holder and reader, which the slot-write reproducers below pin.
    //
    // Observability: DbChangeEffectOptions exposes only `tracker` and
    // `markChanged` -- counting child-effect runs is not observable through
    // it, and adding a production hook for this would itself be scaffolding.
    // Instead this defines an ACCESSOR property (a getter, not a data
    // property) on a fixture module. Verified against Svelte source:
    // The state proxy skips creating a reactive source for a property that
    // exists but whose descriptor has no `writable` (true for a getter-only
    // accessor), so its `get` falls through to invoking the getter directly
    // and untracked, on every single deep read that reaches it. The plain-
    // object branch of `$state.snapshot()`'s recursive clone walks
    // `Object.keys(value)` and reads `value[key]` for each, so it reaches
    // and fires the getter.
    test('a leaf write in module k does not deep-read module j', () => {
        let jHits = 0
        const modJ = makeModule('j')
        Object.defineProperty(modJ, 'probe', {
            get() {
                jHits++
                return 'x'
            },
            enumerable: true,
        })
        const modK = makeModule('k')

        installDbWithModules([modK, modJ])
        const { tracker, markChanged } = freshTrackerAndMarker()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        // The first run legitimately deep-reads everything (there is
        // nothing to narrow against yet, and the first-run guard requires it
        // not mark dirty either way); only hits AFTER this point are
        // evidence of unnecessary re-reading of module j.
        jHits = 0

        DBState.db.modules[0].name = 'k-renamed'
        flushSync()

        expect(jHits).toBe(0)
    })
})

// Tests below cover the identity tracker -- a SEPARATE $effect inside
// registerDbChangeEffects that only reacts to a character being REPLACED
// (element or whole-array), never to an in-place field edit, and marks the
// replaced element's chaId into opts.tracker via the shared appendIfAbsent
// rule. These tests drive the REAL registerDbChangeEffects() (unmodified
// from the suites above) with a populated `characters` array and, where
// relevant, the `seed` option.

describe('registerDbChangeEffects — identity tracker', () => {

    function makeChar(chaId: string, name: string): Record<string, unknown> {
        return { chaId, name, type: 'character', chatPage: 0, chats: [] }
    }

    function installDbWithCharacters(characters: Record<string, unknown>[]) {
        installDb()
        DBState.db.characters = characters as unknown as Database['characters']
    }

    test('seeded first run marks nothing, even though the seed is otherwise empty of tracking state', () => {
        installDbWithCharacters([makeChar('char-A', 'A'), makeChar('char-B', 'B')])
        // Capture the exact live proxies BEFORE registering the effect, so the
        // seed matches identity with what the effect will read on its first run.
        const seed = [DBState.db.characters[0], DBState.db.characters[1]]
        const { tracker, markChanged } = freshTrackerAndMarker()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged, seed })
        })
        flushSync()

        expect(tracker.character).toEqual([])
    })

    test('an element replaced after seeding but before the first run IS marked (boot-window race)', () => {
        installDbWithCharacters([makeChar('char-A', 'A'), makeChar('char-B', 'B')])
        // Seed captures the ORIGINAL proxies (as if RisuSaveEncoder.init had
        // already encoded them)...
        const seed = [DBState.db.characters[0], DBState.db.characters[1]]
        // ...but before the identity effect's first run, char-A's element is
        // replaced (e.g. a plugin or backup load raced the encoder.init window).
        DBState.db.characters[0] = makeChar('char-A', 'A-replaced-during-init') as unknown as Database['characters'][number]

        const { tracker, markChanged } = freshTrackerAndMarker()
        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged, seed })
        })
        flushSync()

        expect(tracker.character).toEqual(['char-A'])
    })

    test('without a seed, the first run only fills the seen set and marks nothing (keeps the first-run markChanged count test valid)', () => {
        installDbWithCharacters([makeChar('char-A', 'A'), makeChar('char-B', 'B')])
        const { tracker, markChanged } = freshTrackerAndMarker()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()

        expect(tracker.character).toEqual([])
    })

    test('splice (element removal) marks nothing: surviving elements keep their identity', () => {
        installDbWithCharacters([makeChar('char-A', 'A'), makeChar('char-B', 'B'), makeChar('char-C', 'C')])
        const { tracker, markChanged } = freshTrackerAndMarker()
        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()

        DBState.db.characters.splice(1, 1) // removes char-B; char-A and char-C keep their proxies
        flushSync()

        expect(tracker.character).toEqual([])
    })

    test('reorder (swap) marks nothing: only existing proxies move', () => {
        installDbWithCharacters([makeChar('char-A', 'A'), makeChar('char-B', 'B')])
        const { tracker, markChanged } = freshTrackerAndMarker()
        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()

        const chars = DBState.db.characters
        const first = chars[0]
        const second = chars[1]
        chars[0] = second
        chars[1] = first
        flushSync()

        expect(tracker.character).toEqual([])
    })

    test('element replacement marks exactly that chaId', () => {
        installDbWithCharacters([makeChar('char-A', 'A'), makeChar('char-B', 'B')])
        const { tracker, markChanged } = freshTrackerAndMarker()
        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()

        DBState.db.characters[1] = makeChar('char-B', 'B-replaced') as unknown as Database['characters'][number]
        flushSync()

        expect(tracker.character).toEqual(['char-B'])
    })

    // The install of a character a store2 residency loaded replaces its stub by the same entity's character: the install
    // declares the object seen in the step that assigns it, and the tracker must raise no mark and no pass for it.
    test('an element declared seen in the step that replaces it marks nothing, and one that is not declared is marked', () => {
        installDbWithCharacters([makeChar('char-A', 'A'), makeChar('char-B', 'B')])
        const { tracker, markChanged } = freshTrackerAndMarker()
        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        const changedBefore = markChanged.mock.calls.length

        DBState.db.characters[0] = makeChar('char-A', 'A-loaded') as unknown as Database['characters'][number]
        markIdentitySeen(DBState.db.characters[0])
        DBState.db.characters[1] = makeChar('char-B', 'B-replaced') as unknown as Database['characters'][number]
        flushSync()

        expect(tracker.character).toEqual(['char-B'])
        expect(markChanged.mock.calls.length - changedBefore).toBe(1)
    })

    // Guard (passes with or without a put-back): the contract the character
    // put-back relies on. The real registerDbChangeEffects runs here, so the
    // identity tracker is live; the save loop is not. A stub proxy the tracker
    // has already seen, installed again into its slot, is not a new element, so
    // nothing marks it: the put-back must mark the character itself, or the
    // stub is never written.
    test('a stub proxy the tracker has seen, put back into its slot after a restore, is not marked', () => {
        installDbWithCharacters([makeChar('char-A', 'A'), makeChar('char-B', 'B')])
        const stubProxy = DBState.db.characters[0]
        const { tracker, markChanged } = freshTrackerAndMarker()
        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()

        DBState.db.characters[0] = makeChar('char-A', 'A-restored') as unknown as Database['characters'][number]
        flushSync()
        expect(tracker.character).toEqual(['char-A'])

        tracker.character.length = 0
        DBState.db.characters[0] = stubProxy
        flushSync()

        expect(DBState.db.characters[0]).toBe(stubProxy)
        expect(tracker.character).toEqual([])
    })
    test('whole-array replacement marks all new elements', () => {
        installDbWithCharacters([makeChar('char-A', 'A'), makeChar('char-B', 'B')])
        const { tracker, markChanged } = freshTrackerAndMarker()
        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()

        DBState.db.characters = [
            makeChar('char-X', 'X'),
            makeChar('char-Y', 'Y'),
            makeChar('char-Z', 'Z'),
        ] as unknown as Database['characters']
        flushSync()

        expect(tracker.character).toEqual(expect.arrayContaining(['char-X', 'char-Y', 'char-Z']))
        expect(tracker.character).toHaveLength(3)
    })

    test('in-place field write marks nothing: the identity effect never reads element properties', () => {
        installDbWithCharacters([makeChar('char-A', 'A'), makeChar('char-B', 'B')])
        const { tracker, markChanged } = freshTrackerAndMarker()
        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()

        ;(DBState.db.characters[0] as unknown as { name: string }).name = 'renamed-in-place'
        flushSync()

        expect(tracker.character).toEqual([])
    })

    test('falsy chaId on a replaced element is skipped (not appended), without throwing', () => {
        installDbWithCharacters([makeChar('char-A', 'A')])
        const { tracker, markChanged } = freshTrackerAndMarker()
        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()

        DBState.db.characters[0] = { chaId: '', name: 'no-id', type: 'character', chatPage: 0, chats: [] } as unknown as Database['characters'][number]

        expect(() => flushSync()).not.toThrow()
        expect(tracker.character).toEqual([])
    })

    // Svelte-facts premise (verified against 5.55.1): reading
    // chars[i] returns the SAME child proxy on every read (stable per
    // underlying object), and a self-assignment of the same array reference
    // notifies nothing -- so it must not mark anything either.
    test('same-proxy premise: re-reading the same array/elements and self-assigning the array marks nothing', () => {
        installDbWithCharacters([makeChar('char-A', 'A'), makeChar('char-B', 'B')])
        const firstRead = DBState.db.characters[0]
        const secondRead = DBState.db.characters[0]
        expect(firstRead).toBe(secondRead) // same proxy identity on repeated reads

        const { tracker, markChanged } = freshTrackerAndMarker()
        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()

        DBState.db.characters = DBState.db.characters // self-assignment, same reference
        flushSync()

        expect(tracker.character).toEqual([])
    })

    test('does not go through the module-global installed characterSaveMarks tracker: marks land only in opts.tracker', async () => {
        const { installCharacterSaveMarks, resetCharacterSaveMarksForTest } = await import('../characterSaveMarks')
        const globalTracker = makeTracker()
        const globalSchedule = vi.fn()
        installCharacterSaveMarks({ tracker: globalTracker, schedule: globalSchedule })

        installDbWithCharacters([makeChar('char-A', 'A')])
        const { tracker, markChanged } = freshTrackerAndMarker()
        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()

        DBState.db.characters[0] = makeChar('char-A', 'A-replaced') as unknown as Database['characters'][number]
        flushSync()

        expect(tracker.character).toEqual(['char-A'])
        // The module-global tracker (a different, "installed" one) must be
        // completely untouched by this effect.
        expect(globalTracker.character).toEqual([])
        expect(globalSchedule).not.toHaveBeenCalled()

        resetCharacterSaveMarksForTest()
    })

    // `opts.seed` is a strong Iterable (in production, a Set of every
    // boot-time character) used only to seed the identity tracker's WeakSet
    // below. The effect closures above all capture `opts` itself (they read
    // opts.tracker and call opts.markChanged), so as long as `opts.seed`
    // stays populated on that same object, every character it references
    // stays strongly reachable for as long as the effects live -- i.e.
    // forever, in production. registerDbChangeEffects must release it
    // (`opts.seed = undefined`) once the WeakSet has been built from it, or
    // that leak follows.
    //
    // A real reachability proof (WeakRef + global.gc()) is not included here:
    // it requires vitest to run with `--expose-gc`, which this project's
    // normal `pnpm test` / `vitest run` invocation does not enable (verified
    // against Agents/Tools/save-gen/*-bench.svelte.harness.ts, whose own
    // comments call out that same NODE_OPTIONS=--expose-gc requirement for
    // their retained-heap measurements). Asserting `opts.seed === undefined`
    // directly is the reachability proof available in the normal suite.
    test('registering releases the seed: opts.seed is undefined afterward, while the seeded behaviour still holds', () => {
        installDbWithCharacters([makeChar('char-A', 'A'), makeChar('char-B', 'B')])
        const seed = [DBState.db.characters[0], DBState.db.characters[1]]
        const opts: DbChangeEffectOptions = { tracker: makeTracker(), markChanged: vi.fn(), seed }

        cleanup = $effect.root(() => {
            registerDbChangeEffects(opts)
        })
        flushSync()

        // Seeded behaviour still holds: a seeded element is not marked on the
        // first run (same guarantee as the "seeded first run marks nothing"
        // test above), proving the WeakSet built from the seed is intact even
        // though `opts.seed` itself has been released.
        expect(opts.tracker.character).toEqual([])
        expect(opts.seed).toBeUndefined()
    })
})

// Equivalence suite for the selected-character partition (6a generic
// top-level loop, 6b-front, 6b-char, chats-shape, per-chat, per-message --
// the whole of `registerDbChangeEffects`'s handling of the selected
// character). It is the safety evidence that the partition's union of
// dependencies equals reading the selected character as a whole, never a
// subset of it.
//
// Every mutation-class test below arms a SENTINEL front value
// (`tracker.character = ['__sentinel__']`, never `[]`) before mutating, then
// asserts the SELECTED character's chaId is back at index 0. The sentinel
// matters because two different writers touch `tracker.character`: every 6b
// piece UNSHIFTS the selected chaId to the FRONT via the shared
// `frontUnshiftSelected` helper, while the separate identity tracker effect
// APPENDS via `appendIfAbsent` -- at the END, only if absent. An empty
// starting array can't tell them apart (both would leave the id at index
// 0); the sentinel can, because only a front-unshift displaces it from
// index 0.
//
// Fixture: three characters. The selected one (index 1, chaId 'char-1') has
// six chats -- four ordinary ones, a chat with MALFORMED data whose
// `message` is not an array (this is NOT a real cold-storage stub -- it
// exercises the per-chat child's non-array "otherwise" branch, which only
// guards against corrupt data, the same way throwError()'s
// `!Array.isArray(chatRoom.message)` guard in process/index.svelte.ts
// does), and a REAL cold-storage stub (an archived chat, as upstream builds
// and older data hold it) whose `message` is a one-element ARRAY whose
// `data` starts with `coldStorageHeader` -- plus a `globalLore`
// (per-character lorebook, the `globalLore` field of the `character`
// interface in database.svelte.ts) with entries, an
// `emotionImages` list, and `chatPage: 2`, so the active chat is never
// index 0 and "non-active chat" and "active chat" are always distinguishable
// in these tests.
describe('registerDbChangeEffects — selected-character partition equivalence suite', () => {

    const SENTINEL = '__sentinel__'

    function makeMessage(seed: string): Record<string, unknown> {
        return { role: 'char', data: `data-${seed}`, time: Date.now() }
    }

    function makeLorebookEntry(seed: string): Record<string, unknown> {
        return {
            key: `key-${seed}`, secondkey: '', insertorder: 100, comment: '',
            content: `content-${seed}`, mode: 'normal', alwaysActive: false, selective: true,
        }
    }

    function makeChat(id: string, messageCount: number): Record<string, unknown> {
        const message: Record<string, unknown>[] = []
        for (let i = 0; i < messageCount; i++) {
            message.push(makeMessage(`${id}-${i}`))
        }
        return { id, message, note: '', name: '', localLore: [] }
    }

    // Malformed chat data whose `message` is not an array -- the per-chat
    // child's non-array "otherwise" branch, i.e. the malformed non-array
    // branch. NOT a real cold-storage stub: a real archived chat (the
    // placeholder chat of an archived character, or a chat replaced by a
    // cold-storage pointer, as upstream builds and older data hold them)
    // holds `message` as a one-element ARRAY. This shape only models corrupt
    // data, which throwError()'s `!Array.isArray(chatRoom.message)` guard
    // in process/index.svelte.ts also guards against.
    function makeMalformedMessageChat(id: string): Record<string, unknown> {
        return { id, note: '', name: '', localLore: [], message: makeMessage(`${id}-cold-pointer`) }
    }

    // Real cold-storage stub shape (an archived chat, as upstream builds and
    // older data hold it): `message` is a one-element ARRAY whose `data`
    // starts with `coldStorageHeader`.
    function makeRealColdStubChat(id: string): Record<string, unknown> {
        return {
            id, note: '', name: '', localLore: [],
            message: [{ time: Date.now(), data: coldStorageHeader + id, role: 'char' }],
        }
    }

    function makeSelectedCharacter(chaId: string): Record<string, unknown> {
        return {
            chaId,
            name: 'Selected',
            type: 'character',
            desc: 'original description',
            notes: 'original notes',
            chatPage: 2, // active chat is index 2 -- never index 0
            chats: [
                makeChat('chat-0', 2),
                makeChat('chat-1', 2),
                makeChat('chat-2', 3), // ACTIVE (chatPage = 2)
                makeChat('chat-3', 2),
                makeMalformedMessageChat('chat-malformed'),
                makeRealColdStubChat('chat-real-cold'),
            ],
            globalLore: [makeLorebookEntry('a'), makeLorebookEntry('b')],
            emotionImages: [['happy', 'assets/happy.png'], ['sad', 'assets/sad.png']],
        }
    }

    function makeOtherCharacter(chaId: string): Record<string, unknown> {
        return {
            chaId,
            name: `Other ${chaId}`,
            type: 'character',
            desc: 'other description',
            notes: 'other notes',
            chatPage: 0,
            chats: [makeChat(`${chaId}-chat-0`, 2)],
            globalLore: [],
            emotionImages: [],
        }
    }

    function installSelectedCharacterFixture() {
        installDb()
        DBState.db.characterOrder = ['char-0', 'char-1', 'char-2'] as unknown as Database['characterOrder']
        DBState.db.characters = [
            makeOtherCharacter('char-0'),
            makeSelectedCharacter('char-1'),
            makeOtherCharacter('char-2'),
        ] as unknown as Database['characters']
        selectedCharID.set(1)
    }

    function selectedChar(): Record<string, any> {
        return DBState.db.characters[1] as unknown as Record<string, any>
    }

    function otherChar(index: 0 | 2): Record<string, any> {
        return DBState.db.characters[index] as unknown as Record<string, any>
    }

    // Steps 1-2 shared by every mutation-class test below: mount, flush the
    // initial run, arm the sentinel front value, and reset the spy so only
    // the mutation under test is observed.
    function setupArmed() {
        installSelectedCharacterFixture()
        const { tracker, markChanged } = freshTrackerAndMarker()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()

        tracker.character = [SENTINEL]
        tracker.chat = []
        markChanged.mockClear()

        return { tracker, markChanged }
    }

    function expectFronted(tracker: toSaveType, markChanged: ReturnType<typeof vi.fn>, chaId = 'char-1') {
        expect(tracker.character[0]).toBe(chaId)
        expect(markChanged).toHaveBeenCalledWith(true)
    }

    test('a field write (character.desc) fronts the selected chaId and marks dirty', () => {
        const { tracker, markChanged } = setupArmed()

        selectedChar().desc = 'edited description'
        flushSync()

        expectFronted(tracker, markChanged)
    })

    test("a nested write (a globalLore entry's content) fronts the selected chaId and marks dirty", () => {
        const { tracker, markChanged } = setupArmed()

        selectedChar().globalLore[0].content = 'changed lore content'
        flushSync()

        expectFronted(tracker, markChanged)
    })

    test('a nested write (an emotionImages list entry) fronts the selected chaId and marks dirty', () => {
        const { tracker, markChanged } = setupArmed()

        selectedChar().emotionImages[0][1] = 'assets/happy-2.png'
        flushSync()

        expectFronted(tracker, markChanged)
    })

    test('a key added to the selected character fronts the chaId and marks dirty', () => {
        const { tracker, markChanged } = setupArmed()

        selectedChar().customMarker = 'added-value'
        flushSync()

        expectFronted(tracker, markChanged)
    })

    test('a key removed (delete) from the selected character fronts the chaId and marks dirty', () => {
        const { tracker, markChanged } = setupArmed()

        delete selectedChar().notes
        flushSync()

        expectFronted(tracker, markChanged)
    })

    test('a chat pushed fronts the chaId and marks dirty', () => {
        const { tracker, markChanged } = setupArmed()

        selectedChar().chats.push(makeChat('chat-new', 1))
        flushSync()

        expectFronted(tracker, markChanged)
    })

    // Removes chat-3 (index 3), AFTER chatPage (2), so the active chat's
    // index never shifts underneath the mutation.
    test('a chat spliced fronts the chaId and marks dirty', () => {
        const { tracker, markChanged } = setupArmed()

        selectedChar().chats.splice(3, 1)
        flushSync()

        expectFronted(tracker, markChanged)
    })

    test('one chat replaced by a new object fronts the chaId and marks dirty', () => {
        const { tracker, markChanged } = setupArmed()

        selectedChar().chats[1] = makeChat('chat-1-replaced', 1)
        flushSync()

        expectFronted(tracker, markChanged)
    })

    test('the chats array replaced fronts the chaId and marks dirty', () => {
        const { tracker, markChanged } = setupArmed()

        selectedChar().chats = [
            makeChat('new-0', 1), makeChat('new-1', 1), makeChat('new-2', 1),
            makeChat('new-3', 1), makeMalformedMessageChat('new-malformed'),
            makeRealColdStubChat('new-real-cold'),
        ]
        flushSync()

        expectFronted(tracker, markChanged)
    })

    test('a message appended to the active chat fronts the chaId and marks dirty', () => {
        const { tracker, markChanged } = setupArmed()

        selectedChar().chats[2].message.push(makeMessage('active-appended'))
        flushSync()

        expectFronted(tracker, markChanged)
    })

    test("the last message's data appended (a streamed token) fronts the chaId and marks dirty", () => {
        const { tracker, markChanged } = setupArmed()

        const messages = selectedChar().chats[2].message
        messages[messages.length - 1].data += '-token'
        flushSync()

        expectFronted(tracker, markChanged)
    })

    test('a message edited in a NON-active chat fronts the chaId and marks dirty', () => {
        const { tracker, markChanged } = setupArmed()

        selectedChar().chats[0].message[0].data = 'edited-non-active'
        flushSync()

        expectFronted(tracker, markChanged)
    })

    test('a message deleted fronts the chaId and marks dirty', () => {
        const { tracker, markChanged } = setupArmed()

        selectedChar().chats[2].message.splice(0, 1)
        flushSync()

        expectFronted(tracker, markChanged)
    })

    test("a chat's message array replaced fronts the chaId and marks dirty", () => {
        const { tracker, markChanged } = setupArmed()

        selectedChar().chats[3].message = [makeMessage('replaced-array')]
        flushSync()

        expectFronted(tracker, markChanged)
    })

    test('malformed chat whose message is not an array (the non-array branch): a field on the chat itself fronts the chaId and marks dirty', () => {
        const { tracker, markChanged } = setupArmed()

        selectedChar().chats[4].note = 'edited malformed chat note'
        flushSync()

        expectFronted(tracker, markChanged)
    })

    test('malformed chat whose message is not an array (the non-array branch): a field on its message object fronts the chaId and marks dirty', () => {
        const { tracker, markChanged } = setupArmed()

        selectedChar().chats[4].message.data = 'edited malformed message pointer'
        flushSync()

        expectFronted(tracker, markChanged)
    })

    // The REAL cold-storage stub (unlike chats[4] above): `message` is a
    // one-element ARRAY whose `data` starts with `coldStorageHeader` (an
    // archived chat, as upstream builds and older data hold it). This goes
    // through the per-chat child's ARRAY branch, not the malformed non-array
    // branch. No production path edits `message[0].data` in place on a stub
    // like this -- the real writer that reads a `coldStorageHeader`-prefixed
    // stub (preLoadChat() in coldstorage.svelte.ts) replaces `chat.message`
    // wholesale rather than editing it in place. (retryLegacyColdChatLoad() is a
    // different case: it matches a chat whose `message[0]` holds the pre-7b "could not be
    // loaded" error text, not a `coldStorageHeader`-prefixed pointer, so it
    // does not apply to this stub shape.) This test instead pins that
    // an in-place edit of a stub-shaped array message -- the kind a generic
    // writer such as a plugin could still make -- is caught by the
    // per-message child, and must still front the selected chaId and mark
    // dirty.
    test('the real cold-storage stub chat: editing its message[0].data fronts the chaId and marks dirty', () => {
        const { tracker, markChanged } = setupArmed()

        ;(selectedChar().chats[5].message[0] as { data: string }).data = coldStorageHeader + 'new-cold-id'
        flushSync()

        expectFronted(tracker, markChanged)
    })

    // A key added to a non-active chat object.
    test('a key added to a chat object fronts the chaId and marks dirty', () => {
        const { tracker, markChanged } = setupArmed()

        ;(selectedChar().chats[1] as Record<string, unknown>).customChatMarker = 'added-value'
        flushSync()

        expectFronted(tracker, markChanged)
    })

    // A key deleted from a non-active chat object.
    test('a key deleted from a chat object fronts the chaId and marks dirty', () => {
        const { tracker, markChanged } = setupArmed()

        delete (selectedChar().chats[1] as Record<string, unknown>).note
        flushSync()

        expectFronted(tracker, markChanged)
    })

    // A chat's `message` switching from an array to a non-array (the
    // per-chat child's "otherwise" branch) and back to an array.
    test("a chat's message switching from an array to a non-array and back fronts the chaId and marks dirty each time", () => {
        const { tracker, markChanged } = setupArmed()

        selectedChar().chats[1].message = makeMessage('now-a-single-object')
        flushSync()
        expectFronted(tracker, markChanged)

        tracker.character = [SENTINEL]
        markChanged.mockClear()

        selectedChar().chats[1].message = [makeMessage('back-to-an-array')]
        flushSync()
        expectFronted(tracker, markChanged)
    })

    // message[j] replaced by a brand-new object (not an in-place field
    // edit on the existing message).
    test('message[j] replaced by a new object fronts the chaId and marks dirty', () => {
        const { tracker, markChanged } = setupArmed()

        selectedChar().chats[2].message[0] = makeMessage('replaced-message-object')
        flushSync()

        expectFronted(tracker, markChanged)
    })

    // `message.length = n` truncation.
    test('message.length = n truncation fronts the chaId and marks dirty', () => {
        const { tracker, markChanged } = setupArmed()

        selectedChar().chats[2].message.length = 1
        flushSync()

        expectFronted(tracker, markChanged)
    })

    // `chats.length = n` truncation. Truncates down to length 4, which
    // keeps the active chat (chatPage = 2, index 2) intact.
    test('chats.length = n truncation fronts the chaId and marks dirty', () => {
        const { tracker, markChanged } = setupArmed()

        selectedChar().chats.length = 4
        flushSync()

        expectFronted(tracker, markChanged)
    })

    // A sparse/undefined chat element being filled in. A per-chat child's
    // `if (chat)` guard tolerates the undefined element; filling it back in
    // with a real chat must still front the chaId and mark dirty.
    test('a sparse/undefined chat element being filled in fronts the chaId and marks dirty', () => {
        const { tracker, markChanged } = setupArmed()

        selectedChar().chats[1] = undefined
        flushSync()
        tracker.character = [SENTINEL]
        markChanged.mockClear()

        selectedChar().chats[1] = makeChat('chat-1-filled-in', 1)
        flushSync()

        expectFronted(tracker, markChanged)
    })

    // 6b-front re-runs on a chatPage change because it reads
    // `chats[chatPage].id` to compute `tracker.chat`. Assert both
    // halves: the selected chaId is fronted, and tracker.chat reflects the
    // NEW active chat.
    test('chatPage changed fronts the chaId and updates tracker.chat to the new active chat', () => {
        const { tracker, markChanged } = setupArmed()

        selectedChar().chatPage = 0
        flushSync()

        expectFronted(tracker, markChanged)
        expect(tracker.chat[0]).toEqual(['char-1', 'chat-0'])
    })

    test('mounted with an out-of-range chatPage: later edits are still fronted and marked', () => {
        installSelectedCharacterFixture()
        selectedChar().chatPage = 9
        const { tracker, markChanged } = freshTrackerAndMarker()
        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        let mountError: unknown
        try { flushSync() } catch (error) { mountError = error }

        tracker.character = [SENTINEL]
        markChanged.mockClear()
        selectedChar().desc = 'edited description'
        flushSync()

        expectFronted(tracker, markChanged)
        expect(tracker.chat).toEqual([])
        expect(mountError).toBeUndefined()
    })

    test.each([
        ['chatPage past the end', (c: Record<string, any>) => { c.chatPage = 9 }],
        ['chats emptied', (c: Record<string, any>) => { c.chats = [] }],
        ['chats removed', (c: Record<string, any>) => { delete c.chats }],
    ] as Array<[string, (c: Record<string, any>) => void]>)('no active chat (%s): fronts, marks, records no pair, keeps tracking', (_name, mutate) => {
        const { tracker, markChanged } = setupArmed()
        let switchError: unknown
        mutate(selectedChar())
        try { flushSync() } catch (error) { switchError = error }

        expectFronted(tracker, markChanged)
        expect(tracker.chat).toEqual([])

        tracker.character = [SENTINEL]
        markChanged.mockClear()
        selectedChar().desc = 'edited after'
        flushSync()
        expectFronted(tracker, markChanged)
        expect(switchError).toBeUndefined()
    })

    test('replacing the active chat with a new object moves tracker.chat to its id', () => {
        const { tracker } = setupArmed()

        selectedChar().chats[2] = makeChat('chat-2-new', 1)
        flushSync()

        expect(tracker.chat[0]).toEqual(['char-1', 'chat-2-new'])
    })

    // Only 6b-front records tracker.chat, so an in-place id change of the
    // active chat must re-run it (the id read must stay tracked).
    test('renaming the active chat id in place moves tracker.chat to the new id', () => {
        const { tracker, markChanged } = setupArmed()

        selectedChar().chats[2].id = 'chat-2-renamed'
        flushSync()

        expectFronted(tracker, markChanged)
        expect(tracker.chat[0]).toEqual(['char-1', 'chat-2-renamed'])
    })

    // Reassigning the whole chats list must re-run 6b-front (the chats read
    // must stay tracked) so tracker.chat names the active chat of the new list.
    test('reassigning character.chats moves tracker.chat to the new active chat', () => {
        const { tracker, markChanged } = setupArmed()

        selectedChar().chats = [makeChat('new-0', 1), makeChat('new-1', 1), makeChat('new-2', 1)]
        flushSync()

        expectFronted(tracker, markChanged)
        expect(tracker.chat[0]).toEqual(['char-1', 'new-2'])
    })

    test('a chat appended at an out-of-range chatPage index becomes the tracked active chat', () => {
        const { tracker, markChanged } = setupArmed()
        selectedChar().chatPage = 6
        try { flushSync() } catch { /* the outcome below is the assertion */ }
        tracker.chat = []
        markChanged.mockClear()

        selectedChar().chats.push(makeChat('chat-6', 1))
        flushSync()

        expect(tracker.chat[0]).toEqual(['char-1', 'chat-6'])
    })

    test('the selection changed via selectedCharID.set fronts the NEW selected chaId', () => {
        const { tracker, markChanged } = setupArmed()

        selectedCharID.set(2)
        flushSync()

        expectFronted(tracker, markChanged, 'char-2')
    })

    // The identity tracker (a separate effect) also fires here, which is
    // fine and expected -- it is the front position, not the
    // mere presence of 'char-1' somewhere in tracker.character, that proves
    // the 6b pieces themselves (not only the identity tracker) reacted.
    test('the selected character replaced by a new object at the same index fronts its chaId', () => {
        const { tracker, markChanged } = setupArmed()

        DBState.db.characters[1] = makeSelectedCharacter('char-1') as unknown as Database['characters'][number]
        flushSync()

        expectFronted(tracker, markChanged)
    })

    // 6b-char's outer effect never reads `chaId` at all
    // (tracked or untracked) -- its own dependency list is exactly the
    // character's key SET, via `Reflect.ownKeys`. Field/chat/message
    // children under it front the selected id by calling
    // `frontUnshiftSelected(char)`, which does its own untracked read of
    // `char.chaId` AT CALL TIME -- it does not capture a value through
    // closure. Renaming chaId IN PLACE (`char.chaId = '...'`) changes only a
    // VALUE, not the character's key set, so the outer effect (and its
    // chats-shape/chat/message children) does NOT re-run; only 6b-front
    // (which reads chaId directly and tracked) and the `chaId` field child
    // (which snapshots it) re-run and front the new id.
    //
    // Once the save loop trims `tracker.character` down to just that fronted
    // id (a save pass's snapshot, which runs
    // this trim immediately, BEFORE encoding -- not `risuSave.ts`'s `set()`,
    // which does no such trim), the next field/message child to front the
    // selected character reads `chaId` fresh via `frontUnshiftSelected`'s
    // untracked read, so it fronts the CURRENT (new) id -- there is no stale
    // captured value that could displace it.
    test('a chaId renamed in place is fronted by field/message children after a save-loop trim', () => {
        installSelectedCharacterFixture()
        const { tracker, markChanged } = freshTrackerAndMarker()

        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()

        // Rename the selected character's chaId IN PLACE.
        selectedChar().chaId = 'new id'
        flushSync()

        // Simulate the save loop's trim of tracker.character down to the
        // fronted id (a save pass's trim, which runs before
        // encoding).
        tracker.character = [tracker.character[0]]

        // In-place streamed-token append on an EXISTING message of the
        // active chat -- not a push, so it exercises a per-message child
        // that was created at initial mount, before the rename, and never
        // torn down by it (renaming chaId changes only a value, not the
        // character's key set, so this child's closure over `char` survives
        // untouched).
        const activeMessages = selectedChar().chats[2].message
        activeMessages[activeMessages.length - 1].data += 'x'
        flushSync()
        expect(tracker.character[0]).toBe('new id')

        selectedChar().desc = 'edited after rename'
        flushSync()
        expect(tracker.character[0]).toBe('new id')

        selectedChar().chats[2].message.push(makeMessage('after-rename'))
        flushSync()
        expect(tracker.character[0]).toBe('new id')
    })

    // NEGATIVE CONTROL. Every 6b piece reads ONLY
    // `DBState.db.characters[selIdState]` (the selected index) for the
    // character/chat half of its body -- none subscribes to any other
    // character's sources. So a write to a NON-selected character re-runs NO
    // effect in this module at all: markChanged is not called, and the
    // sentinel is left completely undisturbed at the front. Coverage for a
    // non-selected character's writes lives on the SAVE side (marking, via
    // characterSaveMarks.ts), not here -- this file's partition only splits
    // the selected-character watch into smaller pieces; it does not watch
    // other characters at all.
    test('negative control: an in-place write to a NON-selected character does not front its chaId', () => {
        const { tracker, markChanged } = setupArmed()

        otherChar(0).desc = 'edited on a non-selected character'
        flushSync()

        expect(tracker.character).toEqual([SENTINEL])
        expect(markChanged).not.toHaveBeenCalled()

        // Same for a message edit on that same non-selected character.
        otherChar(0).chats[0].message[0].data = 'edited message on non-selected'
        flushSync()

        expect(tracker.character).toEqual([SENTINEL])
        expect(markChanged).not.toHaveBeenCalled()
    })

    // An onboarding edit follows the same split as any character field: the selected character's edit is watched here,
    // a non-selected character's in-place edit is not, so a writer of a non-selected character must mark it explicitly.
    test('an onboarding edit fronts and marks the selected character; on a non-selected character nothing is marked here', () => {
        const { tracker, markChanged } = setupArmed()
        const onboarding = () => ({ enabled: true, mode: 'html', html: '<p>a</p>', questions: [] })

        selectedChar().onboarding = onboarding()
        flushSync()
        expectFronted(tracker, markChanged)

        tracker.character = [SENTINEL]
        markChanged.mockClear()
        selectedChar().onboarding.html = '<p>edited</p>'
        flushSync()
        expectFronted(tracker, markChanged)

        tracker.character = [SENTINEL]
        markChanged.mockClear()
        otherChar(0).onboarding = onboarding()
        otherChar(0).onboarding.html = '<p>edited elsewhere</p>'
        flushSync()
        expect(tracker.character).toEqual([SENTINEL])
        expect(markChanged).not.toHaveBeenCalled()
    })

    // A generic top-level key read by 6a (the generic top-level loop), NOT
    // the character-specific half. This class only needs markChanged(true);
    // it need not move the front -- 6a never touches tracker.character at
    // all.
    test('a generic top-level key (characterOrder) marks dirty', () => {
        const { markChanged } = setupArmed()

        DBState.db.characterOrder = ['char-1', 'char-0', 'char-2'] as unknown as Database['characterOrder']
        flushSync()

        expect(markChanged).toHaveBeenCalledWith(true)
    })
})

// Rebuild-count requirement ("a chatPage change creates no message children;
// replacing chat i re-runs only chat i's child"). The equivalence suite
// above proves CORRECTNESS (nothing is under-tracked); this suite proves
// COST (the partition does not over-rebuild). It drives the test-only
// `onPartitionRun` hook (defined on `DbChangeEffectOptions`), which fires
// at the top of every 6b piece's body -- 'front', 'char',
// 'field', 'chats', 'chat', 'chatFields', 'alts', 'messageChunks' (each with
// the chat index), 'messageChunk' (with the chunk index), 'message' and 'alt'
// (with their index) -- and is never called by production code.
//
// Fixture: the same general shape as the equivalence suite above (3
// characters, the selected one at index 1 with 5 chats -- four ordinary plus
// one chat with MALFORMED (non-array) message data, not a real cold-storage
// stub, see the fixture comment below -- of several messages each,
// `chatPage: 2` so the active chat is never
// index 0), reproduced locally rather than shared, since the equivalence
// suite's helpers are scoped to its own `describe` block.
describe('registerDbChangeEffects — selected-character partition rebuild counts', () => {

    function makeMessage(seed: string): Record<string, unknown> {
        return { role: 'char', data: `data-${seed}`, time: Date.now() }
    }

    function makeChat(id: string, messageCount: number): Record<string, unknown> {
        const message: Record<string, unknown>[] = []
        for (let i = 0; i < messageCount; i++) {
            message.push(makeMessage(`${id}-${i}`))
        }
        return { id, message, note: '', name: '', localLore: [] }
    }

    // Malformed chat data whose `message` is not an array -- the per-chat
    // child's non-array "otherwise" branch, i.e. the malformed non-array
    // branch. NOT a real cold-storage stub: a real archived chat (the
    // placeholder chat of an archived character, or a chat replaced by a
    // cold-storage pointer, as upstream builds and older data hold them)
    // holds `message` as a one-element ARRAY.
    function makeMalformedMessageChat(id: string): Record<string, unknown> {
        return { id, note: '', name: '', localLore: [], message: makeMessage(`${id}-cold-pointer`) }
    }

    function makeSelectedCharacter(chaId: string): Record<string, unknown> {
        return {
            chaId,
            name: 'Selected',
            type: 'character',
            desc: 'original description',
            notes: 'original notes',
            chatPage: 2, // active chat is index 2 -- never index 0
            chats: [
                makeChat('chat-0', 2),
                makeChat('chat-1', 2),
                makeChat('chat-2', 3), // ACTIVE (chatPage = 2)
                makeChat('chat-3', 2),
                makeMalformedMessageChat('chat-malformed'),
            ],
            globalLore: [],
            emotionImages: [],
        }
    }

    function makeOtherCharacter(chaId: string): Record<string, unknown> {
        return {
            chaId,
            name: `Other ${chaId}`,
            type: 'character',
            desc: 'other description',
            notes: 'other notes',
            chatPage: 0,
            chats: [makeChat(`${chaId}-chat-0`, 2)],
            globalLore: [],
            emotionImages: [],
        }
    }

    function installFixture() {
        installDb()
        DBState.db.characters = [
            makeOtherCharacter('char-0'),
            makeSelectedCharacter('char-1'),
            makeOtherCharacter('char-2'),
        ] as unknown as Database['characters']
        selectedCharID.set(1)
    }

    function selectedChar(): Record<string, any> {
        return DBState.db.characters[1] as unknown as Record<string, any>
    }

    type PartitionRun = { kind: 'front' | 'char' | 'field' | 'chats' | 'chatSlot' | 'chat' | 'chatFields' | 'alts' | 'messageChunks' | 'messageChunk' | 'message' | 'alt'; index?: number }

    function countKind(log: PartitionRun[], kind: PartitionRun['kind']): number {
        return log.filter((e) => e.kind === kind).length
    }

    // Mount, flush the initial run (which legitimately runs every piece
    // once), then reset the log so only the mutation under test is
    // observed.
    function setupWithLog() {
        installFixture()
        const tracker = makeTracker()
        const markChanged = vi.fn()
        const log: PartitionRun[] = []

        cleanup = $effect.root(() => {
            registerDbChangeEffects({
                tracker,
                markChanged,
                onPartitionRun: (kind, index) => log.push({ kind, index }),
            })
        })
        flushSync()
        log.length = 0

        return { tracker, markChanged, log }
    }

    // Regression guard for the for...in descriptor-trap entanglement that
    // `Reflect.ownKeys` -- used by 6b-char outer, deliberately INSTEAD OF an
    // earlier `for...in char` (see that effect's own design comment) --
    // exists to avoid: a chatPage change must not rebuild any message
    // children. 6b-front reads
    // `char.chatPage`/`char.chats` on every run, which (on a proxy)
    // creates/refreshes those properties' reactive sources; a `for...in`
    // (or `Object.keys`) walk of `char`'s keys would additionally call
    // `getOwnPropertyDescriptor` per key, which subscribes the running
    // effect to any key whose VALUE source already exists (proxy.js:
    // 201-206) -- entangling the outer effect with `chatPage`. `Reflect.
    // ownKeys` calls only the `ownKeys` trap (no per-key value
    // subscription), so a chatPage change must run ONLY 'front', never
    // touch the 6b-char subtree.
    test('a chatPage change runs front once and rebuilds no part of the 6b-char subtree', () => {
        const { tracker, log } = setupWithLog()

        selectedChar().chatPage = 0
        flushSync()

        expect(countKind(log, 'front')).toBe(1)
        expect(countKind(log, 'char')).toBe(0)
        expect(countKind(log, 'field')).toBe(0)
        expect(countKind(log, 'chats')).toBe(0)
        expect(countKind(log, 'chat')).toBe(0)
        expect(countKind(log, 'message')).toBe(0)
        expect(tracker.character[0]).toBe('char-1')
        expect(tracker.chat[0]).toEqual(['char-1', 'chat-0'])
    })

    // Follow-up sanity check: the previous test shows a chatPage switch
    // touches nothing in the 6b-char subtree at all under `Reflect.ownKeys`
    // (no entanglement to leave behind). Confirm that holds up for a
    // SUBSEQUENT field write too -- a `desc` write after a chatPage switch
    // stays narrowed to its own field child, exactly as it would with no
    // prior chatPage switch.
    test("a field write (desc) after a chatPage switch: exactly one field run and nothing else in 6b", () => {
        const { log } = setupWithLog()

        selectedChar().chatPage = 0
        flushSync()
        log.length = 0

        selectedChar().desc = 'edited description'
        flushSync()

        expect(countKind(log, 'field')).toBe(1)
        expect(countKind(log, 'front')).toBe(0)
        expect(countKind(log, 'char')).toBe(0)
        expect(countKind(log, 'chats')).toBe(0)
        expect(countKind(log, 'chat')).toBe(0)
        expect(countKind(log, 'message')).toBe(0)
    })

    // A different, genuine trigger for a 6b-char outer effect re-run: a
    // round trip through another character and back to the original
    // selection (selIdState changes twice, so the outer effect and its
    // children are torn down and recreated twice, unlike the chatPage case
    // above). Confirm a subsequent field write still narrows to one field
    // run afterward.
    test('a field write (desc) after a selection round trip: exactly one field run', () => {
        const { log } = setupWithLog()

        selectedCharID.set(0)
        flushSync()
        selectedCharID.set(1)
        flushSync()
        log.length = 0

        selectedChar().desc = 'edited description'
        flushSync()

        expect(countKind(log, 'field')).toBe(1)
    })

    // Per-message children deep-read via `$state.snapshot`, an explicit
    // property GET, not a key-set read -- and since a chatPage switch
    // touches nothing in the 6b-char subtree (see above), they are never
    // recreated by it at all. Confirm a streamed token after such a switch
    // still narrows to exactly one message run, same as with no prior
    // chatPage switch.
    test("a streamed token after a chatPage switch: exactly one 'message' run", () => {
        const { log } = setupWithLog()

        selectedChar().chatPage = 0
        flushSync()
        log.length = 0

        const activeMessages = selectedChar().chats[2].message
        activeMessages[activeMessages.length - 1].data += '-token'
        flushSync()

        expect(countKind(log, 'message')).toBe(1)
    })

    // The key-set dependency must be kept: this is NOT about narrowing the
    // for...in walk away entirely -- the outer effect must still notice a
    // key being added or removed from the selected character (a real shape
    // change), even after a prior chatPage switch has left every field
    // source already created.
    test('the key-set dependency is kept after a chatPage switch: adding then deleting a key on the selected character reruns char', () => {
        const { tracker, log } = setupWithLog()

        selectedChar().chatPage = 0
        flushSync()
        log.length = 0

        selectedChar().customMarker = 'added-value'
        flushSync()

        expect(countKind(log, 'char')).toBeGreaterThan(0)
        expect(tracker.character[0]).toBe('char-1')

        log.length = 0
        delete selectedChar().notes
        flushSync()

        expect(countKind(log, 'char')).toBeGreaterThan(0)
    })

    test('replacing chat i (a non-active chat) with a new object: exactly one chat run, with index i, and message runs only for its new messages', () => {
        const { tracker, log } = setupWithLog()

        // chat-1 (index 1) is not the active chat (chatPage = 2).
        selectedChar().chats[1] = makeChat('chat-1-replaced', 3)
        flushSync()

        const chatRuns = log.filter((e) => e.kind === 'chat')
        expect(chatRuns).toHaveLength(1)
        expect(chatRuns[0].index).toBe(1)

        // The replaced chat's whole subtree is built once: its fields, its alternatives, its chunk spawn, the one chunk
        // that holds its messages and a leaf per message.
        expect(countKind(log, 'chatFields')).toBe(1)
        expect(countKind(log, 'alts')).toBe(1)
        expect(countKind(log, 'messageChunks')).toBe(1)
        expect(countKind(log, 'messageChunk')).toBe(1)
        const messageRuns = log.filter((e) => e.kind === 'message')
        expect(messageRuns).toHaveLength(3) // chat-1-replaced's new message count
        expect(countKind(log, 'chats')).toBe(0)
        expect(countKind(log, 'char')).toBe(0)
        expect(tracker.character[0]).toBe('char-1')
    })

    test('a streamed token (appending to the last message of the active chat in place): exactly one message run, no chat/chats/char run', () => {
        const { tracker, log } = setupWithLog()

        const activeMessages = selectedChar().chats[2].message
        activeMessages[activeMessages.length - 1].data += '-token'
        flushSync()

        expect(countKind(log, 'message')).toBe(1)
        expect(countKind(log, 'chat')).toBe(0)
        expect(countKind(log, 'chats')).toBe(0)
        expect(countKind(log, 'char')).toBe(0)
        expect(tracker.character[0]).toBe('char-1')
    })

    function altRecord(n: number): Record<string, unknown> {
        return { m: makeMessage(`alt-${n}`), p: null, a: n + 1 }
    }

    // The alternatives of a chat are partitioned like its messages: one child per record, so a write inside one record
    // re-runs that child alone and still marks the character, and the chat effect that holds the other fields is spared.
    test("a write inside one alternative record: exactly one 'alt' run with its index, no chat run, and the character is marked", () => {
        const { tracker, markChanged, log } = setupWithLog()
        selectedChar().chats[0].alt = [altRecord(0), altRecord(1)]
        flushSync()
        log.length = 0
        markChanged.mockClear()

        selectedChar().chats[0].alt[1].m.data = 'edited alternative'
        flushSync()

        expect(log.filter((e) => e.kind === 'alt')).toEqual([{ kind: 'alt', index: 1 }])
        expect(countKind(log, 'chat')).toBe(0)
        expect(countKind(log, 'chats')).toBe(0)
        expect(countKind(log, 'char')).toBe(0)
        expect(countKind(log, 'message')).toBe(0)
        expect(markChanged.mock.calls.some((call) => call[0] === true)).toBe(true)
        expect(tracker.character[0]).toBe('char-1')
    })

    // C-T14, a compatibility guard (the partition already deep-reads every non-message chat key): the chat-only
    // switches are chat keys and a parked `scopedMemory` is a key of an alternative's `mem`; each write marks the character.
    test.each([
        ['scopedJailbreak', true],
        ['scopedMemory', false],
        ['hideNames', true],
    ])('a write of the chat key %s: exactly one chatFields run with its index, no chat, chats or char run, and the character is marked', (key, value) => {
        const { markChanged, log } = setupWithLog()
        markChanged.mockClear()

        selectedChar().chats[0][key] = value
        flushSync()

        expect(log.filter((e) => e.kind === 'chatFields')).toEqual([{ kind: 'chatFields', index: 0 }])
        expect(countKind(log, 'chat')).toBe(0)
        expect(countKind(log, 'chats')).toBe(0)
        expect(countKind(log, 'char')).toBe(0)
        expect(markChanged.mock.calls.some((call) => call[0] === true)).toBe(true)
    })

    test("a write of the parked scopedMemory inside one alternative's mem: one 'alt' run, no chat run, and the character is marked", () => {
        const { markChanged, log } = setupWithLog()
        selectedChar().chats[0].alt = [altRecord(0), { ...altRecord(1), mem: { scopedMemory: true } }]
        flushSync()
        log.length = 0
        markChanged.mockClear()

        selectedChar().chats[0].alt[1].mem.scopedMemory = false
        flushSync()

        expect(log.filter((e) => e.kind === 'alt')).toEqual([{ kind: 'alt', index: 1 }])
        expect(countKind(log, 'chat')).toBe(0)
        expect(markChanged.mock.calls.some((call) => call[0] === true)).toBe(true)
    })

    test("appending a record and giving a chat its first alternatives re-run that chat's alternatives once, not the chat, and create the new 'alt' children", () => {
        const { markChanged, log } = setupWithLog()

        selectedChar().chats[0].alt = [altRecord(0)]
        flushSync()
        expect(countKind(log, 'chat')).toBe(0)
        expect(log.filter((e) => e.kind === 'alts')).toEqual([{ kind: 'alts', index: 0 }])
        expect(log.filter((e) => e.kind === 'alt')).toEqual([{ kind: 'alt', index: 0 }])
        expect(markChanged).toHaveBeenCalled()

        log.length = 0
        markChanged.mockClear()
        selectedChar().chats[0].alt.push(altRecord(1))
        flushSync()
        expect(countKind(log, 'chat')).toBe(0)
        expect(log.filter((e) => e.kind === 'alts')).toEqual([{ kind: 'alts', index: 0 }])
        expect(markChanged).toHaveBeenCalled()
        expect(log.some((e) => e.kind === 'alt' && e.index === 1)).toBe(true)
    })

    // A value that is not a list is snapshotted whole by the alternatives effect, so narrowing never drops what it holds.
    test('an alt that is not a list, mutated in place, still marks the character', () => {
        const { markChanged, log } = setupWithLog()
        selectedChar().chats[0].alt = { holder: { n: 1 } }
        flushSync()
        log.length = 0
        markChanged.mockClear()

        selectedChar().chats[0].alt.holder.n = 2
        flushSync()

        expect(countKind(log, 'alts')).toBe(1)
        expect(countKind(log, 'chat')).toBe(0)
        expect(countKind(log, 'alt')).toBe(0)
        expect(markChanged.mock.calls.some((call) => call[0] === true)).toBe(true)
    })

    test('a message edited in a non-active chat: exactly one message run', () => {
        const { tracker, log } = setupWithLog()

        selectedChar().chats[0].message[0].data = 'edited-non-active'
        flushSync()

        expect(countKind(log, 'message')).toBe(1)
        expect(countKind(log, 'chat')).toBe(0)
        expect(countKind(log, 'chats')).toBe(0)
        expect(countKind(log, 'char')).toBe(0)
        expect(tracker.character[0]).toBe('char-1')
    })

    test('a field write (desc): exactly one field run, and nothing else in 6b', () => {
        const { tracker, log } = setupWithLog()

        selectedChar().desc = 'edited description'
        flushSync()

        expect(countKind(log, 'field')).toBe(1)
        expect(countKind(log, 'front')).toBe(0)
        expect(countKind(log, 'char')).toBe(0)
        expect(countKind(log, 'chats')).toBe(0)
        expect(countKind(log, 'chat')).toBe(0)
        expect(countKind(log, 'message')).toBe(0)
        expect(tracker.character[0]).toBe('char-1')
    })

    // A PUSH onto the active chat's message array does not re-run the per-chat
    // child: the chunk that holds the new message reads its own count, so it
    // re-runs once and recreates only its own leaves. This chat is small, so
    // its one chunk (capacity 1) holds every message and all of them are
    // recreated; a long chat recreates at most MESSAGE_CHUNK_SIZE leaves (see
    // the long-chat describe below). A token append in place (the 'a streamed
    // token' test above) re-runs one leaf only.
    test('a message pushed onto the active chat re-runs one chunk and recreates only that chunk\'s leaves', () => {
        const { tracker, log } = setupWithLog()

        const activeChat = selectedChar().chats[2]
        const originalLength = activeChat.message.length // 3
        activeChat.message.push(makeMessage('active-appended'))
        flushSync()

        expect(countKind(log, 'chat')).toBe(0)
        expect(countKind(log, 'messageChunks')).toBe(0)
        expect(log.filter((e) => e.kind === 'messageChunk')).toEqual([{ kind: 'messageChunk', index: 0 }])

        const messageRuns = log.filter((e) => e.kind === 'message')
        expect(messageRuns).toHaveLength(originalLength + 1) // the one chunk holds all of them
        expect(countKind(log, 'chats')).toBe(0)
        expect(countKind(log, 'char')).toBe(0)
        expect(tracker.character[0]).toBe('char-1')
    })

    test('the selection changing: char and front run once each', () => {
        const { tracker, log } = setupWithLog()

        selectedCharID.set(2)
        flushSync()

        expect(countKind(log, 'char')).toBe(1)
        expect(countKind(log, 'front')).toBe(1)
        expect(tracker.character[0]).toBe('char-2')
    })

    // Renaming chaId IN PLACE changes
    // only a VALUE, not the selected character's key set, so 6b-char outer
    // and its chats-shape/chat/message children must NOT rebuild or re-run.
    // Only 6b-front (which reads chaId directly and tracked) and the
    // `chaId` field child (whose own `$state.snapshot(char['chaId'])` read
    // makes it depend on that value) react.
    test('renaming the selected chaId in place: exactly one front run and one field run, nothing else in 6b', () => {
        const { tracker, log } = setupWithLog()

        selectedChar().chaId = 'char-1-renamed'
        flushSync()

        expect(countKind(log, 'front')).toBe(1)
        expect(countKind(log, 'field')).toBe(1)
        expect(countKind(log, 'char')).toBe(0)
        expect(countKind(log, 'chats')).toBe(0)
        expect(countKind(log, 'chat')).toBe(0)
        expect(countKind(log, 'message')).toBe(0)
        expect(tracker.character[0]).toBe('char-1-renamed')
    })

    // Keyed chat families: a family belongs to a chat OBJECT, so a change of the chats length builds one family per
    // inserted object and none for an object that only moved or was removed.
    function chatsOf(): Record<string, any>[] {
        return selectedChar().chats
    }

    function messageEditRuns(log: PartitionRun[], markChanged: ReturnType<typeof vi.fn>, chat: Record<string, any>): { runs: number, marked: boolean } {
        log.length = 0
        markChanged.mockClear()
        const malformed = !Array.isArray(chat.message)
        if (malformed) {
            chat.message.data += '!'
        } else {
            chat.message[0].data += '!'
        }
        flushSync()
        return {
            runs: countKind(log, malformed ? 'chat' : 'message'),
            marked: markChanged.mock.calls.some((call) => call[0] === true),
        }
    }

    function expectTracked(log: PartitionRun[], markChanged: ReturnType<typeof vi.fn>, chat: Record<string, any>): void {
        const edit = messageEditRuns(log, markChanged, chat)
        expect(edit.runs).toBeGreaterThanOrEqual(1)
        expect(edit.marked).toBe(true)
    }

    function expectUntracked(log: PartitionRun[], markChanged: ReturnType<typeof vi.fn>, chat: Record<string, any>): void {
        expect(messageEditRuns(log, markChanged, chat).runs).toBe(0)
    }

    function markedTrue(markChanged: ReturnType<typeof vi.fn>): boolean {
        return markChanged.mock.calls.some((call) => call[0] === true)
    }

    // Regression reproducer: a push rebuilt every chat's family.
    test('a chat pushed builds exactly one family', () => {
        const { log, markChanged } = setupWithLog()
        chatsOf().push(makeChat('pushed', 2))
        flushSync()

        expect(countKind(log, 'chatFields')).toBe(1)
        expect(markedTrue(markChanged)).toBe(true)
        expectTracked(log, markChanged, chatsOf()[5])
    })

    // Regression reproducer.
    test('a chat spliced in builds exactly one family, and later edits run once each', () => {
        const { log, markChanged } = setupWithLog()
        chatsOf().splice(2, 0, makeChat('inserted', 2))
        flushSync()

        expect(countKind(log, 'chatFields')).toBe(1)
        expect(markedTrue(markChanged)).toBe(true)
        for (const chat of [chatsOf()[0], chatsOf()[2], chatsOf()[3]]) {
            const edit = messageEditRuns(log, markChanged, chat)
            expect(edit.runs).toBe(1)
            expect(edit.marked).toBe(true)
        }
    })

    // Regression reproducer.
    test('a chat spliced out builds no family and leaves every other chat tracked', () => {
        const { log, markChanged } = setupWithLog()
        const removed = chatsOf()[0]
        chatsOf().splice(0, 1)
        flushSync()

        expect(countKind(log, 'chatFields')).toBe(0)
        expect(markedTrue(markChanged)).toBe(true)
        expect(messageEditRuns(log, markChanged, chatsOf()[0])).toEqual({ runs: 1, marked: true })
        expect(messageEditRuns(log, markChanged, chatsOf()[chatsOf().length - 1])).toEqual({ runs: 1, marked: true })
        expect(messageEditRuns(log, markChanged, removed).runs).toBe(0)
    })

    // Regression reproducer: one family per object, however many slots hold it.
    test('a chat object pushed again is held by two slots and runs once per edit', () => {
        const { log, markChanged } = setupWithLog()
        chatsOf().push(chatsOf()[1])
        flushSync()
        expect(countKind(log, 'chatFields')).toBe(0)
        expect(messageEditRuns(log, markChanged, chatsOf()[1])).toEqual({ runs: 1, marked: true })

        chatsOf().unshift(chatsOf()[1])
        log.length = 0
        flushSync()
        expect(countKind(log, 'chatFields')).toBe(0)
    })

    // Regression reproducer: an unshift of a new object builds one family and keeps every chat.
    test('a chat unshifted builds exactly one family and keeps every chat tracked', () => {
        const { log, markChanged } = setupWithLog()
        chatsOf().unshift(makeChat('first', 2))
        flushSync()

        expect(countKind(log, 'chatFields')).toBe(1)
        expect(markedTrue(markChanged)).toBe(true)
        for (const chat of chatsOf()) {
            expectTracked(log, markChanged, chat)
        }
    })

    // Regression reproducer: a structural copy is a new object, so it builds a family.
    test('a structural duplicate of a chat builds exactly one family', () => {
        const { log, markChanged } = setupWithLog()
        chatsOf().push(JSON.parse(JSON.stringify($state.snapshot(chatsOf()[1]))))
        flushSync()

        expect(countKind(log, 'chatFields')).toBe(1)
        expectTracked(log, markChanged, chatsOf()[5])
    })

    // The slot settle child: a replaced slot marks `true` in the same drain, and the old object is no longer tracked.
    test('a slot replaced in place settles once and stops tracking the old chat', () => {
        const { log, markChanged } = setupWithLog()
        const old = chatsOf()[1]
        chatsOf()[1] = makeChat('X', 2)
        flushSync()

        expect(log.filter((e) => e.kind === 'chatSlot')).toEqual([{ kind: 'chatSlot', index: 1 }])
        expect(markedTrue(markChanged)).toBe(true)
        expectUntracked(log, markChanged, old)
        expectTracked(log, markChanged, chatsOf()[1])
    })

    test('a slot emptied settles and stops tracking the old chat', () => {
        const { log, markChanged } = setupWithLog()
        const old = chatsOf()[1]
        const slots = chatsOf() as unknown[]
        slots[1] = undefined
        flushSync()

        expect(markedTrue(markChanged)).toBe(true)
        expectUntracked(log, markChanged, old)
    })

    // Regression reproducer: a wholesale replacement with the same chat objects keeps every family.
    test('the chats array replaced by the same chat objects builds no family and marks true', () => {
        const { log, markChanged } = setupWithLog()
        selectedChar().chats = [...chatsOf()]
        flushSync()

        expect(countKind(log, 'chatFields')).toBe(0)
        expect(markedTrue(markChanged)).toBe(true)
        for (const chat of chatsOf()) {
            expectTracked(log, markChanged, chat)
        }
    })

    test('the chats array replaced by structural copies tracks every new chat and no old one; a swap keeps every chat tracked', () => {
        const { log, markChanged } = setupWithLog()
        const old = chatsOf()[0]
        selectedChar().chats = chatsOf().map((chat) => JSON.parse(JSON.stringify($state.snapshot(chat))))
        flushSync()

        expect(markedTrue(markChanged)).toBe(true)
        expectUntracked(log, markChanged, old)
        for (const chat of chatsOf()) {
            expectTracked(log, markChanged, chat)
        }

        markChanged.mockClear()
        const first = chatsOf()[0]
        chatsOf()[0] = chatsOf()[1]
        chatsOf()[1] = first
        flushSync()
        expect(markedTrue(markChanged)).toBe(true)
        for (const chat of chatsOf()) {
            expectTracked(log, markChanged, chat)
        }
    })

    // Compatibility guard: a selection switch away leaves nothing running, and switching back tracks every chat.
    test('a selection switch away and back tracks every chat again and runs nothing while away', () => {
        const { log, markChanged } = setupWithLog()
        const former = [...chatsOf()]
        selectedCharID.set(0)
        flushSync()
        for (const chat of former) {
            expectUntracked(log, markChanged, chat)
        }
        selectedCharID.set(1)
        flushSync()
        for (const chat of chatsOf()) {
            expectTracked(log, markChanged, chat)
        }
    })

    // Compatibility guard: a 6b-char re-run destroys the families of its run.
    test('a key added re-runs the character and a later chats replacement leaves no old chat tracked', () => {
        const { log, markChanged } = setupWithLog()
        const old = chatsOf()[0]
        selectedChar().customKey = 1
        flushSync()
        selectedChar().chats = chatsOf().map((chat) => JSON.parse(JSON.stringify($state.snapshot(chat))))
        flushSync()

        expectUntracked(log, markChanged, old)
        expectTracked(log, markChanged, chatsOf()[0])
    })

    // Compatibility guard: teardown destroys every family and throws nothing.
    test('cleanup destroys every family: later edits and a push run and mark nothing', () => {
        const { log, markChanged } = setupWithLog()
        expect(() => cleanup?.()).not.toThrow()
        cleanup = undefined
        log.length = 0
        markChanged.mockClear()
        for (const chat of chatsOf()) {
            if (Array.isArray(chat.message)) {
                chat.message[0].data += '!'
            } else {
                chat.message.data += '!'
            }
        }
        chatsOf().push(makeChat('late', 1))
        flushSync()
        expect(log).toEqual([])
        expect(markChanged).not.toHaveBeenCalled()
    })

    // The slot's mark follows the active-chat effect in a flush that runs both, and only a re-run of a slot marks.
    test('a push marks once between the shape tag and the next tag; an in-place write settles before anything else', () => {
        installFixture()
        const events: string[] = []
        const tracker = makeTracker()
        cleanup = $effect.root(() => {
            registerDbChangeEffects({
                tracker,
                markChanged: (markDirty) => { events.push(markDirty ? 'M:t' : 'M:f') },
                onPartitionRun: (kind, index) => { events.push(index === undefined ? `P:${kind}` : `P:${kind}:${index}`) },
            })
        })
        flushSync()

        events.length = 0
        chatsOf().push(makeChat('pushed', 2))
        flushSync()
        const shape = events.indexOf('P:chats')
        expect(shape).toBeGreaterThanOrEqual(0)
        const next = events.findIndex((event, i) => i > shape && event.startsWith('P:'))
        expect(events.slice(shape + 1, next).filter((event) => event.startsWith('M:'))).toEqual(['M:t'])

        events.length = 0
        chatsOf()[1] = makeChat('X', 2)
        flushSync()
        expect(events[0]).toBe('P:chatSlot:1')
        expect(events.indexOf('M:t')).toBeGreaterThan(0)
        expect(events.slice(0, events.indexOf('M:t')).some((event) => event.startsWith('P:chat:'))).toBe(false)
    })
})

// A long selected chat. The per-chat child is split by read class: `chatFields` owns the chat's key set and every
// non-message, non-alt value; `alts` owns `alt` (identity, length, records, a non-array value); the per-chat child owns
// `chats[i]` and `message` identity; `messageChunks` owns the chunk capacity; a chunk owns its message count; a leaf owns
// `message[j]`. Splitting never drops a dependency: every write below must still front the character and mark it dirty,
// while the work it re-runs stays bounded by what changed.
describe('registerDbChangeEffects — long selected chat: per-chat read-class split and chunked messages', () => {
    const K = MESSAGE_CHUNK_SIZE
    const SENTINEL = '__sentinel__'

    type RunKind = Parameters<NonNullable<DbChangeEffectOptions['onPartitionRun']>>[0]
    type Run = { kind: RunKind; index?: number }

    // Built like the real producers: a message carries its chatId and generation info, and an alternative record is
    // `{ m, p, a }` (the message, its parent's chatId, its ordinal).
    function longMessage(n: number): Record<string, unknown> {
        return { role: n % 2 === 0 ? 'char' : 'user', data: `m${n}`, chatId: `c${n}`, time: n, generationInfo: { model: 'x' } }
    }

    function altRecord(n: number): Record<string, unknown> {
        return { m: longMessage(9000 + n), p: 'c0', a: 1 }
    }

    function setupLong(messageCount: number, withAlt = true) {
        installDb()
        const chat: Record<string, unknown> = {
            id: 'chat-0',
            message: Array.from({ length: messageCount }, (_, i) => longMessage(i)),
            scriptstate: { $a: '0' },
            isStreaming: false,
        }
        if (withAlt) {
            chat.alt = [altRecord(0)]
        }
        DBState.db.characters = [{ chaId: 'char-1', chatPage: 0, chats: [chat] }] as unknown as Database['characters']
        selectedCharID.set(0)
        const tracker = makeTracker()
        const markChanged = vi.fn()
        const log: Run[] = []
        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged, onPartitionRun: (kind, index) => log.push({ kind, index }) })
        })
        flushSync()
        log.length = 0
        tracker.character = [SENTINEL]
        markChanged.mockClear()
        return { tracker, markChanged, log }
    }

    function liveChat(): Record<string, any> {
        return (DBState.db.characters[0] as unknown as { chats: Record<string, any>[] }).chats[0]
    }

    function countsOf(log: Run[]): Record<string, number> {
        const counts: Record<string, number> = {}
        for (const entry of log) {
            counts[entry.kind] = (counts[entry.kind] ?? 0) + 1
        }
        return counts
    }

    // The detachTail-shaped reroll: cut the last message in place, give the chat its alternatives list if it has none,
    // append the cut record, then write the branch fields.
    function rerollShape(): void {
        const chat = liveChat()
        const cut = chat.message[chat.message.length - 1]
        chat.message.splice(chat.message.length - 1)
        chat.alt ??= []
        chat.alt.push({ m: cut, p: chat.message[chat.message.length - 1]?.chatId ?? null, a: 2 })
        chat.lastMemory = 'branch'
        chat.scriptstate = { $a: 'b' }
    }

    // The switchTo-shaped write: each container assigned once.
    function switchShape(): void {
        const chat = liveChat()
        const messages = chat.message
        const alt = chat.alt
        const arriving = alt[alt.length - 1]
        const nextAlt = alt.slice(0, alt.length - 1)
        nextAlt.push({ m: messages[messages.length - 1], p: messages[messages.length - 2]?.chatId ?? null, a: 3 })
        chat.message = messages.slice(0, messages.length - 1).concat([arriving.m])
        chat.alt = nextAlt
    }

    // Regression reproducer: a chat-level write re-ran the chat child, which rebuilt the whole message family.
    test('each chat-level write on a 1,000-message chat re-runs one chatFields and nothing else', () => {
        const { log } = setupLong(1000)
        const writes: Array<[string, () => void]> = [
            ['isStreaming and display mode', () => { liveChat().isStreaming = true; liveChat().activeStreamingDisplayOptimizationMode = 'off' }],
            ['isStreaming false', () => { liveChat().isStreaming = false; delete liveChat().activeStreamingDisplayOptimizationMode }],
            ['lastMemory', () => { liveChat().lastMemory = 'c950' }],
            ['scriptstate variable', () => { liveChat().scriptstate.$a = '2' }],
            ['hypaV3Data', () => { liveChat().hypaV3Data = { summaries: [] } }],
        ]

        for (const [name, write] of writes) {
            log.length = 0
            write()
            flushSync()
            expect(countsOf(log), name).toEqual({ chatFields: 1 })
        }
    })

    // Guard (passes before and after): deleting a variable is a key-set change of the chat's own fields, so one chatFields
    // run sees it and nothing rebuilds the messages.
    test('deleting a scriptstate variable on a 1,000-message chat re-runs one chatFields and nothing else', () => {
        const { log } = setupLong(1000)

        delete liveChat().scriptstate.$a
        flushSync()

        expect(countsOf(log)).toEqual({ chatFields: 1 })
    })

    test('an alternative pushed onto a 1,000-message chat re-runs the alternatives and their records, not the chat or its messages', () => {
        const { log } = setupLong(1000)

        liveChat().alt.push(altRecord(1))
        flushSync()

        expect(countsOf(log)).toEqual({ alts: 1, alt: 2 })
    })

    test('a reroll-shaped write on a 1,000-message chat re-runs no chat and no chunk spawn, and at most one chunk of leaves', () => {
        const { log } = setupLong(1000)

        rerollShape()
        flushSync()

        const counts = countsOf(log)
        expect(counts.chat ?? 0).toBe(0)
        expect(counts.messageChunks ?? 0).toBe(0)
        expect((counts.messageChunk ?? 0) + (counts.message ?? 0)).toBeLessThanOrEqual(K + 1)
    })

    test('a message pushed onto a 1,000-message chat re-runs no chat and no spawn, and one chunk with its leaves', () => {
        const { log } = setupLong(1000)

        liveChat().message.push(longMessage(5000))
        flushSync()

        const counts = countsOf(log)
        expect(counts.chat ?? 0).toBe(0)
        expect(counts.messageChunks ?? 0).toBe(0)
        expect(counts.messageChunk).toBe(1)
        expect((counts.messageChunk ?? 0) + (counts.message ?? 0)).toBeLessThanOrEqual(K + 1)
    })

    test('a push does not re-snapshot a message outside the chunk that holds the new one', () => {
        const { log } = setupLong(100)

        liveChat().message.push(longMessage(5000))
        flushSync()

        expect(log.some((entry) => entry.kind === 'message' && entry.index === 0)).toBe(false)
    })

    test('a push across a non-doubling chunk boundary re-runs one chunk and one leaf, with no spawn and no chat', () => {
        const { log } = setupLong(33 * K)

        liveChat().message.push(longMessage(5000))
        flushSync()

        expect(countsOf(log)).toEqual({ messageChunk: 1, message: 1 })
    })

    test('64 pushes from 1,000 messages rebuild the chunk spawn at most once and never the chat', () => {
        const { log } = setupLong(1000)

        for (let i = 0; i < 64; i++) {
            liveChat().message.push(longMessage(5000 + i))
            flushSync()
        }

        const counts = countsOf(log)
        expect(counts.chat ?? 0).toBe(0)
        expect(counts.messageChunks ?? 0).toBeLessThanOrEqual(1)
        expect(counts.message ?? 0).toBeLessThanOrEqual(3176)
    })

    // Delete-then-send at a capacity doubling point must not thrash: capacity only grows while the chat child lives.
    test('pop then push at a capacity doubling point rebuilds neither the chunk spawn nor the chat', () => {
        const { log } = setupLong(32 * K + 1)

        for (let i = 0; i < 10; i++) {
            liveChat().message.pop()
            flushSync()
            liveChat().message.push(longMessage(6000 + i))
            flushSync()
        }

        const counts = countsOf(log)
        expect(counts.messageChunks ?? 0).toBe(0)
        expect(counts.chat ?? 0).toBe(0)
        expect(counts.message ?? 0).toBeLessThanOrEqual(10)
    })

    // Compatibility guard: every mutation family fronts the character and marks it dirty.
    describe('every mutation fronts the character and marks it dirty', () => {
        const rows: Array<[string, () => void]> = [
            ['push', () => { liveChat().message.push(longMessage(500)) }],
            ['write first.data', () => { liveChat().message[0].data = 'e1' }],
            ['write mid.generationInfo.model', () => { liveChat().message[50].generationInfo.model = 'zz' }],
            ['write last.data', () => { const m = liveChat().message; m[m.length - 1].data = 'e3' }],
            ['replace element 7', () => { liveChat().message[7] = longMessage(700) }],
            ['replace element 40', () => { liveChat().message[40] = longMessage(740) }],
            ['add property', () => { liveChat().message[45].newProp = 1 }],
            ['delete property', () => { delete liveChat().message[45].newProp }],
            ['splice front', () => { liveChat().message.splice(0, 1) }],
            ['pop', () => { liveChat().message.pop() }],
            ['truncate to K+1', () => { liveChat().message.length = K + 1 }],
            ['pop across boundary', () => { liveChat().message.pop(); liveChat().message.pop() }],
            ['push across boundary', () => { liveChat().message.push(longMessage(1)); liveChat().message.push(longMessage(2)) }],
            ['write into new chunk', () => { liveChat().message[K].data = 'nc' }],
            ['undefined element', () => { liveChat().message[3] = undefined }],
            ['fill element', () => { liveChat().message[3] = longMessage(3) }],
            ['chat field isStreaming true', () => { liveChat().isStreaming = true }],
            ['chat field add key lastMemory', () => { liveChat().lastMemory = 'x1' }],
            ['chat field change lastMemory', () => { liveChat().lastMemory = 'x2' }],
            ['chat field deep scriptstate', () => { liveChat().scriptstate.$a = '1' }],
            ['chat field delete key', () => { delete liveChat().lastMemory }],
            ['alt push', () => { liveChat().alt.push(altRecord(1)) }],
            ['alt deep write', () => { liveChat().alt[0].m.data = 'alt' }],
            ['alt record mem write', () => { liveChat().alt[0].mem = { lastMemory: 'p' } }],
            ['alt pop', () => { liveChat().alt.pop() }],
            ['reroll shape', rerollShape],
            ['switch shape', switchShape],
            ['alt replace', () => { liveChat().alt = [] }],
            ['alt delete key', () => { delete liveChat().alt }],
            ['alt re-add via ??= and push', () => { liveChat().alt ??= []; liveChat().alt.push(altRecord(2)) }],
            ['alt non-array value', () => { liveChat().alt = { bogus: 1 } }],
            ['alt non-array deep', () => { liveChat().alt.bogus = 2 }],
            ['alt back to array', () => { liveChat().alt = [altRecord(3)] }],
            ['replace whole array', () => { liveChat().message = [longMessage(1), longMessage(2)] }],
            ['push x70 after replace', () => { for (let i = 0; i < 70; i++) liveChat().message.push(longMessage(i)) }],
            ['write index 40 after growth', () => { liveChat().message[40].generationInfo.model = 'g' }],
            ['write index 70 after growth', () => { liveChat().message[70].data = 'g70' }],
            ['push across capacity doubling to 4K+1', () => { while (liveChat().message.length < 4 * K + 1) liveChat().message.push(longMessage(9)) }],
            ['write index 4K after doubling', () => { liveChat().message[4 * K].data = 'd' }],
            ['truncate to 3', () => { liveChat().message.length = 3 }],
            ['write index 2 after truncate', () => { liveChat().message[2].data = 't2' }],
            ['regrow x40 inside capacity', () => { for (let i = 0; i < 40; i++) liveChat().message.push(longMessage(i)) }],
            ['write index 42 after regrow', () => { liveChat().message[42].data = 'r42' }],
            ['delete message key', () => { delete liveChat().message }],
            ['re-add message key', () => { liveChat().message = [longMessage(1)] }],
            ['write after re-add', () => { liveChat().message[0].data = 'ra' }],
        ]

        function failedRows(list: Array<[string, () => void]>, setup: ReturnType<typeof setupLong>): string[] {
            const failed: string[] = []
            for (const [name, write] of list) {
                setup.tracker.character = [SENTINEL]
                setup.markChanged.mockClear()
                write()
                flushSync()
                if (setup.tracker.character[0] !== 'char-1' || !setup.markChanged.mock.calls.some((call) => call[0] === true)) {
                    failed.push(name)
                }
            }
            return failed
        }

        // The matrix's indices are chosen for 32-message chunks.
        test('the chunk size the matrix indices assume', () => {
            expect(K).toBe(32)
        })

        test('a chat with alternatives', () => {
            expect(failedRows(rows, setupLong(2 * K + 5))).toEqual([])
        })

        // A shrink that leaves a chunk empty re-runs only that chunk's effect (no leaf is recreated), so the chunk's
        // own front is the only thing that makes the save encoder re-encode the character.
        test('pop the sole message of the last chunk', () => {
            const setup = setupLong(K + 1)
            expect(failedRows([['pop sole', () => { liveChat().message.pop() }]], setup)).toEqual([])
            expect(setup.log.map((entry) => `${entry.kind}:${entry.index}`)).toEqual(['messageChunk:1'])
        })

        test('truncate to an exact chunk boundary', () => {
            const setup = setupLong(2 * K + 5)
            expect(failedRows([['truncate to 2K', () => { liveChat().message.length = 2 * K }]], setup)).toEqual([])
        })

        test('replace an alternative record in place', () => {
            const setup = setupLong(10)
            expect(failedRows([['alt record replace', () => { liveChat().alt[0] = altRecord(3) }]], setup)).toEqual([])
        })

        // Before its first reroll a chat has no `alt` key at all.
        test('a chat that has no alternatives yet', () => {
            const adds: Array<[string, () => void]> = [
                ['reroll shape (adds alt)', rerollShape],
                ['alt push after add', () => { liveChat().alt.push(altRecord(4)) }],
            ]
            expect(failedRows(adds, setupLong(2 * K + 5, false))).toEqual([])
        })
    })

    test('a streamed token on a long chat re-runs one leaf and nothing else', () => {
        const { log } = setupLong(1000)

        const messages = liveChat().message
        messages[messages.length - 1].data += '-token'
        flushSync()

        expect(countsOf(log)).toEqual({ message: 1 })
    })
})

//#region net-signal counters (CHORE-205 counter experiment)

// With the `risu-measure-savepass` switch on, registerDbChangeEffects wraps `markChanged` and `onPartitionRun` and
// feeds the net-signal meter. The wrappers must change nothing the effects, the tracker or the caller's callbacks see,
// and must add no effect dependency; the counts they book are what the experiment reads.

function netSignalHandle(): NetSignalHandle | undefined {
    return (globalThis as { __risuNetSignals?: NetSignalHandle }).__risuNetSignals
}

interface CounterSnapshot {
    partGlobal: number
    partFirst: number
    tagOverwritten: number
    part: Record<string, number>
    identity: Record<string, number>
    api: Record<string, number>
    threw: boolean
}

interface CounterRun {
    marks: boolean[]
    runs: Record<string, number>
    tracker: string
    steps: CounterSnapshot[]
}

type CounterStep = () => void

function counterChar(chaId: string): Record<string, unknown> {
    return {
        chaId, name: chaId, desc: 'd', type: 'character', chatPage: 0,
        chats: [{ id: `${chaId}-c0`, name: 'c0', message: [{ role: 'user', data: 'hi' }, { role: 'char', data: 'yo' }] }],
    }
}

function installCounterDb(): void {
    DBState.db = {
        botPresetsId: 0, botPresets: [], modules: [{ id: 'm1', name: 'M', lorebook: [] }], loadouts: [], plugins: [], pluginCustomStorage: {},
        characters: [counterChar('A'), counterChar('B'), counterChar('C')],
    } as unknown as Database
}

function counterSnapshot(threw: boolean): CounterSnapshot {
    const dump = netSignalHandle()?.dump()
    const snapshot: CounterSnapshot = {
        partGlobal: dump?.globals.partGlobal ?? 0, partFirst: dump?.globals.partFirst ?? 0, tagOverwritten: dump?.globals.tagOverwritten ?? 0,
        part: {}, identity: {}, api: {}, threw,
    }
    for (const [chaId, entry] of dump?.perChar ?? []) {
        for (const kind of ['part', 'identity', 'api'] as const) {
            if (entry[kind].n > 0) {
                snapshot[kind][chaId] = entry[kind].n
            }
        }
    }
    return snapshot
}

function runCounterScenario(steps: CounterStep[], options: { on?: boolean } = {}): CounterRun {
    localStorage.setItem('risu-measure-savepass', options.on === false ? 'off' : 'on')
    resetNetSignalsForTest()
    installCounterDb()
    selectedCharID.set(0)
    const tracker = makeTracker()
    const runs: Record<string, number> = {}
    const marks: boolean[] = []
    const stop = $effect.root(() => {
        registerDbChangeEffects({
            tracker,
            markChanged: (markDirty) => { marks.push(markDirty) },
            onPartitionRun: (kind) => { runs[kind] = (runs[kind] ?? 0) + 1 },
        })
    })
    flushSync()
    for (const kind of Object.keys(runs)) {
        runs[kind] = 0
    }
    marks.length = 0
    netSignalHandle()?.reset()
    const snapshots: CounterSnapshot[] = []
    for (const step of steps) {
        let threw = false
        try {
            step()
            flushSync()
        } catch {
            threw = true
        }
        snapshots.push(counterSnapshot(threw))
    }
    stop()
    // The runs the tree records hold the live character objects, which the scenarios edit with random values.
    return { marks, runs, tracker: JSON.stringify(tracker, (key, value: unknown) => key === 'covers' ? undefined : value), steps: snapshots }
}

function counterChars(): Array<Record<string, unknown>> {
    return DBState.db.characters as unknown as Array<Record<string, unknown>>
}

const fieldEditStep: CounterStep = () => { counterChars()[0].desc = 'changed' + Math.random() }
const renameSelectedStep: CounterStep = () => { counterChars()[0].chaId = 'A-renamed' }
const moduleEditStep: CounterStep = () => { (DBState.db.modules[0] as unknown as { name: string }).name = 'M' + Math.random() }
const customStorageEditStep: CounterStep = () => { (DBState.db.pluginCustomStorage as Record<string, unknown>).k = 'v' + Math.random() }
const messageAppendStep: CounterStep = () => {
    ((counterChars()[0].chats as Array<{ message: unknown[] }>)[0].message).push({ role: 'user', data: 'more' })
}
const chatLevelWriteStep: CounterStep = () => {
    ((counterChars()[0].chats as Array<Record<string, unknown>>)[0]).lastMemory = 'memory'
}
const selectOtherStep: CounterStep = () => { selectedCharID.set(1) }
const replaceOtherStep: CounterStep = () => { DBState.db.characters[2] = counterChar('C') as unknown as Database['characters'][number] }
const replaceSelectedStep: CounterStep = () => { DBState.db.characters[0] = counterChar('A') as unknown as Database['characters'][number] }
// Out-of-range chatPage: 6b-front fronts and marks but records no tracker.chat pair.
const outOfRangePageStep: CounterStep = () => { counterChars()[0].chatPage = 5 }

describe('registerDbChangeEffects — net-signal counters', () => {
    afterEach(() => {
        localStorage.clear()
        resetNetSignalsForTest()
    })

    const scenarios: Array<[string, CounterStep[]]> = [
        ['select', [selectOtherStep]],
        ['field edit', [fieldEditStep]],
        ['message append', [messageAppendStep]],
        ['module edit', [moduleEditStep]],
        ['pluginCustomStorage edit', [customStorageEditStep]],
        ['identity replacement of a non-selected character', [replaceOtherStep]],
        ['identity replacement of the selected character', [replaceSelectedStep]],
        ['edit then in-place rename', [fieldEditStep, renameSelectedStep]],
        ['out-of-range chatPage then module edit', [outOfRangePageStep, moduleEditStep]],
    ]

    // Compatibility guard: the wrappers are transparent. It passes with the switch off too; it fails if a wrapper
    // drops a call, reorders the arguments, or the untracked read changes how often an effect runs.
    test.each(scenarios)('switch on and off agree on runs, marks and tracker: %s', (_name, steps) => {
        const on = runCounterScenario(steps, { on: true })
        const off = runCounterScenario(steps, { on: false })
        expect(on.runs).toEqual(off.runs)
        expect(on.marks).toEqual(off.marks)
        expect(on.tracker).toEqual(off.tracker)
        expect(Object.keys(off.steps[0].part)).toEqual([])
        expect(netSignalHandle()).toBeUndefined()
    })

    test('with the switch on a field edit books one part event for the selected character', () => {
        const on = runCounterScenario([fieldEditStep])
        expect(on.steps[0].part).toEqual({ A: 1 })
        expect(on.steps[0].partGlobal).toBe(0)
    })

    // T2a: reading the selected id tracked would re-run the field effect on a rename.
    test('an edit then an in-place rename re-runs the field effect twice, not three times (the selected-id read is untracked)', () => {
        const on = runCounterScenario([fieldEditStep, renameSelectedStep])
        expect(on.runs.field).toBe(2)
        expect(on.marks).toEqual([true, true, true])
        expect(on.steps[1].part).toEqual({ A: 1, 'A-renamed': 2 })
    })

    // T2b
    test('a module edit books partGlobal, not part', () => {
        const on = runCounterScenario([moduleEditStep])
        expect(on.steps[0].partGlobal).toBe(1)
        expect(on.steps[0].part).toEqual({})
    })

    test('a pluginCustomStorage edit books partGlobal, not part', () => {
        const on = runCounterScenario([customStorageEditStep])
        expect(on.steps[0].partGlobal).toBe(1)
        expect(on.steps[0].part).toEqual({})
    })

    // T2c: the identity effect books `identity` once and its own markChanged(true) is not booked again.
    test('replacing a non-selected character books identity once and no part; a following global edit books partGlobal', () => {
        const on = runCounterScenario([replaceOtherStep, moduleEditStep])
        expect(on.steps[0].identity).toEqual({ C: 1 })
        expect(on.steps[0].part).toEqual({})
        expect(on.steps[0].partGlobal).toBe(0)
        expect(on.steps[1].partGlobal).toBe(1)
        expect(on.steps[1].part).toEqual({})
    })

    test('replacing the selected character books identity once and exactly the front and char partition runs as part', () => {
        const on = runCounterScenario([replaceSelectedStep, moduleEditStep])
        expect(on.steps[0].identity).toEqual({ A: 1 })
        expect(on.steps[0].part).toEqual({ A: 2 })
        expect(on.steps[0].partGlobal).toBe(0)
        expect(on.steps[1].partGlobal).toBe(1)
        expect(on.steps[1].part).toEqual({ A: 2 })
    })

    // T2d
    test('changing the selection moves the attribution to the new character', () => {
        const on = runCounterScenario([selectOtherStep, fieldEditStep])
        expect(on.steps[0].part).toEqual({ B: 2 })
        expect(on.steps[1].part).toEqual({ B: 2 })
        const afterEditOfOther = runCounterScenario([selectOtherStep, () => { counterChars()[1].desc = 'changed' + Math.random() }])
        expect(afterEditOfOther.steps[1].part).toEqual({ B: 3 })
    })

    // T2e
    test('a caller-supplied onPartitionRun still sees every call', () => {
        const on = runCounterScenario([fieldEditStep])
        expect(on.runs.field).toBe(1)
        expect(on.runs.front).toBe(0)
        const off = runCounterScenario([fieldEditStep], { on: false })
        expect(on.runs).toEqual(off.runs)
    })

    // The split chat pieces tag themselves before they mark, like every other partition piece: a message push and a
    // chat-level write book part events for the selected character only, and no tag is left unconsumed.
    test('a message push and a chat-level write book part events for the selected character only, with no stale tag', () => {
        const on = runCounterScenario([messageAppendStep, chatLevelWriteStep])
        expect(on.steps.map(step => step.threw)).toEqual([false, false])
        for (const step of on.steps) {
            expect(Object.keys(step.part)).toEqual(['A'])
            expect(step.partGlobal).toBe(0)
            expect(step.tagOverwritten).toBe(0)
        }
        expect(on.steps[1].part.A).toBeGreaterThan(on.steps[0].part.A)
    })

    // T2f: an out-of-range chatPage still reaches the front run's markChanged, so its tag never goes stale.
    describe('a front run on an out-of-range chatPage', () => {
        test('does not throw, books one part for A, and a following module edit books partGlobal with no stale tag', () => {
            const on = runCounterScenario([outOfRangePageStep, moduleEditStep])
            expect(on.steps.map(step => step.threw)).toEqual([false, false])
            expect(on.steps[0].part).toEqual({ A: 1 })
            expect(on.steps[1].part).toEqual({ A: 1 })
            expect(on.steps[1].partGlobal).toBe(1)
            expect(on.steps[1].tagOverwritten).toBe(0)
        })
    })
})

//#endregion

// Which callback reports a dirty change: the module effects use `markContentChanged` when the page supplies it (a module
// edit is not visible to the prompt's value verdicts), and every other effect keeps `markChanged`.
describe('registerDbChangeEffects — the module effects report through markContentChanged', () => {
    function registerBoth() {
        const tracker = makeTracker()
        const markChanged = vi.fn()
        const markContentChanged = vi.fn()
        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged, markContentChanged })
        })
        flushSync()
        markChanged.mockClear()
        markContentChanged.mockClear()
        return { markChanged, markContentChanged }
    }

    test('EF4 guard: a bot preset edit reports through markChanged and never through markContentChanged', () => {
        installDb()
        const { markChanged, markContentChanged } = registerBoth()

        DBState.db.botPresets[1].name = 'renamed'
        flushSync()

        expect(markChanged).toHaveBeenCalledWith(true)
        expect(markContentChanged).not.toHaveBeenCalled()
    })

    test('EF6a guard: a characterOrder change reports through markChanged and never through markContentChanged', () => {
        installDb()
        ;(DBState.db as unknown as Record<string, unknown>).characterOrder = ['a', 'b']
        const { markChanged, markContentChanged } = registerBoth()

        ;(DBState.db as unknown as Record<string, unknown>).characterOrder = ['b', 'a']
        flushSync()

        expect(markChanged).toHaveBeenCalledWith(true)
        expect(markContentChanged).not.toHaveBeenCalled()
    })

    test('EFm1 a module element edit reports through markContentChanged and never through markChanged(true)', () => {
        installDbWithModules([makeModule('a'), makeModule('b')])
        const { markChanged, markContentChanged } = registerBoth()

        DBState.db.modules[1].name = 'renamed'
        flushSync()

        expect(markContentChanged).toHaveBeenCalledWith(true)
        expect(markChanged).not.toHaveBeenCalledWith(true)
    })

    test('EFm2 a module push reports through markContentChanged and never through markChanged(true)', () => {
        installDbWithModules([makeModule('a')])
        const { markChanged, markContentChanged } = registerBoth()

        DBState.db.modules.push(makeModule('b'))
        flushSync()

        expect(markContentChanged).toHaveBeenCalledWith(true)
        expect(markChanged).not.toHaveBeenCalledWith(true)
    })

    test('EF6 guard: without markContentChanged the module effects report through markChanged, as every other effect does', () => {
        installDbWithModules([makeModule('a'), makeModule('b')])
        const markChanged = vi.fn()
        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker: makeTracker(), markChanged })
        })
        flushSync()
        markChanged.mockClear()

        DBState.db.modules[1].name = 'renamed'
        flushSync()

        expect(markChanged).toHaveBeenCalledWith(true)
    })
})

// A slot write deep-reads only the written slot; a leaf edit deep-reads only its own module. The slot effect reads the
// container, its length and every index, and a holder per index creates the deep reader of a truthy slot's body, so
// together they read what a single whole-array snapshot read. Reproducers (R) fail on the whole-array re-read; guards (G)
// pin what must hold before and after.
describe('registerDbChangeEffects — modules slot writes and leaf edits', () => {
    type Slot = RisuModule | undefined
    type Loadout = { name: string }
    let content: ReturnType<typeof vi.fn<(markDirty: boolean) => void>>
    let judged: ReturnType<typeof vi.fn<(markDirty: boolean) => void>>
    let tracker: toSaveType
    let reads: string[] = []
    let extraCleanup: Array<() => void> = []
    // Failure reports: what a flush throws and what a queued job throws, in one list. No test asserts which path.
    let reported: string[] = []
    let realQueueMicrotask: typeof queueMicrotask | undefined
    afterEach(() => {
        for (const stop of extraCleanup) stop()
        extraCleanup = []
        if (realQueueMicrotask) globalThis.queueMicrotask = realQueueMicrotask
        realQueueMicrotask = undefined
    })
    const note = (error: unknown) => { reported.push((error instanceof Error ? error.message : String(error)).split('\n')[0]) }
    function captureReports() {
        reported = []
        const real = realQueueMicrotask ?? globalThis.queueMicrotask
        realQueueMicrotask = real
        globalThis.queueMicrotask = (job) => real(() => { try { job() } catch (error) { note(error) } })
    }
    const flushNoting = () => { try { flushSync() } catch (error) { note(error) } }
    const reportsSettled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
    /** Flushes, lets queued jobs run, and returns what was reported since the call. */
    async function flushReports(): Promise<string[]> {
        const from = reported.length
        flushNoting()
        await reportsSettled()
        return reported.slice(from)
    }
    // An enumerable getter records its id on every deep read of the module (accessors fire on each snapshot).
    const probe = <T extends object>(o: T, id: string): T => Object.defineProperty(o, 'probe', { get() { reads.push(id); return id }, enumerable: true, configurable: true })
    // An enumerable getter that throws while `armed` says so.
    const bomb = <T extends object>(o: T, armed: () => boolean): T => Object.defineProperty(o, 'bomb', { get() { if (armed()) throw new Error('deep read'); return 1 }, enumerable: true, configurable: true })
    const hole = undefined as unknown as RisuModule
    const stub = (id: string) => moduleStubOf({
        id, unit: ['mod/h-' + id, 100, 7, 1], al: ['al/a-' + id, 20, 9, 1], il: null, name: id, description: '', hasToggle: false, dsp: false,
    } satisfies ModuleEntry) as unknown as RisuModule
    const abc = () => ['a', 'b', 'c'].map(makeModule)
    const probed = (ids: string[]) => ids.map(id => probe(makeModule(id), id))
    const mods = () => DBState.db.modules
    const setModules = (value: RisuModule[] | undefined) => { (DBState.db as unknown as { modules: RisuModule[] | undefined }).modules = value }
    const loadouts = () => DBState.db.loadouts as unknown as Loadout[]
    const trues = () => content.mock.calls.filter(call => call[0]).length
    const readSet = () => [...new Set(reads)].sort()
    const marked = () => { expect(tracker.modules).toBe(true); expect(trues()).toBeGreaterThanOrEqual(1) }
    const markedOnce = () => { expect(tracker.modules).toBe(true); expect(trues()).toBe(1) }
    const loadoutsRecorded = () => { expect(tracker.loadouts).toBe(true); expect(judged).toHaveBeenCalledWith(true) }

    function settle() { tracker.modules = false; tracker.loadouts = false; content.mockClear(); judged.mockClear() }
    function register(modules: RisuModule[] | undefined, after?: () => void) {
        installDb(); setModules(modules)
        tracker = makeTracker(); content = vi.fn(); judged = vi.fn()
        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged: judged, markContentChanged: content })
            after?.()
        })
    }
    function boot(modules: RisuModule[] | undefined) { register(modules); flushSync(); settle() }
    function armed(modules: RisuModule[]) {
        reads = []; boot(modules)
        expect(reads.length).toBeGreaterThan(0)
        reads = []
    }

    // Regression reproducer: fails while a slot write re-reads every resident module.
    test('R1 a slot replace deep-reads only the new body and gives one true mark', () => {
        armed(probed(['a', 'b', 'c', 'd']))
        const before = topLevelChangeCount()
        mods()[1] = probe(makeModule('B'), 'B'); flushSync()
        expect(readSet()).toEqual(['B'])
        expect(trues()).toBe(1)
        expect(tracker.modules).toBe(true)
        expect(topLevelChangeCount() - before).toBe(1)
    })
    // Regression reproducer.
    test('R2 a slot replace at either end deep-reads no other module', () => {
        armed(probed(['a', 'b', 'c', 'd']))
        mods()[3] = probe(makeModule('D'), 'D'); flushSync()
        expect(readSet()).toEqual(['D'])
        reads = []
        mods()[0] = probe(makeModule('A'), 'A'); flushSync()
        expect(readSet()).toEqual(['A'])
    })
    // Regression reproducer: the load path installs a body over a stub one module at a time.
    test('R3 installing stub by stub deep-reads only the installed body', () => {
        const ids = ['a', 'b', 'c', 'd']
        armed(ids.map(id => probe(stub(id), 'stub-' + id)))
        for (const [i, id] of ids.entries()) {
            reads = []; content.mockClear()
            mods()[i] = probe(moduleWithAssetList(id), 'body-' + id); flushSync()
            expect(readSet()).toEqual(['body-' + id])
            expect(trues()).toBe(1)
        }
    })
    // Regression reproducer.
    test.each([
        ['fill an undefined slot', (m: RisuModule[]) => { m[1] = hole }, (m: RisuModule[]) => { m[1] = probe(makeModule('B'), 'B') }, ['B']],
        ['fill a sparse hole', (m: RisuModule[]) => { delete m[1] }, (m: RisuModule[]) => { m[1] = probe(makeModule('B'), 'B') }, ['B']],
        ['clear a slot', () => {}, (m: RisuModule[]) => { m[1] = hole }, []],
        ['delete a slot', () => {}, (m: RisuModule[]) => { delete m[1] }, []],
    ] as const)('R4 %s deep-reads only that slot', (_name, prepare, mutate, expectedReads) => {
        reads = []
        const list = probed(['a', 'b', 'c']); prepare(list)
        armed(list)
        mutate(mods()); flushSync()
        expect(readSet()).toEqual(expectedReads)
        expect(trues()).toBe(1)
    })
    // Regression reproducer.
    test('R5 two slot writes in one flush read only those two and give one true mark', () => {
        armed(probed(['a', 'b', 'c', 'd']))
        const m = mods(); const a = m[0]; m[0] = m[1]; m[1] = a; flushSync()
        expect(readSet()).toEqual(['a', 'b'])
        expect(trues()).toBe(1)
    })
    // Regression reproducer: no flushSync, so the write is flushed by the scheduler.
    test('R6 without flushSync a slot replace reads no other module', async () => {
        armed(probed(['a', 'b', 'c']))
        mods()[0] = probe(makeModule('A'), 'A')
        await tick()
        expect(readSet()).toEqual(['A'])
        expect(trues()).toBe(1)
    })
    // Regression reproducer.
    test('R7 a throwing new body costs no read of another module, is reported once, and its later edit marks', async () => {
        armed(probed(['a', 'b', 'c', 'd']))
        captureReports()
        mods()[3] = bomb(probe(makeModule('D'), 'D'), () => true)
        const failure = await flushReports()
        expect(readSet()).toEqual(['D'])
        expect(failure).toEqual(['deep read'])
        expect(tracker.modules).toBe(true)
        expect(trues()).toBe(1)
        settle(); mods()[3].name = 'still unreadable'
        expect(await flushReports()).toEqual(['deep read'])
        expect(tracker.modules).toBe(true)
        expect(trues()).toBe(1)
    })
    // Regression reproducer.
    test('R8 two throwing bodies in one flush read no other module and are reported', async () => {
        armed(probed(['a', 'b', 'c', 'd']))
        captureReports()
        mods()[2] = bomb(probe(makeModule('C'), 'C'), () => true)
        mods()[3] = bomb(probe(makeModule('D'), 'D'), () => true)
        const failures = await flushReports()
        expect(readSet()).toEqual(['C', 'D'])
        expect(failures.length).toBeGreaterThanOrEqual(1)
        expect(failures.every(m => m === 'deep read')).toBe(true)
        expect(tracker.modules).toBe(true)
        expect(trues()).toBe(1)
    })
    // Regression reproducer: a module whose read failed is read again only when its own slot is written, when modules
    // are added or removed, or after a restart. Another slot's write does not read it.
    test('R9 a module unreadable at the first run is not read again by a write of another slot, and its edit marks', async () => {
        reads = []
        const list = probed(['a', 'b', 'c', 'd']); bomb(list[1], () => true)
        register(list)
        captureReports()
        expect(await flushReports()).toEqual(['deep read'])
        reads = []; settle()
        mods()[3] = probe(makeModule('D'), 'D')
        const second = await flushReports()
        expect(readSet()).toEqual(['D'])
        expect(second).toEqual([])
        expect(tracker.modules).toBe(true)
        expect(trues()).toBe(1)
        settle(); mods()[1].name = 'still unreadable'
        expect(await flushReports()).toEqual(['deep read'])
        expect(tracker.modules).toBe(true)
        expect(trues()).toBe(1)
    })

    // Compatibility guard (passes before and after).
    test('G1 a leaf edit reads only k and marks once', () => {
        armed(probed(['a', 'b', 'c']))
        mods()[1].name = 'x'; flushSync()
        expect(readSet()).toEqual(['b'])
        expect(content.mock.calls).toEqual([[true]])
        expect(tracker.modules).toBe(true)
    })

    // Compatibility guard (passes before and after): every mutation kind marks, and every live module still marks after it.
    type Kind = [string, () => RisuModule[] | undefined, (m: RisuModule[]) => void, number, boolean?]
    const kinds: Kind[] = [
        ['slot replace', abc, m => { m[1] = makeModule('B') }, 1],
        ['stub install', () => ['a', 'b', 'c'].map(stub), m => { m[1] = moduleWithAssetList('b') }, 1],
        ['fill undefined', () => [makeModule('a'), hole, makeModule('c')], m => { m[1] = makeModule('B') }, 1],
        ['fill sparse hole', () => { const a = abc(); delete a[1]; return a }, m => { m[1] = makeModule('B') }, 1],
        ['fill null last', () => [makeModule('a'), makeModule('b'), null as unknown as RisuModule], m => { m[2] = makeModule('C') }, 2],
        ['set undefined', abc, m => { m[1] = hole }, 1],
        ['delete slot', abc, m => { delete m[1] }, 1],
        ['alias another slot', abc, m => { m[1] = m[0] }, 1],
        ['push', abc, m => { m.push(makeModule('d')) }, 3],
        ['pop', abc, m => { m.pop() }, 1],
        ['shift', abc, m => { m.shift() }, 0],
        ['unshift', abc, m => { m.unshift(makeModule('z')) }, 0],
        ['splice remove', abc, m => { m.splice(1, 1) }, 1],
        ['splice insert', abc, m => { m.splice(1, 0, makeModule('x')) }, 1],
        ['splice same length', abc, m => { m.splice(1, 1, makeModule('x')) }, 1],
        ['shift then push', abc, m => { m.push(m.shift()!) }, 2],
        ['write past the end', abc, m => { m[5] = makeModule('f') }, 5],
        ['container same length', abc, () => { DBState.db.modules = ['x', 'y', 'z'].map(makeModule) }, 1, true],
        ['container other length', abc, () => { DBState.db.modules = [makeModule('x')] }, 0, true],
        ['container empty', abc, () => { DBState.db.modules = [] }, 0, true],
        ['field unset then set', () => undefined, () => { DBState.db.modules = [makeModule('x')] }, 0, true],
        ['sort', abc, m => { m.sort((p, q) => q.name.localeCompare(p.name)) }, 2],
        ['reverse', abc, m => { m.reverse() }, 2],
        ['copyWithin', abc, m => { m.copyWithin(0, 2) }, 0],
        ['length grow', abc, m => { m.length = 5 }, 2],
        ['length shrink', abc, m => { m.length = 1 }, 0],
        ['length zero', abc, m => { m.length = 0 }, 0],
        ['shrink then regrow', abc, m => { m.length = 1; m.length = 3 }, 0],
        ['replace and push', abc, m => { m[0] = makeModule('A'); m.push(makeModule('d')) }, 0],
        ['replace and edit another', abc, m => { m[0] = makeModule('A'); m[2].name = 'x' }, 0],
        ['leaf', abc, m => { m[2].name = 'x' }, 2],
        ['nested leaf', abc, m => { m[2].lorebook![0].content = 'x' }, 2],
        ['nested push', abc, m => { m[2].regex!.push(makeModule('n').regex![0]) }, 2],
        ['key add', abc, m => { m[2].cjs = 'x' }, 2],
        ['key delete', abc, m => { delete m[2].description }, 2],
        ['plain tuple', abc, m => { m[2].assets![0][2] = 'x' }, 2],
        ['AssetList replace', () => ['a', 'b'].map(moduleWithAssetList), m => { m[1].assets = toAssetList([['n', 'p', 'e']]) }, 1],
    ]
    test.each(kinds)('G2 %s', (_name, make, mutate, first, container) => {
        boot(make())
        const before = topLevelChangeCount()
        mutate(mods()); flushSync()
        marked()
        if (!container) expect(judged).not.toHaveBeenCalledWith(true)
        expect(topLevelChangeCount() - before).toBe([...content.mock.calls, ...judged.mock.calls].filter(c => c[0]).length)
        const live: Slot[] = mods()
        const order = [first, ...Array.from({ length: live.length }, (_, i) => i).filter(i => i !== first)]
        for (const i of order) {
            const body = live[i]
            if (!body) continue
            settle(); body.name = `later-${i}`; flushSync()
            marked()
        }
    })
    // Compatibility guard.
    test('G3 a whole database replace marks, then a leaf edit marks', () => {
        boot(abc())
        DBState.db = { ...DBState.db, modules: [makeModule('q')] } as unknown as Database; flushSync()
        marked()
        settle(); mods()[0].name = 'later'; flushSync()
        markedOnce()
    })
    // Compatibility guard.
    test('G4 without markContentChanged a slot replace reports markChanged(true)', () => {
        installDbWithModules(abc()); const f = freshTrackerAndMarker()
        cleanup = $effect.root(() => { registerDbChangeEffects({ ...f }) }); flushSync(); f.markChanged.mockClear()
        mods()[1] = makeModule('B'); flushSync()
        expect(f.markChanged).toHaveBeenCalledWith(true)
    })
    // Compatibility guard: the first run passes only false, holes and falsy slots included.
    test('G5 the first run with holes is all false', () => {
        const list: RisuModule[] = [makeModule('a'), hole, null as unknown as RisuModule, makeModule('d')]; list.length = 5
        register(list); flushSync()
        expect(tracker.modules).toBe(true)
        expect(content).toHaveBeenCalled()
        expect(trues()).toBe(0)
        expect(judged).not.toHaveBeenCalledWith(true)
    })
    // Compatibility guard.
    test('G6 a detached body no longer marks', () => {
        boot(abc()); const old = mods()[1]
        mods()[1] = makeModule('B'); flushSync(); settle()
        old.name = 'detached'; flushSync()
        expect(content).not.toHaveBeenCalled()
    })

    // Compatibility guard: the true-mark count per flush kind is what a whole-array effect gave. Slot writes or in-place
    // reorders plus K leaf edits of other modules in one flush give 1 + K trues here (the readers of the edited modules
    // still run), which is an extra mark and never a narrowing, so no row below combines them.
    test.each([
        ['one slot write', abc, (m: RisuModule[]) => { m[1] = makeModule('B') }, 1],
        ['two slot writes', abc, (m: RisuModule[]) => { m[0] = makeModule('A'); m[2] = makeModule('C') }, 1],
        ['a leaf edit', abc, (m: RisuModule[]) => { m[1].name = 'x' }, 1],
        ['a push', abc, (m: RisuModule[]) => { m.push(makeModule('d')) }, 1],
        ['a length change', abc, (m: RisuModule[]) => { m.length = 1 }, 1],
        ['a container replace', abc, () => { DBState.db.modules = [makeModule('x')] }, 1],
    ] as const)('G23 %s gives the whole-array count of true module marks', (_name, make, mutate, expected) => {
        boot(make())
        const before = topLevelChangeCount()
        mutate(mods()); flushSync()
        expect(trues()).toBe(expected)
        expect(topLevelChangeCount() - before).toBe(expected + judged.mock.calls.filter(c => c[0]).length)
    })

    // An unrelated throw lands in the batch where the deep readers first run: no slot may lose its subscription.
    function unrelatedThrowInReadersBatch() {
        const other = $state({ kick: 0, fail: 0 })
        const gate = { armed: false }
        extraCleanup.push($effect.root(() => {
            $effect(() => {
                const n = other.kick
                void mods().length
                if (gate.armed) untrack(() => { other.fail = n + 1 })
            })
        }))
        extraCleanup.push($effect.root(() => { $effect(() => { if (other.fail && gate.armed) throw new Error('unrelated') }) }))
        flushSync()
        return { other, gate }
    }
    // An effect created by the boot or shape flush, as the deep readers are, schedules an unrelated throw into the batch
    // after its own. The deep readers have run, and subscribed, before that throw.
    function unrelatedThrowOneBatchLater() {
        const other = $state({ kick: 0, fail: 0 })
        const gate = { armed: false }
        extraCleanup.push($effect.root(() => {
            $effect(() => {
                void other.kick
                void mods().length
                if (gate.armed) $effect(() => { untrack(() => { other.fail = 1 }) })
            })
        }))
        extraCleanup.push($effect.root(() => { $effect(() => { if (other.fail && gate.armed) throw new Error('unrelated') }) }))
        flushSync()
        return { other, gate }
    }
    // Compatibility guard.
    test.each(['boot', 'push'] as const)('G8 an unrelated throw before the readers first run (%s) keeps the slots tracked', (when) => {
        reads = []
        installDb(); setModules(probed(['a', 'b', 'c']))
        tracker = makeTracker(); content = vi.fn(); judged = vi.fn()
        const { other, gate } = unrelatedThrowInReadersBatch()
        if (when === 'boot') { gate.armed = true; other.kick = 1 }
        cleanup = $effect.root(() => { registerDbChangeEffects({ tracker, markChanged: judged, markContentChanged: content }) })
        if (when === 'push') { flushSync(); gate.armed = true; reads = []; mods().push(probe(makeModule('d'), 'd')) }
        expect(() => flushSync()).toThrow('unrelated')
        expect(reads).toEqual([])
        gate.armed = false; settle()
        const index = when === 'push' ? 3 : 1
        mods()[index] = makeModule('B'); flushSync()
        markedOnce()
        settle(); mods()[index].name = 'later'; flushSync()
        markedOnce()
    })
    // Compatibility guard: the holder is a pre-effect, so it subscribes in the creating run and a throw one batch later
    // cannot leave a slot without its reader.
    test.each(['boot', 'push'] as const)('G20 an unrelated throw one batch after the readers first run (%s) leaves their leaf edits tracked', (when) => {
        installDb(); setModules(abc())
        tracker = makeTracker(); content = vi.fn(); judged = vi.fn()
        const { other, gate } = unrelatedThrowOneBatchLater()
        if (when === 'boot') { gate.armed = true; other.kick = 1 }
        cleanup = $effect.root(() => { registerDbChangeEffects({ tracker, markChanged: judged, markContentChanged: content }) })
        if (when === 'push') { flushSync(); gate.armed = true; mods().push(makeModule('d')) }
        expect(() => flushSync()).toThrow('unrelated')
        gate.armed = false; settle()
        const index = when === 'push' ? 3 : 1
        mods()[index].name = 'later'; flushSync()
        markedOnce()
    })
    // Compatibility guard.
    test('G9i-iv a body whose deep read throws is marked and reported once, and a later edit elsewhere marks once', async () => {
        boot(abc())
        captureReports()
        mods()[1] = bomb(makeModule('B'), () => true)
        expect(await flushReports()).toEqual(['deep read'])
        marked()
        settle(); mods()[0].name = 'elsewhere'
        expect(await flushReports()).toEqual([])
        markedOnce()
    })
    // Compatibility guard.
    test.each([1, 2])('G9ii a first-run throw, then a replace of slot %i', async (index) => {
        let bad = true
        const list = abc(); bomb(list[1], () => bad)
        register(list)
        captureReports()
        expect(await flushReports()).toEqual(['deep read'])
        bad = false; settle()
        mods()[index] = makeModule('N'); flushSync()
        marked()
        settle(); mods()[index].name = 'later'; flushSync()
        markedOnce()
    })
    // Compatibility guard.
    test('G9iii an unshift of a throwing body, then a replace, then an edit of that body', async () => {
        let bad = true
        boot(abc())
        captureReports()
        mods().unshift(bomb(makeModule('X'), () => bad))
        expect(await flushReports()).toEqual(['deep read'])
        bad = false; settle()
        mods()[3] = makeModule('D'); flushSync()
        marked()
        settle(); mods()[0].name = 'later'; flushSync()
        markedOnce()
    })
    // Plain data overflows the deep read only by a cycle or by nesting thousands of levels deep. The depths are far past
    // the stack limit of an effect, so stack warmth cannot hide the overflow. After an overflow raised while a child proxy
    // is created the reading effect holds no dependency at all, so its slot must be held by an effect that never deep-reads.
    const overflowing: Array<[string, () => RisuModule]> = [
        ['a cyclic body', () => { const m = makeModule('X'); return Object.assign(m, { self: m }) }],
        ['nested objects', () => ({ ...makeModule('X'), extra: JSON.parse('{"c":'.repeat(60000) + '1' + '}'.repeat(60000)) })],
        ['nested arrays', () => ({ ...makeModule('X'), extra: JSON.parse('['.repeat(16000) + ']'.repeat(16000)) })],
    ]
    const g19 = overflowing.flatMap(([name, make]) => (['boot', 'push'] as const).map(when => [name, when, make] as const))
    // Compatibility guard.
    test.each(g19)('G19 %s that overflows at %s is reported once, and its readable replacement is tracked', async (_name, when, make) => {
        const list = abc()
        if (when === 'boot') list[1] = make()
        register(list)
        captureReports()
        let failure = await flushReports()
        if (when === 'push') {
            expect(failure).toEqual([])
            mods().push(make())
            failure = await flushReports()
        }
        expect(failure).toHaveLength(1)
        expect(failure[0]).toMatch(/call stack/)
        const at = when === 'boot' ? 1 : 3
        settle(); mods()[at] = makeModule('fixed')
        expect(await flushReports()).toEqual([])
        marked()
        settle(); mods()[at].name = 'later'; flushSync()
        markedOnce()
    })
    // Compatibility guard: a slot written by an effect before the readers first run is still marked.
    test.each(['boot', 'push'] as const)('G10 a slot written before the readers first run (%s)', (when) => {
        let arm = when === 'boot'
        register(abc(), () => {
            $effect(() => {
                void mods().length
                if (arm) { arm = false; untrack(() => { mods()[1] = makeModule('B') }) }
            })
        })
        let expected = 1
        if (when === 'push') { flushSync(); settle(); arm = true; mods().push(makeModule('d')); expected = 2 }
        flushSync()
        expect(tracker.modules).toBe(true); expect(trues()).toBe(expected)
        settle(); mods()[1].name = 'later'; flushSync()
        markedOnce()
    })
    // Compatibility guard.
    test('G11 a throwing new body cancels no other effect of the write flush', async () => {
        const other = $state({ n: 0 })
        let seen = 0
        boot(abc())
        extraCleanup.push($effect.root(() => { $effect(() => { seen = other.n }) }))
        flushSync(); settle()
        captureReports()
        mods()[1] = bomb(makeModule('B'), () => true)
        loadouts().push({ name: 'L' })
        other.n = 1
        expect(await flushReports()).toEqual(['deep read'])
        marked()
        loadoutsRecorded(); expect(seen).toBe(1)
        settle(); loadouts().push({ name: 'L2' }); flushSync()
        expect(tracker.loadouts).toBe(true)
    })
    // Compatibility guard.
    test('G12 an edit that makes another module unreadable cancels nothing in a slot-write flush', async () => {
        let bad = false
        const list = abc(); bomb(list[2], () => bad)
        boot(list)
        captureReports()
        bad = true
        mods()[2].name = 'unreadable'
        mods()[0] = makeModule('A')
        loadouts().push({ name: 'L' })
        expect(await flushReports()).toEqual(['deep read'])
        marked()
        loadoutsRecorded()
        settle(); mods()[0].name = 'later'; flushSync()
        markedOnce()
    })
    // Compatibility guard: a module whose read failed is read again when modules are added or removed, or after a restart;
    // a replacement of its own slot is G19 and G9ii. Another slot's write does not read it (R9).
    test.each(['a push', 'a removal', 'a restart'] as const)('G13 a module whose read failed is read again after %s', async (event) => {
        let bad = true
        const list = abc()
        const body = Object.assign(bomb(makeModule('B'), () => bad), { afterBomb: { value: 'x' } })
        list[1] = body
        register(list)
        captureReports()
        expect(await flushReports()).toEqual(['deep read'])
        bad = false; settle()
        if (event === 'a push') mods().push(makeModule('d'))
        if (event === 'a removal') mods().splice(2, 1)
        if (event === 'a restart') {
            cleanup?.()
            cleanup = $effect.root(() => { registerDbChangeEffects({ tracker, markChanged: judged, markContentChanged: content }) })
        }
        expect(await flushReports()).toEqual([])
        settle(); (mods()[1] as typeof body).afterBomb.value = 'y'; flushSync()
        markedOnce()
    })
    // Compatibility guard: at the first true mark of a slot write no body has been read yet, and the flag is set.
    test('G14 a slot write is marked before the new body is deep-read', () => {
        armed(probed(['a', 'b', 'c']))
        let atFirstMark: { reads: string[], flag: boolean } | undefined
        content.mockImplementation((dirty) => { if (dirty) atFirstMark ??= { reads: [...reads], flag: tracker.modules } })
        mods()[1] = probe(makeModule('B'), 'B'); flushSync()
        expect(atFirstMark).toEqual({ reads: [], flag: true })
    })
    // Compatibility guard.
    test('G15 two unreadable modules, then a slot write with another edit, cancels neither', async () => {
        const list = [...abc(), makeModule('d')]
        bomb(list[1], () => true); bomb(list[2], () => true)
        register(list)
        captureReports()
        const first = await flushReports()
        expect(first.length).toBeGreaterThanOrEqual(1)
        expect(first.every(m => m === 'deep read')).toBe(true)
        settle()
        mods()[3] = makeModule('D')
        loadouts().push({ name: 'L' })
        const later = await flushReports()
        expect(later.every(m => m === 'deep read')).toBe(true)
        marked()
        loadoutsRecorded()
    })
    // Compatibility guard.
    test('G16 an error already reported does not cancel a later flush', async () => {
        const other = $state({ n: 0 })
        let seen = 0
        const list = [...abc(), makeModule('d')]
        bomb(list[1], () => true); bomb(list[2], () => true)
        register(list)
        captureReports()
        expect((await flushReports()).length).toBeGreaterThanOrEqual(1)
        extraCleanup.push($effect.root(() => { $effect(() => { seen = other.n }) }))
        flushSync(); settle()
        mods()[3].name = 'later'
        other.n = 1
        expect(await flushReports()).toEqual([])
        expect(seen).toBe(1)
    })
    // Compatibility guard.
    test('G17 a second failure after a reported one is reported alone', async () => {
        boot(abc())
        captureReports()
        mods()[0] = bomb(makeModule('A'), () => true)
        expect(await flushReports()).toEqual(['deep read'])
        mods()[0] = makeModule('A2')
        expect(await flushReports()).toEqual([])
        const second = makeModule('B')
        Object.defineProperty(second, 'bomb', { get() { throw new Error('second failure') }, enumerable: true, configurable: true })
        mods()[1] = second
        expect(await flushReports()).toEqual(['second failure'])
    })
    // Compatibility guard.
    test.each(['replaces it', 'empties the list'] as const)('G18 a failed read is reported once when a later effect %s', async (how) => {
        const other = $state({ n: 0 })
        let bad = false
        const list = abc(); bomb(list[1], () => bad)
        register(list, () => {
            $effect(() => {
                if (!other.n) return
                untrack(() => {
                    if (how === 'replaces it') mods()[1] = makeModule('fixed')
                    else setModules([])
                })
            })
        })
        flushSync(); settle()
        captureReports()
        bad = true
        mods()[1].name = 'unreadable'
        other.n = 1
        expect(await flushReports()).toEqual(['deep read'])
    })
    // Compatibility guard: a failed read leaves nothing that throws in a later flush of the same task.
    test('G21 after a failed read and an unrelated throw, a later loadouts edit in the same task is recorded', async () => {
        const other = $state({ kick: 0, fail: 0 })
        boot(abc())
        extraCleanup.push($effect.root(() => { $effect(() => { if (other.kick) other.fail = 1 }) }))
        extraCleanup.push($effect.root(() => { $effect(() => { if (other.fail) throw new Error('unrelated') }) }))
        flushSync(); settle()
        captureReports()
        mods().push(bomb(makeModule('X'), () => true))
        other.kick++
        flushNoting()
        settle()
        loadouts().push({ name: 'L' })
        flushNoting()
        expect(tracker.loadouts).toBe(true)
        await reportsSettled()
        expect(reported.every(m => m === 'deep read' || m === 'unrelated')).toBe(true)
    })
    // Compatibility guard: an effect queued behind a failed leaf read still runs, in another root too.
    test('G22 a failed leaf read cancels no effect queued behind it', async () => {
        const other = $state({ kick: 0, x: 0 })
        let bad = false
        let seen = -1
        const list = abc(); bomb(list[1], () => bad)
        boot(list)
        extraCleanup.push($effect.root(() => { $effect(() => { if (other.kick === 1) other.x = 1 }) }))
        extraCleanup.push($effect.root(() => { $effect(() => { seen = other.x }) }))
        flushSync()
        captureReports()
        bad = true
        mods()[1].name = 'edit'
        other.kick = 1
        expect(await flushReports()).toEqual(['deep read'])
        other.x = 2
        expect(await flushReports()).toEqual([])
        expect(seen).toBe(2)
    })
})

describe('registerDbChangeEffects — modules slot write in the net-signal counters', () => {
    afterEach(() => { localStorage.clear(); resetNetSignalsForTest() })
    // Compatibility guard: a slot replace books one true mark as a global part event and no part, whatever the switch.
    test('G7 a module slot replace books one true mark as partGlobal and no part, with no stale tag', () => {
        const step = () => { DBState.db.modules[0] = { id: 'm1', name: 'replaced', lorebook: [] } as unknown as RisuModule }
        const on = runCounterScenario([step], { on: true })
        expect(on.marks.filter(Boolean).length).toBe(1)
        expect(on.steps[0].partGlobal).toBe(1)
        expect(on.steps[0].part).toEqual({})
        expect(on.steps[0].tagOverwritten).toBe(0)
        const off = runCounterScenario([step], { on: false })
        expect(on.marks).toEqual(off.marks); expect(on.runs).toEqual(off.runs); expect(on.tracker).toEqual(off.tracker)
    })
})

describe('registerDbChangeEffects -- save evidence of the selected character', () => {
    type EvidenceChar = {
        chaId: string
        name: string
        chatPage: number
        chats: { id: string, name: string, message: { role: string, data: string }[], alt?: { data: string }[] }[]
    }

    function makeEvidenceChar(chaId: string): EvidenceChar {
        const chat = (id: string) => ({ id: chaId + id, name: id, message: [{ role: 'user', data: 'hi' }], alt: [{ data: 'alt' }] })
        return { chaId, name: chaId, chatPage: 0, chats: [chat('c0'), chat('c1')] }
    }

    function mount() {
        installDb()
        DBState.db.characters = [makeEvidenceChar('char-A'), makeEvidenceChar('char-B')] as unknown as Database['characters']
        selectedCharID.set(0)
        const tracker = makeTracker()
        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged: vi.fn() })
        })
        flushSync()
        // The registration's own first runs are the baseline; every case below measures one edit.
        tracker.evidence = new Map()
        tracker.character = tracker.character.length === 0 ? [] : [tracker.character[0]]
        return {
            tracker,
            selected: () => DBState.db.characters[0] as unknown as EvidenceChar,
            ledger: () => Object.fromEntries(tracker.evidence ?? []),
        }
    }

    test('T13 the first runs of every piece record no evidence', () => {
        installDb()
        DBState.db.characters = [makeEvidenceChar('char-A')] as unknown as Database['characters']
        selectedCharID.set(0)
        const tracker = makeTracker()
        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged: vi.fn() })
        })
        flushSync()
        expect(tracker.character).toEqual(['char-A'])
        expect(tracker.evidence?.size ?? 0).toBe(0)
    })

    test('T13 a selection change records view for the new character only', () => {
        const page = mount()
        selectedCharID.set(1)
        flushSync()
        expect(page.ledger()).toEqual({ 'char-B': 'view' })
    })

    test('T13 a chatPage change records view', () => {
        const page = mount()
        page.selected().chatPage = 1
        flushSync()
        expect(page.ledger()).toEqual({ 'char-A': 'view' })
    })

    test.each([
        ['a message edit', (c: EvidenceChar) => { c.chats[0].message[0].data = 'edited' }],
        ['a chat field edit', (c: EvidenceChar) => { c.chats[0].name = 'renamed' }],
        ['an alternative edit', (c: EvidenceChar) => { c.chats[0].alt![0].data = 'edited' }],
        ['a character field edit', (c: EvidenceChar) => { c.name = 'renamed' }],
        ['a key added to the character', (c: EvidenceChar) => { (c as unknown as Record<string, unknown>).extra = 1 }],
        ['a pushed message', (c: EvidenceChar) => { c.chats[0].message.push({ role: 'char', data: 'new' }) }],
        ['a replaced chat', (c: EvidenceChar) => { c.chats[0] = { id: 'new', name: 'new', message: [] } }],
        // Compatibility guards for the keyed chat families: a length change or a move records content like any re-run.
        ['a pushed chat', (c: EvidenceChar) => { c.chats.push({ id: 'new', name: 'new', message: [] }) }],
        ['an unshifted chat', (c: EvidenceChar) => { c.chats.unshift({ id: 'new', name: 'new', message: [] }) }],
        ['a spliced-in chat', (c: EvidenceChar) => { c.chats.splice(1, 0, { id: 'new', name: 'new', message: [] }) }],
        ['a spliced-out chat', (c: EvidenceChar) => { c.chats.splice(0, 1) }],
        ['a chat pushed a second time', (c: EvidenceChar) => { c.chats.push(c.chats[1]) }],
        ['two chats swapped', (c: EvidenceChar) => { const first = c.chats[0]; c.chats[0] = c.chats[1]; c.chats[1] = first }],
    ])('T13 %s records content', (_label, edit) => {
        const page = mount()
        edit(page.selected())
        flushSync()
        expect(page.ledger()).toEqual({ 'char-A': 'content' })
    })

    test('T13 a character replaced at the same index records content', () => {
        const page = mount()
        DBState.db.characters[0] = makeEvidenceChar('char-A') as unknown as Database['characters'][number]
        flushSync()
        expect(page.ledger()).toEqual({ 'char-A': 'content' })
    })

    test('T13 a chatPage change and a message edit in one flush record content', () => {
        const page = mount()
        page.selected().chatPage = 1
        page.selected().chats[0].message[0].data = 'edited'
        flushSync()
        expect(page.ledger()).toEqual({ 'char-A': 'content' })
    })

    test('T13 content stays content when a later view change follows in the same snapshot', () => {
        const page = mount()
        page.selected().chats[0].message[0].data = 'edited'
        flushSync()
        page.selected().chatPage = 1
        flushSync()
        expect(page.ledger()).toEqual({ 'char-A': 'content' })
    })

    test('T13 list behaviour is unchanged: the selected id is fronted once however often it is re-marked', () => {
        const page = mount()
        page.selected().chatPage = 1
        flushSync()
        page.selected().chats[0].message[0].data = 'edited'
        flushSync()
        expect(page.tracker.character).toEqual(['char-A'])
    })
})

describe('registerDbChangeEffects -- run cover of the selected character', () => {
    // The tree records, per 6b-char run and per chat family, whether every effect it created has run cleanly since
    // (treeCover.ts). The window helper below advances the number the way the save loop's snapshot does. Labels: D-unit
    // (new API, no pre-fix run exists) unless a row says otherwise.
    type Kind = Parameters<NonNullable<DbChangeEffectOptions['onPartitionRun']>>[0]
    type CoverChat = { id: string, name: string, message: { role: string, data: string }[], alt: { data: string }[] }
    type CoverChar = { chaId: string, name: string, chatPage: number, chats: CoverChat[] }

    const makeChat = (id: string): CoverChat => ({ id, name: id, message: [{ role: 'user', data: 'hi' }], alt: [{ data: 'alt' }] })
    const makeChar = (chaId: string, chats = 3): CoverChar => ({
        chaId, name: chaId, chatPage: 0, chats: Array.from({ length: chats }, (_, i) => makeChat(`${chaId}-c${i}`)),
    })
    // A message whose deep read throws while `armed` says so, read through `deepRead` like every message.
    const bombMessage = (armed: () => boolean): { role: string, data: string } => Object.defineProperty({ role: 'user', data: 'hi' }, 'bomb', {
        get() { if (armed()) throw new Error('bomb'); return 1 }, enumerable: true, configurable: true,
    })

    let tracker: toSaveType
    let reports: string[] = []
    let realQueueMicrotask: typeof queueMicrotask | undefined
    afterEach(() => {
        if (realQueueMicrotask) globalThis.queueMicrotask = realQueueMicrotask
        realQueueMicrotask = undefined
    })
    // The containment reports its errors from a microtask: they are listed here instead of failing the run.
    function captureReports(): void {
        reports = []
        const real = realQueueMicrotask ?? globalThis.queueMicrotask
        realQueueMicrotask = real
        globalThis.queueMicrotask = (job) => real(() => { try { job() } catch (error) { reports.push(error instanceof Error ? error.message : String(error)) } })
    }
    const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

    function mount(options: { chars?: CoverChar[], onRun?: DbChangeEffectOptions['onPartitionRun'], tracker?: toSaveType } = {}): void {
        installDb()
        DBState.db.characters = (options.chars ?? [makeChar('A'), makeChar('B')]) as unknown as Database['characters']
        selectedCharID.set(0)
        tracker = options.tracker ?? { ...makeTracker(), epoch: 0 }
        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged: vi.fn(), onPartitionRun: options.onRun })
        })
        flushSync()
    }
    const slot = (index = 0): CoverChar => DBState.db.characters[index] as unknown as CoverChar
    const runOfSlot = (index = 0): RunCover | null => runOf(tracker.covers, slot(index))

    /** The snapshot's window bookkeeping: the number it closes, the runs it saw, and the live runs that remain. */
    function takeWindow(): { epoch: number, covers: RunCover[] } {
        const epoch = tracker.epoch ?? 0
        const covers = tracker.covers ?? []
        tracker.epoch = epoch + 1
        tracker.covers = covers.filter((run) => run.endedAt === null)
        return { epoch, covers }
    }
    /** Two windows after the first runs: the number a boot-time cover is ready for. */
    function readyWindow(): number {
        takeWindow()
        return takeWindow().epoch
    }

    test('T8 (a) a run whose effects all ran cleanly covers its character, every chat and the narrowing', () => {
        mount()
        const run = runOfSlot()!
        const E = readyWindow()
        expect(run).not.toBeNull()
        expect(carryCovered(run, slot(), E)).toBe(true)
        expect(narrowRun(run, E)).toBe(true)
        for (const chat of slot().chats) {
            expect(chatCovered(run, chat, E)).toBe(true)
        }
        // Not ready for the window the boot ran in.
        expect(carryCovered(run, slot(), 0)).toBe(false)
    })

    test('T8 (a2) the window number defaults to 0 when the tracker has none, so the boot cover is ready for window 1', () => {
        mount({ tracker: makeTracker() })
        const run = runOfSlot()!
        expect(run.readyAt).toBe(0)
        expect(carryCovered(run, slot(), 1)).toBe(true)
    })

    test('T8 (b) a character replaced at the same index ends its run, and the new run covers nothing in its creation window', () => {
        mount()
        const old = runOfSlot()!
        readyWindow()
        // The replacement shares the old chat objects: only the run decides which character the cover belongs to.
        DBState.db.characters[0] = { ...(slot() as object) } as unknown as Database['characters'][number]
        flushSync()
        const fresh = runOfSlot()
        expect(old.endedAt).not.toBeNull()
        expect(fresh).not.toBeNull()
        expect(fresh).not.toBe(old)
        expect(carryCovered(fresh!, slot(), tracker.epoch ?? 0)).toBe(false)
        expect(narrowRun(fresh!, tracker.epoch ?? 0)).toBe(true)
    })

    test('T8 (c) a character unshifted at the selected index hands the selection to a new run that covers nothing yet', () => {
        mount()
        const old = runOfSlot()!
        readyWindow()
        const E = tracker.epoch ?? 0
        ;(DBState.db.characters as unknown as CoverChar[]).unshift(makeChar('N'))
        flushSync()
        const fresh = runOfSlot()
        expect(old.endedAt).toBe(E)
        expect(fresh).not.toBeNull()
        expect(fresh).not.toBe(old)
        expect(fresh!.char).toBe(slot())
        expect(carryCovered(fresh!, slot(), E)).toBe(false)
    })

    test('T8 (d1) a run that ended in the window still carries its character for that window and is not narrowable', () => {
        mount()
        const run = runOfSlot()!
        const left = slot()
        readyWindow()
        selectedCharID.set(1)
        flushSync()
        const { epoch, covers } = takeWindow()
        expect(covers).toContain(run)
        expect(run.endedAt).toBe(epoch)
        expect(carryCovered(run, left, epoch)).toBe(true)
        expect(narrowRun(run, epoch)).toBe(false)
        expect(tracker.covers).not.toContain(run)
    })

    test('T8 (d2) a run that ended in an earlier window does not carry its character, whatever its counter says', () => {
        mount()
        const run = runOfSlot()!
        const left = slot()
        readyWindow()
        // The selection moves to a slot with no character: the run ends and no new run exists.
        selectedCharID.set(5)
        flushSync()
        takeWindow()
        const E = takeWindow().epoch
        expect(ready(run, E)).toBe(true)
        expect(carryCovered(run, left, E)).toBe(false)
    })

    test('T8 (e) a chat pushed in the window has a family that is not covered for it, and the old chats stay covered', () => {
        mount()
        const run = runOfSlot()!
        readyWindow()
        const E = tracker.epoch ?? 0
        slot().chats.push(makeChat('pushed'))
        flushSync()
        const pushed = slot().chats[3]
        expect(chatCovered(run, pushed, E)).toBe(false)
        expect(chatCovered(run, slot().chats[0], E)).toBe(true)
        expect(carryCovered(run, slot(), E)).toBe(false)
        takeWindow()
        expect(chatCovered(run, pushed, E + 1)).toBe(true)
        expect(carryCovered(run, slot(), E + 1)).toBe(true)
    })

    test('T8 (f) a contained throw after a clean first run reopens the family and the run, and a clean re-run closes them again', async () => {
        let armed = false
        const chars = [makeChar('A'), makeChar('B')]
        chars[0].chats[0].message[0] = bombMessage(() => armed)
        mount({ chars })
        captureReports()
        const run = runOfSlot()!
        const bombChat = slot().chats[0]
        readyWindow()
        const W = tracker.epoch ?? 0
        armed = true
        slot().chats[0].message[0].data = 'edit while armed'
        flushSync()
        await settled()
        expect(reports).toEqual(['bomb'])
        expect(chatCovered(run, bombChat, W + 1)).toBe(false)
        expect(carryCovered(run, slot(), W + 1)).toBe(false)
        takeWindow()
        armed = false
        slot().chats[0].message[0].data = 'edit when clean'
        flushSync()
        await settled()
        // Closed again in window W + 1: ready only from the window after it.
        expect(chatCovered(run, bombChat, W + 1)).toBe(false)
        expect(carryCovered(run, slot(), W + 1)).toBe(false)
        takeWindow()
        expect(chatCovered(run, bombChat, W + 2)).toBe(true)
        expect(carryCovered(run, slot(), W + 2)).toBe(true)
    })

    test('T8 (g) a selection with no character has no live run', () => {
        mount()
        selectedCharID.set(5)
        flushSync()
        expect((tracker.covers ?? []).filter((run) => run.endedAt === null)).toEqual([])
    })

    describe('T8 (h) every counted effect is open from its creation, with exact counts', () => {
        // At the start of each counted effect's first run the run's open count is the number of counted effects created
        // and not yet completed, itself included; effects run in creation order, so the sum is order independent. Each
        // row also asks the predicates for a window two ahead, which no open counter may answer true.
        const CHILDREN = (chats: number): Partial<Record<Kind, number>> => ({
            field: 0, chats, chatSlot: 0, chat: 3, chatFields: 0, alts: 1, alt: 0, messageChunks: 1, messageChunk: 1, message: 0,
        })
        interface Observed { kind: Kind, run: number, expectedRun: number, family: number | null, expectedFamily: number | null, covered: boolean }

        function probeOf(model: { run: number, family: number }, children: Partial<Record<Kind, number>>, options: { rerun?: Kind[], familyOfNewChat?: boolean }) {
            const observed: Observed[] = []
            const seen = new Set<Kind>()
            const hook: DbChangeEffectOptions['onPartitionRun'] = (kind) => {
                const add = children[kind]
                if (add === undefined) {
                    return
                }
                untrack(() => {
                    const run = tracker.covers![tracker.covers!.length - 1]
                    const chats = slot().chats
                    const cover = options.familyOfNewChat === true ? run.families.get(chats[chats.length - 1]) : undefined
                    const familyKind = kind !== 'field' && kind !== 'chats' && kind !== 'chatSlot'
                    observed.push({
                        kind, run: run.open, expectedRun: model.run,
                        family: familyKind && cover !== undefined ? cover.open : null, expectedFamily: familyKind && cover !== undefined ? model.family : null,
                        covered: carryCovered(run, slot(), (tracker.epoch ?? 0) + 2) || (cover !== undefined && chatCovered(run, chats[chats.length - 1], (tracker.epoch ?? 0) + 2)),
                    })
                    const closes = options.rerun?.includes(kind) === true ? 0 : 1
                    seen.add(kind)
                    model.run += add - closes
                    if (familyKind) {
                        model.family += add - closes
                    }
                })
            }
            return { observed, seen, hook }
        }

        function expectExact(observed: Observed[]): void {
            for (const row of observed) {
                expect(row.run, `run count at ${row.kind}`).toBe(row.expectedRun)
                expect(row.family, `family count at ${row.kind}`).toBe(row.expectedFamily)
                expect(row.covered, `covered at ${row.kind}`).toBe(false)
            }
        }

        test('a new run: its field children, chats shape and every family kind', () => {
            const model = { run: 3, family: 0 }
            const probe = probeOf(model, CHILDREN(3), {})
            mount({ onRun: probe.hook })
            expectExact(probe.observed)
            for (const kind of ['field', 'chats', 'chat', 'chatFields', 'alts', 'alt', 'messageChunks', 'messageChunk', 'message'] as Kind[]) {
                expect(probe.seen.has(kind), `kind ${kind} was observed`).toBe(true)
            }
            expect(runOfSlot()!.open).toBe(0)
        })

        test('a chat pushed under a ready run: its family counts every effect created for it', () => {
            const model = { run: 0, family: 1 }
            const probe = probeOf(model, CHILDREN(1), { rerun: ['chats'], familyOfNewChat: true })
            let attached = false
            mount({ onRun: (kind, index) => { if (attached) probe.hook?.(kind, index) } })
            readyWindow()
            attached = true
            slot().chats.push(makeChat('pushed'))
            flushSync()
            expectExact(probe.observed)
            for (const kind of ['chats', 'chat', 'chatFields', 'alts', 'alt', 'messageChunks', 'messageChunk', 'message'] as Kind[]) {
                expect(probe.seen.has(kind), `kind ${kind} was observed`).toBe(true)
            }
            const run = runOfSlot()!
            expect(run.open).toBe(0)
            expect(run.families.get(slot().chats[3])!.open).toBe(0)
        })

        test('a chat replaced in its slot: the settle child counts on the run and the new family on both', () => {
            const model = { run: 2, family: 0 }
            const probe = probeOf(model, CHILDREN(0), {})
            let attached = false
            mount({ onRun: (kind, index) => { if (attached) probe.hook?.(kind, index) } })
            readyWindow()
            attached = true
            slot().chats[1] = makeChat('replacement')
            flushSync()
            expectExact(probe.observed)
            expect(probe.seen.has('chatSlot')).toBe(true)
            expect(probe.seen.has('chat')).toBe(true)
            expect(runOfSlot()!.open).toBe(0)
        })
    })

    test('T8 (i) a chat pushed and not yet flushed has no family, so the character is not covered', () => {
        mount()
        const run = runOfSlot()!
        const E = readyWindow()
        expect(carryCovered(run, slot(), E)).toBe(true)
        slot().chats.push(makeChat('pushed'))
        expect(carryCovered(run, slot(), E)).toBe(false)
    })

    test('T8 (j) a chat removed while its family was open releases the family count', async () => {
        let armed = true
        mount()
        captureReports()
        const run = runOfSlot()!
        readyWindow()
        // The pushed chat's message effect throws on its first run, so its family stays open until it is swept.
        const pushed = makeChat('pushed')
        pushed.message[0] = bombMessage(() => armed)
        slot().chats.push(pushed)
        flushSync()
        await settled()
        expect(reports).toEqual(['bomb'])
        const doomed = run.families.get(slot().chats[3])!
        expect(doomed.open).toBe(1)
        expect(run.open).toBe(1)
        armed = false
        reports.length = 0
        slot().chats.pop()
        flushSync()
        await settled()
        // The sweep released the family's open effect from the run and reported no accounting fault. The one that remains
        // is the removed slot's settle child: its holder re-ran, and the shape re-run destroyed the child before its
        // first run (an accepted residual: that character is read until 6b-char runs again, never lost).
        expect(doomed.swept).toBe(true)
        expect(doomed.open).toBe(0)
        expect(run.open).toBe(1)
        expect(reports).toEqual([])
        takeWindow()
        expect(carryCovered(run, slot(), (tracker.epoch ?? 0) + 2)).toBe(false)
    })

    test('T8 (k) a run whose body threw before it was sealed never covers, and the lost note taints the snapshot', async () => {
        captureReports()
        tracker = { ...makeTracker(), epoch: 0 }
        tracker.character = Object.freeze([]) as unknown as string[]
        installDb()
        DBState.db.characters = [makeChar('A'), makeChar('B')] as unknown as Database['characters']
        selectedCharID.set(0)
        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged: vi.fn() })
        })
        // The run's own front call is not contained, so the flush rethrows; the effects it had created never run.
        try { flushSync() } catch { /* the throw is the scenario */ }
        flushSync()
        await settled()
        const run = runOfSlot()!
        const E = readyWindow()
        expect(run.sealed).toBe(false)
        expect(carryCovered(run, slot(), E)).toBe(false)
        expect(narrowRun(run, E)).toBe(false)
        expect(tracker.evidenceTainted).toBe(true)
    })
})

describe('registerDbChangeEffects -- the chat ledger of the selected character', () => {
    // Each 6b effect says which chats its note is about: a family effect names its own chat, a field child names none
    // (the core only), and the shape and the slot settle child name no part (every chat). The ledger is
    // `tracker.chats`; a chat's key is its state record, the one the hook and the writers use. Labels: D-unit (no
    // pre-fix run: the ledger does not exist before this change).
    type LedgerChat = { id: string, name: string, message: { role: string, data: string }[], alt: { data: string }[] }
    type LedgerChar = { chaId: string, name: string, chatPage: number, chats: LedgerChat[] }
    const makeChat = (id: string): LedgerChat => ({ id, name: id, message: [{ role: 'user', data: 'hi' }], alt: [{ data: 'alt' }] })
    const makeChar = (chaId: string): LedgerChar => ({ chaId, name: chaId, chatPage: 0, chats: [0, 1, 2].map((i) => makeChat(`${chaId}-c${i}`)) })
    const bombMessage = (armed: () => boolean): { role: string, data: string } => Object.defineProperty({ role: 'user', data: 'hi' }, 'bomb', {
        get() { if (armed()) throw new Error('bomb'); return 1 }, enumerable: true, configurable: true,
    })

    let tracker: toSaveType
    let realQueueMicrotask: typeof queueMicrotask | undefined
    afterEach(() => {
        noKey.on = false
        if (realQueueMicrotask) globalThis.queueMicrotask = realQueueMicrotask
        realQueueMicrotask = undefined
    })
    // The containment reports its errors from a microtask; they are swallowed here.
    function swallowReports(): void {
        const real = realQueueMicrotask ?? globalThis.queueMicrotask
        realQueueMicrotask = real
        globalThis.queueMicrotask = (job) => real(() => { try { job() } catch { /* reported by the containment */ } })
    }
    function mount(chars: LedgerChar[] = [makeChar('A'), makeChar('B')]): void {
        installDb()
        DBState.db.characters = chars as unknown as Database['characters']
        selectedCharID.set(0)
        tracker = { ...makeTracker(), epoch: 0 }
        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged: vi.fn() })
        })
        flushSync()
        // Only the notes of the mutation under test.
        tracker.chats = new Map()
        tracker.evidence = new Map()
    }
    const slot = (index = 0): LedgerChar => DBState.db.characters[index] as unknown as LedgerChar
    const keyOf = (chat: object): object => existingRecordOf(chat)!
    function expectSet(id: string, chats: object[]): void {
        const entry = tracker.chats?.get(id)
        expect(entry).not.toBe(WHOLE)
        expect(entry).toBeInstanceOf(Set)
        expect([...(entry as Set<object>)]).toEqual(chats.map(keyOf))
    }

    test('T7 a message edit in one chat names that chat only', () => {
        mount()
        slot().chats[1].message[0].data = 'edited'
        flushSync()
        expectSet('A', [slot().chats[1]])
        expect(tracker.evidence?.get('A')).toBe('content')
    })

    test('T7 an alternative edit and a chat field edit name their own chat', () => {
        mount()
        slot().chats[2].alt[0].data = 'edited'
        flushSync()
        expectSet('A', [slot().chats[2]])
        tracker.chats = new Map()
        slot().chats[0].name = 'renamed'
        flushSync()
        expectSet('A', [slot().chats[0]])
    })

    test('T7 edits in two chats of one window name both', () => {
        mount()
        slot().chats[0].message[0].data = 'first'
        slot().chats[2].message[0].data = 'second'
        flushSync()
        expectSet('A', [slot().chats[0], slot().chats[2]])
    })

    test('T7 a core field edit names no chat: an empty set, the core only', () => {
        mount()
        slot().name = 'renamed'
        flushSync()
        expectSet('A', [])
        expect(tracker.evidence?.get('A')).toBe('content')
    })

    test('T7 a chat pushed makes the character WHOLE, and a later chat edit does not narrow it again', () => {
        mount()
        slot().chats.push(makeChat('A-c3'))
        flushSync()
        expect(tracker.chats?.get('A')).toBe(WHOLE)
        slot().chats[1].message[0].data = 'edited'
        flushSync()
        expect(tracker.chats?.get('A')).toBe(WHOLE)
    })

    test('T7 a chat replaced in its slot, and the chats array replaced, make the character WHOLE', () => {
        mount()
        slot().chats[1] = makeChat('A-new')
        flushSync()
        expect(tracker.chats?.get('A')).toBe(WHOLE)
        tracker.chats = new Map()
        slot().chats = [makeChat('A-x'), makeChat('A-y')]
        flushSync()
        expect(tracker.chats?.get('A')).toBe(WHOLE)
    })

    test('T7 a contained throw in one chat still names that chat', async () => {
        let armed = false
        const chars = [makeChar('A'), makeChar('B')]
        chars[0].chats[2].message[0] = bombMessage(() => armed)
        mount(chars)
        swallowReports()
        armed = true
        slot().chats[2].message[0].data = 'edited while armed'
        flushSync()
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
        expectSet('A', [slot().chats[2]])
    })

    test('T7 a family whose chat has no key notes no part: the character is WHOLE', () => {
        noKey.on = true
        mount()
        slot().chats[1].message[0].data = 'edited'
        flushSync()
        expect(tracker.chats?.get('A')).toBe(WHOLE)
    })

    test('T7 a selection change is view evidence and leaves the ledger without an entry for the new character', () => {
        mount()
        selectedCharID.set(1)
        flushSync()
        expect(tracker.evidence?.get('B')).toBe('view')
        expect(tracker.chats?.has('B') ?? false).toBe(false)
    })
})