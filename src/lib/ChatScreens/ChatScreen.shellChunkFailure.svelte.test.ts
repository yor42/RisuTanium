// @vitest-environment jsdom
/**
 * A chat-shell chunk that fails to load: one alert, then the classic screen for the current chat open. Opening another chat,
 * or this one again after Home, retries; a flush with no change does not. The loader is the production one over a thunk the
 * test controls; the shell, the classic screen and the arrow are marker stubs.
 *
 * Test kinds: compatibility guards for the recorded ruling (no base equivalent: base imports the shell statically).
 */
import { createRawSnippet, flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

interface TestCharacter {
    chaId: string
    type: string
    chatPage: number
    chats: { id: string }[]
    viewScreen: string
    inlayViewScreen: boolean
}

const state = $state({ db: {
    theme: '', characters: [] as TestCharacter[],
    textScreenColor: '', textBorder: false, textScreenRounded: false, textScreenBorder: '',
    customBackground: '', classicMaxWidth: false, waifuWidth: 100, waifuWidth2: 100,
} })
const selection = $state({ selId: 0 })
const selectedCharID = writable(0)
selectedCharID.subscribe((value) => { selection.selId = value })

const chunk = vi.hoisted(() => ({
    loads: 0,
    alerts: 0,
    thunk: null as null | (() => Promise<unknown>),
    reset: () => {},
}))

vi.mock('src/ts/stores.svelte', () => ({
    DBState: state,
    selIdState: selection,
    selectedCharID,
    CharEmotion: writable({}),
    moduleBackgroundEmbedding: writable(''),
}))
vi.mock('./chatShellChunk', async () => {
    const { createChunkLoader } = await import('../../ts/chunkLoader')
    const make = () => createChunkLoader<unknown>(() => chunk.thunk!())
    let loader = make()
    chunk.reset = () => { loader = make() }
    return {
        loadChatShell: () => {
            chunk.loads++
            return loader.load(() => { chunk.alerts++ })
        },
        peekChatShell: () => loader.peek(),
    }
})
vi.mock('../../ts/util', () => ({ getCustomBackground: async () => '', getEmotion: () => '' }))
// A raw snippet renders real nodes, so a branch that unmounts the stub removes its marker too.
function markerStub(testId: string) {
    return createRawSnippet(() => ({ render: () => `<div data-testid="${testId}"></div>` }))
}
vi.mock('./DefaultChatScreen.svelte', () => ({ default: markerStub('classic-stub') }))
vi.mock('../UI/GUI/SideBarArrow.svelte', () => ({ default: markerStub('arrow-stub') }))
vi.mock('./ResizeBox.svelte', () => ({ default: () => ({}) }))
vi.mock('./TransitionImage.svelte', () => ({ default: () => ({}) }))
vi.mock('../../ts/media/charImageLookups', () => ({ useCharImageLookups: () => ({ get: vi.fn(), getIf: vi.fn(), dispose: vi.fn() }) }))
vi.mock('./BackgroundDom.svelte', () => ({ default: () => ({}) }))
vi.mock('../Others/ChatList.svelte', () => ({ default: () => ({}) }))
vi.mock('../Setting/Pages/Module/ModuleChatMenu.svelte', () => ({ default: () => ({}) }))
vi.mock('./chatSurface.svelte', () => ({ chatSurface: { closeEpoch: 0 } }))

let target: HTMLElement
let app: ReturnType<typeof mount> | undefined

const shellComponent = markerStub('shell-stub')

function present(testId: string): boolean {
    return target.querySelector(`[data-testid="${testId}"]`) !== null
}

async function flush(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0))
    flushSync()
}

function deferred() {
    let resolve!: () => void
    let reject!: (error: Error) => void
    const promise = new Promise<unknown>((res, rej) => { resolve = () => res(shellComponent); reject = rej })
    return { promise, resolve, reject }
}

async function show(): Promise<void> {
    const { default: ChatScreen } = await import('./ChatScreen.svelte')
    target = document.createElement('div')
    document.body.appendChild(target)
    app = mount(ChatScreen, { target })
    flushSync()
}

function setChat(index: number): void {
    selectedCharID.set(index)
    flushSync()
}

beforeEach(async () => {
    chunk.reset()
    chunk.loads = 0
    chunk.alerts = 0
    chunk.thunk = null
    state.db.theme = ''
    state.db.characters = [
        { chaId: 'char-a', type: 'character', chatPage: 0, chats: [{ id: 'a0' }, { id: 'a1' }], viewScreen: 'none', inlayViewScreen: false },
        { chaId: 'char-b', type: 'character', chatPage: 0, chats: [{ id: 'b0' }], viewScreen: 'none', inlayViewScreen: false },
    ]
    selectedCharID.set(0)
    const switcher = await import('../../ts/chatShell/shellSwitch.svelte')
    switcher.setShellEnabled(true)
})

afterEach(async () => {
    if (app) await unmount(app)
    app = undefined
    target?.remove()
    localStorage.clear()
})

describe('a failed chat-shell chunk', () => {
    test('one alert, the classic screen, and no further load while nothing changes', async () => {
        const failing = deferred()
        chunk.thunk = () => failing.promise
        await show()
        expect(chunk.loads).toBe(1)
        failing.reject(new Error('chunk 404'))
        await flush()
        expect(chunk.alerts).toBe(1)
        expect(present('classic-stub')).toBe(true)
        expect(present('shell-stub')).toBe(false)
        await flush()
        flushSync()
        expect(chunk.loads).toBe(1)
        expect(present('classic-stub')).toBe(true)
    })

    test('Home and a reopen retry, and a successful retry shows the shell', async () => {
        const failing = deferred()
        chunk.thunk = () => failing.promise
        await show()
        failing.reject(new Error('chunk 404'))
        await flush()
        setChat(-1)
        await flush()
        expect(chunk.loads).toBe(1)
        const retry = deferred()
        chunk.thunk = () => retry.promise
        setChat(0)
        await flush()
        expect(chunk.loads).toBe(2)
        retry.resolve()
        await flush()
        expect(present('shell-stub')).toBe(true)
        expect(present('classic-stub')).toBe(false)
        expect(chunk.alerts).toBe(1)
    })

    test('switching to another chat with the shell still eligible retries', async () => {
        const failing = deferred()
        chunk.thunk = () => failing.promise
        await show()
        failing.reject(new Error('chunk 404'))
        await flush()
        expect(chunk.loads).toBe(1)
        const retry = deferred()
        chunk.thunk = () => retry.promise
        state.db.characters[0].chatPage = 1
        flushSync()
        await flush()
        expect(chunk.loads).toBe(2)
    })

    test('switching to another character retries', async () => {
        const failing = deferred()
        chunk.thunk = () => failing.promise
        await show()
        failing.reject(new Error('chunk 404'))
        await flush()
        chunk.thunk = () => deferred().promise
        setChat(1)
        await flush()
        expect(chunk.loads).toBe(2)
    })

    test('a remounted screen loads again after a failure', async () => {
        const failing = deferred()
        chunk.thunk = () => failing.promise
        await show()
        failing.reject(new Error('chunk 404'))
        await flush()
        await unmount(app!)
        app = undefined
        target.remove()
        chunk.thunk = () => deferred().promise
        await show()
        expect(chunk.loads).toBe(2)
    })

    test('while the chunk loads the sidebar arrow shows and the shell does not; both swap in one flush when it arrives', async () => {
        const pending = deferred()
        chunk.thunk = () => pending.promise
        await show()
        expect(present('arrow-stub')).toBe(true)
        expect(present('shell-stub')).toBe(false)
        pending.resolve()
        await new Promise((resolve) => setTimeout(resolve, 0))
        flushSync()
        expect(present('shell-stub')).toBe(true)
        expect(present('arrow-stub')).toBe(false)
    })
})
