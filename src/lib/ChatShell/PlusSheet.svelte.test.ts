// @vitest-environment jsdom
import { flushSync, mount, tick, unmount } from 'svelte'
import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../ts/stores.svelte', () => {
    const DBState = $state({ db: {
        characters: [{ chaId: 'c', type: 'character', chatPage: 0, chats: [{ message: [{ role: 'user', data: '' }, { role: 'char', data: '' }], modules: [] }] }],
        useChatSticker: false, showMenuChatList: false, enableRisuaiProTools: false,
        showMenuHypaMemoryModal: false, supaModelType: 'none', hypav2: false, hypaV3: false, sideMenuRerollButton: false,
    } })
    const selIdState = $state({ selId: 0 })
    const additionalChatMenu = $state([{ id: 'item', name: 'Plugin menu', callback: vi.fn() }])
    const easyPanelStore = $state({ open: false })
    return { DBState, selIdState, additionalChatMenu, easyPanelStore, selectedCharID: writable(0), hypaV3ModalOpen: writable(false) }
})
vi.mock('../../ts/storage/pageStorageMode', () => ({ pageStorageModeStore: writable({ kind: 'store2' }) }))
vi.mock('../Utility/utilityGate', () => ({ utilityVisible: vi.fn(() => false), utilityOpen: writable(false) }))
// Keeps the real visibility rule and stubs only the tap action, which loads the conversation engine on demand.
vi.mock('../Utility/hybridEntry', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../Utility/hybridEntry')>()),
    openHybridEntry: vi.fn(async () => false),
}))
vi.mock('../../lang', () => ({ language: {
    chatShellMoreActions: 'More actions', tools: 'Tools', continueResponse: 'Continue', ttsStop: 'Stop speech',
    chatShellStickers: 'Stickers', chatList: 'Chat list', easyPanel: 'Easy panel',
    hypaMemoryV2Modal: 'Hypa V2', hypaMemoryV3Modal: 'Hypa V3', chroMemoryModal: 'ChroMemory Modal', screenshot: 'Screenshot',
    modules: 'Modules', charOnboarding: 'Onboarding', reroll: 'Reroll', chatShellUtility: 'Utility', settingsShellModesNameHybrid: 'Hybrid', chatShellTogglesTitle: 'Toggles',
    alerts: { screenshotTaking: 'Taking screenshot', screenshotMerging: 'Merging' },
    screenshotSaved: 'Saved', errors: { screenshotFailed: 'Screenshot failed' },
} }))
vi.mock('../../ts/process/composerActions.svelte', () => ({ sendContinue: vi.fn(async () => {}), reroll: vi.fn(async () => {}) }))
vi.mock('../../ts/chatShell/sendFailure.svelte', () => ({ shellGenerationSource: (closeMenu: () => void) => ({ closeMenu }) }))
vi.mock('../../ts/process/tts', () => ({ stopTTS: vi.fn() }))
vi.mock('../../ts/process/ttsModes', () => ({ canChatSpeak: vi.fn(() => false) }))
vi.mock('../../ts/util', () => ({ findCharacterbyId: vi.fn() }))
vi.mock('../../ts/alert', () => ({ showHypaV2Alert: vi.fn(), alertWait: vi.fn(), alertNormal: vi.fn(), alertError: vi.fn() }))
vi.mock('../../ts/exportNotice', () => ({ downloadNotice: (message: string) => message }))
vi.mock('../../ts/globalApi.svelte', () => ({ downloadFile: vi.fn() }))
vi.mock('../Others/PluginDefinedIcon.svelte', () => ({ default: () => ({}) }))
vi.mock('../../ts/alertBack', () => ({ closeDialogForBack: vi.fn() }))
vi.mock('../../ts/alertPrompts', () => ({ pageCovered: () => false }))
vi.mock('../../ts/caughtErrors', () => ({ recordCaughtError: vi.fn() }))

function row(target: HTMLElement, name: string): HTMLButtonElement | undefined {
    return [...target.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((button) => button.textContent === name)
}

describe('PlusSheet', () => {
    beforeEach(async () => {
        const { DBState, easyPanelStore } = await import('../../ts/stores.svelte')
        Object.assign(DBState.db, {
            useChatSticker: false, showMenuChatList: false, enableRisuaiProTools: false,
            showMenuHypaMemoryModal: false, supaModelType: 'none', hypav2: false, hypaV3: false, sideMenuRerollButton: false, ltmEngine: undefined,
            hideUnusedModes: false, visibleModes: ['rp', 'hybrid', 'utility'],
        })
        Object.assign(DBState.db.characters[0].chats[0], { message: [{ role: 'user', data: '' }, { role: 'char', data: '' }], modules: [] })
        easyPanelStore.open = false
        vi.mocked((await import('../Utility/utilityGate')).utilityVisible).mockReturnValue(false)
        vi.mocked((await import('../../ts/process/ttsModes')).canChatSpeak).mockReturnValue(false)
        vi.clearAllMocks()
    })

    test('Continue requires two messages ending with a character reply', async () => {
        const { DBState } = await import('../../ts/stores.svelte')
        const { sendContinue } = await import('../../ts/process/composerActions.svelte')
        const { default: PlusSheet } = await import('./PlusSheet.svelte')
        const target = document.createElement('div')
        document.body.appendChild(target)
        const props = $state({ open: true, opener: null, background: [], onclose: () => { props.open = false }, onstickers: vi.fn(), onchatlist: vi.fn(), onmodules: vi.fn() })
        const app = mount(PlusSheet, { target, props })
        flushSync()
        expect(row(target, 'Continue')?.disabled).toBe(false)
        for (const label of ['Stickers', 'Chat list', 'Easy panel', 'Hypa V2', 'Modules', 'Reroll', 'Utility']) expect(row(target, label)).toBeUndefined()
        Object.assign(DBState.db.characters[0].chats[0], { message: [{ role: 'char', data: '' }] })
        flushSync()
        expect(row(target, 'Continue')?.disabled).toBe(true)
        Object.assign(DBState.db.characters[0].chats[0], { message: [{ role: 'char', data: '' }, { role: 'user', data: '' }] })
        flushSync()
        expect(row(target, 'Continue')?.disabled).toBe(true)
        Object.assign(DBState.db.characters[0].chats[0], { message: [{ role: 'user', data: '' }, { role: 'char', data: '' }] })
        flushSync()
        row(target, 'Continue')?.click()
        await tick()
        expect(sendContinue).toHaveBeenCalledOnce()
        await unmount(app)
        target.remove()
    })

    test('the sheet is named Tools, not the message action name', async () => {
        const { default: PlusSheet } = await import('./PlusSheet.svelte')
        const target = document.createElement('div')
        document.body.appendChild(target)
        const props = $state({ open: true, opener: null, background: [], onclose: () => { props.open = false }, onstickers: vi.fn(), onchatlist: vi.fn(), onmodules: vi.fn() })
        const app = mount(PlusSheet, { target, props })
        flushSync()
        expect(target.querySelector('[data-part="chat-sheet"]')?.getAttribute('aria-label')).toBe('Tools')
        await unmount(app)
        target.remove()
    })

    test('gated menu rows, Utility Home order, keyboard and Back', async () => {
        const { DBState, selectedCharID } = await import('../../ts/stores.svelte')
        const utility = await import('../Utility/utilityGate')
        Object.assign(DBState.db, {
            useChatSticker: true, showMenuChatList: true, enableRisuaiProTools: true,
            showMenuHypaMemoryModal: true, supaModelType: 'hypav2', hypav2: true, sideMenuRerollButton: true,
        })
        vi.mocked(utility.utilityVisible).mockReturnValue(true)
        const { default: PlusSheet } = await import('./PlusSheet.svelte')
        const target = document.createElement('div')
        document.body.appendChild(target)
        const props = $state({ open: true, opener: null, background: [], onclose: () => { props.open = false }, onstickers: vi.fn(), onchatlist: vi.fn(), onmodules: vi.fn() })
        const app = mount(PlusSheet, { target, props })
        flushSync()
        for (const label of ['Stickers', 'Chat list', 'Easy panel', 'Hypa V2', 'Modules', 'Reroll', 'Utility', 'Hybrid', 'Plugin menu']) expect(row(target, label)).toBeDefined()
        row(target, 'Stickers')?.focus()
        row(target, 'Stickers')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
        expect(document.activeElement).toBe(row(target, 'Hybrid'))
        row(target, 'Chat list')?.click()
        expect(props.onchatlist).toHaveBeenCalledOnce()
        flushSync()
        props.open = true
        flushSync()
        row(target, 'Modules')?.click()
        expect(props.onmodules).toHaveBeenCalledOnce()
        flushSync()
        props.open = true
        flushSync()
        const events: string[] = []
        const stopUtility = utility.utilityOpen.subscribe((open) => { if (open) events.push('utility') })
        const stopSelection = selectedCharID.subscribe((id) => { if (id === -1) events.push('home') })
        row(target, 'Utility')?.click()
        expect(events).toEqual(['home', 'utility'])
        expect(props.open).toBe(false)
        stopUtility()
        stopSelection()
        await unmount(app)
        target.remove()
    })

    // RR: the Hybrid item asks openHybridEntry and leaves the chat only when the entry was granted (a declined ask changes nothing).
    for (const [outcome, entered, expectedId] of [['declined or refused', false, 3], ['granted', true, -1]] as const) {
        test(`tapping the Hybrid item calls openHybridEntry once; ${outcome} -> selectedCharID ${expectedId}`, async () => {
            const { selectedCharID } = await import('../../ts/stores.svelte')
            const utility = await import('../Utility/utilityGate')
            const { openHybridEntry } = await import('../Utility/hybridEntry')
            vi.mocked(utility.utilityVisible).mockReturnValue(true)
            vi.mocked(openHybridEntry).mockResolvedValueOnce(entered)
            selectedCharID.set(3)
            utility.utilityOpen.set(false)
            const { default: PlusSheet } = await import('./PlusSheet.svelte')
            const target = document.createElement('div')
            document.body.appendChild(target)
            const props = $state({ open: true, opener: null, background: [], onclose: () => { props.open = false }, onstickers: vi.fn(), onchatlist: vi.fn(), onmodules: vi.fn() })
            const app = mount(PlusSheet, { target, props })
            flushSync()
            row(target, 'Hybrid')?.click()
            // The id is untouched until the ask resolves: no clearing before the entry is granted.
            expect(get(selectedCharID)).toBe(3)
            await vi.waitFor(() => expect(get(selectedCharID)).toBe(expectedId))
            await new Promise((resolve) => setTimeout(resolve, 0))
            expect(openHybridEntry).toHaveBeenCalledOnce()
            expect(get(selectedCharID)).toBe(expectedId)
            expect(get(utility.utilityOpen)).toBe(false)
            expect(props.open).toBe(false)
            await unmount(app)
            target.remove()
        })
    }

    // T-WIRE1: the Hybrid entry is made from the open character; a group or nothing open passes no chaId.
    for (const [label, arrange, expected] of [
        ['a character', () => {}, { readingChaId: 'c' }],
        ['a group', (db: { characters: Array<{ type: string }> }) => { db.characters[0].type = 'group' }, {}],
        ['no character open', (_db: unknown, ids: { selId: number }) => { ids.selId = 9 }, {}],
    ] as const) {
        test(`T-WIRE1: the Hybrid item over ${label} calls openHybridEntry with ${JSON.stringify(expected)}`, async () => {
            const { DBState, selIdState } = await import('../../ts/stores.svelte')
            const utility = await import('../Utility/utilityGate')
            const { openHybridEntry } = await import('../Utility/hybridEntry')
            vi.mocked(utility.utilityVisible).mockReturnValue(true)
            const db = DBState.db as unknown as { characters: Array<{ type: string }> }
            const before = db.characters[0].type
            const ids = selIdState as { selId: number }
            arrange(db, ids)
            const { default: PlusSheet } = await import('./PlusSheet.svelte')
            const target = document.createElement('div')
            document.body.appendChild(target)
            const props = $state({ open: true, opener: null, background: [], onclose: () => { props.open = false }, onstickers: vi.fn(), onchatlist: vi.fn(), onmodules: vi.fn() })
            const app = mount(PlusSheet, { target, props })
            flushSync()
            row(target, 'Hybrid')?.click()
            await new Promise((resolve) => setTimeout(resolve, 0))
            expect(openHybridEntry).toHaveBeenCalledExactlyOnceWith(expected)
            db.characters[0].type = before
            ids.selId = 0
            await unmount(app)
            target.remove()
        })
    }
    // U10 (RR for the Hybrid row, CG for the Utility row): the Hybrid item shows iff the Hybrid toggle is on and Utility is available.
    for (const [hide, visible, utilityOn, hybridOn] of [
        [false, ['rp', 'hybrid', 'utility'], true, true],
        [false, ['rp'], true, true],
        [true, ['rp', 'utility'], true, false],
        [true, ['rp', 'hybrid'], true, true],
        [true, ['rp', 'hybrid'], false, false],
        [false, ['rp', 'hybrid', 'utility'], false, false],
        [true, ['rp', 'utility'], false, false],
    ] as const) {
        test(`U10: hideUnusedModes=${hide} visibleModes=${visible.join('+')} utilityVisible=${utilityOn} -> Hybrid item ${hybridOn}`, async () => {
            const { DBState } = await import('../../ts/stores.svelte')
            const utility = await import('../Utility/utilityGate')
            Object.assign(DBState.db, { hideUnusedModes: hide, visibleModes: [...visible] })
            vi.mocked(utility.utilityVisible).mockReturnValue(utilityOn)
            const { default: PlusSheet } = await import('./PlusSheet.svelte')
            const target = document.createElement('div')
            document.body.appendChild(target)
            const props = $state({ open: true, opener: null, background: [], onclose: () => { props.open = false }, onstickers: vi.fn(), onchatlist: vi.fn(), onmodules: vi.fn() })
            const app = mount(PlusSheet, { target, props })
            flushSync()
            expect(row(target, 'Hybrid') !== undefined).toBe(hybridOn)
            // CG: the Utility item follows utilityVisible alone and never the mode toggles.
            expect(row(target, 'Utility') !== undefined).toBe(utilityOn)
            await unmount(app)
            target.remove()
        })
    }

    test('Back closes the open menu', async () => {
        const { default: PlusSheet } = await import('./PlusSheet.svelte')
        const { dispatchBack } = await import('../../ts/backHandlers')
        const target = document.createElement('div')
        document.body.appendChild(target)
        const props = $state({ open: true, opener: null, background: [], onclose: () => { props.open = false }, onstickers: vi.fn(), onchatlist: vi.fn(), onmodules: vi.fn() })
        const app = mount(PlusSheet, { target, props })
        flushSync()
        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(props.open).toBe(false)
        await unmount(app)
        target.remove()
    })

    test('the Toggles item comes last with the summary and opens the panel; without a handler there is no item', async () => {
        const { DBState } = await import('../../ts/stores.svelte')
        const utility = await import('../Utility/utilityGate')
        Object.assign(DBState.db, {
            useChatSticker: true, showMenuChatList: true, enableRisuaiProTools: true,
            showMenuHypaMemoryModal: true, supaModelType: 'hypav2', hypav2: true, sideMenuRerollButton: true,
        })
        vi.mocked(utility.utilityVisible).mockReturnValue(true)
        const { default: PlusSheet } = await import('./PlusSheet.svelte')
        const target = document.createElement('div')
        document.body.appendChild(target)
        const ontoggles = vi.fn()
        const props = $state({ open: true, opener: null, background: [], onclose: () => { props.open = false }, onstickers: vi.fn(), onchatlist: vi.fn(), onmodules: vi.fn() })
        const app = mount(PlusSheet, { target, props })
        flushSync()
        expect(target.querySelector('[data-item="toggles"]')).toBeNull()
        await unmount(app)
        const withToggles = $state({ open: true, opener: null, background: [], onclose: () => { withToggles.open = false }, onstickers: vi.fn(), onchatlist: vi.fn(), onmodules: vi.fn(), ontoggles, togglesSummary: () => '5 toggles · 2 on' })
        const second = mount(PlusSheet, { target, props: withToggles })
        flushSync()
        const items = [...target.querySelectorAll<HTMLElement>('[role="menuitem"]')]
        expect(items.at(-1)?.getAttribute('data-item')).toBe('toggles')
        expect(items.at(-1)?.textContent).toContain('Toggles')
        expect(items.at(-1)?.textContent).toContain('5 toggles · 2 on')
        items.at(-1)?.click()
        expect(ontoggles).toHaveBeenCalledOnce()
        expect(withToggles.open).toBe(false)
        await unmount(second)
        target.remove()
    })

    test('speech and V3 memory rows follow their gates', async () => {
        const { DBState, hypaV3ModalOpen } = await import('../../ts/stores.svelte')
        const { canChatSpeak } = await import('../../ts/process/ttsModes')
        vi.mocked(canChatSpeak).mockReturnValue(true)
        Object.assign(DBState.db, { showMenuHypaMemoryModal: true, hypav2: false, hypaV3: true })
        const { default: PlusSheet } = await import('./PlusSheet.svelte')
        const target = document.createElement('div')
        document.body.appendChild(target)
        const props = $state({ open: true, opener: null, background: [], onclose: () => { props.open = false }, onstickers: vi.fn(), onchatlist: vi.fn(), onmodules: vi.fn() })
        const app = mount(PlusSheet, { target, props })
        flushSync()
        expect(row(target, 'Stop speech')).toBeDefined()
        expect(row(target, 'Hypa V3')).toBeDefined()
        row(target, 'Hypa V3')?.click()
        expect(get(hypaV3ModalOpen)).toBe(true)
        await unmount(app)
        target.remove()
    })

    test('UI1 reproducer: ChroMemory over V2 and V3 flags offers the ChroMemory row and no Hypa row; a click opens the modal flag', async () => {
        const { DBState, hypaV3ModalOpen } = await import('../../ts/stores.svelte')
        hypaV3ModalOpen.set(false)
        Object.assign(DBState.db, { showMenuHypaMemoryModal: true, supaModelType: 'distilbart', hypav2: true, hypaV3: true, ltmEngine: true })
        const { default: PlusSheet } = await import('./PlusSheet.svelte')
        const target = document.createElement('div')
        document.body.appendChild(target)
        const props = $state({ open: true, opener: null, background: [], onclose: () => { props.open = false }, onstickers: vi.fn(), onchatlist: vi.fn(), onmodules: vi.fn() })
        const app = mount(PlusSheet, { target, props })
        flushSync()
        expect(row(target, 'Hypa V2')).toBeUndefined()
        expect(row(target, 'Hypa V3')).toBeUndefined()
        expect(row(target, 'ChroMemory Modal')).toBeDefined()
        row(target, 'ChroMemory Modal')?.click()
        expect(get(hypaV3ModalOpen)).toBe(true)
        await unmount(app)
        target.remove()
    })

    test('UI1 reproducer: ChroMemory with the menu setting off offers no memory row (MC-3205)', async () => {
        const { DBState } = await import('../../ts/stores.svelte')
        Object.assign(DBState.db, { showMenuHypaMemoryModal: false, hypav2: false, hypaV3: false, ltmEngine: true })
        const { default: PlusSheet } = await import('./PlusSheet.svelte')
        const target = document.createElement('div')
        document.body.appendChild(target)
        const props = $state({ open: true, opener: null, background: [], onclose: () => { props.open = false }, onstickers: vi.fn(), onchatlist: vi.fn(), onmodules: vi.fn() })
        const app = mount(PlusSheet, { target, props })
        flushSync()
        expect(row(target, 'ChroMemory Modal')).toBeUndefined()
        await unmount(app)
        target.remove()
    })
})

// The onboarding entry: shown for a loaded chat of a character with an active onboarding, absent while the chat is a
// cold-storage pointer, and a tap opens the layer for the shown chat. Real onboarding helpers and layer store.
describe('PlusSheet onboarding entry', () => {
    const active = { enabled: true, mode: 'html', questions: [], html: '<b>x</b>' }

    async function mountSheet() {
        const { default: PlusSheet } = await import('./PlusSheet.svelte')
        const target = document.createElement('div')
        document.body.appendChild(target)
        const props = $state({ open: true, opener: null, background: [], onclose: () => { props.open = false }, onstickers: vi.fn(), onchatlist: vi.fn(), onmodules: vi.fn() })
        const app = mount(PlusSheet, { target, props })
        flushSync()
        return { target, props, app }
    }

    async function setup(options: { onboarding?: Record<string, unknown>, first?: string, type?: string }) {
        const { DBState } = await import('../../ts/stores.svelte')
        const character = DBState.db.characters[0] as unknown as Record<string, unknown>
        character.onboarding = options.onboarding
        character.type = options.type ?? 'character'
        Object.assign(DBState.db.characters[0].chats[0], { message: options.first ? [{ role: 'char', data: options.first }] : [{ role: 'user', data: '' }, { role: 'char', data: '' }] })
    }

    afterEach(async () => {
        const { DBState } = await import('../../ts/stores.svelte')
        const character = DBState.db.characters[0] as unknown as Record<string, unknown>
        character.onboarding = undefined
        character.type = 'character'
        const { closeOnboardingModal } = await import('../../ts/onboardingModal.svelte')
        closeOnboardingModal()
    })

    test('SH3 R: an active onboarding on a loaded chat shows the entry, and a tap opens the layer for that chat and closes the menu', async () => {
        const { DBState } = await import('../../ts/stores.svelte')
        const { onboardingModalStore, onboardingModalTarget } = await import('../../ts/onboardingModal.svelte')
        await setup({ onboarding: active })
        const { target, props, app } = await mountSheet()
        expect(row(target, 'Onboarding')).toBeDefined()
        row(target, 'Onboarding')!.click()
        flushSync()
        expect(onboardingModalStore.open).toBe(true)
        expect(onboardingModalTarget()?.chaId).toBe('c')
        expect(onboardingModalTarget()?.chat).toBe(DBState.db.characters[0].chats[0])
        expect(props.open).toBe(false)
        await unmount(app)
        target.remove()
    })

    test('SH3 G: no entry without an onboarding, with a blank one, or for a group (passes before and after)', async () => {
        for (const options of [{}, { onboarding: { ...active, html: '  ' } }, { onboarding: active, type: 'group' }]) {
            await setup(options)
            const { target, app } = await mountSheet()
            expect(row(target, 'Onboarding')).toBeUndefined()
            await unmount(app)
            target.remove()
        }
    })

    test('SH3 R: no entry while the chat is a cold-storage pointer, and the entry appears once the pointer is replaced', async () => {
        const { DBState } = await import('../../ts/stores.svelte')
        const { coldStorageHeader } = await import('../../ts/process/coldstorageData')
        await setup({ onboarding: active, first: coldStorageHeader + 'key-1' })
        const { target, app } = await mountSheet()
        expect(row(target, 'Onboarding')).toBeUndefined()
        Object.assign(DBState.db.characters[0].chats[0], { message: [{ role: 'char', data: 'loaded' }] })
        flushSync()
        expect(row(target, 'Onboarding')).toBeDefined()
        await unmount(app)
        target.remove()
    })
})
