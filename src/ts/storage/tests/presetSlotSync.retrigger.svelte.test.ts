// @vitest-environment jsdom
// The slot sync of the active preset (#150) runs inside the save pass, just before the snapshot. The slot write it makes
// must reach the same pass's snapshot, and must not make the preset effect request a second pass once the first pass has
// taken its marks. The harness is the real preset effect (registerDbChangeEffects), the real hook, and the real
// takeStore2Snapshot in the loop's own order: the hook and the snapshot run back to back with no await between them,
// effects flush afterwards. The scheduler and the committer are not modelled.
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'

vi.mock(import('../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
    } as unknown as typeof import('../../stores.svelte')
})

vi.mock(import('../../globalApi.svelte'), () => ({
    downloadFile: vi.fn(),
    saveAsset: vi.fn(),
    readImage: vi.fn(),
}) as unknown as typeof import('../../globalApi.svelte'))

import { DBState } from '../../stores.svelte'
import { presetFromWorkingSettings, type Database, type WorkingPresetSource } from '../database.svelte'
import { registerDbChangeEffects } from '../dbChangeEffects.svelte'
import { resetPresetSlotSyncForTests, syncActivePresetSlot, watchActivePreset } from '../presetSlotSync.svelte'
import { runBeforeSnapshot, takeStore2Snapshot, type Store2Snapshot } from '../store2/saveLoop'
import type { toSaveType } from '../risuSave'

type Plain = Record<string, unknown>

const asDb = (value: Plain): Database => value as unknown as Database
const asWorking = (value: Plain): WorkingPresetSource => value as unknown as WorkingPresetSource

function workingOf(): Plain {
    return {
        apiType: 'a', mainPrompt: 'm0', jailbreak: 'j0', globalNote: 'g0', temperature: 70, top_p: 0.9, top_k: 5,
        maxContext: 4000, maxResponse: 300, aiModel: 'model', subModel: 'sub', ooba: { a: 1 }, presetRegex: [],
        reasoningEffort: 1, thinkingType: 'budget', verbosity: 1,
        doNotChangeSeperateModels: false, doNotChangeFallbackModels: false, disableSeperateParameterChangeOnPresetChange: false,
        presetFieldLocks: [],
        modules: [], loadouts: [], plugins: [], pluginCustomStorage: {}, characters: [],
    }
}

function makeDb(): Plain {
    const working = workingOf()
    const first = { ...presetFromWorkingSettings(asWorking(working), 'A', ''), id: 'id-a' }
    const second = { ...presetFromWorkingSettings(asWorking(working), 'B', ''), id: 'id-b', mainPrompt: 'second' }
    return { ...working, botPresets: [first, second], botPresetsId: 0 }
}

const db = (): Plain => DBState.db as unknown as Plain
const slotOf = (index: number): Plain => (db().botPresets as Plain[])[index]

let stopEffects: (() => void) | null = null

afterEach(() => {
    stopEffects?.()
    stopEffects = null
    resetPresetSlotSyncForTests()
})

interface Rig {
    tracker: toSaveType
    /** Arguments of every markChanged call the preset effect and its siblings made. */
    marks: boolean[]
    /** One save pass in the loop's order: the hook (when installed), then the snapshot; nothing flushes in between. */
    pass(withHook: boolean): Store2Snapshot
    /** The same pass with the hook run through the loop's own seam, so the flag it returns reaches the tracker. */
    passViaSeam(): Store2Snapshot
}

function start(): Rig {
    resetPresetSlotSyncForTests()
    DBState.db = asDb(makeDb())
    const tracker: toSaveType = {
        character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false,
    }
    const marks: boolean[] = []
    stopEffects = $effect.root(() => {
        registerDbChangeEffects({ tracker, markChanged: (markDirty) => { marks.push(markDirty) } })
        watchActivePreset()
    })
    flushSync()
    tracker.botPreset = false
    marks.length = 0
    const port = { tracker, reloadFlag: { state: false }, snapshotTaken: () => { }, contentState: () => ({ unsaved: true, marks: 0 }) }
    return {
        tracker,
        marks,
        pass(withHook) {
            if (withHook) {
                syncActivePresetSlot()
            }
            return takeStore2Snapshot(port)
        },
        passViaSeam() {
            runBeforeSnapshot({ tracker, beforeSnapshot: () => syncActivePresetSlot() })
            return takeStore2Snapshot(port)
        },
    }
}

/** A working-field edit as the settings UI makes it, and the flush that precedes the debounced pass. */
function editWorkingField(rig: Rig): void {
    db().temperature = 80
    flushSync()
    rig.tracker.botPreset = false
    rig.marks.length = 0
}

describe('slot sync does not request a second pass', () => {
    test('A reproducer: after the pass took its marks, the hook leaves no dirty mark and no request behind', () => {
        const rig = start()
        editWorkingField(rig)
        rig.pass(true)
        flushSync()
        const extraRequests = rig.marks.filter((markDirty) => markDirty).length
        console.log(`A: slot temperature=${String(slotOf(0).temperature)} extra requests=${extraRequests} botPreset after flush=${String(rig.tracker.botPreset)}`)
        expect(slotOf(0).temperature).toBe(80)
        expect(extraRequests).toBe(0)
        expect(rig.marks.length).toBe(0)
        expect(rig.tracker.botPreset).toBe(false)
    })

    test('B guard: the same edit with no hook installed leaves no request behind (passes before and after a fix)', () => {
        const rig = start()
        editWorkingField(rig)
        rig.pass(false)
        flushSync()
        const extraRequests = rig.marks.filter((markDirty) => markDirty).length
        console.log(`B: slot temperature=${String(slotOf(0).temperature)} extra requests=${extraRequests} botPreset after flush=${String(rig.tracker.botPreset)}`)
        expect(slotOf(0).temperature).toBe(70)
        expect(extraRequests).toBe(0)
        expect(rig.tracker.botPreset).toBe(false)
    })

    test('C guard: an in-place slot mutation outside a pass still marks the preset block dirty (passes before and after a fix)', () => {
        const rig = start()
        slotOf(1).name = 'renamed'
        flushSync()
        expect(rig.tracker.botPreset).toBe(true)
        expect(rig.marks).toContain(true)
    })

    test('D the pass whose sync wrote carries the preset flag in its snapshot, through the loop seam', () => {
        const rig = start()
        editWorkingField(rig)
        const snapshot = rig.passViaSeam()
        console.log(`D: snapshot toSave.botPreset=${String(snapshot.toSave.botPreset)} slot temperature=${String(slotOf(0).temperature)}`)
        expect(slotOf(0).temperature).toBe(80)
        expect(snapshot.toSave.botPreset).toBe(true)
    })

    test('D2 guard: a pass whose sync wrote nothing leaves the preset flag as it was (new-rule guard: needs the runBeforeSnapshot seam, which the base lacks)', () => {
        const rig = start()
        const snapshot = rig.passViaSeam()
        expect(snapshot.toSave.botPreset).toBe(false)
    })
})

describe('changes after the sync write still mark', () => {
    /** The pass that makes the echo, and the flush that runs the preset effect on it; that flush makes no mark. */
    function echoRun(): Rig {
        const rig = start()
        editWorkingField(rig)
        rig.pass(true)
        flushSync()
        expect(rig.marks.length).toBe(0)
        rig.tracker.botPreset = false
        return rig
    }

    test('E1 guard: another slot mutated after the echo run marks (new-rule guard: fails on the base at the echo-run precondition, the post-echo assertion holds before and after)', () => {
        const rig = echoRun()
        slotOf(1).name = 'x'
        flushSync()
        expect(rig.marks).toContain(true)
        expect(rig.tracker.botPreset).toBe(true)
    })

    test('E3 guard: the active slot other key mutated after the echo run marks (new-rule guard: fails on the base at the echo-run precondition, the post-echo assertion holds before and after)', () => {
        const rig = echoRun()
        slotOf(0).name = 'x'
        flushSync()
        expect(rig.marks).toContain(true)
        expect(rig.tracker.botPreset).toBe(true)
    })

    test('E1b guard: a flush that holds the sync write and another slot edit marks (passes before and after a fix)', () => {
        const rig = start()
        editWorkingField(rig)
        rig.pass(true)
        slotOf(1).name = 'same-flush'
        flushSync()
        expect(rig.marks).toContain(true)
        expect(rig.tracker.botPreset).toBe(true)
    })

    test('E4 guard: the echo is one-shot; a later edit that equals the echoed value marks again (new-rule guard: fails on the base at the echo-run precondition, the post-echo assertion holds before and after)', () => {
        const rig = echoRun()
        slotOf(0).temperature = 90
        flushSync()
        expect(rig.marks).toContain(true)
        rig.marks.length = 0
        slotOf(0).temperature = 80
        flushSync()
        expect(rig.marks).toContain(true)
    })

    test('E2 guard: an id switch in the same flush as the sync write marks, though the list equals the fingerprint (passes before and after a fix)', () => {
        const rig = start()
        editWorkingField(rig)
        rig.pass(true)
        db().botPresetsId = 1
        flushSync()
        expect(rig.marks).toContain(true)
        expect(rig.tracker.botPreset).toBe(true)
    })

    test('E5a guard: the id switch right after the echo run marks, so the effect kept reading the id (new-rule guard: fails on the base at the echo-run precondition, the post-echo assertion holds before and after)', () => {
        const rig = echoRun()
        db().botPresetsId = 1
        flushSync()
        expect(rig.marks).toContain(true)
        expect(rig.tracker.botPreset).toBe(true)
    })

    test('E5b guard: a rename right after the echo run marks, so the effect kept reading the list (new-rule guard: fails on the base at the echo-run precondition, the post-echo assertion holds before and after)', () => {
        const rig = echoRun()
        slotOf(1).name = 'renamed'
        flushSync()
        expect(rig.marks).toContain(true)
        expect(rig.tracker.botPreset).toBe(true)
    })
})
