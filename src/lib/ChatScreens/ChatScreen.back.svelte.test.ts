// @vitest-environment jsdom
/**
 * Back on the chat list and module list windows: each closes on a press and the chat stays; the press after that leaves
 * it. Both windows lie above the sidebar, so they close even while it covers the chat. The real screen and Back registry
 * run; the screen below and the two windows are stand-ins.
 */
import { flushSync, mount, unmount } from 'svelte'
import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { dispatchLayers, openLayerCount, resetBackHandlersForTests } from '../../ts/backHandlers'
import { registerChatLeaveBack } from '../../ts/chatLeaveBack'
import { DynamicGUI, selectedCharID, sideBarStore } from '../../ts/stores.svelte'

const windows = vi.hoisted(() => ({ chat: 0, module: 0, props: null as null | { openChatList: boolean, openModuleList: boolean } }))

vi.mock('src/ts/stores.svelte', async () => {
    const { writable: store } = await import('svelte/store')
    const state = $state({ db: {
        theme: '', textScreenColor: '', textBorder: false, textScreenRounded: false, textScreenBorder: '',
        customBackground: '', classicMaxWidth: false, waifuWidth: 100, waifuWidth2: 100,
        characters: [{ chaId: 'char', type: 'character', chatPage: 0, chats: [{ id: 'chat' }], viewScreen: 'none', inlayViewScreen: false }],
    } })
    const selIdState = $state({ selId: 0 })
    return {
        DBState: state, selIdState, selectedCharID: store(0), CharEmotion: store({}), moduleBackgroundEmbedding: store(''),
        DynamicGUI: store(false), sideBarStore: store(false), alertStore: store({ type: 'none', msg: '' }),
    }
})
vi.mock('../../ts/util', () => ({ getCustomBackground: async () => '', getEmotion: () => '' }))
vi.mock('./DefaultChatScreen.svelte', () => ({
    default: (_anchor: unknown, props: { openChatList: boolean, openModuleList: boolean }) => { windows.props = props; return {} },
}))
vi.mock('./ResizeBox.svelte', () => ({ default: () => ({}) }))
vi.mock('./TransitionImage.svelte', () => ({ default: () => ({}) }))
vi.mock('./BackgroundDom.svelte', () => ({ default: () => ({}) }))
vi.mock('../UI/GUI/SideBarArrow.svelte', () => ({ default: () => ({}) }))
vi.mock('../../ts/media/charImageLookups', () => ({ useCharImageLookups: () => ({ get: vi.fn(), getIf: vi.fn(), dispose: vi.fn() }) }))
vi.mock('../Others/ChatList.svelte', () => ({
    default: () => { $effect(() => { windows.chat++; return () => { windows.chat-- } }); return {} },
}))
vi.mock('../Setting/Pages/Module/ModuleChatMenu.svelte', () => ({
    default: () => { $effect(() => { windows.module++; return () => { windows.module-- } }); return {} },
}))
vi.mock('./chatSurface.svelte', () => ({ chatSurface: { closeEpoch: 0 } }))

let target: HTMLElement
let app: ReturnType<typeof mount>

beforeEach(async () => {
    selectedCharID.set(0)
    DynamicGUI.set(false)
    sideBarStore.set(false)
    registerChatLeaveBack()
    const { default: ChatScreen } = await import('./ChatScreen.svelte')
    target = document.createElement('div')
    document.body.appendChild(target)
    app = mount(ChatScreen, { target })
    flushSync()
    const switcher = await import('../../ts/chatShell/shellSwitch.svelte')
    switcher.setShellEnabled(false)
    flushSync()
})

afterEach(async () => {
    await unmount(app)
    target.remove()
    resetBackHandlersForTests()
    localStorage.clear()
})

function back(): boolean {
    const taken = dispatchLayers()
    flushSync()
    return taken
}

describe('the chat and module windows and Back', () => {
    test.each([['openChatList', 'chat'], ['openModuleList', 'module']] as const)('closes the window (%s) and keeps the chat, and the next press leaves it', (flag, name) => {
        windows.props![flag] = true
        flushSync()
        expect(windows[name]).toBe(1)
        expect(back()).toBe(true)
        expect(windows[name]).toBe(0)
        expect(get(selectedCharID)).toBe(0)
        expect(back()).toBe(true)
        expect(get(selectedCharID)).toBe(-1)
    })

    test.each([['openChatList', 'chat'], ['openModuleList', 'module']] as const)('closes the window (%s) although the sidebar covers the chat', (flag, name) => {
        DynamicGUI.set(true)
        sideBarStore.set(true)
        windows.props![flag] = true
        flushSync()
        back()
        expect(windows[name]).toBe(0)
        expect(get(selectedCharID)).toBe(0)
    })

    test('nothing is registered while neither window is open', () => {
        expect(openLayerCount()).toBe(1)
    })
})
