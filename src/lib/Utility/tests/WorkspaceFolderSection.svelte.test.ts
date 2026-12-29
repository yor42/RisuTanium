// @vitest-environment jsdom

/**
 * The folder section of the workspace manager (#1269 T6-2b). (NR) = new rule; (G) = guard.
 *
 * REAL: the manager component, the workspace model and config writers, `resolveRunFolder`, the folder consent over an
 * in-memory byte store, the folder backend, with the folder commands answered at the invoke wire in the native shapes.
 * MOCKED: `DBState`, the dialogs, the toast, the file chooser, the byte store, the model request. The native chooser itself
 * is not exercised. Everything the section shows is checked as rendered text in jsdom.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database, UtilityWorkspace } from 'src/ts/storage/database.svelte'
import type { ByteStore } from 'src/ts/storage/store/contract'

const h = vi.hoisted(() => ({
    confirm: vi.fn(async (_message: string) => true),
    select: vi.fn(async () => '0'),
    toast: vi.fn(),
    store: null as ByteStore | null,
    dirs: { home: async () => 'C:\\Users\\u', data: async () => 'C:\\Users\\u\\AppData\\Roaming', local: async () => 'C:\\Users\\u\\AppData\\Local' },
}))
vi.mock('@tauri-apps/api/path', async (importOriginal) => ({
    ...await importOriginal<typeof import('@tauri-apps/api/path')>(),
    homeDir: () => h.dirs.home(),
    appDataDir: () => h.dirs.data(),
    appLocalDataDir: () => h.dirs.local(),
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/alert', () => ({ alertConfirm: h.confirm, alertSelect: h.select, alertToast: h.toast }))
vi.mock('src/ts/globalApi.svelte', () => ({ downloadFile: vi.fn(), saveAsset: vi.fn(), loadAsset: vi.fn(), getFileSrc: vi.fn(), readImage: vi.fn() }))
vi.mock('src/ts/util', () => ({ selectMultipleFileObjects: vi.fn(), selectSingleFileObject: vi.fn() }))
vi.mock('src/ts/process/mcp/toolGrants', () => ({ removeWorkspaceToolGrants: vi.fn(async () => undefined) }))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: vi.fn() }))
// The real consent, with the one function that adds a native root wrapped so a row can count the picks that go through it.
vi.mock('src/ts/process/mcp/folder/folderConsent', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/ts/process/mcp/folder/folderConsent')>()
    return { ...actual, pickWorkspaceFolder: vi.fn(actual.pickWorkspaceFolder) }
})

import { language } from 'src/lang'
import { setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { WireOs } from 'src/ts/storage/tests/tauriWireFake'
import { DBState } from 'src/ts/stores.svelte'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { bindFolder, clearFolderConsentForRestore, FOLDER_CONSENT_KEY, getFolderConsent, pickWorkspaceFolder, resetFolderConsentForTests } from 'src/ts/process/mcp/folder/folderConsent'
import { installFolderWire, RejectWith, type FolderWire } from 'src/ts/process/mcp/folder/tests/folderWire'
import { setWorkspaceFolderLabel } from 'src/ts/process/utility/workspace/workspaceConfig'
import WorkspaceManager from '../WorkspaceManager.svelte'

const text = language.utility.workspaces
const CANON = 'C:\\work\\proj'
const RLO = String.fromCharCode(0x202E)

type Native = { pick: () => unknown, checkRoot: unknown, forget?: () => unknown, forgetAll?: () => unknown }
let store: MemoryByteStore
let fw: FolderWire
let native: Native
const mounted: Array<{ instance: object, target: HTMLElement }> = []

function installNative(os: WireOs): void {
    fw?.uninstall()
    fw = installFolderWire(os)
    fw.reply = (cmd) => {
        switch (cmd) {
            case 'folder_pick': return native.pick()
            case 'folder_check_root': return native.checkRoot
            case 'folder_forget': return native.forget === undefined ? { roots: 0, kept: true } : native.forget()
            case 'folder_forget_all': return native.forgetAll === undefined ? { ok: true } : native.forgetAll()
            default: return { roots: 0, kept: true }
        }
    }
}

function seed(over: Partial<UtilityWorkspace> = {}): void {
    DBState.db = {
        utilityWorkspaces: [
            { id: 'w1', name: 'One', createdAt: 1, files: [], ...over },
            { id: 'w2', name: 'Two', createdAt: 1, files: [] },
        ],
    } as unknown as Database
}

function configOf(id = 'w1'): unknown {
    return ($state.snapshot(DBState.db.utilityWorkspaces?.find((workspace) => workspace.id === id)) as { config?: unknown }).config
}

function open(select = 'w1'): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(WorkspaceManager, { target, props: {} })
    mounted.push({ instance, target })
    flushSync()
    const rows = Array.from(target.querySelectorAll<HTMLElement>('[data-testid="workspace-row"]'))
    rows.find((row) => row.textContent?.includes(select === 'w1' ? 'One' : 'Two'))?.click()
    flushSync()
    return target
}

const byId = (root: HTMLElement, id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const buttonWithText = (root: HTMLElement, label: string) => Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === label) ?? null

async function until(root: HTMLElement, check: () => void): Promise<void> {
    await vi.waitFor(() => {
        flushSync()
        check()
    })
}

/** Waits until the section has resolved its state (loading is over). */
async function shown(root: HTMLElement, id: string): Promise<HTMLElement> {
    await until(root, () => expect(byId(root, id)).not.toBeNull())
    return byId(root, id)!
}

async function click(root: HTMLElement, label: string): Promise<void> {
    const button = buttonWithText(root, label)
    if (button === null) {
        throw new Error(`no button "${label}"`)
    }
    button.click()
    flushSync()
}

/** A pick answer as the native command replies. */
const picked = (canon: string, label = 'proj', kept = true) => ({ cancelled: false, canon, label, kept })

beforeAll(async () => {
    // The section loads the run owner by dynamic import; warm it so the first test does not pay for the module graph.
    await import('src/ts/process/utility/utilityConversation.svelte')
}, 60000)

beforeEach(() => {
    store =createMemoryByteStore()
    h.store = store
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    h.toast.mockReset()
    resetFolderConsentForTests()
    native = { pick: () => ({ cancelled: true }), checkRoot: { ok: true } }
    installNative('windows')
    setPageStorageMode({ kind: 'store2' })
    seed()
    vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { process.stderr.write('CERR ' + a.map(String).join(' ') + '\n') })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => { })
        target.remove()
    }
    fw.uninstall()
    vi.restoreAllMocks()
})

describe('where the section is shown', () => {
    test('T-S2i F19 on android the section shows the phone heading, the notes, Choose and Forget all folders, and no desktop heading', async () => {
        installNative('android')
        const root = open()

        await shown(root, 'workspace-folder-secret')

        const headings = Array.from(root.querySelectorAll('h3')).map((node) => node.textContent)
        expect(headings).toContain(text.folderPhoneHeading)
        expect(headings).not.toContain(text.folderHeading)
        expect(byId(root, 'workspace-folder-phone-note')?.textContent).toBe(text.folderPhoneNote)
        expect(byId(root, 'workspace-folder-hybrid-line')?.textContent).toBe(text.folderHybridPhoneLine)
        await until(root, () => expect(buttonWithText(root, text.folderPick)).not.toBeNull())
        expect(buttonWithText(root, text.folderForgetAll)).not.toBeNull()
    })

    test('T-S2u the desktop section has no Forget all folders control and no phone text', async () => {
        const root = open()

        await shown(root, 'workspace-folder-secret')

        expect(buttonWithText(root, text.folderForgetAll)).toBeNull()
        expect(byId(root, 'workspace-folder-phone-note')).toBeNull()
        expect(byId(root, 'workspace-folder-hybrid-line')).toBeNull()
    })

    test('on the desktop the section shows the heading, the secret note and the disclaimer, and a lone Choose button (state 1)', async () => {
        const root = open()

        await shown(root, 'workspace-folder-secret')

        expect(byId(root, 'workspace-folder-secret')?.textContent).toBe(text.folderSecretNote)
        expect(byId(root, 'workspace-folder-disclaimer')?.textContent).toBe(text.folderDisclaimer)
        expect(Array.from(root.querySelectorAll('h3')).map((node) => node.textContent)).toContain(text.folderHeading)
        await until(root, () => expect(buttonWithText(root, text.folderPick)).not.toBeNull())
        expect(buttonWithText(root, text.folderRemove)).toBeNull()
        expect(byId(root, 'workspace-folder-not-bound')).toBeNull()
        expect(byId(root, 'workspace-folder-bound')).toBeNull()
    })
})

describe('the states', () => {
    test('state 2: a label from another device without consent reads "not linked on this device" with the label and Choose, and no Remove', async () => {
        expect(setWorkspaceFolderLabel('w1', 'notes')).toEqual({ ok: true })
        const root = open()

        const line = await shown(root, 'workspace-folder-not-bound')

        expect(line.textContent).toContain(text.folderNotBound)
        expect(byId(root, 'workspace-folder-name')?.textContent).toBe('notes')
        expect(line.previousElementSibling?.contains(byId(root, 'workspace-folder-name'))).toBe(true)
        expect(buttonWithText(root, text.folderPick)).not.toBeNull()
        expect(buttonWithText(root, text.folderRemove)).toBeNull()
    })

    test('F18 a folder value that holds a path reads as not linked and shows no part of it', async () => {
        seed({ config: { v: 1, folder: { path: 'C:\\Users\\secretname' } } })
        const root = open()

        const line = await shown(root, 'workspace-folder-not-bound')

        expect(line.textContent).toContain(text.folderNotBound)
        expect(root.textContent).not.toContain('secretname')
        expect(byId(root, 'workspace-folder-name')).toBeNull()
    })

    test('consent the native side does not honour still offers Remove, so a stale binding can be removed', async () => {
        await bindFolder('w1', CANON)
        native.checkRoot = new RejectWith('not-consented')
        const root = open()

        await shown(root, 'workspace-folder-not-bound')
        await until(root, () => expect(buttonWithText(root, text.folderRemove)).not.toBeNull())
        await click(root, text.folderRemove)
        await until(root, () => expect(buttonWithText(root, text.folderRemove)).toBeNull())

        expect(await getFolderConsent('w1')).toBeNull()
    })

    test('a bound folder that is, or is inside, the sync folder is not called missing: it says so and keeps Choose and Remove', async () => {
        await bindFolder('w1', CANON)
        expect(setWorkspaceFolderLabel('w1', 'proj-label')).toEqual({ ok: true })
        native.checkRoot = new RejectWith('sync-folder')
        const root = open()

        const line = await shown(root, 'workspace-folder-missing')

        expect(line.textContent).toBe(text.folderRefusedSyncFolder)
        expect(byId(root, 'workspace-folder-name')?.textContent).toBe('proj-label')
        expect(buttonWithText(root, text.folderRemove)).not.toBeNull()
        expect(buttonWithText(root, text.folderPick)).not.toBeNull()
    })

    test('F26/F27 state 3: a bound folder whose root is gone shows "can\'t be found" with the label and Choose', async () => {
        await bindFolder('w1', CANON)
        expect(setWorkspaceFolderLabel('w1', 'proj-label')).toEqual({ ok: true })
        native.checkRoot = new RejectWith('root-missing')
        const root = open()

        const line = await shown(root, 'workspace-folder-missing')

        expect(line.textContent).toContain(text.folderNotFound)
        expect(byId(root, 'workspace-folder-name')?.textContent).toBe('proj-label')
        expect(line.previousElementSibling?.contains(byId(root, 'workspace-folder-name'))).toBe(true)
        expect(buttonWithText(root, text.folderRemove)).not.toBeNull()
        expect(buttonWithText(root, text.folderPick)).not.toBeNull()
    })

    test('state 3 offers Remove with the same confirm, and removing unlinks the folder', async () => {
        await bindFolder('w1', CANON)
        native.checkRoot = new RejectWith('root-missing')
        const root = open()
        await shown(root, 'workspace-folder-missing')
        await until(root, () => expect(buttonWithText(root, text.folderRemove)).not.toBeNull())

        await click(root, text.folderRemove)
        await until(root, () => expect(buttonWithText(root, text.folderRemove)).toBeNull())

        expect(h.confirm).toHaveBeenCalledWith(text.folderRemoveConfirm)
        expect(text.folderRemoveConfirm).toContain('undo history stays on this device')
        expect(await getFolderConsent('w1')).toBeNull()
    })

    test('state 3 without a label names the leaf of the consented folder', async () => {
        await bindFolder('w1', CANON)
        native.checkRoot = new RejectWith('io')
        const root = open()

        await shown(root, 'workspace-folder-missing')

        expect(byId(root, 'workspace-folder-name')?.textContent).toBe('proj')
    })

    test('M-leaf state 4 shows the leaf of the consented folder and never the label, with Remove', async () => {
        await bindFolder('w1', CANON)
        expect(setWorkspaceFolderLabel('w1', 'a-different-label')).toEqual({ ok: true })
        const root = open()

        await shown(root, 'workspace-folder-bound')

        expect(byId(root, 'workspace-folder-leaf')?.textContent).toBe('proj')
        expect(root.textContent).not.toContain('a-different-label')
        expect(buttonWithText(root, text.folderRemove)).not.toBeNull()
    })

    test.each([
        ['an extended drive path on Windows', 'windows', '\\\\?\\C:\\a\\leaf', 'leaf'],
        ['an extended UNC path on Windows', 'windows', '\\\\?\\UNC\\server\\share\\leaf', 'leaf'],
        ['a trailing separator', 'windows', 'C:\\a\\leaf\\', 'leaf'],
        ['a backslash inside a Linux name', 'linux', '/home/u/a\\b', 'a\\b'],
        ['a macOS path', 'macos', '/Users/u/Notes', 'Notes'],
    ] as const)('E5 the leaf of %s', async (_name, os, canon, leaf) => {
        installNative(os)
        await bindFolder('w1', canon)
        const root = open()

        await shown(root, 'workspace-folder-bound')

        expect(byId(root, 'workspace-folder-leaf')?.textContent).toBe(leaf)
    })
})

describe('F33 hostile text', () => {
    test('M102 a label is rendered as text: no element is created, a bidi override is shown as an escape, and 200 code points show 80', async () => {
        await bindFolder('w1', CANON)
        native.checkRoot = new RejectWith('root-missing')
        const hostile = `<img src=x onerror=1>${RLO}evil`
        seed({ config: { v: 1, folder: { v: 1, label: hostile } } })
        let root = open()
        await shown(root, 'workspace-folder-missing')

        expect(root.querySelector('img')).toBeNull()
        expect(byId(root, 'workspace-folder-name')?.textContent).toBe('<img src=x onerror=1>\\u202eevil')
        expect(byId(root, 'workspace-folder-name')?.tagName).toBe('BDI')

        seed({ config: { v: 1, folder: { v: 1, label: 'x'.repeat(200) } } })
        root = open()
        await until(root, () => expect(byId(root, 'workspace-folder-name')?.textContent).toBe('x'.repeat(80)))
    })

    test('the name of the other workspace in the in-use text is clipped and escaped', async () => {
        const hostileName = `${RLO}${'n'.repeat(200)}`
        DBState.db.utilityWorkspaces![0].name = hostileName
        await bindFolder('w1', CANON)
        native.pick = () => picked(CANON)
        const root = open('w2')
        await until(root, () => expect(buttonWithText(root, text.folderPick)).not.toBeNull())

        await click(root, text.folderPick)
        const notice = await shown(root, 'workspace-folder-notice')

        expect(notice.textContent).toContain('\\u202e')
        expect(notice.textContent).not.toContain(RLO)
        expect(notice.textContent).toBe(text.folderInUseElsewhere(`\\u202e${'n'.repeat(79)}`))
    })
})

describe('F30 the pick', () => {
    test('a pick binds through the consent, stores only {v:1,label} in the record, and state 4 shows the leaf', async () => {
        native.pick = () => picked(CANON, 'proj', true)
        const root = open()
        await until(root, () => expect(buttonWithText(root, text.folderPick)).not.toBeNull())

        await click(root, text.folderPick)
        await shown(root, 'workspace-folder-bound')

        expect(await getFolderConsent('w1')).toBe(CANON)
        expect(configOf()).toEqual({ v: 1, folder: { v: 1, label: 'proj' } })
        expect(JSON.stringify(configOf())).not.toContain('work')
        expect(byId(root, 'workspace-folder-leaf')?.textContent).toBe('proj')
        expect(byId(root, 'workspace-folder-notice')).toBeNull()
    })

    test('a cancelled pick changes nothing and says nothing', async () => {
        const root = open()
        await until(root, () => expect(buttonWithText(root, text.folderPick)).not.toBeNull())

        await click(root, text.folderPick)
        await until(root, () => expect(fw.callsOf('folder_pick')).toHaveLength(1))
        await new Promise((resolve) => setTimeout(resolve, 20))
        flushSync()

        expect(byId(root, 'workspace-folder-notice')).toBeNull()
        expect(await getFolderConsent('w1')).toBeNull()
        expect(configOf()).toBeUndefined()
    })

    test.each([
        ['drive-root', new RejectWith('drive-root'), text.folderRefusedDriveRoot],
        ['profile-root', new RejectWith('profile-root'), text.folderRefusedProfileRoot],
        ['app-data', new RejectWith('app-data'), text.folderRefusedAppData],
        ['floor-dir', new RejectWith('floor-dir'), text.folderRefusedFloorDir],
        ['this-pc', new RejectWith('this-pc'), text.folderRefusedThisPc],
        ['wsl-folder', new RejectWith('wsl-folder'), text.folderRefusedWsl],
        ['unverifiable', new RejectWith('unverifiable'), text.folderRefusedUnverifiable],
        ['overlap', new RejectWith('overlap'), text.folderRefusedOverlap],
        ['unusable', new RejectWith('unusable'), text.folderRefusedUnusable],
        ['io', new RejectWith('io'), text.folderRefusedUnusable],
        ['folder-unsupported', new RejectWith('folder-unsupported'), text.folderRefusedUnusable],
        ['a malformed reply', 'nonsense', text.folderRefusedUnusable],
    ])('a refused pick (%s) shows its own text and binds nothing', async (_name, answer, expected) => {
        native.pick = () => answer
        const root = open()
        await until(root, () => expect(buttonWithText(root, text.folderPick)).not.toBeNull())

        await click(root, text.folderPick)
        const notice = await shown(root, 'workspace-folder-notice')

        expect(notice.textContent).toBe(expected)
        if (_name === 'unverifiable' || _name === 'overlap') {
            expect(notice.textContent).not.toBe(text.folderRefusedUnusable)
        }
        expect(await getFolderConsent('w1')).toBeNull()
        expect(configOf()).toBeUndefined()
    })

    test('M-E3 an empty canon is refused as unusable with no bind: the consent bytes, the native set and the record stay as they were', async () => {
        await bindFolder('w2', 'C:\\work\\other')
        const before = Array.from(store.files.get(FOLDER_CONSENT_KEY)!)
        fw.calls.length = 0
        native.pick = () => picked('', 'x', true)
        const root = open()
        await until(root, () => expect(buttonWithText(root, text.folderPick)).not.toBeNull())

        await click(root, text.folderPick)
        const notice = await shown(root, 'workspace-folder-notice')

        expect(notice.textContent).toBe(text.folderRefusedUnusable)
        expect(Array.from(store.files.get(FOLDER_CONSENT_KEY)!)).toEqual(before)
        expect(fw.callsOf('folder_forget')).toEqual([])
        expect(fw.callsOf('folder_retain')).toEqual([])
        expect(configOf()).toBeUndefined()
        expect(await getFolderConsent('w2')).toBe('C:\\work\\other')
    })

    test('the same folder or one inside another workspace is refused naming that workspace, and the picked root leaves the native set', async () => {
        await bindFolder('w1', CANON)
        fw.calls.length = 0
        native.pick = () => picked('C:\\work\\proj\\sub', 'sub')
        const root = open('w2')
        await until(root, () => expect(buttonWithText(root, text.folderPick)).not.toBeNull())

        await click(root, text.folderPick)
        const notice = await shown(root, 'workspace-folder-notice')

        expect(notice.textContent).toBe(text.folderInUseElsewhere('One'))
        expect(await getFolderConsent('w2')).toBeNull()
        expect(fw.callsOf('folder_forget').map((call) => (call.args as { canon: string }).canon)).toEqual(['C:\\work\\proj\\sub'])
        expect(configOf('w2')).toBeUndefined()
    })

    test('while a restore holds the seal Choose shows the restoring text and binds nothing', async () => {
        const cleared = await clearFolderConsentForRestore()
        native.pick = () => picked(CANON)
        const root = open()
        await until(root, () => expect(buttonWithText(root, text.folderPick)).not.toBeNull())

        await click(root, text.folderPick)
        const notice = await shown(root, 'workspace-folder-notice')

        expect(notice.textContent).toBe(text.folderBindRestoring)
        expect(configOf()).toBeUndefined()
        if (cleared.ok) {
            cleared.release()
        }
    })

    test('a consent write that fails shows "could not be saved" and binds nothing', async () => {
        store.failWrite = (key) => (key === FOLDER_CONSENT_KEY ? new Error('disk full') : null)
        native.pick = () => picked(CANON)
        const root = open()
        await until(root, () => expect(buttonWithText(root, text.folderPick)).not.toBeNull())

        await click(root, text.folderPick)
        const notice = await shown(root, 'workspace-folder-notice')

        expect(notice.textContent).toBe(text.folderNotSaved)
        expect(await getFolderConsent('w1')).toBeNull()
        expect(configOf()).toBeUndefined()
    })

    test('a root the native side could not keep shows "linked until the app closes" while the binding stands', async () => {
        native.pick = () => picked(CANON, 'proj', false)
        const root = open()
        await until(root, () => expect(buttonWithText(root, text.folderPick)).not.toBeNull())

        await click(root, text.folderPick)
        const notice = await shown(root, 'workspace-folder-notice')

        expect(notice.textContent).toBe(text.folderPickNotKept)
        expect(await getFolderConsent('w1')).toBe(CANON)
    })

    test('F32b a refused label write (a newer folder value) keeps the binding and the record, and state 4 shows the leaf', async () => {
        const newer = { v: 1 as const, folder: { v: 2, label: 'future', more: [1] } }
        seed({ config: newer })
        native.pick = () => picked(CANON, 'proj')
        const root = open()
        await until(root, () => expect(buttonWithText(root, text.folderPick)).not.toBeNull())

        await click(root, text.folderPick)
        await shown(root, 'workspace-folder-bound')

        expect(byId(root, 'workspace-folder-leaf')?.textContent).toBe('proj')
        expect(configOf()).toEqual(newer)
        expect(await getFolderConsent('w1')).toBe(CANON)
    })

    test('a label that cannot be written (a share root has none) keeps the binding and shows the leaf', async () => {
        native.pick = () => picked(CANON, '')
        const root = open()
        await until(root, () => expect(buttonWithText(root, text.folderPick)).not.toBeNull())

        await click(root, text.folderPick)
        await shown(root, 'workspace-folder-bound')

        expect(await getFolderConsent('w1')).toBe(CANON)
        expect(configOf()).toBeUndefined()
    })
})

describe('F29 Remove', () => {
    async function bound(): Promise<HTMLElement> {
        await bindFolder('w1', CANON)
        expect(setWorkspaceFolderLabel('w1', 'proj')).toEqual({ ok: true })
        fw.calls.length = 0
        const root = open()
        await shown(root, 'workspace-folder-bound')
        return root
    }

    test('after the confirm the binding and the label go, and the canon is forgotten and the rest retained', async () => {
        const root = await bound()

        await click(root, text.folderRemove)
        await until(root, () => expect(buttonWithText(root, text.folderRemove)).toBeNull())

        expect(h.confirm).toHaveBeenCalledWith(text.folderRemoveConfirm)
        expect(await getFolderConsent('w1')).toBeNull()
        expect(configOf()).toEqual({ v: 1 })
        expect(fw.callsOf('folder_forget').map((call) => (call.args as { canon: string }).canon)).toEqual([CANON])
        expect(fw.callsOf('folder_retain')).toHaveLength(1)
    })

    test('M-cancel a cancelled confirm changes nothing and makes no native call', async () => {
        const root = await bound()
        h.confirm.mockResolvedValue(false)

        await click(root, text.folderRemove)
        await vi.waitFor(() => expect(h.confirm).toHaveBeenCalled())
        await new Promise((resolve) => setTimeout(resolve, 20))

        expect(await getFolderConsent('w1')).toBe(CANON)
        expect(configOf()).toEqual({ v: 1, folder: { v: 1, label: 'proj' } })
        expect(fw.callsOf('folder_forget')).toEqual([])
        expect(fw.callsOf('folder_retain')).toEqual([])
    })

    test('a failed unbind (the write throws) shows "could not be saved" and keeps the label and the binding', async () => {
        const root = await bound()
        store.failWrite = (key) => (key === FOLDER_CONSENT_KEY ? new Error('disk full') : null)

        await click(root, text.folderRemove)
        const notice = await shown(root, 'workspace-folder-notice')

        expect(notice.textContent).toBe(text.folderNotSaved)
        expect(configOf()).toEqual({ v: 1, folder: { v: 1, label: 'proj' } })
        expect(await getFolderConsent('w1')).toBe(CANON)
    })
})

describe('Eb one folder action at a time', () => {
    test('M-Eb while a pick is pending, Choose, Remove and Delete workspace are disabled and a click makes no second pick, no confirm and no delete', async () => {
        await bindFolder('w1', CANON)
        let release: (value: unknown) => void = () => { }
        native.pick = () => new Promise<unknown>((resolve) => { release = resolve })
        const root = open()
        await shown(root, 'workspace-folder-bound')

        await click(root, text.folderPick)
        await until(root, () => expect(fw.callsOf('folder_pick')).toHaveLength(1))
        await until(root, () => expect(buttonWithText(root, text.folderPick)?.disabled).toBe(true))

        expect(buttonWithText(root, text.folderRemove)?.disabled).toBe(true)
        expect(buttonWithText(root, text.deleteWorkspace)?.disabled).toBe(true)
        buttonWithText(root, text.folderPick)?.click()
        buttonWithText(root, text.folderRemove)?.click()
        buttonWithText(root, text.deleteWorkspace)?.click()
        flushSync()
        expect(fw.callsOf('folder_pick')).toHaveLength(1)
        expect(h.confirm).not.toHaveBeenCalled()
        expect(DBState.db.utilityWorkspaces).toHaveLength(2)

        release({ cancelled: true })
        await until(root, () => expect(buttonWithText(root, text.folderPick)?.disabled).toBe(false))
    })

    test('a pick that answers after the selection moved is still bound to the workspace that was selected at the click', async () => {
        let release: (value: unknown) => void = () => { }
        native.pick = () => new Promise<unknown>((resolve) => { release = resolve })
        const root = open()
        await until(root, () => expect(buttonWithText(root, text.folderPick)).not.toBeNull())
        await click(root, text.folderPick)
        await until(root, () => expect(fw.callsOf('folder_pick')).toHaveLength(1))

        Array.from(root.querySelectorAll<HTMLElement>('[data-testid="workspace-row"]')).find((row) => row.textContent?.includes('Two'))?.click()
        flushSync()
        release(picked(CANON, 'proj'))
        await vi.waitFor(async () => expect(await getFolderConsent('w1')).toBe(CANON))

        expect(await getFolderConsent('w2')).toBeNull()
        expect(configOf('w1')).toEqual({ v: 1, folder: { v: 1, label: 'proj' } })
    })

    test('Delete workspace keeps the page-wide busy flag up, seen by a second manager, until the folder binding is gone', async () => {
        await bindFolder('w1', CANON)
        let release: (value: unknown) => void = () => { }
        native.forget = () => new Promise<unknown>((resolve) => { release = resolve })
        const root = open()
        await shown(root, 'workspace-folder-bound')

        await click(root, text.deleteWorkspace)
        await until(root, () => expect(fw.callsOf('folder_forget')).toHaveLength(1))
        expect(DBState.db.utilityWorkspaces?.map((workspace) => workspace.id)).toEqual(['w2'])

        const other = open('w2')
        await until(other, () => expect(buttonWithText(other, text.folderPick)).not.toBeNull())
        expect(buttonWithText(other, text.folderPick)?.disabled).toBe(true)
        expect(buttonWithText(other, text.deleteWorkspace)?.disabled).toBe(true)

        release({ roots: 0, kept: true })
        await vi.waitFor(async () => expect(await getFolderConsent('w1')).toBeNull())
        await until(other, () => expect(buttonWithText(other, text.folderPick)?.disabled).toBe(false))
        expect(buttonWithText(other, text.deleteWorkspace)?.disabled).toBe(false)
    })

    test('a pick whose follow-up throws still ends the busy state: Choose is enabled again', async () => {
        let armed = false
        const trap = new Proxy({ v: 1 }, {
            getOwnPropertyDescriptor(target, key) {
                if (armed) {
                    throw new Error('config unreadable')
                }
                return Reflect.getOwnPropertyDescriptor(target, key)
            },
        })
        seed({ config: trap as UtilityWorkspace['config'] })
        native.pick = () => {
            armed = true
            return picked(CANON, 'proj')
        }
        const root = open()
        await until(root, () => expect(buttonWithText(root, text.folderPick)).not.toBeNull())

        await click(root, text.folderPick)
        await until(root, () => expect(fw.callsOf('folder_pick')).toHaveLength(1))
        armed = false
        await until(root, () => expect(buttonWithText(root, text.folderPick)?.disabled).toBe(false))
        expect(await getFolderConsent('w1')).toBe(CANON)
    })
})

describe('F13 saved folder links that cannot be read', () => {
    test('the notice is shown once the state loads and stays for the rest of the session, also after a remount', async () => {
        store.files.set(FOLDER_CONSENT_KEY, new TextEncoder().encode('{nope'))
        const first = open()

        const note = await shown(first, 'workspace-folder-unwritable')
        expect(note.textContent).toBe(text.folderConsentUnwritable)

        native.pick = () => picked(CANON)
        await click(first, text.folderPick)
        await shown(first, 'workspace-folder-bound')
        expect(byId(first, 'workspace-folder-unwritable')).not.toBeNull()

        store.files.delete(FOLDER_CONSENT_KEY)
        resetFolderConsentForTests()
        const second = open('w2')
        await shown(second, 'workspace-folder-secret')
        expect(byId(second, 'workspace-folder-unwritable')?.textContent).toBe(text.folderConsentUnwritable)
    })
})

describe('network share refusals and orphan auto-drop', () => {
    const SHARE_X = '\\\\?\\UNC\\nas\\x\\a'
    const SHARE_Y = '\\\\?\\UNC\\other\\y\\b'
    const dirs = { ...h.dirs }

    afterEach(() => {
        Object.assign(h.dirs, dirs)
    })

    async function pickOnce(root: HTMLElement): Promise<HTMLElement> {
        await until(root, () => expect(buttonWithText(root, text.folderPick)).not.toBeNull())
        await click(root, text.folderPick)
        return await shown(root, 'workspace-folder-notice')
    }

    test('other-share with a live holder names the share, drops nothing and asks once', async () => {
        await bindFolder('w2', SHARE_X)
        native.pick = () => new RejectWith('other-share')
        const root = open('w1')

        const notice = await pickOnce(root)

        expect(notice.textContent).toBe(text.folderRefusedOtherShare('\\\\nas\\x'))
        expect(await getFolderConsent('w2')).toBe(SHARE_X)
        expect(fw.callsOf('folder_pick')).toHaveLength(1)
        expect(fw.callsOf('folder_forget')).toEqual([])
    })

    test('other-share caused by an orphan binding drops it through the unbind path and the retried pick binds', async () => {
        await bindFolder('gone', SHARE_X)
        let asked = 0
        native.pick = () => (++asked === 1 ? new RejectWith('other-share') : picked(SHARE_Y))
        const root = open('w1')

        await until(root, () => expect(buttonWithText(root, text.folderPick)).not.toBeNull())
        await click(root, text.folderPick)
        await shown(root, 'workspace-folder-bound')

        expect(asked).toBe(2)
        expect(await getFolderConsent('gone')).toBeNull()
        expect(await getFolderConsent('w1')).toBe(SHARE_Y)
        expect(fw.callsOf('folder_forget').map((call) => (call.args as { canon: string }).canon)).toContain(SHARE_X)
    })

    test('W1 chooseFolder_picks_through_pickWorkspaceFolder_including_the_retry', async () => {
        await bindFolder('gone', SHARE_X)
        let asked = 0
        native.pick = () => (++asked === 1 ? new RejectWith('other-share') : picked(SHARE_Y))
        vi.mocked(pickWorkspaceFolder).mockClear()
        const root = open('w1')

        await until(root, () => expect(buttonWithText(root, text.folderPick)).not.toBeNull())
        await click(root, text.folderPick)
        await shown(root, 'workspace-folder-bound')

        expect(pickWorkspaceFolder).toHaveBeenCalledTimes(2)
        expect(fw.callsOf('folder_pick')).toHaveLength(2)
    })

    test('other-share refused again after an orphan was dropped shows the refusal, with one retry only', async () => {
        await bindFolder('gone', SHARE_X)
        native.pick = () => new RejectWith('other-share')
        const root = open('w1')

        const notice = await pickOnce(root)

        expect(fw.callsOf('folder_pick')).toHaveLength(2)
        expect(await getFolderConsent('gone')).toBeNull()
        expect(notice.textContent).toBe(text.folderRefusedOtherShareUnnamed)
    })

    test('an orphan that is not on a counted network share is not dropped', async () => {
        await bindFolder('gone', 'C:\\work\\old')
        native.pick = () => new RejectWith('other-share')
        const root = open('w1')

        await pickOnce(root)

        expect(fw.callsOf('folder_pick')).toHaveLength(1)
        expect(await getFolderConsent('gone')).toBe('C:\\work\\old')
    })

    test('profile-share names the share of the first UNC profile directory', async () => {
        h.dirs.data = async () => '\\\\corp\\home$\\u\\AppData\\Roaming'
        native.pick = () => new RejectWith('profile-share')
        const root = open('w1')

        const notice = await pickOnce(root)

        expect(notice.textContent).toBe(text.folderRefusedProfileShare('\\\\corp\\home$'))
        h.dirs.data = async () => 'C:\\Users\\u\\AppData\\Roaming'
    })

    test('a rejected path API shows the unnamed profile-share sentence', async () => {
        h.dirs.home = async () => { throw new Error('no path capability') }
        native.pick = () => new RejectWith('profile-share')
        const root = open('w1')

        const notice = await pickOnce(root)

        expect(notice.textContent).toBe(text.folderRefusedProfileShareUnnamed)
        h.dirs.home = async () => 'C:\\Users\\u'
    })
})

describe('the Android folder on this phone', () => {
    // Real native keys: `saf:` and 32 lower-case hex digits.
    const SAF_A = `saf:${'a1'.repeat(16)}`
    const SAF_B = `saf:${'b2'.repeat(16)}`
    const LABEL = 'RisuSafSelftest'

    beforeEach(() => {
        installNative('android')
    })

    const pickArgs = (index = 0): unknown => fw.callsOf('folder_pick')[index].args ?? {}

    test('T-S2j the bound view shows the label and never the native key', async () => {
        await bindFolder('w1', SAF_A)
        expect(setWorkspaceFolderLabel('w1', LABEL)).toEqual({ ok: true })
        const root = open()

        await shown(root, 'workspace-folder-bound')

        expect(byId(root, 'workspace-folder-leaf')?.textContent).toBe(LABEL)
        expect(root.textContent).not.toContain('saf:')
    })

    test('T-S2j a bound folder with no label shows an empty name, not the key', async () => {
        await bindFolder('w1', SAF_A)
        const root = open()

        await shown(root, 'workspace-folder-bound')

        expect(byId(root, 'workspace-folder-leaf')?.textContent).toBe('')
        expect(root.textContent).not.toContain('saf:')
    })

    test.each(['root-revoked', 'root-missing'])('T-S2j the missing view (%s) shows the label and never the key', async (code) => {
        await bindFolder('w1', SAF_A)
        expect(setWorkspaceFolderLabel('w1', LABEL)).toEqual({ ok: true })
        native.checkRoot = new RejectWith(code)
        const root = open()

        await shown(root, 'workspace-folder-missing')

        expect(byId(root, 'workspace-folder-name')?.textContent).toBe(LABEL)
        expect(root.textContent).not.toContain('saf:')
    })

    test('T-S2j the missing view with no label shows no name at all, and never the key', async () => {
        await bindFolder('w1', SAF_A)
        native.checkRoot = new RejectWith('root-revoked')
        const root = open()

        await shown(root, 'workspace-folder-missing')

        expect(byId(root, 'workspace-folder-name')).toBeNull()
        expect(root.textContent).not.toContain('saf:')
    })

    describe('T-S2k2 a re-pick sends the picking workspace\'s own key as replacing', () => {
        beforeEach(() => {
            // The native pick restores the row, so a check after it answers ok (the stateful fake).
            native.pick = () => {
                native.checkRoot = { ok: true }
                return picked(SAF_A, LABEL)
            }
        })

        test.each([
            ['the bound view', { ok: true }],
            ['the missing view', new RejectWith('root-revoked')],
            ['the held not-bound view', new RejectWith('not-consented')],
        ] as const)('%s', async (_name, check) => {
            await bindFolder('w1', SAF_A)
            expect(setWorkspaceFolderLabel('w1', LABEL)).toEqual({ ok: true })
            native.checkRoot = check
            const root = open()
            await until(root, () => expect(byId(root, 'workspace-folder-bound') ?? byId(root, 'workspace-folder-missing') ?? byId(root, 'workspace-folder-not-bound')).not.toBeNull())

            await click(root, text.folderPick)
            await until(root, () => expect(fw.callsOf('folder_pick')).toHaveLength(1))
            await shown(root, 'workspace-folder-bound')
            await until(root, () => expect(byId(root, 'workspace-folder-missing')).toBeNull())

            expect(pickArgs()).toEqual({ replacing: SAF_A })
            expect(byId(root, 'workspace-folder-leaf')?.textContent).toBe(LABEL)
            expect(root.textContent).not.toContain(text.folderOverlapWorkspace)
        })

        test('an unbound workspace sends no replacing', async () => {
            await bindFolder('w1', SAF_B)
            const root = open('w2')
            await until(root, () => expect(buttonWithText(root, text.folderPick)).not.toBeNull())

            await click(root, text.folderPick)
            await until(root, () => expect(fw.callsOf('folder_pick')).toHaveLength(1))

            expect(pickArgs()).not.toHaveProperty('replacing')
        })
    })

    describe('T-S2e T-S2l the Android refusal texts', () => {
        test.each([
            ['store-write-failed', text.folderPickLinkNotSaved],
            ['not-saved', text.folderStoreUnreadable],
            ['io', "Couldn't link a folder. Try again."],
            ['unverifiable', "Couldn't get read and write access. Try again or choose a different folder."],
            ['provider-unsupported', text.folderProviderUnsupported],
            ['drive-root', text.folderRefusedPhoneRoot],
            ['overlap', text.folderOverlapWorkspace],
        ])('a pick refused %s shows its own text and binds nothing', async (code, expected) => {
            native.pick = () => new RejectWith(code)
            const root = open()
            await until(root, () => expect(buttonWithText(root, text.folderPick)).not.toBeNull())

            await click(root, text.folderPick)
            const notice = await shown(root, 'workspace-folder-notice')

            expect(notice.textContent).toBe(expected)
            expect(await getFolderConsent('w1')).toBeNull()
            expect(configOf()).toBeUndefined()
        })

        test('a code with no Android text falls back to the shared table', async () => {
            native.pick = () => new RejectWith('app-data')
            const root = open()
            await until(root, () => expect(buttonWithText(root, text.folderPick)).not.toBeNull())

            await click(root, text.folderPick)

            expect((await shown(root, 'workspace-folder-notice')).textContent).toBe(text.folderRefusedAppData)
        })

        test('a pick that was kept:false never shows the "until the app closes" text on Android', async () => {
            native.pick = () => picked(SAF_A, LABEL, false)
            const root = open()
            await until(root, () => expect(buttonWithText(root, text.folderPick)).not.toBeNull())

            await click(root, text.folderPick)
            await shown(root, 'workspace-folder-bound')

            expect(byId(root, 'workspace-folder-notice')).toBeNull()
        })
    })

    describe('T-S2k a pick answer that is stale is discarded, not bound', () => {
        let answers: Array<(value: unknown) => void> = []

        beforeEach(() => {
            answers = []
            native.pick = () => new Promise<unknown>((resolve) => { answers.push(resolve) })
        })

        async function twoPicks(root: HTMLElement): Promise<void> {
            await until(root, () => expect(buttonWithText(root, text.folderPick)).not.toBeNull())
            await click(root, text.folderPick)
            await until(root, () => expect(fw.callsOf('folder_pick')).toHaveLength(1))
            // The phone's picker does not hold Choose busy.
            expect(buttonWithText(root, text.folderPick)?.disabled).toBe(false)
            await click(root, text.folderPick)
            await until(root, () => expect(fw.callsOf('folder_pick')).toHaveLength(2))
        }

        test('the earlier answer is forgotten then the honoured set retained; the later answer binds', async () => {
            const root = open()
            await twoPicks(root)
            fw.calls.length = 0

            answers[0](picked(SAF_A, 'first'))
            await vi.waitFor(() => expect(fw.callsOf('folder_forget')).toHaveLength(1))
            await vi.waitFor(() => expect(fw.callsOf('folder_retain')).toHaveLength(1))
            expect(fw.callsOf('folder_forget').map((call) => (call.args as { canon: string }).canon)).toEqual([SAF_A])
            expect(fw.names().indexOf('folder_forget')).toBeLessThan(fw.names().indexOf('folder_retain'))
            expect(await getFolderConsent('w1')).toBeNull()

            answers[1](picked(SAF_B, LABEL))
            await shown(root, 'workspace-folder-bound')
            expect(await getFolderConsent('w1')).toBe(SAF_B)
            expect(configOf()).toEqual({ v: 1, folder: { v: 1, label: LABEL } })
        })

        test('an answer for a workspace deleted meanwhile is discarded the same way', async () => {
            const root = open()
            await until(root, () => expect(buttonWithText(root, text.folderPick)).not.toBeNull())
            await click(root, text.folderPick)
            await until(root, () => expect(fw.callsOf('folder_pick')).toHaveLength(1))
            DBState.db.utilityWorkspaces = DBState.db.utilityWorkspaces!.filter((workspace) => workspace.id !== 'w1')
            fw.calls.length = 0

            answers[0](picked(SAF_A, 'gone'))

            await vi.waitFor(() => expect(fw.callsOf('folder_forget')).toHaveLength(1))
            expect(await getFolderConsent('w1')).toBeNull()
        })

        test('memory leg: a record that cannot be read in the discard step sends no forget and no retain', async () => {
            const root = open()
            await twoPicks(root)
            fw.calls.length = 0
            store.failRead = (key) => (key === FOLDER_CONSENT_KEY ? new Error('transient') : null)

            answers[0](picked(SAF_A, 'first'))
            await new Promise((resolve) => setTimeout(resolve, 60))

            expect(fw.callsOf('folder_forget')).toEqual([])
            expect(fw.callsOf('folder_retain')).toEqual([])
        })
    })

    describe('T-S2u Forget all folders', () => {
        test('an unreadable native store refuses a pick; Forget all folders replaces it and the next Choose binds', async () => {
            let forgotten = false
            native.forgetAll = () => { forgotten = true; return { ok: true } }
            native.pick = () => (forgotten ? picked(SAF_A, LABEL) : new RejectWith('not-saved'))
            const root = open()
            await until(root, () => expect(buttonWithText(root, text.folderPick)).not.toBeNull())

            await click(root, text.folderPick)
            expect((await shown(root, 'workspace-folder-notice')).textContent).toBe(text.folderStoreUnreadable)

            await click(root, text.folderForgetAll)
            await until(root, () => expect(forgotten).toBe(true))
            expect(h.confirm).toHaveBeenCalledWith(text.folderForgetAllConfirm)
            await until(root, () => expect(byId(root, 'workspace-folder-notice')).toBeNull())

            await click(root, text.folderPick)
            await shown(root, 'workspace-folder-bound')
            expect(byId(root, 'workspace-folder-leaf')?.textContent).toBe(LABEL)
            expect(await getFolderConsent('w1')).toBe(SAF_A)
        })

        test('a cancelled confirm sends nothing', async () => {
            await bindFolder('w1', SAF_A)
            h.confirm.mockResolvedValue(false)
            const root = open()
            await shown(root, 'workspace-folder-bound')
            fw.calls.length = 0

            await click(root, text.folderForgetAll)
            await vi.waitFor(() => expect(h.confirm).toHaveBeenCalled())
            await new Promise((resolve) => setTimeout(resolve, 20))

            expect(fw.callsOf('folder_forget_all')).toEqual([])
            expect(await getFolderConsent('w1')).toBe(SAF_A)
        })

        test('after the confirm every binding and label goes, journal untouched, and the not-bound view shows', async () => {
            await bindFolder('w1', SAF_A)
            await bindFolder('w2', SAF_B)
            expect(setWorkspaceFolderLabel('w1', LABEL)).toEqual({ ok: true })
            native.forgetAll = () => { native.checkRoot = new RejectWith('not-consented'); return { ok: true } }
            const root = open()
            await shown(root, 'workspace-folder-bound')

            await click(root, text.folderForgetAll)
            await until(root, () => expect(byId(root, 'workspace-folder-bound')).toBeNull())

            expect(await getFolderConsent('w1')).toBeNull()
            expect(await getFolderConsent('w2')).toBeNull()
            expect(configOf()).toEqual({ v: 1 })
        })

        test('a failed native forget shows the failure text and keeps the bindings', async () => {
            await bindFolder('w1', SAF_A)
            native.forgetAll = () => new RejectWith('io')
            const root = open()
            await shown(root, 'workspace-folder-bound')

            await click(root, text.folderForgetAll)

            expect((await shown(root, 'workspace-folder-notice')).textContent).toBe(text.folderForgetAllFailed)
            expect(await getFolderConsent('w1')).toBe(SAF_A)
        })

        test('persisted:false clears the labels and shows no error text', async () => {
            await bindFolder('w1', SAF_A)
            expect(setWorkspaceFolderLabel('w1', LABEL)).toEqual({ ok: true })
            native.forgetAll = () => { native.checkRoot = new RejectWith('not-consented'); return { ok: true } }
            const root = open()
            await shown(root, 'workspace-folder-bound')
            store.failWrite = (key) => (key === FOLDER_CONSENT_KEY ? new Error('disk full') : null)

            await click(root, text.folderForgetAll)
            await until(root, () => expect(byId(root, 'workspace-folder-bound')).toBeNull())

            expect(configOf()).toEqual({ v: 1 })
            expect(byId(root, 'workspace-folder-notice')).toBeNull()
        })
    })
})
