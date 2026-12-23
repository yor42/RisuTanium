// @vitest-environment jsdom
/**
 * The toggle trigger of the Iris history import (#2646 E7): switching Iris on seeds the built-in and the import pass runs at
 * once, with no reboot. The real reconcile, the real dynamic import of the pass and the real writer run; the browser store is
 * an in-memory stand-in, and the page's stores, the toast and the notice queue are doubles (as in the built-in Iris tests).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    toast: vi.fn(),
    notice: vi.fn(),
}))

const forage = vi.hoisted(() => ({ values: new Map<string, unknown>(), calls: [] as string[] }))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: async (key: string) => {
                forage.calls.push(`getItem:${key}`)
                return forage.values.has(key) ? structuredClone(forage.values.get(key)) : null
            },
            setItem: async (key: string, value: unknown) => {
                forage.calls.push(`setItem:${key}`)
                forage.values.set(key, structuredClone(value))
            },
            keys: async () => {
                forage.calls.push('keys')
                return [...forage.values.keys()]
            },
        }),
    },
}))
vi.mock('../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../alert', () => ({ alertToast: h.toast, alertConfirm: vi.fn(async () => true), alertError: vi.fn(), alertNormal: vi.fn() }))
vi.mock('../../alertPrompts', () => ({ queueNotice: h.notice }))
vi.mock('../../bootWindow', () => ({ markBootWrite: vi.fn() }))

import type { Database } from 'src/ts/storage/database.svelte'
import { BUILTIN_IRIS_ID } from '../../process/utility/assistants/builtinIris'
import { irisToggled } from '../../process/utility/assistants/builtinIrisReconcile'
import { importedKeyOf, readImportedFrom } from '../../process/utility/conversations/conversationModel'
import { readableConversations, resetConversationWriter } from '../../process/utility/conversations/conversationStore'
import { resetPageStorageModeForTests, setPageStorageMode } from '../../storage/pageStorageMode'
import { DBState } from '../../stores.svelte'
import { saveIrisLines } from '../irisDialogue'
import { setIrisImportSwitchForTests } from '../irisImport'

function page(): void {
    DBState.db = { irisEnabled: true, subModel: 'sub-model', seperateModels: {} } as unknown as Database
}

function importedKeys(): string[] {
    return readableConversations()
        .map((conversation) => importedKeyOf(readImportedFrom(conversation.record)))
        .filter((key): key is string => key !== null)
        .sort()
}

beforeEach(async () => {
    h.toast.mockReset()
    h.notice.mockReset()
    forage.values.clear()
    resetConversationWriter()
    setPageStorageMode({ kind: 'store2' })
    page()
    await saveIrisLines('current_dialogue', [{ speaker: 'You', text: 'hello' }, { speaker: 'Iris', text: 'hi' }])
    await saveIrisLines('dialogue:abc', [{ speaker: 'You', text: 'about abc' }])
    forage.calls.length = 0
})

afterEach(() => {
    setIrisImportSwitchForTests(null)
    resetConversationWriter()
    resetPageStorageModeForTests()
    DBState.db = {} as unknown as Database
})

describe('T11: the toggle starts the pass', () => {
    test('switch on: toggling Iris on seeds the built-in, then the pass imports the buckets with no boot call', async () => {
        setIrisImportSwitchForTests(true)
        expect(DBState.db.utilityAssistants).toBeUndefined()

        irisToggled(true)

        expect((DBState.db.utilityAssistants as unknown as Array<{ id: string }>).map((entry) => entry.id)).toEqual([BUILTIN_IRIS_ID])
        await vi.waitFor(() => expect(importedKeys()).toEqual(['current_dialogue', 'dialogue:abc']))
        expect(readableConversations().every((conversation) => conversation.record.assistantId === BUILTIN_IRIS_ID)).toBe(true)
    })

    test('E8-T2 with the committed switch (no override) the toggle imports both buckets with no reboot', async () => {
        irisToggled(true)

        await vi.waitFor(() => expect(importedKeys()).toEqual(['current_dialogue', 'dialogue:abc']))
        expect((DBState.db.utilityAssistants as unknown as unknown[]).length).toBe(1)
        expect(forage.calls.filter((call) => call.startsWith('setItem:'))).toEqual([])
    })

    test('a toggle with the built-in already present runs the pass again and imports nothing new', async () => {
        setIrisImportSwitchForTests(true)
        irisToggled(true)
        await vi.waitFor(() => expect(importedKeys()).toHaveLength(2))

        irisToggled(true)
        await new Promise((resolve) => setTimeout(resolve, 50))

        expect(importedKeys()).toHaveLength(2)
    })
})
