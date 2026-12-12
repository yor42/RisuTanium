// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { registerDraft, resetLocalDraftsForTest } from '../localDrafts'
import { resetComposerDraftsForTests, write } from '../process/composerDrafts.svelte'
import { beginChatFileUpload, createComposerSurface } from '../process/composerSurface.svelte'
import { effect_root } from 'svelte/internal/client'
import { activeUnits } from '../process/activeUnits'

const fixture = {
    db: { db: { characters: [{ chaId: 'char', chatPage: 0, chats: [{ id: 'chat' }] }] } },
    selection: { selId: 0 },
    busy: false,
    auto: false,
    writing: false,
}

vi.mock('../stores.svelte', () => ({ DBState: fixture.db, selIdState: fixture.selection }))
vi.mock('../process/composerActions.svelte', () => ({
    isComposerBusy: () => fixture.busy,
    isAutoModeActive: () => fixture.auto,
}))
vi.mock('../process/chatOrigin', () => ({ isWriting: () => fixture.writing }))
vi.mock('../process/messageEditorController.svelte', () => ({ translationEditLoading: vi.fn(() => 0) }))

beforeEach(() => {
    fixture.db.db.characters[0].chats[0] = { id: 'chat' }
    activeUnits.resetForTests()
    fixture.busy = false
    fixture.auto = false
    fixture.writing = false
    resetLocalDraftsForTest()
    resetComposerDraftsForTests()
})

describe('S0 flip blocker', () => {
    test('each clause returns its reason and the first match wins', async () => {
        const { shellFlipBlocker } = await import('./flipBlocker')
        expect(shellFlipBlocker()).toBeNull()
        fixture.writing = true
        expect(shellFlipBlocker()?.reasonKey).toBe('chatShellFlipRefusedWorking')
        registerDraft('editor', 'message')
        expect(shellFlipBlocker()?.reasonKey).toBe('chatShellFlipRefusedWorking')
        fixture.writing = false
        expect(shellFlipBlocker()?.reasonKey).toBe('chatShellFlipRefusedEditing')
        resetLocalDraftsForTest()
        write({ chaId: 'char', chatId: 'chat' }, (record) => { record.fileInput = ['file'] })
        expect(shellFlipBlocker()?.reasonKey).toBe('chatShellFlipRefusedAttachment')
        const settleUpload = beginChatFileUpload()
        expect(shellFlipBlocker()?.reasonKey).toBe('chatShellFlipRefusedAttachment')
        resetComposerDraftsForTests()
        expect(shellFlipBlocker()?.reasonKey).toBe('chatShellFlipRefusedUploading')
        settleUpload()
        expect(shellFlipBlocker()).toBeNull()
        fixture.busy = true
        expect(shellFlipBlocker()?.reasonKey).toBe('chatShellFlipRefusedGenerating')
        fixture.busy = false
        fixture.auto = true
        expect(shellFlipBlocker()?.reasonKey).toBe('chatShellFlipRefusedGenerating')
        fixture.auto = false
        // A unit held in the page's registry is what makes the flip refuse; the blocker never loads the send module for it.
        expect(activeUnits.unit({ chaId: 'char', chatId: 'chat' }).take()).toBe(true)
        expect(shellFlipBlocker()?.reasonKey).toBe('chatShellFlipRefusedGenerating')
    })

    test('a registered message editor blocks the flip', async () => {
        const { shellFlipBlocker } = await import('./flipBlocker')
        registerDraft('message:current', 'message')
        expect(shellFlipBlocker()).toEqual({ kind: 'editing', reasonKey: 'chatShellFlipRefusedEditing' })
    })

    test('a translation load blocks while the controller reports work', async () => {
        const { shellFlipBlocker } = await import('./flipBlocker')
        const { translationEditLoading } = await import('../process/messageEditorController.svelte')
        vi.mocked(translationEditLoading).mockReturnValueOnce(1)
        expect(shellFlipBlocker()?.reasonKey).toBe('chatShellFlipRefusedEditing')
        expect(shellFlipBlocker()).toBeNull()
    })

    test('any text or attachment in the unkeyed fallback record blocks the flip, an empty record does not', async () => {
        const { shellFlipBlocker } = await import('./flipBlocker')
        const character = fixture.db.db.characters[0]
        const chat = {} as typeof character.chats[0]
        character.chats[0] = chat
        let surface!: ReturnType<typeof createComposerSurface>
        const destroy = effect_root(() => { surface = createComposerSurface({ character: () => character as never, chat: () => chat as never }) })
        surface.writeDraftAt(null, () => {})
        expect(shellFlipBlocker()).toBeNull()
        surface.writeDraftAt(null, (record) => { record.messageInput = 'typed' })
        expect(shellFlipBlocker()).toEqual({ kind: 'draft', reasonKey: 'chatShellFlipRefusedDraft' })
        surface.writeDraftAt(null, (record) => { record.messageInput = ''; record.messageInputTranslate = 'translated' })
        expect(shellFlipBlocker()?.reasonKey).toBe('chatShellFlipRefusedDraft')
        surface.writeDraftAt(null, (record) => { record.messageInputTranslate = ''; record.fileInput = ['file'] })
        expect(shellFlipBlocker()?.reasonKey).toBe('chatShellFlipRefusedAttachment')
        surface.writeDraftAt(null, (record) => { record.fileInput = [] })
        expect(shellFlipBlocker()).toBeNull()
        destroy()
    })
})