// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

/**
 * Loading the Utility conversation module reaches no speech module, statically or lazily at load: the Node server and the
 * Node tests load it without the player, the adapters or the voice store. Compatibility guard (passes before the final-reply
 * observer and after); the scratch mutant that adds a static speech import turns it red. Every file of the speech directory
 * is replaced by a loader that records its path, so a load through any other module of the graph is caught too. The other
 * mocks close the module's static graph, which reaches the window through modules outside this test.
 */
const loaded = vi.hoisted(() => [] as string[])
vi.mock('../../request/request', () => ({ requestChatDataMain: vi.fn() }))
vi.mock('../../../storage/tauriByteTransport', () => ({ isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} } }))
vi.mock('../../../globalApi.svelte', () => ({ requestSaveNow: () => {} }))
vi.mock('../runServerTools', () => ({ listWorkspaceServerTools: async () => ({ tools: [], notices: [] }) }))
vi.mock('../../mcp/runServerClients', () => ({ endRunServerClients: () => {} }))
vi.mock('../../../tokenizer', () => ({ tokenizeNum: async () => [1] }))
vi.mock('../../mcp/toolAudit', () => ({ flushAudit: async () => {} }))
vi.mock('../schedules/pageCanNotify', () => ({ canNotify: () => ({ ok: false, reason: 'host' }) }))
vi.mock('../../../model/modellist', async () => {
    const types = await import('../../../model/types')
    return { LLMFormat: types.LLMFormat, getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }), isResolvedModelId: () => true }
})

const speechFiles = Object.keys(import.meta.glob(['../speech/**/*.ts', '!../speech/**/tests/**', '!../speech/**/*.test.ts']))

describe('utilityConversation and the speech modules', () => {
    it('loads no module of the speech directory', async () => {
        expect(typeof window).toBe('undefined')
        expect(speechFiles.length).toBeGreaterThan(0)
        for (const file of speechFiles) {
            vi.doMock(file, () => {
                loaded.push(file)
                return {}
            })
        }

        const module = await import('../utilityConversation.svelte')
        await vi.dynamicImportSettled()

        expect(module.subscribeFinalReplies).toBeTypeOf('function')
        expect(loaded).toEqual([])
    })
})
