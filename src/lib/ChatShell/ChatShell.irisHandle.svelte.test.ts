// @vitest-environment jsdom
/**
 * The shell hands the Iris opener to the floating buttons only while the Iris setting is on. REAL: `ChatShell.svelte`.
 * MOCKED: stores, the message list, the floating buttons (a stub that renders the handle when it receives an opener), the
 * composer and the sheets, as in `ChatShell.jumpLatest.svelte.test.ts`.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { COLD_TRANSFORM_HOOK_MS } from '../../ts/tests/coldTransform.test-helpers'

const captured = vi.hoisted(() => ({
    buttons: null as null | { iris?: (() => void) | null, sideChat?: boolean, irisPersona?: string, onheight?: (px: number) => void },
    anchored: 0,
    desktop: false,
    sideChatOpened: 0,
}))

vi.mock('../../ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => captured.desktop,
}))
vi.mock('../SideChat/sideChatEntry', () => ({ openChatSideChat: async () => { captured.sideChatOpened += 1; return 'opened' } }))

vi.mock('../../ts/stores.svelte', async () => {
    const { writable: store } = await import('svelte/store')
    const state = $state({ db: { irisEnabled: undefined as boolean | undefined, assistantPersona: undefined as string | undefined,characters: [{ chaId: 'c', type: 'character', name: 'Seraphina', chatPage: 0, chats: [{ id: 'chat', message: [] }] }] } })
    const selection = $state({ selId: 0 })
    const iris = $state({ open: false, view: 'sheet' })
    return { DBState: state, selIdState: selection, irisStore: iris, MobileGUI: store(true), DynamicGUI: store(false), sideBarClosing: store(false), sideBarStore: store(false) }
})
vi.mock('../../ts/process/index.svelte', () => ({ doingChat: writable(false), chatProcessStage: writable(0) }))
vi.mock('../ChatScreens/chatSurface.svelte', () => ({ chatSurface: { hidden: false, closeEpoch: 0 } }))
vi.mock('../../ts/parser/parser.svelte', () => ({ hasher: (value: string) => value, risuChatParser: (value: string) => value, assetRegex: /{{asset:[^}]+}}/g }))
vi.mock('../../ts/parser/chatML', () => ({ parseChatML: () => [] }))
vi.mock('../../lang', () => ({ language: { chatShellMessages: 'Messages', chatShellBack: 'Back', chatShellChoosePersona: 'Choose persona', chatShellThisChat: 'This chat' } }))
vi.mock('./ShellComposer.svelte', () => ({ default: () => ({}) }))
vi.mock('./ShellMessageList.svelte', () => ({ default: () => ({ onScroll: () => {}, anchorNewestBottom: () => { captured.anchored += 1 }, jumpToLatest: async () => {} }) }))
vi.mock('./ShellFloatingButtons.svelte', () => ({ default: (anchor: Comment, props: { iris?: (() => void) | null, onheight?: (px: number) => void }) => {
    captured.buttons = props
    if (props.iris) {
        const handle = document.createElement('button')
        handle.setAttribute('data-part', 'chat-iris-handle')
        handle.addEventListener('click', () => props.iris?.())
        anchor.before(handle)
    }
    return {}
} }))
vi.mock('./ShellNotices.svelte', () => ({ default: () => ({}) }))
vi.mock('./ShellSheet.svelte', () => ({ default: () => ({}) }))
vi.mock('./PersonaSheet.svelte', () => ({ default: () => ({}) }))
vi.mock('./PlusSheet.svelte', () => ({ default: () => ({}) }))
vi.mock('./ActionSheet.svelte', () => ({ default: () => ({}) }))
vi.mock('./CustomizeButtonsSheet.svelte', () => ({ default: () => ({}) }))
vi.mock('../../ts/process/composerActions.svelte', () => ({ isComposerBusy: () => false, isComposerBusyIn: () => false, branchAt: vi.fn() }))

import ChatShell from './ChatShell.svelte'
import { DBState, irisStore } from '../../ts/stores.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from '../../ts/storage/pageStorageMode'

let target: HTMLElement
let app: ReturnType<typeof mount> | undefined

async function mountShell(): Promise<void> {
    target = document.createElement('div')
    document.body.appendChild(target)
    app = mount(ChatShell, { target })
    await vi.waitFor(() => {
        flushSync()
        if (!captured.buttons) throw new Error('waiting for the floating buttons')
    })
}

// The shell's lazy parts and the icon-library barrel they import are transformed cold; paying them here keeps that out of
// the mount wait, and lets no lazy import still be loading when the environment is torn down.
beforeAll(async () => {
    await import('@lucide/svelte')
    await Promise.all([
        import('./ShellHeader.svelte'),
        import('../ChatScreens/NotificationsOffNotice.svelte'),
        import('./SendFailureCard.svelte'),
        import('../../ts/chatShell/sendFailure.svelte'),
        import('../Setting/settingsRoute'),
        import('./ThisChatSheet.svelte'),
        import('./ChatDeleteConfirm.svelte'),
        import('./JumpSheet.svelte'),
        import('./ReturnChip.svelte'),
        import('./Scrubber.svelte'),
        import('./FindBar.svelte'),
        import('./FindFiltersSheet.svelte'),
        import('./FindResultsSheet.svelte'),
        import('./SwitchFrame.svelte'),
        import('../../ts/chatShell/switchTarget.svelte'),
        import('./TogglesPanel.svelte'),
    ])
}, COLD_TRANSFORM_HOOK_MS)

beforeEach(() => {
    captured.buttons = null
    captured.anchored = 0
    captured.desktop = false
    captured.sideChatOpened = 0
    resetPageStorageModeForTests()
    DBState.db.irisEnabled = undefined
    DBState.db.assistantPersona = undefined
    irisStore.open = false
})
afterEach(async () => {
    if (app) await unmount(app).catch(() => {})
    app = undefined
    document.body.replaceChildren()
})

describe('T-HANDLE-WIRE the Iris handle follows the setting', () => {
    test('an absent setting and an explicit false hand no opener over', async () => {
        await mountShell()
        expect(captured.buttons?.iris ?? null).toBeNull()
        expect(target.querySelector('[data-part="chat-iris-handle"]')).toBeNull()
        await unmount(app!)
        app = undefined
        captured.buttons = null
        DBState.db.irisEnabled = false
        await mountShell()
        expect(captured.buttons?.iris ?? null).toBeNull()
    })

    test.each([
        [undefined, 'iris'],
        ['junk', 'iris'],
        ['plain', 'plain'],
    ])('U6 a stored voice %s is handed to the buttons as %s', async (stored, expected) => {
        DBState.db.irisEnabled = true
        DBState.db.assistantPersona = stored as 'iris' | 'plain' | undefined
        await mountShell()
        expect(captured.buttons?.irisPersona).toBe(expected)
    })

    test('the setting on hands the opener over, and a click opens Iris', async () => {
        DBState.db.irisEnabled = true
        await mountShell()
        const handle = target.querySelector<HTMLButtonElement>('[data-part="chat-iris-handle"]')
        expect(handle).not.toBeNull()
        handle!.click()
        expect(irisStore.open).toBe(true)
    })
})

describe('T20 the chat button opens the side chat where Utility shows', () => {
    test('with Utility visible a click opens the side chat and the old sheet stays closed', async () => {
        captured.desktop = true
        setPageStorageMode({ kind: 'store2' })
        DBState.db.irisEnabled = true
        await mountShell()
        expect(captured.buttons?.sideChat).toBe(true)
        target.querySelector<HTMLButtonElement>('[data-part="chat-iris-handle"]')!.click()
        await vi.waitFor(() => expect(captured.sideChatOpened).toBe(1))
        expect(irisStore.open).toBe(false)
    })

    test('without Utility the handle keeps the old sheet, and with Iris off there is no handle', async () => {
        DBState.db.irisEnabled = true
        await mountShell()
        expect(captured.buttons?.sideChat).toBe(false)
        target.querySelector<HTMLButtonElement>('[data-part="chat-iris-handle"]')!.click()
        expect(irisStore.open).toBe(true)
        expect(captured.sideChatOpened).toBe(0)

        await unmount(app!)
        app = undefined
        captured.buttons = null
        captured.desktop = true
        setPageStorageMode({ kind: 'store2' })
        DBState.db.irisEnabled = false
        await mountShell()
        expect(captured.buttons?.iris ?? null).toBeNull()
        expect(captured.buttons?.sideChat).toBe(false)
    })
})

describe('T3 the shell publishes the measured column height', () => {
    const rootOf = () => target.querySelector<HTMLElement>('[data-part="chat-shell"]')!

    test('the root carries --chat-floating-height after onheight(N) and loses it at 0', async () => {
        DBState.db.irisEnabled = true
        await mountShell()
        expect(rootOf().style.getPropertyValue('--chat-floating-height')).toBe('')
        captured.buttons!.onheight!(96)
        flushSync()
        expect(rootOf().style.getPropertyValue('--chat-floating-height')).toBe('96px')
        captured.buttons!.onheight!(0)
        flushSync()
        expect(rootOf().style.getPropertyValue('--chat-floating-height')).toBe('')
    })

    test('a shell resting at the bottom re-anchors the newest line once when the column height changes, and not for an unchanged height', async () => {
        DBState.db.irisEnabled = true
        await mountShell()
        const before = captured.anchored
        captured.buttons!.onheight!(96)
        flushSync()
        await vi.waitFor(() => expect(captured.anchored).toBe(before + 1))
        captured.buttons!.onheight!(96)
        flushSync()
        await new Promise((resolve) => requestAnimationFrame(() => resolve(null)))
        expect(captured.anchored).toBe(before + 1)
    })
})