// @vitest-environment jsdom
/**
 * While the shell chunk loads, the classic screen is not rendered, so the floating sidebar arrow must stay visible on the
 * phone layout: it must not carry the phone-yield marker that hides it in favour of the classic header.
 *
 * Test kind: regression guard for the pending state (the real SideBarArrow; base has no pending state).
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
    sideBarStore: writable(false),
    sideBarClosing: writable(false),
    DynamicGUI: writable(false),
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
vi.mock('src/lang', () => ({ language: { chatShellSidebar: 's', closeSidebar: 'c' } }))
vi.mock('src/lib/UI/Home/homeChrome.svelte', () => ({ homeChrome: { phoneDrawer: false, landing: false } }))
vi.mock('@lucide/svelte', () => ({ ArrowLeft: () => ({}), ArrowRight: () => ({}) }))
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

describe('chat shell chunk pending', () => {
    test('while the shell chunk loads, the floating arrow stays visible on the phone layout', async () => {
        const pending = deferred()
        chunk.thunk = () => pending.promise
        await show()
        const arrow = target.querySelector('[data-panel-handle]')
        expect(arrow).not.toBeNull()
        expect(present('classic-stub')).toBe(false)
        expect(arrow!.hasAttribute('data-classic-arrow-yield')).toBe(false)
    })
})