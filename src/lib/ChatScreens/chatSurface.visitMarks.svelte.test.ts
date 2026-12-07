// @vitest-environment jsdom

/**
 * The chat surface's release decision with the real write hook feeding the visit collector. The page's DBState is the
 * mocked `$state` root, the hook is installed over it before the db is put in, and `registerDbChangeEffects` (flavor E)
 * is the real producer of the settings-level change count. Flavor H installs the hook only, so the count never moves and
 * the collector alone decides.
 *
 * Labels: RR = fails at the base commit for the intended reason (a rebuild where none is wanted), CG = guard that passes
 * before and after, NEW = needs the collector (flavor H has no count source, so the base never rebuilds), LIMIT = a known
 * limitation pinned as is.
 * The install call is identical at the base commit and after the change, so this file runs unchanged at both.
 */
import { flushSync, tick } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../ts/storage/database.svelte'

//#region module mocks

vi.mock(import('../../ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        settingsOpen: writable(false),
        MobileGUI: writable(false),
        ReloadGUIPointer: writable(0),
        ReloadChatPointer: writable({} as Record<number, number>),
    } as unknown as typeof import('../../ts/stores.svelte')
})

// The parser's module-level effect reads selIdState, which this stores mock does not hold; these tests never parse.
vi.mock('../../ts/parser/parser.svelte', () => ({
    hasher: vi.fn((s: string) => s),
    risuChatParser: vi.fn((text: string) => text ?? ''),
    assetRegex: /{{asset:[^}]+}}/g,
}))
vi.mock('../../ts/parser/chatML', () => ({ parseChatML: vi.fn(() => []) }))

//#endregion

import { DBState, ReloadChatPointer, ReloadGUIPointer, selectedCharID, settingsOpen } from '../../ts/stores.svelte'
import { presetFromWorkingSettings, type WorkingPresetSource } from '../../ts/storage/database.svelte'
import { markDbWrite, resetCharacterSaveMarksForTest } from '../../ts/storage/characterSaveMarks'
import type { DbWriteMark } from '../../ts/storage/characterSaveMarks'
import { registerDbChangeEffects } from '../../ts/storage/dbChangeEffects.svelte'
import { installDbWriteHook, uninstallDbWriteHook } from '../../ts/storage/dbWriteHook'
import { resetPresetSlotSyncForTests, syncActivePresetSlot, watchActivePreset } from '../../ts/storage/presetSlotSync.svelte'
import { noteTopLevelChange, resetTopLevelChangesForTests } from '../../ts/storage/topLevelChanges'
import type { toSaveType } from '../../ts/storage/risuSave'
import { studioOpen } from '../../ts/studio/studioOpen'
import { chatSurface, installChatSurface, resetChatSurfaceForTests } from './chatSurface.svelte'
import { setDisplayHandlerProbe } from '../../ts/plugins/displayHandlerProbe'

type Plain = Record<string, unknown>

const db = (): Plain => DBState.db as unknown as Plain
const asWorking = (value: Plain): WorkingPresetSource => value as unknown as WorkingPresetSource

function installDb(): Database {
    const working: Plain = {
        apiType: 'a', mainPrompt: 'm0', jailbreak: 'j0', globalNote: 'g0', temperature: 70, top_p: 0.9, top_k: 5,
        maxContext: 4000, maxResponse: 300, aiModel: 'model', subModel: 'sub', ooba: { a: 1 }, presetRegex: [],
        reasoningEffort: 1, thinkingType: 'budget', verbosity: 1,
        doNotChangeSeperateModels: false, doNotChangeFallbackModels: false, disableSeperateParameterChangeOnPresetChange: false,
        presetFieldLocks: [],
    }
    const first = { ...presetFromWorkingSettings(asWorking(working), 'A', ''), id: 'id-a' }
    const second = { ...presetFromWorkingSettings(asWorking(working), 'B', ''), id: 'id-b', mainPrompt: 'second' }
    return {
        ...working,
        botPresets: [first, second],
        botPresetsId: 0,
        modules: [{ id: 'm0', name: 'Module', lorebook: [] }],
        loadouts: [],
        plugins: [],
        pluginCustomStorage: {},
        personas: [{ name: 'A', note: '' }],
        zoomsize: 100,
        clickToEdit: false,
        hideApiKey: false,
        ollamaModelName: '',
        ollamaCloudModelName: 'cloud',
        customCSS: '',
        modelTools: ['a', 'b'],
        someUnlisted: 1,
        characters: [{
            chaId: 'c0',
            name: 'Char',
            chatPage: 0,
            chats: [{ id: 'chat0', message: [{ role: 'char', data: 'hello' }] }],
        }],
    } as unknown as Database
}

interface Options {
    /** Registers the real save effects, the producer of the settings-level change count. */
    effects?: boolean
    /** Replaces the sink; it runs after `markDbWrite`. */
    sink?: (mark: DbWriteMark) => void
}

let cleanups: Array<() => void> = []

// The hook is module-global: the last installer wins. The fixture installs after every import above, before the db goes in.
function start(options: Options = {}) {
    installDbWriteHook(DBState, {
        sink: (mark) => { markDbWrite(mark); options.sink?.(mark) },
        onError: () => {},
        selectedChaId: () => undefined,
    })
    DBState.db = installDb()
    selectedCharID.set(0)
    if (options.effects) {
        const tracker: toSaveType = {
            character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false,
        }
        cleanups.push($effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged: vi.fn() })
            watchActivePreset()
        }))
    }
    flushSync()
    installChatSurface()
}

async function settle() {
    await tick()
    await tick()
}

async function open() {
    settingsOpen.set(true)
    await settle()
}

async function close() {
    settingsOpen.set(false)
    await settle()
}

/** Runs a whole visit: open, mutate, flush the save effects, close. */
async function visit(mutate: () => void) {
    await open()
    mutate()
    flushSync()
    await close()
}

beforeEach(() => {
    resetChatSurfaceForTests()
    resetTopLevelChangesForTests()
    resetPresetSlotSyncForTests()
    settingsOpen.set(false)
    studioOpen.set(false)
    ReloadGUIPointer.set(0)
    ReloadChatPointer.set({})
})

afterEach(() => {
    for (const stop of cleanups) {
        stop()
    }
    cleanups = []
    uninstallDbWriteHook()
    resetCharacterSaveMarksForTest()
    resetPresetSlotSyncForTests()
    resetChatSurfaceForTests()
    resetTopLevelChangesForTests()
    selectedCharID.set(-1)
    settingsOpen.set(false)
    studioOpen.set(false)
})

describe('an inert visit does not rebuild', () => {
    test('V1 RR toggling clickToEdit and closing rebuilds nothing', async () => {
        start({ effects: true })
        await visit(() => { db().clickToEdit = true })
        expect(chatSurface.hidden).toBe(false)
        expect(chatSurface.rebuildEpoch).toBe(0)
    })

    test('V2 RR inert primitives, in-place arrays, Object.assign and a delete rebuild nothing', async () => {
        start({ effects: true })
        await visit(() => {
            db().ollamaModelName = 'llama'
            ;(db().presetFieldLocks as string[]).push('x')
            ;(db().modelTools as string[]).splice(0, 1)
            Object.assign(db(), { hideApiKey: true })
            delete db().ollamaCloudModelName
        })
        expect(chatSurface.rebuildEpoch).toBe(0)
    })

    test('V6b RR a mirrored preset field toggled with the real slot sync in the visit rebuilds nothing', async () => {
        start({ effects: true })
        await visit(() => {
            db().reasoningEffort = 2
            flushSync()
            syncActivePresetSlot()
        })
        expect(((db().botPresets as Plain[])[0]).reasonEffort).toBe(2)
        expect(chatSurface.rebuildEpoch).toBe(0)
    })

    test('V6b-mismatch CG the same toggle with a second botPresets write in the flush rebuilds', async () => {
        start({ effects: true })
        await visit(() => {
            db().reasoningEffort = 2
            flushSync()
            syncActivePresetSlot()
            ;((db().botPresets as Plain[])[1]).name = 'renamed'
        })
        expect(chatSurface.rebuildEpoch).toBe(1)
    })

    test('V10 RR a reopen before the release keeps the first collector: inert, reopen, close rebuilds nothing', async () => {
        start({ effects: true })
        await open()
        db().clickToEdit = true
        flushSync()
        settingsOpen.set(false)
        settingsOpen.set(true)
        await settle()
        expect(chatSurface.hidden).toBe(true)
        await close()
        expect(chatSurface.rebuildEpoch).toBe(0)
    })

    test('V16 RR a Studio visit with an inert toggle rebuilds nothing', async () => {
        start({ effects: true })
        studioOpen.set(true)
        await settle()
        db().clickToEdit = true
        flushSync()
        studioOpen.set(false)
        await settle()
        expect(chatSurface.hidden).toBe(false)
        expect(chatSurface.rebuildEpoch).toBe(0)
    })
})

describe('a display or unknown change rebuilds once', () => {
    for (const flavor of ['H', 'E'] as const) {
        const options = { effects: flavor === 'E' }
        const label = flavor === 'E' ? 'CG' : 'NEW'

        test(`V3 ${label} ${flavor} a display primitive rebuilds`, async () => {
            start(options)
            await visit(() => { db().customCSS = "z120" })
            expect(chatSurface.rebuildEpoch).toBe(1)
        })

        test(`V3 ${label} ${flavor} customCSS replaced by a snapshot copy rebuilds`, async () => {
            start(options)
            await visit(() => { db().customCSS = $state.snapshot(db().customCSS) + ' ' })
            expect(chatSurface.rebuildEpoch).toBe(1)
        })

        test(`V3 ${label} ${flavor} deleting a display key rebuilds`, async () => {
            start(options)
            await visit(() => { delete db().customCSS })
            expect(chatSurface.rebuildEpoch).toBe(1)
        })
    }

    test('V4 NEW nested display edits rebuild', async () => {
        for (const edit of [
            () => { ((db().personas as Plain[])[0]).name = 'B' },
            () => { (db().personas as Plain[]).push({ name: 'C', note: '' }) },
            () => { (db().personas as Plain[]).splice(0, 1) },
        ]) {
            start()
            await visit(edit)
            expect(chatSurface.rebuildEpoch).toBe(1)
            cleanups.forEach((stop) => stop())
            cleanups = []
            uninstallDbWriteHook()
            resetChatSurfaceForTests()
        }
    })

    test('V5 NEW an unknown key added in the visit rebuilds', async () => {
        start()
        await visit(() => { db().brandNewKey = 1 })
        expect(chatSurface.rebuildEpoch).toBe(1)
    })

    test('V5 NEW a present but unlisted key changed rebuilds', async () => {
        start()
        await visit(() => { db().someUnlisted = 2 })
        expect(chatSurface.rebuildEpoch).toBe(1)
    })

    test('V5 NEW a present but unlisted key deleted rebuilds', async () => {
        start()
        await visit(() => { delete db().someUnlisted })
        expect(chatSurface.rebuildEpoch).toBe(1)
    })

    const bigKeys: Array<[string, () => void]> = [
        ['a preset rename', () => { ((db().botPresets as Plain[])[1]).name = 'renamed' }],
        ['a module leaf', () => { ((db().modules as Plain[])[0]).name = 'Renamed' }],
        ['a loadouts push', () => { (db().loadouts as unknown[]).push({ id: 'l0' }) }],
        ['a plugins push', () => { (db().plugins as unknown[]).push({ name: 'p' }) }],
        ['a plugin storage write', () => { (db().pluginCustomStorage as Plain).k = 'v' }],
        ['botPresetsId', () => { db().botPresetsId = 1 }],
    ]
    for (const [name, mutate] of bigKeys) {
        test(`V6 NEW ${name} rebuilds`, async () => {
            start()
            await visit(mutate)
            expect(chatSurface.rebuildEpoch).toBe(1)
        })
    }

    test('V7 CG an inert and a display write in one visit rebuild once', async () => {
        start({ effects: true })
        await visit(() => {
            db().clickToEdit = true
            db().customCSS = "z120"
        })
        expect(chatSurface.rebuildEpoch).toBe(1)
    })

    test('V7 CG an inert write, a flush, then a display write rebuild once', async () => {
        start({ effects: true })
        await open()
        db().clickToEdit = true
        flushSync()
        db().customCSS = "z120"
        flushSync()
        await close()
        expect(chatSurface.rebuildEpoch).toBe(1)
    })

    test('V9 CG an inert toggle with a reload pointer bump while hidden rebuilds', async () => {
        start()
        await visit(() => {
            db().clickToEdit = true
            ReloadGUIPointer.update((value) => value + 1)
        })
        expect(chatSurface.rebuildEpoch).toBe(1)
    })

    test('V10 CG a display write between the hide and a reopen counts', async () => {
        start({ effects: true })
        await open()
        db().customCSS = "z120"
        flushSync()
        settingsOpen.set(false)
        settingsOpen.set(true)
        await settle()
        await close()
        expect(chatSurface.rebuildEpoch).toBe(1)
    })

    test('V10 CG inert, reopen, display, close rebuilds', async () => {
        start({ effects: true })
        await open()
        db().clickToEdit = true
        flushSync()
        settingsOpen.set(false)
        settingsOpen.set(true)
        await settle()
        db().customCSS = "z120"
        flushSync()
        await close()
        expect(chatSurface.rebuildEpoch).toBe(1)
    })

    test('V11 CG a display write right after the open, before any tick, rebuilds', async () => {
        start({ effects: true })
        settingsOpen.set(true)
        db().customCSS = "z120"
        flushSync()
        await settle()
        await close()
        expect(chatSurface.rebuildEpoch).toBe(1)
    })

    test('V14 NEW a throwing sink on an inert key leaves the visit unclassified and rebuilds', async () => {
        let armed = false
        start({ sink: () => {
            if (armed) {
                armed = false
                throw new Error('sink failure')
            }
        } })
        await open()
        armed = true
        db().clickToEdit = true
        flushSync()
        await close()
        expect(armed).toBe(false)
        expect(chatSurface.rebuildEpoch).toBe(1)
    })

    test('V15 NEW a replaced db rebuilds', async () => {
        start()
        await visit(() => { DBState.db = installDb() })
        expect(chatSurface.rebuildEpoch).toBe(1)
    })

    test('V15 NEW a replaced db inside a Studio visit rebuilds', async () => {
        start()
        studioOpen.set(true)
        await settle()
        DBState.db = installDb()
        flushSync()
        studioOpen.set(false)
        await settle()
        expect(chatSurface.rebuildEpoch).toBe(1)
    })

    test('V16 CG a display edit in either page of a Settings to Studio switch rebuilds once', async () => {
        for (const where of ['settings', 'studio'] as const) {
            cleanups.forEach((stop) => stop())
            cleanups = []
            resetChatSurfaceForTests()
            start({ effects: true })
            await open()
            if (where === 'settings') {
                db().customCSS = "z120"
            }
            else {
                db().clickToEdit = true
            }
            flushSync()
            studioOpen.set(true)
            settingsOpen.set(false)
            await settle()
            expect(chatSurface.hidden).toBe(true)
            if (where === 'studio') {
                db().customCSS = "z120"
                flushSync()
            }
            studioOpen.set(false)
            await settle()
            expect(chatSurface.hidden).toBe(false)
            expect(chatSurface.rebuildEpoch).toBe(1)
            uninstallDbWriteHook()
        }
    })

    test('V18 CG the belt: a count move with no collected key rebuilds', async () => {
        start()
        await visit(() => { noteTopLevelChange() })
        expect(chatSurface.rebuildEpoch).toBe(1)
    })
})

describe('what must not rebuild or leak between visits', () => {
    test('V12 CG an idle visit does not rebuild and the visit after a rebuild visit is idle again', async () => {
        start({ effects: true })
        await visit(() => {})
        expect(chatSurface.rebuildEpoch).toBe(0)
        await visit(() => { db().customCSS = "z120" })
        expect(chatSurface.rebuildEpoch).toBe(1)
        await visit(() => {})
        expect(chatSurface.rebuildEpoch).toBe(1)
    })

    test('V17 CG a hook that is not live leaves the old rule: an inert toggle rebuilds', async () => {
        start({ effects: true })
        uninstallDbWriteHook()
        await visit(() => { db().clickToEdit = true })
        expect(chatSurface.rebuildEpoch).toBe(1)
    })

    test('V18 RR the belt does not fire while an inert key explains the count move', async () => {
        start()
        await visit(() => {
            db().clickToEdit = true
            noteTopLevelChange()
        })
        expect(chatSurface.rebuildEpoch).toBe(0)
    })

    test('V19 RR a write after the release does not leak into the next visit, and visits in a row stay independent', async () => {
        start({ effects: true })
        await visit(() => { db().clickToEdit = true })
        expect(chatSurface.rebuildEpoch).toBe(0)
        db().customCSS = "z130"
        flushSync()
        await visit(() => { db().ollamaModelName = 'x' })
        expect(chatSurface.rebuildEpoch).toBe(0)
        await visit(() => { db().clickToEdit = false })
        expect(chatSurface.rebuildEpoch).toBe(0)
    })

    test('V20 CG character edits in place during the visit rebuild nothing', async () => {
        start()
        await visit(() => {
            const character = (db().characters as Plain[])[0]
            character.name = 'renamed'
            ;((character.chats as Plain[])[0].message as Plain[])[0].data = 'edited'
        })
        expect(chatSurface.rebuildEpoch).toBe(0)
    })

    test('LIMIT a display write made in the same tick before the open is not collected when an inert key is written in the visit', async () => {
        // The collector starts when the surface hides, after the write; its save effect flushes after the hide. With an
        // inert key collected the count move is explained away, so this visit does not rebuild. A known limitation.
        start({ effects: true })
        db().customCSS = "z120"
        settingsOpen.set(true)
        await settle()
        db().clickToEdit = true
        flushSync()
        await close()
        expect(chatSurface.rebuildEpoch).toBe(0)
    })
})

describe('live display keys', () => {
    test('D1 RR changing zoomsize and closing rebuilds nothing', async () => {
        start({ effects: true })
        await visit(() => { db().zoomsize = 120 })
        expect(chatSurface.hidden).toBe(false)
        expect(chatSurface.rebuildEpoch).toBe(0)
    })

    test('D2 RR changing lineHeight with no plugin display handler rebuilds nothing', async () => {
        start({ effects: true })
        setDisplayHandlerProbe(() => false)
        await visit(() => { db().lineHeight = 1.6 })
        expect(chatSurface.rebuildEpoch).toBe(0)
    })

    test('D3 CG changing lineHeight while a plugin display handler exists still rebuilds', async () => {
        start({ effects: true })
        setDisplayHandlerProbe(() => true)
        await visit(() => { db().lineHeight = 1.6 })
        expect(chatSurface.rebuildEpoch).toBe(1)
    })

    test('D4 CG a live key together with a display key that is not live still rebuilds', async () => {
        start({ effects: true })
        setDisplayHandlerProbe(() => false)
        await visit(() => { db().zoomsize = 120; db().customCSS = 'a{}' })
        expect(chatSurface.rebuildEpoch).toBe(1)
    })

    test('D5 CG a probe that was never registered is the safe answer for lineHeight', async () => {
        start({ effects: true })
        await visit(() => { db().lineHeight = 1.6 })
        expect(chatSurface.rebuildEpoch).toBe(1)
    })
})
