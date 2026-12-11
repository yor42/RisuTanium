/**
 * `restoreArchivedForWriteQuiet` and the alerting `restoreArchivedForWrite` over the one shared restore-for-write path.
 * The real reader, restore and access functions run over an in-memory page store and a mocked alert; a pass says nothing
 * about a real Tauri or Node server store.
 *
 * Labels: T5-G2 guards (the alerting export keeps its alerts, statuses and result, passing before and after the shared
 * core was split out; the mutant that routes it through the quiet export turns them red) and the quiet-helper tests
 * (new behaviour: no alert on any outcome, and the extra `restoredHere` and `holderRemains` facts).
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { writable } from 'svelte/store'
import { compressSync } from 'fflate'

//#region module mocks

const h = vi.hoisted(() => ({
    units: new Map<string, Uint8Array>(),
    /** Runs while a unit is being read, to change the page the way a concurrent edit would. */
    onRead: null as (() => void) | null,
}))

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: true,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/storage/store/appStore'), async () => {
    const { createForageBackedStore } = await import('src/ts/storage/tests/forageBackedStore')
    const store = createForageBackedStore({
        getItem: async (key) => {
            h.onRead?.()
            return h.units.get(key) ?? null
        },
        setItem: async (key, value) => { h.units.set(key, value) },
        keys: async () => Array.from(h.units.keys()),
        removeItem: async (key) => { h.units.delete(key) },
    })
    return { getAppStore: async () => store } as unknown as typeof import('src/ts/storage/store/appStore')
})

vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { db: {} },
    selectedCharID: writable(-1),
}) as unknown as typeof import('src/ts/stores.svelte'))

vi.mock(import('src/ts/process/index.svelte'), () => ({
    doingChat: writable(false),
}) as unknown as typeof import('src/ts/process/index.svelte'))

vi.mock(import('src/ts/alert'), () => ({
    alertConfirm: vi.fn(async () => true),
    alertError: vi.fn(),
    alertWait: vi.fn(),
    alertClear: vi.fn(),
    waitAlert: vi.fn(async () => {}),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/characters'), () => ({
    characterFormatUpdate: vi.fn(),
}) as unknown as typeof import('src/ts/characters'))

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getCurrentCharacter: vi.fn(),
}) as unknown as typeof import('src/ts/storage/database.svelte'))

vi.mock(import('src/ts/storage/characterSaveMarks'), () => ({
    markCharacterForSave: vi.fn(),
}) as unknown as typeof import('src/ts/storage/characterSaveMarks'))

//#endregion

import { restoreArchivedForWrite, restoreArchivedForWriteQuiet } from './coldCharacterAccess'
import { alertError } from 'src/ts/alert'
import { DBState } from 'src/ts/stores.svelte'
import { language } from 'src/lang'
import type { Database, character } from 'src/ts/storage/database.svelte'

//#region fixtures

const UNIT = 'cold-key-member'
const NAME = 'Member Name'

function encodeUnit(value: unknown): Uint8Array {
    return compressSync(new TextEncoder().encode(JSON.stringify(value)))
}

/** A character as an archive unit stores it: several default fields are absent. */
const STORED = { character: { chaId: 'member', name: NAME, type: 'character', chats: [], desc: 'description' } }

function placeholder(chaId = 'member', key = UNIT): character {
    return {
        type: 'character',
        name: NAME,
        chaId,
        chats: [{ id: `${chaId}-placeholder-chat`, message: [{ time: 1, data: '', role: 'char' }], note: '', name: '', localLore: [] }],
        chatPage: 0,
        firstMsgIndex: 0,
        coldstorage: key,
        coldStoragedChats: [],
    } as unknown as character
}

function installDb(characters: character[]): void {
    DBState.db = { characters } as unknown as Database
}

function slot(index: number): character {
    return DBState.db.characters[index] as unknown as character
}

function alerts(): string[] {
    return vi.mocked(alertError).mock.calls.map((args) => String(args[0]))
}

/** Stores the unit where the node backend keeps archived characters. */
function putUnit(key: string, value: unknown): void {
    h.units.set('coldstorage/' + key, encodeUnit(value))
}

beforeEach(() => {
    h.units.clear()
    h.onRead = null
    vi.mocked(alertError).mockClear()
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    vi.restoreAllMocks()
})

//#endregion

describe('restoreArchivedForWriteQuiet', () => {
    test('restores a stub, fills the defaults, and says it restored here', async () => {
        installDb([placeholder()])
        putUnit(UNIT, STORED)

        const result = await restoreArchivedForWriteQuiet('member')

        expect(result.status).toBe('ready')
        if (result.status !== 'ready') {
            return
        }
        expect(result.index).toBe(0)
        expect(result.restoredHere).toBe(true)
        expect(result.character).toBe(slot(0))
        expect(slot(0).coldstorage).toBeUndefined()
        expect((result.character as character).scenario).toBe('')
        expect(alerts()).toEqual([])
    })

    test('a full holder is returned as it is and was not restored here', async () => {
        const full = { ...placeholder(), coldstorage: undefined } as unknown as character
        installDb([full])

        const result = await restoreArchivedForWriteQuiet('member')

        expect(result).toMatchObject({ status: 'ready', index: 0, restoredHere: false })
        expect((result as { character: unknown }).character).toBe(full)
    })

    test('a refused restore is reported to the caller and shows no alert', async () => {
        const stub = placeholder()
        installDb([stub])

        const result = await restoreArchivedForWriteQuiet('member')

        expect(result).toEqual({ status: 'refused', reason: 'missing' })
        expect(alerts()).toEqual([])
        expect(slot(0)).toBe(stub)
        expect(stub.coldstorage).toBe(UNIT)
    })

    test('a chaId held by two characters is refused as ambiguous with no alert', async () => {
        installDb([placeholder('member', 'cold-key-a'), placeholder('member', 'cold-key-b')])

        const result = await restoreArchivedForWriteQuiet('member')

        expect(result).toEqual({ status: 'refused', reason: 'ambiguous' })
        expect(alerts()).toEqual([])
    })

    test('no holder is gone with no holder remaining', async () => {
        installDb([])

        expect(await restoreArchivedForWriteQuiet('member')).toEqual({ status: 'gone', holderRemains: false })
        expect(alerts()).toEqual([])
    })

    test('a holder deleted during the read is gone with no holder remaining', async () => {
        installDb([placeholder()])
        putUnit(UNIT, STORED)
        h.onRead = () => { DBState.db.characters.splice(0, 1) }

        expect(await restoreArchivedForWriteQuiet('member')).toEqual({ status: 'gone', holderRemains: false })
    })

    test('a holder re-archived under another unit during the read is gone with a holder remaining', async () => {
        const stub = placeholder()
        installDb([stub])
        putUnit(UNIT, STORED)
        h.onRead = () => { stub.coldstorage = 'cold-key-other' }

        expect(await restoreArchivedForWriteQuiet('member')).toEqual({ status: 'gone', holderRemains: true })
        expect(alerts()).toEqual([])
    })
})

describe('T5-G2 restoreArchivedForWrite keeps its alerts and results', () => {
    test('guard: a refused restore alerts once by name and returns failed', async () => {
        const stub = placeholder()
        installDb([stub])

        const result = await restoreArchivedForWrite('member')

        expect(result).toEqual({ status: 'failed', message: language.errors.coldStorageNamedRestoreFailed(NAME) })
        expect(alerts()).toEqual([language.errors.coldStorageNamedRestoreFailed(NAME)])
        expect(slot(0)).toBe(stub)
    })

    test('guard: a chaId held by two characters alerts once by name and returns failed', async () => {
        installDb([placeholder('member', 'cold-key-a'), placeholder('member', 'cold-key-b')])

        const result = await restoreArchivedForWrite('member')

        expect(result).toEqual({ status: 'failed', message: language.errors.coldStorageNamedRestoreFailed(NAME) })
        expect(alerts()).toEqual([language.errors.coldStorageNamedRestoreFailed(NAME)])
    })

    test('guard: a holder still archived after the restore is gone and posts no alert', async () => {
        const stub = placeholder()
        installDb([stub])
        putUnit(UNIT, STORED)
        h.onRead = () => { stub.coldstorage = 'cold-key-other' }

        expect(await restoreArchivedForWrite('member')).toEqual({ status: 'gone' })
        expect(alerts()).toEqual([])
    })

    test('guard: no holder is gone and posts no alert', async () => {
        installDb([])

        expect(await restoreArchivedForWrite('member')).toEqual({ status: 'gone' })
        expect(alerts()).toEqual([])
    })

    test('guard: a stub is restored to the same holder and index with the defaults applied', async () => {
        installDb([placeholder()])
        putUnit(UNIT, STORED)

        const result = await restoreArchivedForWrite('member')

        expect(result).toEqual({ status: 'ready', character: slot(0), index: 0 })
        expect((result as { character: unknown }).character).toBe(slot(0))
        expect(slot(0).scenario).toBe('')
        expect(slot(0).emotionImages).toEqual([])
        expect(alerts()).toEqual([])
    })
})
