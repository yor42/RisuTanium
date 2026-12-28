/**
 * What a plugin may do on the server runner, and the press that allows it there. On the runner page a permission is answered
 * from the loaded list alone, without a question and without the browser's own grants; every other page is unchanged. The
 * press copies only what this browser grants the exact script now. REAL: `v3.svelte.ts`, the list module over a fake byte
 * store, the guarded-request rule. The module mocks are those of `v3PluginPermissions.svelte.test.ts`, with a real SHA-256.
 */
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { writable } from 'svelte/store'
import { language } from 'src/lang'
import type { Database } from '../../../storage/database.svelte'
import type { PluginV2ProviderArgument, RisuPlugin } from '../../plugins.svelte'
import type { ByteStore } from '../../../storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../../process/files/tests/memoryByteStore'
import { setKeepsPluginAnswer } from '../pluginKeepAnswer.svelte'
import { mayEditGuardedRequests, setMayEditGuardedRequests } from '../pluginRequestEdits.svelte'

const rig = vi.hoisted(() => ({ store: null as unknown, runner: false }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore }))
vi.mock('src/ts/process/utility/schedules/runnerPage', () => ({ isRunnerPage: () => rig.runner }))

//#region module mocks -- see the file header for provenance.

const alertConfirmMock = vi.hoisted(() => vi.fn(async () => true))
// Deterministic, script-content-derived stand-in for the real SHA-256
// `hasher` (`src/ts/parser/parser.svelte.ts`): distinct script content
// always produces a distinct hash, which is what the identity test below
// needs to tell two script versions of "the same" plugin name apart.
const hasherMock = vi.hoisted(() => vi.fn(async (data: Uint8Array) => {
    const { createHash } = await import('node:crypto')
    return createHash('sha256').update(data).digest('hex')
}))

const memStore = new Map<string, unknown>()
/** Every key the permission store was asked to read, in order. */
const readKeys: string[] = []
const addRisuReplacerMock = vi.hoisted(() => vi.fn())

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async (key: string) => {
                readKeys.push(key)
                return memStore.get(key) ?? null
            }),
            setItem: vi.fn(async (key: string, value: unknown) => {
                memStore.set(key, value)
            }),
            removeItem: vi.fn(async (key: string) => {
                memStore.delete(key)
            }),
        }),
    },
}))

vi.mock(import('../../plugins.svelte'), () => ({
    allowedDbKeys: [],
    customProviderStore: writable([] as string[]),
    getV2PluginAPIs: () => ({
        addRisuReplacer: addRisuReplacerMock,
        safeLocalStorage: {
            getItem: vi.fn(),
            setItem: vi.fn(),
            removeItem: vi.fn(),
            clear: vi.fn(),
            key: vi.fn(),
            keys: vi.fn(),
        },
    }),
    handlePluginInstallViaPlugin: vi.fn(),
    pluginV2: {
        providers: new Map(),
        providerOptions: new Map(),
        chatOutput: new Set(),
    },
}) as unknown as typeof import('../../plugins.svelte'))

vi.mock(import('../factory'), () => ({
    SandboxHost: class {},
}) as unknown as typeof import('../factory'))

vi.mock(import('../../../storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => ({}) as unknown),
}) as unknown as typeof import('../../../storage/database.svelte'))

vi.mock(import('../../pluginSafeClass'), () => ({
    SafeLocalPluginStorage: class {},
    tagWhitelist: [],
}) as unknown as typeof import('../../pluginSafeClass'))

vi.mock('dompurify', () => ({
    default: { sanitize: (v: string) => v },
}))

vi.mock(import('../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        additionalChatMenu: [],
        additionalFloatingActionButtons: [],
        additionalHamburgerMenu: [],
        additionalSettingsMenu: [],
        bodyIntercepterStore: [],
        chatPanelStore: [],
    } as unknown as typeof import('../../../stores.svelte')
})

vi.mock(import('../../../util'), () => ({
    sleep: vi.fn(async () => {}),
}) as unknown as typeof import('../../../util'))

vi.mock(import('../../../alert'), () => ({
    alertConfirm: alertConfirmMock,
    alertError: vi.fn(),
    alertNormal: vi.fn(),
}) as unknown as typeof import('../../../alert'))

vi.mock(import('../../../globalApi.svelte'), () => ({
    checkCharOrder: vi.fn(),
    forageStorage: {},
    // Resolvable so a granted `getFetchLogs()` call can be told apart from
    // a denied one (null) by its return value, not only by whether
    // `alertConfirm` fired.
    getFetchLogs: vi.fn(() => []),
}) as unknown as typeof import('../../../globalApi.svelte'))

vi.mock(import('../../../gui/colorscheme'), () => ({
    changeColorScheme: vi.fn(),
    updateColorScheme: vi.fn(),
    updateTextThemeAndCSS: vi.fn(),
}) as unknown as typeof import('../../../gui/colorscheme'))

vi.mock(import('../../../platform'), () => ({
    isNodeServer: false,
    isTauri: false,
}) as unknown as typeof import('../../../platform'))

vi.mock(import('../../../process/mcp/pluginmcp'), () => ({
    registerMCPModule: vi.fn(),
    unregisterMCPModule: vi.fn(),
}) as unknown as typeof import('../../../process/mcp/pluginmcp'))

vi.mock(import('../../../process/coldstorage.svelte'), () => ({
    setColdStorageItem: vi.fn(),
    readColdStorageItem: vi.fn(),
}) as unknown as typeof import('../../../process/coldstorage.svelte'))

vi.mock(import('../../../process/files/inlays'), () => ({
    // Resolvable so a granted `readInlay()` call can be told apart from a
    // denied one (null) by its return value.
    getInlayAsset: vi.fn(async () => 'asset-data'),
    getInlayAssetCapped: vi.fn(async () => ({ status: 'read', asset: 'asset-data' })),
}) as unknown as typeof import('../../../process/files/inlays'))

vi.mock(import('../../../translator/translator'), () => ({
    getLLMCache: vi.fn(),
    searchLLMCache: vi.fn(),
}) as unknown as typeof import('../../../translator/translator'))

vi.mock(import('../../../parser/parser.svelte'), () => ({
    hasher: hasherMock,
    risuChatParser: vi.fn(),
}) as unknown as typeof import('../../../parser/parser.svelte'))

vi.mock(import('../../../model/types'), () => ({
    LLMFlags: {},
    LLMFormat: {},
    LLMProvider: {},
    LLMTokenizer: {},
}) as unknown as typeof import('../../../model/types'))

vi.mock(import('../../../process/index.svelte'), () => ({
    sendChat: vi.fn(async () => {}),
    doingChat: writable(false),
}) as unknown as typeof import('../../../process/index.svelte'))

vi.mock(import('../../../process/scripts'), () => ({
    processScriptFull: vi.fn(),
}) as unknown as typeof import('../../../process/scripts'))

vi.mock(import('../../../model/modellist'), () => ({
    getModelInfo: vi.fn((id: string) => ({ id, format: id === 'custom' ? 'plugin' : 'other' }) as unknown),
    LLMFormat: { Plugin: 'plugin' },
}) as unknown as typeof import('../../../model/modellist'))

vi.mock(import('../../../process/request/request'), () => ({
    requestChatDataMain: vi.fn(),
}) as unknown as typeof import('../../../process/request/request'))

vi.mock(import('../../../process/modules'), () => ({
    getModuleLorebooks: vi.fn(),
}) as unknown as typeof import('../../../process/modules'))

vi.mock(import('../../../process/ttsHooks'), () => ({
    registerTTSPreprocessor: vi.fn(),
    unregisterTTSPreprocessor: vi.fn(),
    registerTTSPostprocessor: vi.fn(),
    unregisterTTSPostprocessor: vi.fn(),
}) as unknown as typeof import('../../../process/ttsHooks'))

//#endregion

import { allowPluginOnServer, heldPluginPermissions, makeRisuaiAPIV3, pluginOfModel } from '../v3.svelte'
import { RUNNER_PLUGINS_KEY, loadRunnerPlugins, readRunnerPlugins, removeRunnerPlugin, resetRunnerPluginsForTests } from '../runnerPluginConsent.svelte'
import { DBState } from '../../../stores.svelte'
import { pluginV2 } from '../../plugins.svelte'

const DAY_MS = 24 * 60 * 60 * 1000
const hashOf = (script: string): Promise<string> => hasherMock(new TextEncoder().encode(script))

let store: MemoryByteStore

function makeApi(name: string, script: string) {
    DBState.db = { plugins: [{ name, script }] } as unknown as Database
    const plugin: RisuPlugin = { name, script, arguments: {}, realArg: {}, customLink: [], argMeta: {} }
    return makeRisuaiAPIV3({} as HTMLIFrameElement, plugin)
}

const providerArg = (): PluginV2ProviderArgument => ({
    prompt_chat: [], frequency_penalty: 0, min_p: 0, presence_penalty: 0, repetition_penalty: 0, top_k: 0, top_p: 0, temperature: 0,
    mode: 'v3', max_tokens: 0,
})

async function seedGrant(name: string, script: string, permission: string, ageMs = 0): Promise<void> {
    memStore.set(`${await hashOf(script)}_${permission}`, true)
    memStore.set(`${name}_${permission}_lastGrantTime`, Date.now() - ageMs)
}

async function seedList(script: string, permissions: string[], edits = false): Promise<void> {
    store.files.set(RUNNER_PLUGINS_KEY, new TextEncoder().encode(JSON.stringify({
        v: 1, plugins: { [await hashOf(script)]: { name: 'p', at: 1, permissions, edits } },
    })))
}

async function entryOf(script: string) {
    const read = await readRunnerPlugins()
    return read.kind === 'ok' || read.kind === 'absent' ? read.plugins.get(await hashOf(script)) : undefined
}

beforeEach(() => {
    memStore.clear()
    readKeys.length = 0
    alertConfirmMock.mockReset()
    alertConfirmMock.mockImplementation(async () => true)
    pluginV2.providers.clear()
    pluginV2.providerOptions.clear()
    store = createMemoryByteStore()
    rig.store = store
    rig.runner = false
    resetRunnerPluginsForTests()
    localStorage.clear()
})

describe('on the server runner', () => {
    beforeEach(() => { rig.runner = true })

    test('an allowed provider answers without a question and without reading the browser grants', async () => {
        const script = 'runner-allowed'
        await seedList(script, ['provider'])
        await loadRunnerPlugins()
        const func = vi.fn(async () => ({ success: true, content: 'reply' }))
        makeApi('p', script).addProvider('runner-allowed-provider', func)

        const result = await pluginV2.providers.get('runner-allowed-provider')!(providerArg())

        expect(result).toEqual({ success: true, content: 'reply' })
        expect(alertConfirmMock).not.toHaveBeenCalled()
        expect(readKeys).toEqual([])
    })

    test.each([
        ['another script', 'runner-listed-other', ['provider']],
        ['a permission that is not listed', 'runner-missing', ['db']],
    ])('%s is refused without a question, whatever this browser stored', async (_label, script, permissions) => {
        await seedList(script === 'runner-listed-other' ? 'something-else' : script, permissions)
        await seedGrant('p', script, 'provider')
        await loadRunnerPlugins()
        const func = vi.fn(async () => ({ success: true, content: 'reply' }))
        makeApi('p', script).addProvider(`${script}-provider`, func)

        const result = await pluginV2.providers.get(`${script}-provider`)!(providerArg())

        expect(result.success).toBe(false)
        expect(func).not.toHaveBeenCalled()
        expect(alertConfirmMock).not.toHaveBeenCalled()
    })

    test('a removed entry refuses on the next page life', async () => {
        const script = 'runner-removed'
        rig.runner = false
        await seedList(script, ['provider'])
        await removeRunnerPlugin(await hashOf(script))
        rig.runner = true
        await loadRunnerPlugins()

        expect(await makeApi('p', script).requestPluginPermission('provider')).toBe(false)
        expect(alertConfirmMock).not.toHaveBeenCalled()
    })

    test('guarded requests may be edited only by a script the list lets edit', async () => {
        await seedList('runner-edits', [], true)
        setMayEditGuardedRequests(await hashOf('runner-local-edits'), true)
        await loadRunnerPlugins()

        expect(mayEditGuardedRequests(await hashOf('runner-edits'))).toBe(true)
        expect(mayEditGuardedRequests(await hashOf('runner-local-edits'))).toBe(false)
        expect(mayEditGuardedRequests(undefined)).toBe(false)
    })

    test('a press is refused and writes nothing', async () => {
        expect(await allowPluginOnServer({ name: 'p', script: 'runner-press' })).toBe('refused')
        expect(store.writes).toEqual([])
        expect(alertConfirmMock).not.toHaveBeenCalled()
    })
})

describe('on every other page', () => {
    test('a press after a "no" to the provider question asks it again', async () => {
        alertConfirmMock.mockResolvedValueOnce(false)
        expect(await allowPluginOnServer({ name: 'p', script: 'press-again', needsProvider: true })).toBe('denied')

        expect(await allowPluginOnServer({ name: 'p', script: 'press-again', needsProvider: true })).toBe('saved')
        expect((await entryOf('press-again'))?.permissions).toEqual(['provider'])
        // The first question, then the question again and the warning.
        expect(alertConfirmMock).toHaveBeenCalledTimes(3)
    })

    test('the list allows nothing: the question is asked as before', async () => {
        const script = 'page-asks'
        await seedList(script, ['provider'])
        await loadRunnerPlugins()
        alertConfirmMock.mockResolvedValueOnce(false)

        expect(await makeApi('p', script).requestPluginPermission('provider')).toBe(false)
        expect(alertConfirmMock).toHaveBeenCalledTimes(1)
    })
})

describe('the permissions this browser holds now', () => {
    test('a stored grant counts; one older than 3 days, a never given one and one of another script do not', async () => {
        await seedGrant('p', 'held', 'db', DAY_MS)
        await seedGrant('p', 'held', 'provider', 4 * DAY_MS)
        await seedGrant('p', 'another', 'replacer', 0)

        expect(await heldPluginPermissions('p', await hashOf('held'))).toEqual(['db'])
        expect(alertConfirmMock).not.toHaveBeenCalled()
    })

    test('a permission that is never asked again periodically counts without a time', async () => {
        memStore.set(`${await hashOf('held-logs')}_fetchLogs`, true)

        expect(await heldPluginPermissions('p', await hashOf('held-logs'))).toEqual(['fetchLogs'])
    })

    test('"keep my answer" counts an old grant', async () => {
        await seedGrant('p', 'held-kept', 'provider', 40 * DAY_MS)
        setKeepsPluginAnswer(await hashOf('held-kept'), true)

        expect(await heldPluginPermissions('p', await hashOf('held-kept'))).toEqual(['provider'])
    })

    test('a "no" of this session wins over a stored grant, and nothing is written', async () => {
        alertConfirmMock.mockResolvedValueOnce(false)
        await makeApi('p', 'held-denied').requestPluginPermission('db')
        await seedGrant('p', 'held-denied', 'db', 0)
        const before = [...memStore.entries()]

        expect(await heldPluginPermissions('p', await hashOf('held-denied'))).toEqual([])
        expect([...memStore.entries()]).toEqual(before)
    })
})

describe('the press that allows a plugin on the server', () => {
    test('names the held permissions in one warning and stores exactly them', async () => {
        const script = 'press-held'
        await seedGrant('p', script, 'provider', DAY_MS)
        await seedGrant('p', script, 'db', 4 * DAY_MS)
        setMayEditGuardedRequests(await hashOf(script), true)

        expect(await allowPluginOnServer({ name: 'p', displayName: 'Pretty', script, needsProvider: true })).toBe('saved')

        const labels = language.scheduledRuns.pluginPermissions
        expect(alertConfirmMock.mock.calls).toEqual([[language.scheduledRuns.pluginConfirm('Pretty', `${labels.provider}, ${labels.edits}`)]])
        expect(await entryOf(script)).toMatchObject({ name: 'p', permissions: ['provider'], edits: true })
    })

    test('without a held provider permission the ordinary question comes first, and a yes is copied', async () => {
        const script = 'press-asks'

        expect(await allowPluginOnServer({ name: 'p', script, needsProvider: true })).toBe('saved')

        expect(alertConfirmMock.mock.calls[0]).toEqual([language.providerPermissionConsent.replace('{}', 'p')])
        expect(alertConfirmMock).toHaveBeenCalledTimes(2)
        expect((await entryOf(script))?.permissions).toEqual(['provider'])
    })

    test('a plugin that registered a provider is asked for it without `needsProvider`', async () => {
        const script = 'press-registered'
        makeApi('p', script).addProvider('press-registered-provider', vi.fn(async () => ({ success: true, content: '' })))

        expect(await allowPluginOnServer({ name: 'p', script })).toBe('saved')

        expect(alertConfirmMock.mock.calls[0]).toEqual([language.providerPermissionConsent.replace('{}', 'p')])
        expect(alertConfirmMock).toHaveBeenCalledTimes(2)
        expect((await entryOf(script))?.permissions).toEqual(['provider'])
    })

    test('a no to that question stores nothing', async () => {
        alertConfirmMock.mockResolvedValueOnce(false)

        expect(await allowPluginOnServer({ name: 'p', script: 'press-no', needsProvider: true })).toBe('denied')

        expect(alertConfirmMock).toHaveBeenCalledTimes(1)
        expect(store.writes).toEqual([])
    })

    test('with nothing held and no need for a provider, the warning says none', async () => {
        expect(await allowPluginOnServer({ name: 'p', script: 'press-none' })).toBe('saved')

        expect(alertConfirmMock).toHaveBeenCalledTimes(1)
        expect(alertConfirmMock.mock.calls[0]).toEqual([expect.stringContaining('permissions it has in this browser: none.')])
        expect((await entryOf('press-none'))?.permissions).toEqual([])
    })

    test('a no to the warning stores nothing', async () => {
        await seedGrant('p', 'press-cancel', 'db')
        alertConfirmMock.mockResolvedValueOnce(false)

        expect(await allowPluginOnServer({ name: 'p', script: 'press-cancel' })).toBe('cancelled')
        expect(store.writes).toEqual([])
    })

    test('a permission given or taken while the warning is open is not stored beyond what it named', async () => {
        const script = 'press-changes'
        await seedGrant('p', script, 'db')
        await seedGrant('p', script, 'inlay')
        alertConfirmMock.mockImplementationOnce(async () => {
            memStore.delete(`${await hashOf(script)}_inlay`)
            await seedGrant('p', script, 'provider')
            setMayEditGuardedRequests(await hashOf(script), true)
            return true
        })

        await allowPluginOnServer({ name: 'p', script })

        expect(await entryOf(script)).toMatchObject({ permissions: ['db'], edits: false })
    })

    test('the script pressed is the one stored, also when the installed script changes meanwhile', async () => {
        DBState.db = { plugins: [{ name: 'p', script: 'press-old' }] } as unknown as Database
        const plugin = { name: 'p', script: 'press-old' }
        alertConfirmMock.mockImplementationOnce(async () => {
            plugin.script = 'press-new'
            return true
        })

        await allowPluginOnServer(plugin)

        expect(await entryOf('press-old')).toBeDefined()
        expect(await entryOf('press-new')).toBeUndefined()
    })

    test('a damaged list answers unreadable', async () => {
        store.files.set(RUNNER_PLUGINS_KEY, new TextEncoder().encode('nope'))

        expect(await allowPluginOnServer({ name: 'p', script: 'press-damaged' })).toBe('unreadable')
    })
})

describe('the plugin of a model', () => {
    test('is the one that registered the provider, and none for another model or after a later registration replaced it', async () => {
        makeApi('first', 'model-first').addProvider('shared-name', async () => ({ success: true, content: '' }))

        expect(pluginOfModel('pluginmodel:::shared-name')).toEqual({ name: 'first', script: 'model-first' })
        expect(pluginOfModel('pluginmodel:::unknown')).toBeNull()
        expect(pluginOfModel('gpt')).toBeNull()

        pluginV2.providers.set('shared-name', async () => ({ success: true, content: '' }))

        expect(pluginOfModel('pluginmodel:::shared-name')).toBeNull()
    })

    test('for another plugin-format model is the plugin of the current plugin provider', async () => {
        const api = makeApi('legacy', 'model-legacy')
        api.addProvider('legacy-provider', async () => ({ success: true, content: '' }))
        DBState.db = { plugins: [], currentPluginProvider: 'legacy-provider' } as unknown as Database

        expect(pluginOfModel('custom')).toEqual({ name: 'legacy', script: 'model-legacy' })
    })
})
