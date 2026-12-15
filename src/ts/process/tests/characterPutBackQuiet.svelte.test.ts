/**
 * The put-back of a store2 resident places the entity's own stub inside the hook's quiet scope (`../memory/characterPutBack`).
 * The placement raises no `placed` mark and no view-evidence taint; the put-back's own mark asks for the one pass the
 * callbacks wait for, and the identity tracker is told about the read-back stub in the same task.
 *
 * What is real: the engine, the write hook installed over the reactive `DBState`, `characterSaveMarks` (a tracker records
 * the marks and the taint), `coldRetained`, the restored-bytes counter and the stub (`stubFromEntry(overlayStub(entry, slot))`
 * over an entry of a real `encodeDatabase`). What is a stand-in: the residency's verdict (the test says), the save loop
 * (`afterNextSaveCommit` collects callbacks and `commit()` runs them) and the identity tracker (`markIdentitySeen`).
 *
 * Labels: a "reproducer" (R0a, R0b, R0d) fails on the pre-change put-back. A "guard" passes with or without the quiet
 * scope; G3 also fails on the pre-change put-back, which makes no identity call to throw, and it kills the mutants that
 * drop the try/catch or move the mark below the release.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from 'src/ts/storage/database.svelte'

//#region module mocks

const h = vi.hoisted(() => ({
    commits: [] as Array<() => void>,
    verdicts: new Map<string, 'clean' | 'dirty' | 'unknown'>(),
    seen: [] as Array<{ arg: object, indexAtCall: number }>,
    identityThrows: false,
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    afterNextSaveCommit: (callback: () => void) => { h.commits.push(callback) },
    isSaveClean: () => false,
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock(import('src/ts/process/chatOrigin'), () => ({
    isWriting: () => false,
}) as unknown as typeof import('src/ts/process/chatOrigin'))

vi.mock(import('src/ts/storage/dbChangeEffects.svelte'), async () => {
    const { DBState } = await import('src/ts/stores.svelte')
    return {
        markIdentitySeen: (arg: object) => {
            h.seen.push({ arg, indexAtCall: (DBState.db.characters as object[]).indexOf(arg) })
            if (h.identityThrows) {
                throw new Error('identity tracker fault')
            }
        },
    } as unknown as typeof import('src/ts/storage/dbChangeEffects.svelte')
})

//#endregion

import { DBState, selectedCharID } from 'src/ts/stores.svelte'
import { findChaIdHolders, resetRetainedForTest, retainOnLoad } from 'src/ts/process/coldRetained'
import { resetPutBackForTest, startCharacterPutBack } from 'src/ts/process/memory/characterPutBack'
import { resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { noteRestoredBytes, resetRestoredBytesForTest, restoredBytesOf } from 'src/ts/process/memory/restoredBytes'
import { installCharacterSaveMarks, markDbWrite, resetCharacterSaveMarksForTest, type SaveMarkKind } from 'src/ts/storage/characterSaveMarks'
import { describeDbWriteMark, installDbWriteHook, uninstallDbWriteHook } from 'src/ts/storage/dbWriteHook'
import type { Residency } from 'src/ts/storage/store2/residency'
import { registerResidency, resetResidencyForTest } from 'src/ts/storage/store2/residencyActive'
import type { toSaveType } from 'src/ts/storage/risuSave'
import type { ShardEntry } from 'src/ts/storage/store2/format'
import { encodeDatabase, overlayStub, previousFrom, stubFromEntry } from 'src/ts/storage/store2/codec'
import { dbWithCharacters, fakeLists, seededEnv, type Obj } from 'src/ts/storage/tests/store2/codecFixtures'

type Slot = Database['characters'][number]

let stop: (() => void) | null = null
let tracker: toSaveType
let schedule: ReturnType<typeof vi.fn<(kind?: SaveMarkKind) => void>>
const hookMarks: string[] = []
let sourcesById = new Map<string, Slot>()

function fullCharacter(chaId: string): Slot {
    return {
        chaId,
        name: chaId,
        type: 'character',
        chatPage: 0,
        chats: [{ id: `${chaId}-chat`, message: [{ role: 'char', data: 'hello', time: 1 }], note: '', name: '', localLore: [] }],
        globalLore: [],
        lastInteraction: 100,
    } as unknown as Slot
}

/** The residency stand-in: the verdict is the test's; the stub is the real one, the acknowledged entry overlaid with the slot. */
function residencyOver(sources: Slot[]): Residency {
    const previous = previousFrom(encodeDatabase(
        dbWithCharacters(sources as unknown as Obj[]),
        { env: seededEnv(1), lists: fakeLists, seq: 1, createdAt: 1_700_000_000_000 },
    ))
    const entries = new Map<string, ShardEntry>()
    for (const shard of previous.objects?.shards ?? []) {
        for (const entry of shard.entries) {
            entries.set(entry.u, entry)
        }
    }
    return {
        entryOf: () => null,
        moduleEntryOf: () => null,
        readModule: async () => ({ status: 'error', reason: 'no-entry', error: new Error('unused') }),
        hydrateModule: () => { },
        storedPrintOf: () => null,
        moduleIsStored: () => false,
        readCharacter: async () => ({ status: 'error', error: new Error('unused') }),
        load: async () => ({ status: 'error', error: new Error('unused') }),
        hydrate: () => { },
        installed: () => { },
        flush: () => { },
        verdict: (slot) => h.verdicts.get(String((slot as { chaId?: unknown }).chaId)) ?? 'clean',
        moduleVerdict: () => ({ verdict: 'unknown' }),
        stubFor: (slot) => {
            const chaId = String((slot as { chaId?: unknown }).chaId)
            const u = previous.entities.get(`${chaId}#0`)
            const entry = u === undefined ? undefined : entries.get(u)
            return entry === undefined ? null : stubFromEntry(overlayStub(entry, slot))
        },
    }
}

const slot = (chaId: string): Slot => DBState.db.characters[findChaIdHolders(chaId)[0]]
const isStub = (chaId: string): boolean => typeof slot(chaId).coldstorage === 'string'

/** Stubs of `sources` in the list with the hook live over the reactive `DBState`. */
function arrange(sources: Slot[]): void {
    sourcesById = new Map(sources.map((source) => [source.chaId, source]))
    resetResidencyForTest()
    registerResidency(residencyOver(sources))
    DBState.db = {
        formatversion: 5,
        archiveCharacters: true,
        plugins: [],
        characters: sources.map((source) => ({ chaId: source.chaId, name: source.name, type: source.type, coldstorage: `u-${source.chaId}`, chats: [] })),
    } as unknown as Database
    installDbWriteHook(DBState, {
        selectedChaId: () => undefined,
        sink: (mark) => {
            hookMarks.push(describeDbWriteMark(mark))
            markDbWrite(mark)
        },
        onError: () => { },
    })
}

function load(chaId: string): void {
    const index = findChaIdHolders(chaId)[0]
    DBState.db.characters[index] = JSON.parse(JSON.stringify(sourcesById.get(chaId))) as Slot
    retainOnLoad(DBState.db.characters[index], chaId, `u-${chaId}`)
    noteRestoredBytes(chaId, 100)
}

function open(chaId: string): void {
    load(chaId)
    selectedCharID.set(findChaIdHolders(chaId)[0])
}

/** A, B and C loaded and C selected, with nothing recorded yet; the next commit puts A back. */
function readyToPutBackA(): void {
    arrange([fullCharacter('A'), fullCharacter('B'), fullCharacter('C')])
    stop = startCharacterPutBack()
    open('A')
    open('B')
    open('C')
    hookMarks.length = 0
    tracker.character.length = 0
    tracker.evidenceTainted = false
    schedule.mockClear()
}

function commit(): void {
    for (const callback of h.commits.splice(0)) {
        callback()
    }
}

beforeEach(() => {
    h.commits.length = 0
    h.verdicts.clear()
    h.seen.length = 0
    h.identityThrows = false
    hookMarks.length = 0
    resetRetainedForTest()
    resetPutBackForTest()
    resetBusyActionsForTest()
    resetRestoredBytesForTest()
    resetCharacterSaveMarksForTest()
    selectedCharID.set(-1)
    tracker = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
    schedule = vi.fn<(kind?: SaveMarkKind) => void>()
    installCharacterSaveMarks({ tracker, schedule })
    vi.spyOn(console, 'debug').mockImplementation(() => { })
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    stop?.()
    stop = null
    uninstallDbWriteHook()
    resetCharacterSaveMarksForTest()
    resetResidencyForTest()
    vi.restoreAllMocks()
})

describe('the put-back of a resident places its own stub quietly', () => {
    test('reproducer R0a: the swap raises no placement mark of the hook', () => {
        readyToPutBackA()

        commit()

        expect(isStub('A')).toBe(true)
        expect(hookMarks).not.toContain('newChar:A')
    })

    test('reproducer R0b: the swap does not taint the view evidence', () => {
        readyToPutBackA()

        commit()

        expect(isStub('A')).toBe(true)
        expect(tracker.evidenceTainted).not.toBe(true)
    })

    test('guard R0c: the put-back\'s own mark holds A once and asks for a judged pass (passes before and after)', () => {
        readyToPutBackA()

        commit()

        expect(tracker.character).toEqual(['A'])
        expect(schedule).toHaveBeenCalledWith('judged')
    })

    test('reproducer R0d: the identity tracker is told the read-back stub, found at its slot, in the same task', () => {
        readyToPutBackA()

        commit()

        const index = findChaIdHolders('A')[0]
        expect(h.seen).toHaveLength(1)
        expect(h.seen[0].arg).toBe(DBState.db.characters[index])
        expect(h.seen[0].indexAtCall).toBe(index)
    })

    test('guard G1: with no held probe installed, any other placement still marks and taints (passes before and after)', () => {
        readyToPutBackA()
        commit()
        expect(isStub('A')).toBe(true)
        hookMarks.length = 0
        tracker.evidenceTainted = false

        DBState.db.characters.push(fullCharacter('N'))
        expect(hookMarks).toContain('newChar:N')
        expect(tracker.evidenceTainted).toBe(true)

        hookMarks.length = 0
        tracker.evidenceTainted = false
        // A copy of another slot placed outside any quiet scope is a new character to the hook.
        DBState.db.characters[findChaIdHolders('B')[0]] = JSON.parse(JSON.stringify(slot('B'))) as Slot
        expect(hookMarks).toContain('newChar:B')
        expect(tracker.evidenceTainted).toBe(true)
    })

    test('guard G2: a dirty verdict marks the character, swaps nothing and taints nothing (passes before and after)', () => {
        readyToPutBackA()
        h.verdicts.set('A', 'dirty')

        commit()

        expect(isStub('A')).toBe(false)
        expect(tracker.character).toEqual(['A'])
        expect(tracker.evidenceTainted).not.toBe(true)
        expect(hookMarks).not.toContain('newChar:A')
    })

    test('guard G3: a throwing identity tracker neither loses the mark nor skips the release', () => {
        readyToPutBackA()
        h.identityThrows = true
        expect(restoredBytesOf('A')).toBeGreaterThan(0)

        commit()

        expect(isStub('A')).toBe(true)
        expect(tracker.character).toEqual(['A'])
        expect(schedule).toHaveBeenCalledWith('judged')
        expect(restoredBytesOf('A')).toBe(0)
        expect(console.error).toHaveBeenCalled()
    })

    test('guard G4: a field write on the quiet stub still marks its owner (passes before and after)', () => {
        readyToPutBackA()
        commit()
        expect(isStub('A')).toBe(true)
        hookMarks.length = 0

        slot('A').name = 'x2'

        expect(hookMarks).toContain('char:A')
        expect(slot('A').name).toBe('x2')
    })
})
