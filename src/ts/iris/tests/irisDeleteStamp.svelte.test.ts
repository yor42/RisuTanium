// @vitest-environment jsdom
/**
 * The delete stamp against a real store2 put-back and load: the live character is stamped as it is (never passed through the
 * codec first), saved by the real encoder, put back as the stub of its entry, loaded again by the real restore-for-write and
 * stamped again. Only the database store is a double.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Record<string, unknown> })
    return { DBState: state, selectedCharID: writable(-1), selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))

import { DBState } from 'src/ts/stores.svelte'
import type { Database, character } from 'src/ts/storage/database.svelte'
import { restoreArchivedForWriteQuiet } from 'src/ts/process/coldCharacterAccess'
import { createMemoryBackend } from 'src/ts/storage/store2/backend'
import { assembleDatabase, stubFromEntry } from 'src/ts/storage/store2/codec'
import { previousOfTree } from 'src/ts/storage/store2/previousOfTree'
import { createResidency } from 'src/ts/storage/store2/residency'
import { registerResidency, resetResidencyForTest } from 'src/ts/storage/store2/residencyActive'
import { createSaveEncoder } from 'src/ts/storage/store2/saveEncoder'
import { readTreeBytes } from 'src/ts/storage/store2/treeBytes'
import { createClock, seedTree, testEnv } from 'src/ts/storage/tests/store2SaveKit'
import { buildSmall, fakeLists, seededEnv } from 'src/ts/storage/tests/store2/codecFixtures'
import { characterStamp } from '../irisDeleteStamp'

type Row = Record<string, unknown>

afterEach(() => {
    resetResidencyForTest()
})

/** A live character as the running app can hold one: streaming state on a chat, a render counter, an empty `alt` list, no default for `bias`. */
function liveCharacter(): Row {
    return {
        type: 'character', chaId: 'C', name: 'Cee', desc: 'd0', firstMessage: 'f0', chatPage: 0, reloadKeys: 3,
        globalLore: [], customscript: [], viewScreen: 'none', emotionImages: [], lastInteraction: 100,
        chats: [{ id: 'C-chat', message: [{ role: 'char', data: 'hello', time: 1 }], note: '', name: '', localLore: [], isStreaming: true, activeStreamingDisplayOptimizationMode: undefined, alt: [] }],
    }
}

/** Saves `live` with the real encoder, boots the saved tree with every character a stub, and installs that database. */
async function putBack(live: Row): Promise<void> {
    const memory = createMemoryBackend()
    const env = testEnv(createClock(), 4242)
    const db = buildSmall(1) as unknown as Row
    db.characters = [live]
    db.characterOrder = ['C']
    db.archiveCharacters = true
    const seeded = await seedTree(memory, db as unknown as Database, env, fakeLists)
    const read = await readTreeBytes(memory, seeded.manifestKey, { resident: () => new Set() })
    if (read.status !== 'ok') {
        throw new Error(`The seeded tree read ${read.status}.`)
    }
    const booted = assembleDatabase(read.tree.manifest, read.tree.source, { character: (entry) => stubFromEntry(entry) })
    const encoder = createSaveEncoder({ previous: previousOfTree(read.tree), lists: fakeLists, env: seededEnv(77), now: () => 1 })
    registerResidency(createResidency({ backend: memory, context: { lists: fakeLists, env: seededEnv(77), encoder } }))
    ;(DBState as unknown as { db: unknown }).db = booted
}

describe('T18 (b) the stamp of a character that was only put back and loaded again', () => {
    test('equals the stamp of the live character, and differs after one new message', async () => {
        const live = liveCharacter()
        const before = characterStamp(live as unknown as character)
        await putBack(live)
        expect(DBState.db.characters[0].coldstorage).toBeTruthy()
        const restored = await restoreArchivedForWriteQuiet('C')
        expect(restored.status).toBe('ready')
        const loaded = DBState.db.characters[0] as unknown as Row
        expect(loaded.bias).toEqual([])
        expect('reloadKeys' in loaded).toBe(false)
        expect(characterStamp(loaded as unknown as character)).toBe(before)

        ;(loaded.chats as Array<{ message: unknown[] }>)[0].message.push({ role: 'user', data: 'more', time: 2 })
        expect(characterStamp(loaded as unknown as character)).not.toBe(before)
    })

    test('last use and trash time are left out, and the live character is not written', () => {
        const live = liveCharacter()
        const copy = structuredClone(live)
        const stamp = characterStamp(live as unknown as character)
        expect(live).toEqual(copy)
        expect('bias' in live).toBe(false)
        expect(characterStamp({ ...live, lastInteraction: 999, trashTime: 7 } as unknown as character)).toBe(stamp)
        expect(characterStamp({ ...live, desc: 'd1' } as unknown as character)).not.toBe(stamp)
    })
})
