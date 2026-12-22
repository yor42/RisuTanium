/**
 * Iris model gate and send for plugin models: `irisModelUnsupported` is false for a registered plugin model (the run is sent
 * without tools), true for an unregistered plugin id and for every other format outside the four tool-loop formats, and
 * `irisModelIsPlugin` tells the panels which notice to show. A plugin run sends `tools: []`, no tool loop, no proposal sink,
 * `blockPlugins: false` and a tool-free prompt, and keeps the interceptor suppression of every Iris run.
 *
 * Drives the real `modellist` registry and the real `irisSession` module. MOCKED: the database holder, the plugin registry
 * module (a plain array that the test fills like `addProvider` does), the request module (each call is recorded and answered by
 * `h.respond`), the prompt, tool list, interceptor suppression, alert and storage modules that `irisSession` imports. Nothing
 * here says anything about a native backend. Synthetic ids only.
 *
 * Labels: R = regression reproducer (fails on the base, where a plugin model is refused), G = compatibility guard (passes
 * before and after).
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { LLMFlags, LLMFormat, LLMProvider, LLMTokenizer } from 'src/ts/model/types'

const h = vi.hoisted(() => ({
    db: {} as Record<string, unknown>,
    plugins: [] as Array<Record<string, unknown>>,
    requests: [] as Array<{ arg: Record<string, unknown>, mode: string, signal: AbortSignal | null }>,
    respond: null as null | ((arg: Record<string, unknown>) => unknown),
    prompts: [] as Array<Record<string, unknown>>,
    suppressed: [] as AbortSignal[],
    errors: [] as string[],
    toolList: vi.fn(async (): Promise<Array<{ name: string }>> => []),
}))

vi.mock('localforage', () => ({
    default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) },
}))
vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: () => h.db }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        get DBState() { return { db: h.db } },
        irisStore: { open: false, view: 'sheet' },
        selIdState: { selId: -1 },
        selectedCharID: writable(-1),
    }
})
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/globalApi.svelte', () => ({ fetchNative: vi.fn(), globalFetch: vi.fn() }))
vi.mock('src/ts/model/modelData/modelDataStore', () => ({
    startModelData: vi.fn(), refreshModelDataNow: vi.fn(), loadProviderLists: vi.fn(), saveProviderLists: vi.fn(),
}))
vi.mock('src/ts/plugins/plugins.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { customProviderStore: writable([]), pluginV2: { providerOptions: new Map(), providers: new Map() } }
})
vi.mock('src/ts/plugins/apiV3/v3.svelte', () => ({ customV3ProviderMetaStore: h.plugins }))
vi.mock('src/ts/process/request/request', () => ({
    requestChatDataMain: vi.fn(async (arg: Record<string, unknown>, mode: string, signal: AbortSignal | null) => {
        h.requests.push({ arg, mode, signal })
        return h.respond ? h.respond(arg) : { type: 'success', result: 'reply' }
    }),
}))
vi.mock('src/ts/process/request/interceptorSuppression', () => ({
    suppressInterceptorsFor: vi.fn((signal: AbortSignal) => { h.suppressed.push(signal) }),
}))
vi.mock('src/ts/process/moduleRefList', () => ({ hasModuleStubs: vi.fn(() => false) }))
vi.mock('src/ts/process/moduleEnsure', () => ({ ensureCurrentModulesOrAlert: vi.fn(async () => true) }))
vi.mock('src/ts/process/mcp/irisclient', () => ({ irisToolList: h.toolList, IRIS_URL: 'iris://test' }))
vi.mock('src/ts/iris', () => ({
    getIrisSystemPrompt: vi.fn(async (context: Record<string, unknown>) => { h.prompts.push(context); return 'SYSTEM' }),
}))
vi.mock('src/ts/alert', () => ({
    alertError: vi.fn((message: string) => { h.errors.push(message) }),
    alertConfirm: vi.fn(async () => true),
}))

import { irisModelIsPlugin, irisModelUnsupported } from '../irisSession.svelte'

/** A registry entry shaped like the one `addProvider` pushes. */
function pluginEntry(name: string): Record<string, unknown> {
    return {
        id: `pluginmodel:::${name}`, name, shortName: name, fullName: name, internalID: `pluginmodel:::${name}`,
        provider: LLMProvider.AsIs, format: LLMFormat.Plugin, flags: [LLMFlags.hasFullSystemPrompt],
        parameters: ['temperature', 'top_p', 'frequency_penalty', 'presence_penalty', 'repetition_penalty', 'min_p', 'top_a', 'top_k', 'thinking_tokens'],
        tokenizer: LLMTokenizer.Unknown,
    }
}

function useModel(subModel: string, otherAx?: string): void {
    h.db = { subModel, seperateModels: otherAx ? { otherAx } : {}, customModels: [] }
}

function useCustom(format: LLMFormat): void {
    h.db = {
        subModel: 'xcustom:::mine', seperateModels: {},
        customModels: [{ id: 'xcustom:::mine', name: 'Mine', internalId: 'mine', format, flags: [], tokenizer: LLMTokenizer.Unknown }],
    }
}

beforeEach(() => {
    h.plugins.length = 0
    h.requests.length = 0
    h.prompts.length = 0
    h.suppressed.length = 0
    h.errors.length = 0
    h.respond = null
    h.toolList.mockClear()
    h.toolList.mockImplementation(async () => [])
})

describe('Iris model gate for plugin models', () => {
    test('T1 R: a registered plugin model in the otherAx slot is sendable and a plugin model', () => {
        h.plugins.push(pluginEntry('probe'))
        useModel('xcustom:::elsewhere', 'pluginmodel:::probe')
        expect(irisModelUnsupported()).toBe(false)
        expect(irisModelIsPlugin()).toBe(true)
    })

    test('T2 R: a registered plugin model reached through the subModel fallback is sendable and a plugin model', () => {
        h.plugins.push(pluginEntry('probe'))
        useModel('pluginmodel:::probe')
        expect(irisModelUnsupported()).toBe(false)
        expect(irisModelIsPlugin()).toBe(true)
    })

    test('Q1-T G: an unregistered plugin model id is unsupported (refused before send) and a plugin model', () => {
        useModel('pluginmodel:::gone')
        expect(irisModelUnsupported()).toBe(true)
        expect(irisModelIsPlugin()).toBe(true)
    })

    test('T7 R: a stored custom model whose format is Plugin is sendable and a plugin model', () => {
        useCustom(LLMFormat.Plugin)
        expect(irisModelUnsupported()).toBe(false)
        expect(irisModelIsPlugin()).toBe(true)
    })

    test('T8 G: an unsupported non-plugin format is unsupported but not a plugin model', () => {
        useCustom(LLMFormat.Horde)
        expect(irisModelUnsupported()).toBe(true)
        expect(irisModelIsPlugin()).toBe(false)
    })

    test('T9a G: a supported model is neither unsupported nor a plugin model', () => {
        useCustom(LLMFormat.OpenAICompatible)
        expect(irisModelUnsupported()).toBe(false)
        expect(irisModelIsPlugin()).toBe(false)
    })
})

describe('Iris send with a plugin model', () => {
    type Session = typeof import('../irisSession.svelte')
    let session: Session

    async function open(): Promise<void> {
        session.syncIrisEntry()
        await vi.waitFor(() => expect(session.irisSession.status).toBe('ready'))
    }

    beforeEach(async () => {
        vi.resetModules()
        session = await import('../irisSession.svelte')
    })

    test('T3 R: a registered plugin model is sent once, without tools, loop or plugin block, with the tool-free prompt', async () => {
        h.plugins.push(pluginEntry('probe'))
        useModel('pluginmodel:::probe')
        await open()
        await session.sendIris('hi')
        expect(h.requests).toHaveLength(1)
        const { arg, mode } = h.requests[0]
        expect(mode).toBe('otherAx')
        expect(arg.tools).toEqual([])
        expect('toolLoop' in arg).toBe(false)
        expect(arg.blockPlugins).toBe(false)
        const formated = arg.formated as Array<{ role: string, content: string }>
        expect(formated[0]).toEqual({ role: 'system', content: 'SYSTEM' })
        expect(formated.at(-1)).toMatchObject({ role: 'user', content: 'hi' })
        expect(h.toolList).not.toHaveBeenCalled()
        expect(h.prompts[0]).toMatchObject({ toolless: true, skills: [], afterCap: false })
        expect(session.irisSession.lines.at(-1)).toEqual({ speaker: 'Iris', text: 'reply' })
    })

    test('T4 R: the plugin run registers interceptor suppression on the request signal', async () => {
        h.plugins.push(pluginEntry('probe'))
        useModel('pluginmodel:::probe')
        await open()
        await session.sendIris('hi')
        expect(h.requests).toHaveLength(1)
        expect(h.suppressed).toEqual([h.requests[0].signal])
    })

    test('T5 R: a streaming reply becomes the Iris line with its full text', async () => {
        h.plugins.push(pluginEntry('probe'))
        useModel('pluginmodel:::probe')
        h.respond = () => ({
            type: 'streaming',
            result: new ReadableStream({ start(controller) { controller.enqueue({ 0: 'He' }); controller.enqueue({ 0: 'Hello' }); controller.close() } }),
        })
        await open()
        await session.sendIris('hi')
        expect(h.errors).toEqual([])
        expect(session.irisSession.lines.at(-1)).toEqual({ speaker: 'Iris', text: 'Hello' })
    })

    test('T5b R: a stream that closes with no chunk leaves an empty Iris line and no alert', async () => {
        h.plugins.push(pluginEntry('probe'))
        useModel('pluginmodel:::probe')
        h.respond = () => ({ type: 'streaming', result: new ReadableStream({ start(controller) { controller.close() } }) })
        await open()
        await session.sendIris('hi')
        expect(h.errors).toEqual([])
        expect(session.irisSession.lines.at(-1)).toEqual({ speaker: 'Iris', text: '' })
    })

    test('T6 R: a failed plugin run alerts the provider text, drops the question and shows no cap row', async () => {
        h.plugins.push(pluginEntry('probe'))
        useModel('pluginmodel:::probe')
        h.respond = () => ({ type: 'fail', result: 'boom' })
        await open()
        await session.sendIris('hi')
        expect(h.requests).toHaveLength(1)
        expect(h.errors).toEqual([fillLang(language.errors.irisLlmFailed, { error: 'boom' })])
        expect(session.irisSession.lines.some((line) => line.speaker === 'You')).toBe(false)
        expect(session.irisSession.capped).toBe(false)
    })

    test('Q1-T G: an unregistered plugin model sends nothing', async () => {
        useModel('pluginmodel:::gone')
        await open()
        await session.sendIris('hi')
        expect(h.requests).toHaveLength(0)
        expect(h.suppressed).toHaveLength(0)
    })

    test('T8 G: an unsupported non-plugin format sends nothing', async () => {
        useCustom(LLMFormat.Horde)
        await open()
        await session.sendIris('hi')
        expect(h.requests).toHaveLength(0)
    })

    test('T9 G: a supported format keeps its tools, loop and plugin block and carries no toolless flag', async () => {
        useCustom(LLMFormat.OpenAICompatible)
        h.toolList.mockImplementation(async () => [{ name: 'iris-read-skill' }])
        await open()
        await session.sendIris('hi')
        expect(h.requests).toHaveLength(1)
        const { arg } = h.requests[0]
        expect(arg.tools).toEqual([{ name: 'iris-read-skill', mcpURL: 'iris://test' }])
        expect(arg.toolLoop).toBeDefined()
        expect(arg.blockPlugins).toBe(true)
        expect(h.prompts[0].toolless).toBeFalsy()
    })

    async function capOnSupportedModel(): Promise<void> {
        useCustom(LLMFormat.OpenAICompatible)
        h.toolList.mockImplementation(async () => [{ name: 'iris-read-skill' }])
        h.respond = (arg) => {
            (arg.toolLoop as { capped: boolean }).capped = true
            return { type: 'fail', result: 'limit' }
        }
        await open()
        await session.sendIris('long job')
        expect(session.irisSession.capped).toBe(true)
        h.respond = null
        h.requests.length = 0
        h.prompts.length = 0
        h.toolList.mockClear()
    }

    test('T10 R: Continue after a cap on a supported model, then a switch to a plugin model, is sent without tools', async () => {
        await capOnSupportedModel()
        h.plugins.push(pluginEntry('probe'))
        useModel('pluginmodel:::probe')
        await session.continueIris()
        expect(h.requests).toHaveLength(1)
        const { arg, signal } = h.requests[0]
        expect(arg.tools).toEqual([])
        expect('toolLoop' in arg).toBe(false)
        expect(arg.blockPlugins).toBe(false)
        expect(h.prompts[0]).toMatchObject({ toolless: true, skills: [], afterCap: false })
        expect(h.suppressed.at(-1)).toBe(signal)
    })

    test('N1 R: Continue after a cap refuses an unregistered plugin model before sending', async () => {
        await capOnSupportedModel()
        useModel('pluginmodel:::gone')
        await session.continueIris()
        expect(h.requests).toHaveLength(0)
    })

    test('N1b R: Continue after a cap refuses an unsupported non-plugin format before sending', async () => {
        await capOnSupportedModel()
        useCustom(LLMFormat.Horde)
        await session.continueIris()
        expect(h.requests).toHaveLength(0)
    })

    test('T7b R: a stored custom model whose format is Plugin is sent without tools', async () => {
        useCustom(LLMFormat.Plugin)
        await open()
        await session.sendIris('hi')
        expect(h.requests).toHaveLength(1)
        const { arg } = h.requests[0]
        expect(arg.tools).toEqual([])
        expect('toolLoop' in arg).toBe(false)
        expect(arg.blockPlugins).toBe(false)
        expect(h.prompts[0]).toMatchObject({ toolless: true })
    })
})
