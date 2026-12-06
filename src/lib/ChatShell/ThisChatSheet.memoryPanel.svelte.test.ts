// @vitest-environment happy-dom

/**
 * The memory panel opener shared by the sheet's memory row and `/memory` (slash stage S3a): which panel each
 * engine opens, and that an engine with no panel opens nothing and says so.
 */

import { beforeEach, describe, expect, test, vi } from 'vitest'

const modalSet = vi.hoisted(() => vi.fn())
const hypaV2Alert = vi.hoisted(() => vi.fn())
const dbBox = vi.hoisted(() => ({ db: {} as Record<string, unknown> }))

vi.mock(import('../../ts/alert'), () => ({
    showHypaV2Alert: hypaV2Alert,
}) as unknown as typeof import('../../ts/alert'))
vi.mock(import('../../ts/stores.svelte'), () => ({
    get DBState() { return dbBox },
    hypaV3ModalOpen: { set: modalSet },
}) as unknown as typeof import('../../ts/stores.svelte'))

import { openMemoryPanel } from '../../ts/process/memory/memoryPanel'
import type { Chat, character } from '../../ts/storage/database.svelte'

const owner = {} as character
let chat: Chat

beforeEach(() => {
    modalSet.mockClear()
    hypaV2Alert.mockClear()
    chat = { id: 'chat-a', message: [] } as unknown as Chat
    dbBox.db = {}
})

describe('openMemoryPanel', () => {
    test('reproducer: ChroMemory opens the modal even when a legacy flag is set', () => {
        dbBox.db = { ltmEngine: true, hypav2: true }
        expect(openMemoryPanel(owner, chat)).toBe(true)
        expect(modalSet).toHaveBeenCalledWith(true)
        expect(hypaV2Alert).not.toHaveBeenCalled()
    })

    test('reproducer: HypaV2 seeds its data and shows the alert', () => {
        dbBox.db = { hypav2: true }
        expect(openMemoryPanel(owner, chat)).toBe(true)
        expect(chat.hypaV2Data).toEqual({ lastMainChunkID: 0, mainChunks: [], chunks: [] })
        expect(hypaV2Alert).toHaveBeenCalledTimes(1)
    })

    test('reproducer: HypaV3 opens the modal', () => {
        dbBox.db = { hypaV3: true }
        expect(openMemoryPanel(owner, chat)).toBe(true)
        expect(modalSet).toHaveBeenCalledWith(true)
    })

    test('reproducer: an engine with no panel opens nothing and returns false', () => {
        dbBox.db = {}
        expect(openMemoryPanel(owner, chat)).toBe(false)
        expect(modalSet).not.toHaveBeenCalled()
        expect(hypaV2Alert).not.toHaveBeenCalled()
    })
})
