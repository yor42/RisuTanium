/**
 * The tool rounds per reply over the store2 save and reload. S-T15: the real setter marks the page dirty through the generic
 * top-level change effect of `registerDbChangeEffects` over a `$state` stand-in of `DBState` (no write hook, so a mutation the
 * effect misses would be seen), requests a save, and the value written through the real store2 encoder reads back as 40.
 * S-T14 (compatibility guard, passes with or without the field's own code): the config unit carries the field verbatim, a
 * stored out-of-range or junk value included, because the codec keeps every config-root field it does not partition.
 */
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../database.svelte'
import type { toSaveType } from '../risuSave'
import { registerDbChangeEffects } from '../dbChangeEffects.svelte'

const saves = vi.hoisted(() => ({ count: 0 }))

vi.mock(import('../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
    } as unknown as typeof import('../../stores.svelte')
})

vi.mock(import('../../globalApi.svelte'), () => ({
    requestSaveNow: () => { saves.count += 1 },
}) as unknown as typeof import('../../globalApi.svelte'))

import { DBState } from '../../stores.svelte'
import { readToolRounds, setToolRounds } from '../../process/utility/toolRounds'
import { assembleDatabase, unitMapSource } from '../store2/codec'
import { asDatabase, buildSmall, encodeWith, type Obj } from './store2/codecFixtures'

function makeTracker(): toSaveType {
    return { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
}

function profile(): Database {
    return {
        botPresetsId: 0, botPresets: [], modules: [], loadouts: [], plugins: [], pluginCustomStorage: {}, characters: [], theme: '',
    } as unknown as Database
}

let cleanup: (() => void) | undefined

beforeEach(() => {
    saves.count = 0
})

afterEach(() => {
    cleanup?.()
    cleanup = undefined
})

/** Writes `db` through the real store2 encoder and reads it back the way a reload does. */
function reloaded(db: Database): Obj {
    const tree = encodeWith(db)
    return assembleDatabase(tree.manifest, unitMapSource(tree.units)) as unknown as Obj
}

describe('S-T15 the setter marks the page dirty and the value survives a store2 save and reload', () => {
    test('setToolRounds(40) on a profile without the key marks the page dirty, requests a save, and reloads as 40', () => {
        DBState.db = profile()
        const markChanged = vi.fn()
        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker: makeTracker(), markChanged })
        })
        flushSync()
        markChanged.mockClear()

        expect(setToolRounds(40)).toEqual({ ok: true })
        flushSync()

        expect(markChanged.mock.calls.some((call) => call[0] === true)).toBe(true)
        expect(saves.count).toBe(1)
        const stored = $state.snapshot(DBState.db) as unknown as Obj
        const back = reloaded(asDatabase({ ...(buildSmall(1) as unknown as Obj), archiveCharacters: false, utilityToolRounds: stored.utilityToolRounds }))
        expect(back.utilityToolRounds).toBe(40)
        expect(readToolRounds(back)).toBe(40)
    })
})

describe('S-T14 the config unit carries the field verbatim (compatibility guard)', () => {
    test.each([[40], [400], [40.5], [-3], ['x']])('a stored %s survives the encoder and reads back as stored', (value) => {
        const back = reloaded(asDatabase({ ...(buildSmall(1) as unknown as Obj), archiveCharacters: false, utilityToolRounds: value }))
        expect(back.utilityToolRounds).toBe(value)
    })

    test('an absent field stays absent', () => {
        const back = reloaded(asDatabase({ ...(buildSmall(1) as unknown as Obj), archiveCharacters: false }))
        expect(Object.hasOwn(back, 'utilityToolRounds')).toBe(false)
    })
})
