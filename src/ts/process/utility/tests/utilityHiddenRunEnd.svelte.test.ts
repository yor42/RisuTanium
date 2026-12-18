/**
 * #2218: a workspace run stores its settled turn and resolves without waiting for any lazy module. A hidden Android page
 * can be frozen when the reply arrives, and a frozen page may load no chunk until it is shown: anything the run's end
 * awaited after the reply would hold the settled write and the keep-alive release until then. The library reader's
 * import is held here to stand for such a load; the memo clear still runs once the import loads.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => {
    let open: () => void = () => { }
    const gate = new Promise<void>((resolve) => { open = resolve })
    return { request: vi.fn(), gate, open: () => open(), clear: vi.fn() }
})

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
// The factory resolves only when the test opens the gate: until then `import('./library/libraryRead')` does not settle.
vi.mock('../library/libraryRead', () => h.gate.then(() => ({ clearLibraryReadMemo: h.clear })))

import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import { newUtilityConversation, sendUtility, setUtilityWorkspace, utilityConversation } from '../utilityConversation.svelte'
import { getSavedConversation } from '../conversations/conversationStore'

async function flushTasks(): Promise<void> {
    for (let i = 0; i < 20; i++) {
        await new Promise((resolve) => setTimeout(resolve, 0))
    }
}

beforeEach(async () => {
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: 'the reply' })
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
        utilityWorkspaces: [{ id: 'w1', name: 'W', createdAt: 1, files: [{ id: 'f0', path: 'AGENTS.md', text: 'Be brief.', size: 9, mtime: 1 }] }],
    }
    setPageStorageMode({ kind: 'store2' })
    await newUtilityConversation(async () => true)
})

describe('the end of a workspace run', () => {
    test('stores the settled turn and resolves while the library reader cannot load, and clears its memo once it loads', async () => {
        setUtilityWorkspace('w1')
        let resolved = false
        void sendUtility('p1', 'go').then(() => { resolved = true })

        // A send that waits on the held import never resolves, so this times out on that defect.
        await vi.waitFor(() => expect(resolved).toBe(true))

        const last = getSavedConversation(utilityConversation.conversationId)?.turns.at(-1)
        expect({ role: last?.role, state: last?.state, content: last?.content, resolved, cleared: h.clear.mock.calls.length })
            .toEqual({ role: 'assistant', state: 'done', content: 'the reply', resolved: true, cleared: 0 })

        h.open()
        await flushTasks()

        expect(h.clear).toHaveBeenCalledTimes(1)
    })
})
