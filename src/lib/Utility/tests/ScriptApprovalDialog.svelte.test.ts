// @vitest-environment jsdom

/**
 * The approval panel mounted on its own, with a `shown` copy read from an entry the real `addScript` wrote. (NM) = new
 * mechanism. REAL: the panel, `approveShownScript`, the approvals writers, `addScript`/`updateScript` and the page storage
 * mode. MOCKED: `DBState` (a `$state` object), the byte store (in memory), the script host's caps (one test only). The panel
 * hosts no list: what the Scripts section does around it (list, notice, row labels) is tested with that section.
 */
import { flushSync, mount, unmount } from 'svelte'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('src/ts/skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true), alertSelect: vi.fn(async () => '0') }))
vi.mock('src/ts/globalApi.svelte', () => ({ downloadFile: vi.fn(async () => true), requestSaveNow: vi.fn() }))
vi.mock('src/ts/util', () => ({ selectMultipleFileObjects: vi.fn(async () => null), selectSingleFileObject: vi.fn(async () => null) }))
vi.mock('src/ts/process/mcp/toolGrants', () => ({ removeWorkspaceToolGrants: vi.fn() }))
vi.mock('src/ts/process/mcp/script/scriptHost', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/ts/process/mcp/script/scriptHost')>()
    // Figures no build default uses, so a hard-coded caps line cannot pass.
    return { ...actual, SCRIPT_CAPS: { ...actual.SCRIPT_CAPS, timeMs: 7000, heapBytes: 3 * 1024 * 1024, linearBytes: 9 * 1024 * 1024 } }
})

import { language } from 'src/lang'
import { lookupScriptApproval, resetScriptApprovalsForTests, SCRIPT_APPROVALS_KEY } from 'src/ts/process/mcp/scriptApprovals'
import { readScripts, scriptHash, type Script, type ScriptDraft } from 'src/ts/process/utility/workspace/scriptRecords'
import { addScript, updateScript } from 'src/ts/process/utility/workspace/workspaceConfig'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import ScriptApprovalDialog from '../ScriptApprovalDialog.svelte'
import WorkspaceManager from '../WorkspaceManager.svelte'
import { visibleText } from '../scriptForm'

const t = language.utility.scripts
const WS = 'w'
const DRAFT: ScriptDraft = {
    name: 'add_two',
    description: 'Adds two numbers.',
    input: { type: 'object', properties: { a: { type: 'integer', description: 'The first number.' }, b: { type: 'string' } }, required: ['a'] },
    source: 'local args = ...\nreturn tostring(args.a + 1)',
}

let store: MemoryByteStore
const mounted: Array<{ instance: object, target: HTMLElement }> = []
const callbacks = { onapproved: vi.fn(), oncancel: vi.fn(), onreview: vi.fn() }

type StoredScripts = { entries: Array<Record<string, unknown>> }
const storedEntries = (): Array<Record<string, unknown>> =>
    ((DBState.db.utilityWorkspaces as unknown as Array<{ config: { scripts: StoredScripts } }>)[0].config.scripts).entries

function shownOf(): Script {
    return readScripts(DBState.db.utilityWorkspaces![0].config).entries[0].script!
}

function install(draft: ScriptDraft = DRAFT): Script {
    DBState.db = { utilityWorkspaces: [{ id: WS, name: 'WS', createdAt: 1, files: [] }] } as unknown as Database
    expect(addScript(WS, draft, 1).ok).toBe(true)
    return shownOf()
}

function show(shown: Script): { target: HTMLElement, props: { workspaceId: string, shown: Script } } {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const props = $state({ workspaceId: WS, shown, ...callbacks })
    const instance = mount(ScriptApprovalDialog, { target, props })
    mounted.push({ instance, target })
    flushSync()
    return { target, props }
}

const byId = (root: ParentNode, testId: string): HTMLElement => {
    const found = root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
    if (!found) {
        throw new Error(`no element ${testId}`)
    }
    return found
}
const maybe = (root: ParentNode, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const buttonTexts = (root: ParentNode): string[] => [...root.querySelectorAll('button')].map((button) => (button.textContent ?? '').trim())
const sourceText = (root: ParentNode): string => [...byId(root, 'script-approval-source').children].map((line) => line.textContent ?? '').join('\n')
const approve = (root: ParentNode): HTMLButtonElement => byId(root, 'script-approval-approve') as HTMLButtonElement

/** Waits for the approval call to finish: it hashes with the platform digest, which settles after microtasks. */
async function settle(done: () => boolean): Promise<void> {
    await vi.waitFor(() => {
        flushSync()
        expect(done()).toBe(true)
    })
}

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    resetScriptApprovalsForTests()
    resetPageStorageModeForTests()
    setPageStorageMode({ kind: 'store2' })
    for (const callback of Object.values(callbacks)) {
        callback.mockReset()
    }
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    for (const { instance, target } of mounted.splice(0)) {
        unmount(instance)
        target.remove()
    }
})

describe('what the panel shows', () => {
    test('U2c the name, description, each parameter with type and required mark, and its description', () => {
        const { target } = show(install())

        expect(byId(target, 'script-approval-heading').textContent).toBe(t.dialogHeading('add_two'))
        expect(byId(target, 'script-approval-description').textContent).toBe('Adds two numbers.')
        const params = [...target.querySelectorAll('[data-testid="script-approval-param"]')].map((node) => (node.textContent ?? '').replace(/\s+/g, ' ').trim())
        expect(params).toEqual([
            `a ${t.type.integer}, ${t.paramRequired} The first number.`,
            `b ${t.type.string}`,
        ])
    })

    test('a script without parameters says so', () => {
        const { target } = show(install({ ...DRAFT, input: { type: 'object', properties: {} } }))

        expect(target.textContent).toContain(t.dialogNoParams)
        expect(maybe(target, 'script-approval-param')).toBeNull()
    })

    test('U2b a 200-line source of 8 KiB minus a byte is shown whole, line by line', () => {
        const lines = Array.from({ length: 199 }, (_, index) => `local v${index} = ${index}`)
        const head = `${lines.join('\n')}\n-- `
        const source = head + 'x'.repeat(8191 - new TextEncoder().encode(head).length)
        expect(new TextEncoder().encode(source).length).toBe(8191)
        expect(source.split('\n')).toHaveLength(200)
        const { target } = show(install({ ...DRAFT, source }))

        expect(sourceText(target)).toBe(source)
        expect(sourceText(target)).toBe(visibleText(source))
    })

    test('U2d the caps line comes from the shared caps, not from fixed figures', () => {
        const { target } = show(install())

        const caps = byId(target, 'script-approval-caps').textContent ?? ''
        expect(caps).toContain('7 seconds')
        expect(caps).toContain('3 MiB')
        expect(caps).toContain('9 MiB')
        for (const figure of ['10', '32', '128']) {
            expect(caps).not.toContain(figure)
        }
    })

    test('U2k a stored lone carriage return shows as a token on its own line break, never as a joined comment line', async () => {
        const { target } = show(install({ ...DRAFT, source: '-- c\rreturn 1' }))

        expect(sourceText(target)).toBe('-- c\\u{000D}\nreturn 1')
        expect(byId(target, 'script-approval-source').textContent).not.toContain('\r')
    })

    test('U2m the description and a parameter description show invisible characters as tokens, never raw', () => {
        const { target } = show(install({
            ...DRAFT,
            description: 'Adds\u{FE0F}\u{E0100}\u{2800} two',
            input: { type: 'object', properties: { a: { type: 'integer', description: 'The\u{3164} text' } } },
        }))

        expect(byId(target, 'script-approval-description').textContent).toBe('Adds\\u{FE0F}\\u{E0100}\\u{2800} two')
        const parameter = byId(target, 'script-approval-param').textContent ?? ''
        expect(parameter).toContain('The\\u{3164} text')
        expect(parameter).not.toContain('\u{3164}')
    })

    test('U2h the heading takes focus on open', () => {
        const { target } = show(install())

        expect(document.activeElement).toBe(byId(target, 'script-approval-heading'))
    })

    test('U2g the panel holds no raw markup insertion', () => {
        const text = readFileSync(join(process.cwd(), 'src/lib/Utility/ScriptApprovalDialog.svelte'), 'utf8')

        expect(text).not.toContain('{@html')
    })
})

describe('approving and refusing', () => {
    test('U2f Approve writes the approval of the shown script and tells the host', async () => {
        const shown = install()
        const { target } = show(shown)

        approve(target).click()
        await settle(() => callbacks.onapproved.mock.calls.length > 0)

        expect(callbacks.onapproved).toHaveBeenCalledTimes(1)
        expect(await lookupScriptApproval(WS, shown.id, await scriptHash(shown))).toBe(true)
    })

    test('U2e Cancel tells the host and writes nothing', () => {
        const { target } = show(install())

        ;[...target.querySelectorAll('button')].find((button) => button.textContent?.trim() === t.cancel)!.click()
        flushSync()

        expect(callbacks.oncancel).toHaveBeenCalledTimes(1)
        expect(store.writes).toEqual([])
        expect(store.files.has(SCRIPT_APPROVALS_KEY)).toBe(false)
    })

    test('U2a an edit saved while the panel is open: Approve is refused as changed, the old source stays, then Review again shows the new one', async () => {
        const shown = install()
        const { target, props } = show(shown)
        expect(updateScript(WS, 0, storedEntries()[0], { ...DRAFT, source: 'return "edited"' }, 2).ok).toBe(true)

        approve(target).click()
        await settle(() => maybe(target, 'script-approval-refusal') !== null)

        expect(byId(target, 'script-approval-refusal').textContent).toBe(t.approveRefusal.changed)
        expect(buttonTexts(target)).toEqual([t.reviewAgain, t.cancel])
        expect(store.files.has(SCRIPT_APPROVALS_KEY)).toBe(false)
        expect(callbacks.oncancel).not.toHaveBeenCalled()
        expect(sourceText(target)).toBe(shown.source)

        ;[...target.querySelectorAll('button')].find((button) => button.textContent?.trim() === t.reviewAgain)!.click()
        expect(callbacks.onreview).toHaveBeenCalledTimes(1)
        props.shown = shownOf()
        flushSync()

        expect(sourceText(target)).toBe('return "edited"')
        expect(maybe(target, 'script-approval-refusal')).toBeNull()
        expect(buttonTexts(target)).toEqual([t.approve, t.cancel])
    })

    test('U2i a failing write keeps the panel open with the refusal above the buttons and the source shown', async () => {
        const shown = install()
        const { target } = show(shown)
        store.failWrite = (key) => key === SCRIPT_APPROVALS_KEY ? new Error('disk') : null

        approve(target).click()
        await settle(() => maybe(target, 'script-approval-refusal') !== null)

        expect(byId(target, 'script-approval-refusal').textContent).toBe(t.writeRefusal.writeFailed)
        expect(callbacks.onapproved).not.toHaveBeenCalled()
        expect(callbacks.oncancel).not.toHaveBeenCalled()
        expect(sourceText(target)).toBe(shown.source)
        expect(approve(target).disabled).toBe(false)
    })

    test('U2j a page that turns read-only while the panel is open disables Approve and shows the read-only text', () => {
        const { target } = show(install())
        expect(approve(target).disabled).toBe(false)

        setPageStorageMode({ kind: 'read-only', reason: 'server-capability' })
        flushSync()

        expect(approve(target).disabled).toBe(true)
        expect(byId(target, 'script-approval-read-only').textContent).toBe(t.refusal['read-only'])
        expect(approve(target).getAttribute('aria-describedby')).toBe(byId(target, 'script-approval-read-only').id)
    })

    test('a newer approvals file is refused with the update text and Approve stays disabled', async () => {
        const { target } = show(install())
        store.files.set(SCRIPT_APPROVALS_KEY, new TextEncoder().encode('{"v":2,"approvals":{}}'))

        approve(target).click()
        await settle(() => maybe(target, 'script-approval-refusal') !== null)

        expect(byId(target, 'script-approval-refusal').textContent).toBe(t.approveRefusal.newer)
        expect(approve(target).disabled).toBe(true)
        expect(new TextDecoder().decode(store.files.get(SCRIPT_APPROVALS_KEY))).toBe('{"v":2,"approvals":{}}')
    })
})

describe('through the Scripts section', () => {
    function openManager(shownDraft: ScriptDraft = DRAFT): HTMLElement {
        install(shownDraft)
        const target = document.createElement('div')
        document.body.appendChild(target)
        mounted.push({ instance: mount(WorkspaceManager, { target, props: {} }), target })
        flushSync()
        byId(target, 'workspace-row').click()
        flushSync()
        return target
    }

    const statusOf = (root: ParentNode): string => byId(root, 'workspace-script-status').textContent ?? ''
    const rowButton = (root: ParentNode, label: string): HTMLButtonElement => {
        const found = [...byId(root, 'workspace-script-row').querySelectorAll('button')].find((candidate) => (candidate.textContent ?? '').trim().startsWith(label))
        if (!found) {
            throw new Error(`no row button ${label}`)
        }
        return found
    }

    async function ready(root: ParentNode): Promise<void> {
        await vi.waitFor(() => {
            flushSync()
            expect(statusOf(root)).not.toBe(t.status.checking)
        })
    }

    test('U2g neither new component holds a raw markup insertion', () => {
        for (const file of ['ScriptApprovalDialog.svelte', 'WorkspaceScripts.svelte']) {
            expect(readFileSync(join(process.cwd(), 'src/lib/Utility', file), 'utf8'), file).not.toContain('{@html')
        }
    })

    test('U2f Approve opens the panel in place of the list, and approving closes it, shows Approved and Revoke undoes it', async () => {
        const root = openManager()
        await ready(root)
        expect(statusOf(root)).toBe(t.status.notApproved)

        rowButton(root, t.approve).click()
        await settle(() => maybe(root, 'script-approval-dialog') !== null)
        expect(maybe(root, 'workspace-script-row')).toBeNull()
        expect(document.activeElement).toBe(byId(root, 'script-approval-heading'))
        approve(root).click()
        await settle(() => maybe(root, 'script-approval-dialog') === null)
        await ready(root)

        expect(byId(root, 'workspace-scripts-notice').textContent).toBe(t.approved)
        expect(statusOf(root)).toBe(t.status.approved)

        rowButton(root, t.revoke).click()
        await settle(() => statusOf(root) === t.status.notApproved)
        expect(byId(root, 'workspace-scripts-notice').textContent).toBe(t.revoked)
    })

    test('U2a an edit saved while the panel is open is refused as changed; Review again shows the new source', async () => {
        const root = openManager()
        await ready(root)
        rowButton(root, t.approve).click()
        await settle(() => maybe(root, 'script-approval-dialog') !== null)
        expect(updateScript(WS, 0, storedEntries()[0], { ...DRAFT, source: 'return "edited"' }, 2).ok).toBe(true)

        approve(root).click()
        await settle(() => maybe(root, 'script-approval-refusal') !== null)
        expect(byId(root, 'script-approval-refusal').textContent).toBe(t.approveRefusal.changed)
        expect(sourceText(root)).toBe('local args = ...\nreturn tostring(args.a + 1)')

        ;[...root.querySelectorAll('button')].find((button) => button.textContent?.trim() === t.reviewAgain)!.click()
        await settle(() => sourceText(root) === 'return "edited"')

        expect(sourceText(root)).toBe('return "edited"')
        expect(store.files.has(SCRIPT_APPROVALS_KEY)).toBe(false)
    })

    test('U2k a stored lone carriage return is shown as a token on its own line in the panel the section opens', async () => {
        const root = openManager({ ...DRAFT, source: '-- c\rreturn 1' })
        await ready(root)

        rowButton(root, t.approve).click()
        await settle(() => maybe(root, 'script-approval-dialog') !== null)

        expect(sourceText(root)).toBe('-- c\\u{000D}\nreturn 1')
    })

    test('Cancel returns to the list and writes nothing', async () => {
        const root = openManager()
        await ready(root)
        rowButton(root, t.approve).click()
        await settle(() => maybe(root, 'script-approval-dialog') !== null)

        ;[...root.querySelectorAll('button')].find((button) => button.textContent?.trim() === t.cancel)!.click()
        flushSync()

        expect(maybe(root, 'script-approval-dialog')).toBeNull()
        expect(maybe(root, 'workspace-script-row')).not.toBeNull()
        expect(store.writes).toEqual([])
    })
})