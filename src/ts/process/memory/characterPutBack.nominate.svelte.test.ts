/**
 * `nominateForPutBack` over the store2 put-back engine (T5-N31). The rig is the one of
 * `../tests/characterPutBackStore2.svelte.test.ts`: the real engine, load records, keep-set, busy registry and save marks
 * over a reactive `DBState`; the residency's verdict and the save loop's commit are stand-ins (`commit()` runs the
 * callbacks as the loop does after an iteration committed).
 *
 * Labels: new behaviour. The answers are pinned by their own tests; the swap through a nomination and the keep-set
 * rule are the ones whose removal turns a test red (M19 no nomination, M32 nomination ignores the keep-set).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    commits: [] as Array<() => void>,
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

import { DBState, selectedCharID } from 'src/ts/stores.svelte'
import { findChaIdHolders, resetRetainedForTest, retainOnLoad } from 'src/ts/process/coldRetained'
import { nominateForPutBack, resetPutBackForTest, startCharacterPutBack } from './characterPutBack'
import { resetBusyActionsForTest } from './busyActions'
import { noteRestoredBytes, resetRestoredBytesForTest } from './restoredBytes'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { Residency } from 'src/ts/storage/store2/residency'
import { registerResidency, resetResidencyForTest } from 'src/ts/storage/store2/residencyActive'
import type { toSaveType } from 'src/ts/storage/risuSave'

type Slot = Database['characters'][number]

let stop: (() => void) | null = null

/** A residency whose verdict is always clean and whose stub is the entry's identity with the live slot's carried fields. */
const residency: Residency = {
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
    verdict: () => 'clean',
    moduleVerdict: () => ({ verdict: 'unknown' }),
    stubFor: (slot) => {
        const chaId = String((slot as { chaId?: unknown }).chaId)
        return { chaId, name: slot.name, type: 'character', coldstorage: `u-${chaId}`, chatPage: 0 } as never
    },
}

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

function stubOf(source: Slot): Slot {
    return { chaId: source.chaId, name: source.name, type: source.type, coldstorage: `u-${source.chaId}`, chats: [] } as unknown as Slot
}

const sourcesById = new Map<string, Slot>()

function archiveAll(sources: Slot[], dbExtra: Record<string, unknown> = {}): void {
    DBState.db = {
        formatversion: 5,
        archiveCharacters: true,
        plugins: [],
        characters: sources.map(stubOf),
        ...dbExtra,
    } as unknown as Database
    sourcesById.clear()
    for (const source of sources) {
        sourcesById.set(source.chaId, source)
    }
}

const slot = (chaId: string): Slot => DBState.db.characters[findChaIdHolders(chaId)[0]]
const isStub = (chaId: string): boolean => typeof slot(chaId).coldstorage === 'string'

/** What the load path does: installs the full character in the stub's slot and records the load. */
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

function commit(): void {
    for (const callback of h.commits.splice(0)) {
        callback()
    }
}

beforeEach(() => {
    h.commits.length = 0
    resetRetainedForTest()
    resetPutBackForTest()
    resetBusyActionsForTest()
    resetRestoredBytesForTest()
    resetCharacterSaveMarksForTest()
    resetResidencyForTest()
    registerResidency(residency)
    selectedCharID.set(-1)
    const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
    installCharacterSaveMarks({ tracker, schedule: vi.fn() })
    vi.spyOn(console, 'debug').mockImplementation(() => { })
})

afterEach(() => {
    stop?.()
    stop = null
    resetResidencyForTest()
    vi.restoreAllMocks()
})

describe('T5-N31 nominateForPutBack answers', () => {
    test('not-running on a page with no residency', () => {
        archiveAll([fullCharacter('A'), fullCharacter('B')])
        stop = startCharacterPutBack()
        open('B')
        load('A')
        resetResidencyForTest()

        expect(nominateForPutBack('A')).toBe('not-running')
        expect(h.commits).toHaveLength(0)
    })

    test('not-running when archiving is off or the database is below the block format version', () => {
        archiveAll([fullCharacter('A'), fullCharacter('B')], { archiveCharacters: false })
        stop = startCharacterPutBack()
        open('B')
        load('A')
        expect(nominateForPutBack('A')).toBe('not-running')

        DBState.db.archiveCharacters = true
        DBState.db.formatversion = 4
        expect(nominateForPutBack('A')).toBe('not-running')
    })

    test('gone for an id no character holds and for an id two characters hold', () => {
        archiveAll([fullCharacter('A'), fullCharacter('B')])
        stop = startCharacterPutBack()
        open('B')
        load('A')

        expect(nominateForPutBack('nobody')).toBe('gone')

        DBState.db.characters.push(fullCharacter('A'))
        expect(nominateForPutBack('A')).toBe('gone')
        expect(h.commits).toHaveLength(0)
    })

    test('not-loaded for a stub and for a full character this session did not load', () => {
        archiveAll([fullCharacter('A'), fullCharacter('B')])
        stop = startCharacterPutBack()
        open('B')

        expect(nominateForPutBack('A')).toBe('not-loaded')

        DBState.db.characters.push(fullCharacter('Created'))
        expect(nominateForPutBack('Created')).toBe('not-loaded')
        expect(h.commits).toHaveLength(0)
    })

    test('kept for the selected character and for the previous selection', () => {
        archiveAll([fullCharacter('A'), fullCharacter('B')])
        stop = startCharacterPutBack()
        open('A')
        open('B')

        expect(nominateForPutBack('B')).toBe('kept')
        expect(nominateForPutBack('A')).toBe('kept')
        commit()
        expect(isStub('A')).toBe(false)
        expect(isStub('B')).toBe(false)
    })
})

describe('T5-N31 a nominated character', () => {
    test('is a candidate and goes back to its stub at the next commit; without a nomination it stays loaded', () => {
        archiveAll([fullCharacter('A'), fullCharacter('B'), fullCharacter('C')])
        stop = startCharacterPutBack()
        open('B')
        // A loaded for a write is outside the selection, so no selection change made it a candidate.
        load('A')
        load('C')
        commit()
        expect(isStub('A')).toBe(false)
        expect(isStub('C')).toBe(false)

        expect(nominateForPutBack('A')).toBe('nominated')
        expect(h.commits).toHaveLength(1)
        commit()

        expect(isStub('A')).toBe(true)
        expect(isStub('C')).toBe(false)
        expect(isStub('B')).toBe(false)
    })

    test('selected before the commit, it is not swapped', () => {
        archiveAll([fullCharacter('A'), fullCharacter('B'), fullCharacter('C')])
        stop = startCharacterPutBack()
        open('B')
        load('A')
        expect(nominateForPutBack('A')).toBe('nominated')

        selectedCharID.set(findChaIdHolders('A')[0])
        selectedCharID.set(findChaIdHolders('C')[0])
        commit()
        // A is the previous selection now, and the keep-set holds it.
        expect(isStub('A')).toBe(false)
    })
})
