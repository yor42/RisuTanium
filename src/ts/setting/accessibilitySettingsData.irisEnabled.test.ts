/**
 * The Iris switch seeds and unseeds the built-in assistant. REAL: the `acc.irisEnabled` row, `setSettingValue`, the assistant
 * store, the preset writer and the reconcile it imports on change. MOCKED: the page's stores, the toast and the desktop
 * transport (so the page may use Utility).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ toast: vi.fn() }))

vi.mock('../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../alert', () => ({ alertToast: h.toast, alertConfirm: vi.fn(async () => true), alertError: vi.fn(), alertNormal: vi.fn() }))
vi.mock('../alertPrompts', () => ({ queueNotice: vi.fn() }))
vi.mock('../bootWindow', () => ({ markBootWrite: vi.fn() }))

import type { Database } from '../storage/database.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from '../storage/pageStorageMode'
import { DBState } from '../stores.svelte'
import { createAssistant } from '../process/utility/assistants/assistantStore'
import { conversationGrantsOf, recordConversationGrant } from '../process/mcp/appdata/appDataSessionGrants'
import { accessibilitySettingsItems } from './accessibilitySettingsData'
import type { SettingContext } from './types'
import { setSettingValue } from './utils'

const ID = '0f3c9a52-7d1e-4b8a-9c21-5e6f4a7b8c90'
const PRESET = '6a2d4e81-3b5c-4f97-a0d8-1c2e3f4a5b6d'
const row = accessibilitySettingsItems.find((entry) => entry.id === 'acc.irisEnabled')!
const ctx = {} as SettingContext

type Rows = Array<Record<string, unknown>>
const assistants = (): Rows => (DBState.db.utilityAssistants ?? []) as unknown as Rows
const presets = (): Rows => (DBState.db.taskPresets ?? []) as unknown as Rows

beforeEach(() => {
    h.toast.mockReset()
    setPageStorageMode({ kind: 'store2' })
    DBState.db = { subModel: 'sub-model', seperateModels: {} } as unknown as Database
})
afterEach(() => {
    resetPageStorageModeForTests()
    DBState.db = {} as unknown as Database
})

describe('E2-T1: turning Iris on through the real row', () => {
    test('sets the flag and seeds the record with reads on and the preset with the Iris model, once', async () => {
        setSettingValue(row, true, ctx)
        expect(DBState.db.irisEnabled).toBe(true)
        await vi.waitFor(() => expect(assistants().filter((entry) => entry.id === ID)).toHaveLength(1))
        expect(assistants()[0].readsAppData).toBe(true)
        expect(presets()).toEqual([{ id: PRESET, name: 'Iris', instructions: '', model: 'sub-model' }])
        setSettingValue(row, true, ctx)
        await new Promise((resolve) => setTimeout(resolve, 20))
        expect(assistants()).toHaveLength(1)
        expect(presets()).toHaveLength(1)
    })
})

describe('E2-T16: turning Iris off through the real row', () => {
    test('only the built-in reads go off; a bound conversation and a second assistant stay; on again keeps them off', async () => {
        setSettingValue(row, true, ctx)
        await vi.waitFor(() => expect(assistants()).toHaveLength(1))
        const second = createAssistant({ presetId: PRESET, name: 'Second' }) as { id: string }
        assistants()[1].readsAppData = true
        const conversations = [{ id: 'c-1', record: { mode: 'hybrid', assistantId: ID } }]
        ;(DBState.db as unknown as Record<string, unknown>).utilityConversations = conversations
        const conversationsBefore = JSON.stringify(conversations)

        setSettingValue(row, false, ctx)
        await vi.waitFor(() => expect(assistants()[0].readsAppData).toBe(false))
        expect(DBState.db.irisEnabled).toBe(false)
        expect(assistants()).toHaveLength(2)
        expect(assistants().find((entry) => entry.id === second.id)!.readsAppData).toBe(true)
        expect(assistants()[0]).toEqual({ v: 1, id: ID, presetId: PRESET, name: 'Iris', readsAppData: false, readsEpoch: expect.any(String) })
        expect(JSON.stringify(conversations)).toBe(conversationsBefore)

        setSettingValue(row, true, ctx)
        await new Promise((resolve) => setTimeout(resolve, 20))
        expect(assistants()).toHaveLength(2)
        expect(assistants()[0].readsAppData).toBe(false)
        expect(presets()).toHaveLength(1)
    })
})

describe('E9-T7: turning Iris off ends the built-in\'s conversation-long grants', () => {
    test('the row reaches the assistant setter, so the built-in\'s grants are gone and another assistant\'s stay', async () => {
        setSettingValue(row, true, ctx)
        await vi.waitFor(() => expect(assistants()).toHaveLength(1))
        recordConversationGrant('c-1', ID, 'x', '')
        recordConversationGrant('c-2', 'another-assistant', 'x', '')
        setSettingValue(row, false, ctx)
        await vi.waitFor(() => expect([...conversationGrantsOf('c-1', ID, '')]).toEqual([]))
        expect([...conversationGrantsOf('c-2', 'another-assistant', '')]).toEqual(['x'])
    })
})
