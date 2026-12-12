// @vitest-environment jsdom
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'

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
const shellFactoryRuns = vi.hoisted(() => ({ count: 0 }))

vi.mock('src/ts/stores.svelte', () => ({
    DBState: state,
    selIdState: selection,
    selectedCharID,
    CharEmotion: writable({}),
    moduleBackgroundEmbedding: writable(''),
}))
vi.mock('../../ts/util', () => ({ getCustomBackground: async () => '', getEmotion: () => '' }))
vi.mock('./DefaultChatScreen.svelte', () => ({ default: () => ({}) }))
// The factory body runs when the module is evaluated, so the count says whether anything imported the shell.
vi.mock('../ChatShell/ChatShell.svelte', () => {
    shellFactoryRuns.count++
    return {
        default: (anchor: Comment) => {
            const marker = document.createElement('div')
            marker.setAttribute('data-testid', 'chat-shell-stub')
            anchor.before(marker)
            return {}
        },
    }
})
vi.mock('./ResizeBox.svelte', () => ({ default: () => ({}) }))
vi.mock('./TransitionImage.svelte', () => ({ default: () => ({}) }))
vi.mock('../../ts/media/charImageLookups', () => ({ useCharImageLookups: () => ({ get: vi.fn(), getIf: vi.fn(), dispose: vi.fn() }) }))
vi.mock('./BackgroundDom.svelte', () => ({ default: () => ({}) }))
vi.mock('../UI/GUI/SideBarArrow.svelte', () => ({
    default: (anchor: Comment) => {
        const marker = document.createElement('div')
        marker.setAttribute('data-testid', 'arrow-stub')
        anchor.before(marker)
        return {}
    },
}))
vi.mock('../Others/ChatList.svelte', () => ({ default: () => ({}) }))
vi.mock('../Setting/Pages/Module/ModuleChatMenu.svelte', () => ({ default: () => ({}) }))
vi.mock('./chatSurface.svelte', () => ({ chatSurface: { closeEpoch: 0 } }))

let target: HTMLElement
let app: ReturnType<typeof mount> | undefined

afterEach(async () => {
    if (app) await unmount(app)
    app = undefined
    target?.remove()
    localStorage.clear()
})

function chatCharacter(): TestCharacter {
    return { chaId: 'char', type: 'character', chatPage: 0, chats: [{ id: 'chat' }], viewScreen: 'none', inlayViewScreen: false }
}

describe('ChatScreen loads the shell chunk lazily', () => {
    // Regression reproducer: fails on a base where ChatScreen.svelte imports ChatShell.svelte statically.
    test('importing ChatScreen does not evaluate the shell module', async () => {
        await import('./ChatScreen.svelte')
        expect(shellFactoryRuns.count).toBe(0)
    })

    // Compatibility guard: the shell toggle renders in one flush once the chunk is loaded.
    test('after the first load, toggling the shell renders in the same flush', async () => {
        state.db.theme = ''
        state.db.characters = [chatCharacter()]
        selectedCharID.set(0)
        const { default: ChatScreen } = await import('./ChatScreen.svelte')
        const switcher = await import('../../ts/chatShell/shellSwitch.svelte')
        switcher.setShellEnabled(true)
        target = document.createElement('div')
        document.body.appendChild(target)
        app = mount(ChatScreen, { target })
        await vi.waitFor(() => {
            flushSync()
            expect(target.querySelector('[data-testid="chat-shell-stub"]')).not.toBeNull()
        })
        expect(shellFactoryRuns.count).toBe(1)
        switcher.setShellEnabled(false)
        flushSync()
        // The stub leaves its marker behind when the branch unmounts; a fresh marker is what proves a new mount.
        target.querySelectorAll('[data-testid="chat-shell-stub"]').forEach((marker) => marker.remove())
        switcher.setShellEnabled(true)
        flushSync()
        expect(target.querySelector('[data-testid="chat-shell-stub"]')).not.toBeNull()
    })

    // Compatibility guard: with the chunk already loaded a fresh mount renders the shell in its first flush, with no await.
    test('a mount after the first load renders the shell in its first flush', async () => {
        state.db.theme = ''
        state.db.characters = [chatCharacter()]
        selectedCharID.set(0)
        const switcher = await import('../../ts/chatShell/shellSwitch.svelte')
        switcher.setShellEnabled(true)
        await (await import('./chatShellChunk')).loadChatShell()
        const { default: ChatScreen } = await import('./ChatScreen.svelte')
        target = document.createElement('div')
        document.body.appendChild(target)
        app = mount(ChatScreen, { target })
        flushSync()
        expect(target.querySelector('[data-testid="chat-shell-stub"]')).not.toBeNull()
    })
})
