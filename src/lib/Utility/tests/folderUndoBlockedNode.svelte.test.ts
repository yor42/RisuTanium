// @vitest-environment jsdom

/**
 * Whether an undo waits for a run (Node workspace W2a): a run bound to an assistant works in that assistant's server folder, whose
 * scope key is the journal's `ws`. (RR) = regression reproducer; (CG) = compatibility guard. The conversation object is the real one.
 */
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => null }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true), alertSelect: vi.fn(async () => '0'), alertToast: vi.fn() }))
vi.mock('src/ts/globalApi.svelte', () => ({ downloadFile: vi.fn(), saveAsset: vi.fn(), loadAsset: vi.fn(), getFileSrc: vi.fn(), readImage: vi.fn() }))
vi.mock('src/ts/util', () => ({ selectMultipleFileObjects: vi.fn(), selectSingleFileObject: vi.fn() }))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: vi.fn() }))

import { utilityConversation } from 'src/ts/process/utility/utilityConversation.svelte'
import { folderUndoBlocked, loadFolderUndoModules } from '../folderUndoRun.svelte'

const ID = '0b6f4f3e-1c1d-4f6e-9d51-3c8d2f6a7b10'
const SCOPE = `assistant:${ID}`

beforeAll(async () => {
    expect(await loadFolderUndoModules()).not.toBeNull()
}, 60000)

afterEach(() => {
    utilityConversation.runId = null
    utilityConversation.workspaceId = null
    utilityConversation.assistantId = null
})

describe('W2-T19 an undo of an assistant scope waits for the assistant run', () => {
    test('(RR) a live run bound to the assistant blocks the undo of its scope', () => {
        utilityConversation.runId = 'r1'
        utilityConversation.assistantId = ID
        expect(folderUndoBlocked(SCOPE)).toBe(true)
    })

    test('(CG) no run: not blocked', () => {
        utilityConversation.assistantId = ID
        expect(folderUndoBlocked(SCOPE)).toBe(false)
    })

    test('(CG) a run of another assistant, or of no assistant, does not block this scope', () => {
        utilityConversation.runId = 'r1'
        utilityConversation.assistantId = '11111111-2222-4333-8444-555555555555'
        expect(folderUndoBlocked(SCOPE)).toBe(false)
        utilityConversation.assistantId = null
        expect(folderUndoBlocked(SCOPE)).toBe(false)
    })

    test('(CG) a workspace run still blocks the workspace by its own id', () => {
        utilityConversation.runId = 'r1'
        utilityConversation.workspaceId = 'ws1'
        expect(folderUndoBlocked('ws1')).toBe(true)
        expect(folderUndoBlocked('ws2')).toBe(false)
    })
})
