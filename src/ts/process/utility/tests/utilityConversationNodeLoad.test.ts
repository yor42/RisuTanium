// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

/**
 * Where there is no window (the Node server, Node tests), loading the Utility conversation module starts no load of the
 * notification probes. The probes read the window as they load, so such a load rejects; its rejection settles whenever the module
 * loader reaches it, which in a Node test can land in a later test. Regression reproducer: red while the module starts that load
 * unconditionally. The other mocks close the module's static graph, which reaches the window through modules outside this test.
 */
const probes = vi.hoisted(() => ({ loads: 0 }))
vi.mock('../schedules/pageCanNotify', () => {
    probes.loads += 1
    return { canNotify: () => ({ ok: false, reason: 'host' }) }
})
vi.mock('../../request/request', () => ({ requestChatDataMain: vi.fn() }))
vi.mock('../../../storage/tauriByteTransport', () => ({ isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} } }))
vi.mock('../../../globalApi.svelte', () => ({ requestSaveNow: () => {} }))
vi.mock('../runServerTools', () => ({ listWorkspaceServerTools: async () => ({ tools: [], notices: [] }) }))
vi.mock('../../mcp/runServerClients', () => ({ endRunServerClients: () => {} }))
vi.mock('../../../tokenizer', () => ({ tokenizeNum: async () => [1] }))
vi.mock('../../mcp/toolAudit', () => ({ flushAudit: async () => {} }))
vi.mock('../../../model/modellist', async () => {
    const types = await import('../../../model/types')
    return { LLMFormat: types.LLMFormat, getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }), isResolvedModelId: () => true }
})

describe('utilityConversation in a context without a window', () => {
    it('starts no load of the notification probes', async () => {
        expect(typeof window).toBe('undefined')
        const module = await import('../utilityConversation.svelte')
        expect(module.utilityConversation).toBeDefined()
        await vi.dynamicImportSettled()
        expect(probes.loads).toBe(0)
    })
})
