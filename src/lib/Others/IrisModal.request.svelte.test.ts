// @vitest-environment happy-dom

/**
 * The request the Iris host sends: its tool set, its binding and its abort. Mounts the REAL `IrisModal.svelte`
 * with the real `RisuAccessClient` tool list, the real tool classification and the real interceptor suppression.
 * MOCKED: `localforage`, the model list, the request module (both entry points record the call and stay pending
 * until the test resolves them), the Iris system prompt, the alert module and the key-event filter.
 *
 * Titles: `reproducer` fails on the pre-Iris-I1 modal (27 unstamped tools, no abort signal, no suppression, a
 * parenthesis filter that strips nothing); the rest of the Iris rules are covered by the session and client tests.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { MCPTool } from 'src/ts/process/mcp/mcplib'
import { roundLimitOf, type ToolLoopState } from 'src/ts/process/request/toolLoop'

const storedBuckets = vi.hoisted(() => new Map<string, unknown>())

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async (key: string) => storedBuckets.get(key) ?? null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
            keys: vi.fn(async () => []),
            clear: vi.fn(async () => {}),
        }),
    },
}))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock(import('src/ts/storage/characterSaveMarks'), () => ({
    markCharacterForSave: () => {},
}) as unknown as typeof import('src/ts/storage/characterSaveMarks'))

vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    const state = $state({ db: {} as unknown as Database })
    const iris = $state({ open: true, view: 'sheet' })
    const sel = $state({ selId: 0 })
    return {
        DBState: state,
        irisStore: iris,
        selIdState: sel,
        CharEmotion: writable({}), selectedCharID: writable(-1),
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/model/modellist'), () => ({
    LLMFormat: { Anthropic: 1, OpenAICompatible: 2, VertexAIGemini: 3, GoogleCloud: 4, Other: 99 },
    getModelInfo: (id: string) => ({ id, name: id, format: id === 'supported' ? 1 : 99 }),
}) as unknown as typeof import('src/ts/model/modellist'))

type RequestArg = { tools?: (MCPTool & { mcpURL?: string })[], toolLoop?: ToolLoopState, subject?: unknown, workspace?: unknown }
type Captured = { arg: RequestArg, mode: string, signal: AbortSignal | null | undefined, resolve: (result: { type: 'success' | 'fail', result: string }) => void }
const requests = vi.hoisted(() => [] as Captured[])

vi.mock(import('src/ts/process/request/request'), () => {
    const record = vi.fn((arg: RequestArg, mode: string, signal?: AbortSignal | null) =>
        new Promise((resolve) => { requests.push({ arg, mode, signal, resolve }) }))
    return { requestChatData: record, requestChatDataMain: record } as unknown as typeof import('src/ts/process/request/request')
})

vi.mock(import('src/ts/process/moduleRefList'), async (importOriginal) => ({
    ...await importOriginal(),
    hasModuleStubs: vi.fn(() => false),
}))

vi.mock(import('src/ts/process/moduleEnsure'), async (importOriginal) => ({
    ...await importOriginal(),
    ensureCurrentModulesOrAlert: vi.fn(async () => true),
}))

vi.mock(import('src/ts/iris'), () => ({
    getIrisSystemPrompt: vi.fn(async () => 'system'),
}) as unknown as typeof import('src/ts/iris'))

vi.mock(import('src/ts/alert'), async (importOriginal) => ({
    ...await importOriginal(),
    alertError: vi.fn(),
    alertConfirm: vi.fn(async () => true),
}))

vi.mock(import('src/ts/keyEventBlocked'), () => ({
    keyEventBlocked: vi.fn(() => false),
}) as unknown as typeof import('src/ts/keyEventBlocked'))

import { DBState, irisStore } from 'src/ts/stores.svelte'
import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { classifyTool } from 'src/ts/process/mcp/toolPermission'
import { interceptorsSuppressed } from 'src/ts/process/request/interceptorSuppression'
import IrisModal from './IrisModal.svelte'

// happy-dom has no Web Animations API; Svelte transitions call `element.animate`.
Element.prototype.animate = (() => {
    const animation = {
        onfinish: null as (() => void) | null,
        cancel() {},
        finish() { animation.onfinish?.() },
        pause() {},
        play() {},
        currentTime: 0,
    }
    queueMicrotask(() => animation.onfinish?.())
    return animation
}) as unknown as typeof Element.prototype.animate

const PROPOSE_TOOLS = ['iris-propose-character-edit', 'iris-propose-script-edit', 'iris-propose-lorebook-edit', 'iris-propose-regex-edit', 'iris-propose-greeting-edit']

const OFFERED = [
    'iris-propose-character-edit',
    'iris-propose-greeting-edit',
    'iris-propose-lorebook-edit',
    'iris-propose-regex-edit',
    'iris-propose-script-edit',
    'iris-read-creator-notes',
    'iris-read-lorebook-entries',
    'iris-read-skill',
    'iris-read-triggers',
    'risu-get-character-additional-assets',
    'risu-get-character-info',
    'risu-get-character-lorebook',
    'risu-get-character-lua-script',
    'risu-get-character-regex-scripts',
    'risu-get-chat-history',
    'risu-list-character-lorebooks',
]

let mounted: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []

function openWithCharacter(view: 'sheet' | 'novel' = 'sheet'): HTMLElement {
    DBState.db = {
        language: 'en',
        subModel: 'supported',
        characters: [{
            chaId: 'cha-a', name: 'Alice', type: 'character', chatPage: 0,
            chats: [{ id: 'chat-a', name: '', message: [], note: '', localLore: [] }],
        }],
    } as unknown as Database
    irisStore.open = true
    irisStore.view = view
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(IrisModal, { target, props: {} }) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    return target
}

async function settle(): Promise<void> {
    await vi.advanceTimersByTimeAsync(5000)
    flushSync()
}

async function send(target: HTMLElement, text: string): Promise<void> {
    await settle()
    const field = target.querySelector('[data-part="modal-field"]') as HTMLInputElement | HTMLTextAreaElement
    field.value = text
    field.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    const sendButton = Array.from(target.querySelectorAll('button')).find((button) => button.textContent?.trim() === language.uiCommon.send)
    sendButton!.click()
    // The tool list is loaded through dynamic imports, which fake timers do not advance.
    await vi.waitFor(() => expect(requests.length).toBeGreaterThan(0), { timeout: 8000 })
    await settle()
}

beforeEach(() => {
    vi.useFakeTimers()
    requests.length = 0
    storedBuckets.clear()
})

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
    vi.useRealTimers()
})

describe('the request of the Iris host', () => {
    test('T-R1 reproducer: every tool the request offers is stamped for the Iris client', async () => {
        const target = openWithCharacter()
        await send(target, 'hello')
        expect(requests).toHaveLength(1)
        const tools = requests[0].arg.tools ?? []
        expect(tools.length).toBeGreaterThan(0)
        expect(tools.filter((tool) => tool.mcpURL !== 'internal:iris')).toEqual([])
        expect(requests[0].mode).toBe('otherAx')
    })

    test('T-R4 reproducer: the offered names are the character and chat reads, the skill tool and the propose tool, none mutating', async () => {
        const target = openWithCharacter()
        await send(target, 'hello')
        const tools = requests[0].arg.tools ?? []
        expect(tools.map((tool) => tool.name).sort()).toEqual(OFFERED)
        for (const tool of tools) {
            const expected = PROPOSE_TOOLS.includes(tool.name) ? 'free' : 'read'
            expect(classifyTool(tool.mcpURL ?? '', tool.name)).toBe(expected)
            expect(tool.name).not.toMatch(/^risu-(set|delete)-/)
        }
        for (const name of PROPOSE_TOOLS) {
            expect(classifyTool('internal:iris', name)).toBe('free')
        }
        expect(requests[0].arg.workspace).toBeUndefined()
    })

    test('T-R2 reproducer: the root Close aborts the request, and the request signal is the loop signal', async () => {
        const target = openWithCharacter()
        await send(target, 'hello')
        const call = requests[0]
        expect(call.signal).toBeInstanceOf(AbortSignal)
        expect(call.signal).toBe(call.arg.toolLoop?.signal)
        expect(call.signal?.aborted).toBe(false)
        const close = target.querySelector('[data-part="modal-iris"] [data-part="modal-close"]') as HTMLButtonElement
        close.click()
        flushSync()
        expect(call.signal?.aborted).toBe(true)
    })

    test('T-R3 reproducer: plugin body interceptors are suppressed for the signal the request carries', async () => {
        const target = openWithCharacter()
        await send(target, 'hello')
        expect(interceptorsSuppressed(requests[0].signal)).toBe(true)
    })
})

describe('the tool-round limit banner', () => {
    test.each(['sheet', 'novel'] as const)('T-R5 reproducer: with higher limits on and 40 rounds the loop is capped at 40 and the banner of the %s view names 40', async (view) => {
        const target = openWithCharacter(view)
        Object.assign(DBState.db, { irisHigherLimits: true, irisToolRounds: 40 })
        await send(target, 'hello')
        const loop = requests[0].arg.toolLoop!
        expect(roundLimitOf(loop)).toBe(40)
        loop.capped = true
        requests[0].resolve({ type: 'fail', result: 'limit' })
        await settle()
        expect(target.textContent).toContain(fillLang(language.errors.toolLoopLimit, { rounds: 40 }))
        expect(target.textContent).not.toContain(fillLang(language.errors.toolLoopLimit, { rounds: 25 }))
    })

    test.each(['sheet', 'novel'] as const)('T-R5 guard: with nothing saved the banner of the %s view names 25', async (view) => {
        const target = openWithCharacter(view)
        await send(target, 'hello')
        requests[0].arg.toolLoop!.capped = true
        requests[0].resolve({ type: 'fail', result: 'limit' })
        await settle()
        expect(target.textContent).toContain(fillLang(language.errors.toolLoopLimit, { rounds: 25 }))
    })
})

describe('the novel view', () => {
    test('T-REGEX-R reproducer: a reply shows without parenthesised asides and CBS tags', async () => {
        const target = openWithCharacter('novel')
        await send(target, 'hello')
        requests[0].resolve({ type: 'success', result: 'Sure (waves) {{user}} here you go.' })
        await settle()
        const body = target.querySelector('[data-part="modal-body"]')?.textContent ?? ''
        expect(body).toContain('here you go')
        expect(body).not.toContain('(waves)')
        expect(body).not.toContain('{{')
    })

    test('a kept question with no run in flight shows no typing state and leaves the input usable', async () => {
        storedBuckets.set('dialogue:cha-a', [{ speaker: 'Iris', text: 'Hi.' }, { speaker: 'You', text: 'unanswered' }])
        const target = openWithCharacter('novel')
        await settle()
        expect(requests).toHaveLength(0)
        expect(target.textContent).not.toContain(language.iris.typing)
        const field = target.querySelector('[data-part="modal-field"]') as HTMLInputElement
        expect(field.disabled).toBe(false)
    })

    test('while a request is in flight the novel view shows the typing state and disables the input', async () => {
        const target = openWithCharacter('novel')
        await send(target, 'hello')
        expect(target.textContent).toContain(language.iris.typing)
        const field = target.querySelector('[data-part="modal-field"]') as HTMLInputElement
        expect(field.disabled).toBe(true)
    })
})
