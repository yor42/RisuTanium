// @vitest-environment jsdom

/**
 * The Scripts section of the workspace manager (#1447 C2). (NM) = new-mechanism test: it fails where the section does not
 * exist.
 *
 * REAL: the manager, the section, the approval panel, every script mutator, the approvals writers and view, and the page
 * storage mode. Entries come from the real `addScript`, approvals from the real `approveScript`; raw edits are used only
 * for what this build cannot write (a newer, corrupt or held entry, a reserved name, a newer or damaged approvals file).
 * MOCKED: `DBState` (a `$state` object), the byte store (in memory), the dialogs (`alertConfirm` is a spy), the file
 * chooser, `downloadFile` and the tool grant store.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore, StoreCondition } from 'src/ts/storage/store/contract'
import type { Database, UtilityWorkspace } from 'src/ts/storage/database.svelte'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true), alertSelect: vi.fn(async () => '0') }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/globalApi.svelte', () => ({ downloadFile: vi.fn(async () => true), requestSaveNow: vi.fn() }))
vi.mock('src/ts/util', () => ({ selectMultipleFileObjects: vi.fn(async () => null), selectSingleFileObject: vi.fn(async () => null) }))
vi.mock('src/ts/process/mcp/toolGrants', () => ({ removeWorkspaceToolGrants: vi.fn() }))
vi.mock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('src/ts/skills/registry', () => ({ bundledFor: () => [] }))

import { language } from 'src/lang'
import { alertConfirm } from 'src/ts/alert'
import {
    approveScript,
    clearScriptApprovalsForRestore,
    lookupScriptApproval,
    resetScriptApprovalsForTests,
    SCRIPT_APPROVALS_KEY,
} from 'src/ts/process/mcp/scriptApprovals'
import { listWorkspaceScriptTools } from 'src/ts/process/utility/runScriptTools'
import { readScripts, scriptHash, SCRIPT_LIMITS, type ScriptDraft } from 'src/ts/process/utility/workspace/scriptRecords'
import { addScript, updateScript } from 'src/ts/process/utility/workspace/workspaceConfig'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import WorkspaceManager from '../WorkspaceManager.svelte'
import { formatBytes } from '../workspaceFiles'

const t = language.utility.scripts
const WS = 'w1'

const ADD_TWO: ScriptDraft = {
    name: 'add_two',
    description: 'Adds two numbers.',
    input: { type: 'object', properties: { a: { type: 'integer' }, b: { type: 'integer' } }, required: ['a', 'b'] },
    source: 'local args = ...\nreturn tostring(args.a + args.b)',
}
const SHOUT: ScriptDraft = {
    name: 'shout',
    description: 'Upper-cases text.',
    input: { type: 'object', properties: { text: { type: 'string', description: 'The text.' } }, required: ['text'] },
    source: 'local args = ...\nreturn string.upper(args.text)',
}

type Obj = Record<string, unknown>
let store: MemoryByteStore
const mounted: Array<{ instance: object, target: HTMLElement }> = []

const maybe = (root: ParentNode, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const all = (root: ParentNode, testId: string) => [...root.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`)]

function byId(root: ParentNode, testId: string): HTMLElement {
    const found = maybe(root, testId)
    if (!found) {
        throw new Error(`no element ${testId}`)
    }
    return found
}

function install(drafts: ScriptDraft[] = [], config?: unknown, name = 'Notes'): void {
    const workspace = { id: WS, name, createdAt: 1, files: [], ...(config === undefined ? {} : { config }) } as unknown as UtilityWorkspace
    DBState.db = { utilityWorkspaces: [workspace] } as unknown as Database
    for (const draft of drafts) {
        expect(addScript(WS, draft, 1).ok, draft.name).toBe(true)
    }
}

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(WorkspaceManager, { target, props: {} })
    mounted.push({ instance, target })
    flushSync()
    byId(target, 'workspace-row').click()
    flushSync()
    return target
}

const scriptsOf = (root: HTMLElement) => byId(root, 'workspace-scripts')
const buttons = (scope: ParentNode): HTMLButtonElement[] => [...scope.querySelectorAll('button')]
const buttonText = (element: HTMLElement) => (element.textContent ?? '').trim()
const hasButton = (scope: ParentNode, label: string) => buttons(scope).some((candidate) => buttonText(candidate).startsWith(label))

function button(scope: ParentNode, label: string): HTMLButtonElement {
    const found = buttons(scope).find((candidate) => buttonText(candidate).startsWith(label))
    if (!found) {
        throw new Error(`no button ${label}; have ${buttons(scope).map(buttonText).join(' | ')}`)
    }
    return found
}

const rows = (root: HTMLElement) => all(scriptsOf(root), 'workspace-script-row')
const statuses = (root: HTMLElement) => all(scriptsOf(root), 'workspace-script-status').map((node) => node.textContent ?? '')
const formOf = (root: HTMLElement) => byId(root, 'workspace-script-form')

async function settle(): Promise<void> {
    for (let i = 0; i < 8; i++) {
        await Promise.resolve()
        flushSync()
    }
    await new Promise((resolve) => setTimeout(resolve, 0))
    flushSync()
}

/** Waits until every row has left "Checking approval" (the view reads and the hashes are computed asynchronously). */
async function ready(root: HTMLElement): Promise<void> {
    await vi.waitFor(() => {
        flushSync()
        expect(statuses(root)).not.toContain(t.status.checking)
    })
}

async function press(element: HTMLElement): Promise<void> {
    element.click()
    await settle()
}

function type(field: HTMLInputElement | HTMLTextAreaElement, value: string): void {
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
}

/** The control a label text names: a text field or textarea inside its label. */
function field(scope: ParentNode, label: string): HTMLInputElement | HTMLTextAreaElement {
    const span = [...scope.querySelectorAll('span')].find((candidate) => candidate.textContent === label)
    if (!span) {
        throw new Error(`no label ${label}`)
    }
    return span.closest('label')!.querySelector<HTMLInputElement | HTMLTextAreaElement>('input:not([type=checkbox]), textarea')!
}

const config = (): Obj => $state.snapshot(DBState.db.utilityWorkspaces![0].config) as unknown as Obj
type StoredScripts = { v: number, entries: Array<Record<string, unknown>> }
const storedScripts = (): StoredScripts => (DBState.db.utilityWorkspaces![0].config as unknown as { scripts: StoredScripts }).scripts
const approvalsWrites = (): number => store.writes.filter((key) => key === SCRIPT_APPROVALS_KEY).length
const approvalsReads = (): number => store.reads.filter((key) => key === SCRIPT_APPROVALS_KEY).length
const put = (text: string): void => { store.files.set(SCRIPT_APPROVALS_KEY, new TextEncoder().encode(text)) }
const bytesOf = (): string => new TextDecoder().decode(store.files.get(SCRIPT_APPROVALS_KEY))

function scriptOf(name: string) {
    const read = readScripts(DBState.db.utilityWorkspaces![0].config).entries.find((entry) => entry.script?.name === name)
    expect(read, name).toBeDefined()
    return read!.script!
}

async function approveReal(name: string): Promise<string> {
    const script = scriptOf(name)
    expect(await approveScript(WS, script.id, await scriptHash(script))).toEqual({ ok: true })
    return script.id
}

const lookup = async (name: string): Promise<boolean> => {
    const script = scriptOf(name)
    return await lookupScriptApproval(WS, script.id, await scriptHash(script))
}

function rowOf(root: HTMLElement, name: string): HTMLElement {
    const found = rows(root).find((row) => byId(row, 'workspace-script-name').textContent === name)
    if (!found) {
        throw new Error(`no row ${name}`)
    }
    return found
}

type Deferred = { promise: Promise<void>, release: () => void }
function deferred(): Deferred {
    let release = (): void => { }
    const promise = new Promise<void>((resolve) => { release = resolve })
    return { promise, release }
}

/** Holds every approvals write of the store until released. */
function holdWrite(): Deferred {
    const gate = deferred()
    const original = store.write.bind(store)
    store.write = async (key: string, bytes: Uint8Array, condition: StoreCondition) => {
        if (key === SCRIPT_APPROVALS_KEY) {
            await gate.promise
        }
        return await original(key, bytes, condition)
    }
    return gate
}

/** Holds every approvals read of the store until released. */
function holdRead(): Deferred {
    const gate = deferred()
    const original = store.read.bind(store)
    store.read = async (key: string) => {
        if (key === SCRIPT_APPROVALS_KEY) {
            await gate.promise
        }
        return await original(key)
    }
    return gate
}

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    resetScriptApprovalsForTests()
    resetPageStorageModeForTests()
    setPageStorageMode({ kind: 'store2' })
    vi.mocked(alertConfirm).mockReset().mockResolvedValue(true)
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => { })
        target.remove()
    }
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

describe('the list and the add form', () => {
    test('U1a a script added through the form is listed as Not approved with Approve', async () => {
        install()
        const root = open()
        await ready(root)
        expect(scriptsOf(root).textContent).toContain(t.none)

        await press(byId(root, 'workspace-script-add'))
        const form = formOf(root)
        const save = () => button(form, t.save)
        expect(save().disabled).toBe(true)
        type(field(form, t.nameLabel), 'add_two')
        type(field(form, t.descriptionLabel), 'Adds two numbers.')
        type(field(form, t.sourceLabel), 'return 1')
        expect(save().disabled).toBe(false)
        await press(save())
        await ready(root)

        expect(maybe(root, 'workspace-script-form')).toBeNull()
        expect(statuses(root)).toEqual([t.status.notApproved])
        expect(hasButton(rows(root)[0], t.approve)).toBe(true)
        expect(readScripts(DBState.db.utilityWorkspaces![0].config).entries[0].script).toMatchObject({ name: 'add_two', source: 'return 1' })
    })

    test('U1m and U1n the count, the space and the revoke-all note are shown', async () => {
        install([ADD_TWO, SHOUT])
        const root = open()
        await ready(root)

        const used = new TextEncoder().encode(JSON.stringify(storedScripts())).length
        const limit = 24 * 1024
        expect(byId(root, 'workspace-scripts-limits').textContent).toBe(
            t.limits(2, SCRIPT_LIMITS.entriesWrite, formatBytes(used), formatBytes(limit), formatBytes(limit - used)))
        expect(byId(root, 'workspace-scripts-revoke-all-note').textContent).toBe(t.revokeAllNote)
        expect(byId(root, 'workspace-scripts-caps').textContent).toContain('10 seconds')
    })

    test('U1o a BOM pasted before the source is stored without it', async () => {
        install()
        const root = open()
        await press(byId(root, 'workspace-script-add'))
        const form = formOf(root)
        type(field(form, t.nameLabel), 'bom_script')
        type(field(form, t.descriptionLabel), 'Has a BOM.')
        type(field(form, t.sourceLabel), '﻿return 1')

        await press(button(form, t.save))

        expect(scriptOf('bom_script').source).toBe('return 1')
    })

    test('U1s a problem shows under its field after the first input and disables Save; the source shows its bytes left', async () => {
        install()
        const root = open()
        await press(byId(root, 'workspace-script-add'))
        const form = formOf(root)
        const save = () => button(form, t.save)
        expect(maybe(form, 'workspace-script-problem-description')).toBeNull()

        type(field(form, t.descriptionLabel), 'x'.repeat(SCRIPT_LIMITS.descriptionWritePoints + 1))
        expect(byId(form, 'workspace-script-problem-description').textContent).toBe(t.problem.description(SCRIPT_LIMITS.descriptionWritePoints))
        expect(save().disabled).toBe(true)
        type(field(form, t.descriptionLabel), 'short')
        expect(maybe(form, 'workspace-script-problem-description')).toBeNull()
        type(field(form, t.nameLabel), 'ok_name')
        type(field(form, t.sourceLabel), 'return 1')
        expect(save().disabled).toBe(false)

        expect(byId(form, 'workspace-script-source-space').textContent).toBe(t.sourceLeft(formatBytes(8192 - 8)))
        type(field(form, t.sourceLabel), 'x'.repeat(8192 + 100))
        expect(byId(form, 'workspace-script-source-space').textContent).toBe(t.sourceOver(formatBytes(100), formatBytes(8192)))
        expect(save().disabled).toBe(true)
    })

    test('U1s an edit form of an entry with a stored hidden character shows the problem, linked to its field, before any input', async () => {
        install([{ ...ADD_TWO, name: 'held_one' }])
        storedScripts().entries[0].source = `${String(storedScripts().entries[0].source)}\u{200B}`
        const root = open()
        await ready(root)
        await press(button(rowOf(root, 'held_one'), t.edit))
        const form = formOf(root)

        const problem = byId(form, 'workspace-script-problem-source')
        expect(problem.textContent).toBe(t.problem.characters)
        expect(problem.id).not.toBe('')
        expect((field(form, t.sourceLabel).getAttribute('aria-describedby') ?? '').split(' ')).toContain(problem.id)
        expect(button(form, t.save).disabled).toBe(true)
    })

    test('U1s an edit form of a valid entry shows no problem until a field changes, then names the field problem and disables Save', async () => {
        install([ADD_TWO])
        const root = open()
        await ready(root)
        await press(button(rowOf(root, 'add_two'), t.edit))
        const form = formOf(root)
        expect(maybe(form, 'workspace-script-problem-name')).toBeNull()

        type(field(form, t.nameLabel), 'bad name')
        expect(byId(form, 'workspace-script-problem-name').textContent).toBe(t.problem.name)
        expect(button(form, t.save).disabled).toBe(true)
    })
})

describe('approval state of a row', () => {
    test('U1p editing an approved script warns that saving removes the approval', async () => {
        install([ADD_TWO])
        await approveReal('add_two')
        const root = open()
        await ready(root)
        expect(statuses(root)).toEqual([t.status.approved])

        await press(button(rowOf(root, 'add_two'), t.edit))

        expect(byId(formOf(root), 'workspace-script-reapprove').textContent).toBe(t.reapproveWarning)
    })

    test('U1t the Approve, Revoke and Reset controls follow the page mode after mount', async () => {
        install([ADD_TWO, SHOUT])
        await approveReal('add_two')
        const root = open()
        await ready(root)
        expect(button(rowOf(root, 'shout'), t.approve).disabled).toBe(false)
        expect(button(rowOf(root, 'add_two'), t.revoke).disabled).toBe(false)

        setPageStorageMode({ kind: 'read-only', reason: 'server-capability' })
        flushSync()

        expect(button(rowOf(root, 'shout'), t.approve).disabled).toBe(true)
        expect(button(rowOf(root, 'add_two'), t.revoke).disabled).toBe(true)
        expect(byId(root, 'workspace-scripts-read-only').textContent).toBe(t.refusal['read-only'])
        expect(button(rowOf(root, 'shout'), t.approve).getAttribute('aria-describedby')).toBe(byId(root, 'workspace-scripts-read-only').id)

        setPageStorageMode({ kind: 'store2' })
        flushSync()
        expect(button(rowOf(root, 'shout'), t.approve).disabled).toBe(false)
        expect(button(rowOf(root, 'add_two'), t.revoke).disabled).toBe(false)
    })

    test('U1t the Reset control of a damaged approvals file is disabled on a read-only page', async () => {
        install([ADD_TWO])
        put('{')
        const root = open()
        await ready(root)
        const reset = () => byId(root, 'workspace-scripts-reset') as HTMLButtonElement
        expect(reset().disabled).toBe(false)

        setPageStorageMode({ kind: 'read-only', reason: 'server-capability' })
        flushSync()

        expect(reset().disabled).toBe(true)
        await press(reset())
        expect(alertConfirm).not.toHaveBeenCalled()
        expect(bytesOf()).toBe('{')
    })
})

describe('removing', () => {
    test('U1b removal asks first and names the approval only when the row holds one', async () => {
        install([ADD_TWO, SHOUT])
        await approveReal('shout')
        const root = open()
        await ready(root)
        vi.mocked(alertConfirm).mockResolvedValue(false)

        await press(button(rowOf(root, 'add_two'), t.remove))
        await press(button(rowOf(root, 'shout'), t.remove))

        expect(alertConfirm).toHaveBeenNthCalledWith(1, t.removeConfirm('add_two', false))
        expect(alertConfirm).toHaveBeenNthCalledWith(2, t.removeConfirm('shout', true))
        expect(t.removeConfirm('shout', true)).toContain('approval')
        expect(t.removeConfirm('add_two', false)).not.toContain('approval')
        expect(rows(root)).toHaveLength(2)

        vi.mocked(alertConfirm).mockResolvedValue(true)
        await press(button(rowOf(root, 'shout'), t.remove))
        await ready(root)

        expect(rows(root)).toHaveLength(1)
        expect(statuses(root)).toEqual([t.status.notApproved])
        expect(readScripts(DBState.db.utilityWorkspaces![0].config).entries.map((entry) => entry.script?.name)).toEqual(['add_two'])
    })

    test('U1b cancel leaves the config deep-equal and writes no approval', async () => {
        install([ADD_TWO])
        await approveReal('add_two')
        const root = open()
        await ready(root)
        const before = config()
        const writes = approvalsWrites()
        vi.mocked(alertConfirm).mockResolvedValue(false)

        await press(button(rowOf(root, 'add_two'), t.remove))

        expect(config()).toEqual(before)
        expect(approvalsWrites()).toBe(writes)
    })

    test('U1b an approved script removed also loses its approval', async () => {
        install([ADD_TWO])
        const id = await approveReal('add_two')
        const root = open()
        await ready(root)

        await press(button(rowOf(root, 'add_two'), t.remove))
        await settle()

        expect(readScripts(DBState.db.utilityWorkspaces![0].config).entries).toHaveLength(0)
        await vi.waitFor(async () => {
            expect(await lookupScriptApproval(WS, id, await scriptHash({ ...ADD_TWO }))).toBe(false)
        })
    })

    test('U1b the confirm of an approved script still names the approval while the approvals are being read again', async () => {
        install([ADD_TWO, SHOUT])
        await approveReal('add_two')
        const root = open()
        await ready(root)
        const gate = holdRead()
        vi.mocked(alertConfirm).mockResolvedValue(false)

        expect(updateScript(WS, 1, storedScripts().entries[1], { ...SHOUT, description: 'Changed.' }, 2).ok).toBe(true)
        await settle()
        expect(statuses(root)).toContain(t.status.checking)
        await press(button(rowOf(root, 'add_two'), t.remove))

        expect(alertConfirm).toHaveBeenLastCalledWith(t.removeConfirm('add_two', true))
        gate.release()
        await ready(root)
    })

    test('U1c a script changed while the confirm is open is not removed', async () => {
        install([ADD_TWO])
        const root = open()
        await ready(root)
        let release = (_value: boolean): void => { }
        vi.mocked(alertConfirm).mockImplementationOnce(() => new Promise<boolean>((resolve) => { release = resolve }))

        await press(button(rowOf(root, 'add_two'), t.remove))
        expect(updateScript(WS, 0, storedScripts().entries[0], { ...ADD_TWO, description: 'Changed.' }, 2).ok).toBe(true)
        release(true)
        await settle()

        expect(byId(root, 'workspace-scripts-notice').textContent).toBe(t.refusal.changed)
        expect(readScripts(DBState.db.utilityWorkspaces![0].config).entries).toHaveLength(1)
    })
})

describe('entries this build cannot use', () => {
    test('U1d a newer entry offers no edit, remove or approve', async () => {
        install([ADD_TWO])
        storedScripts().entries[0].future = true
        const root = open()
        await ready(root)

        expect(statuses(root)).toEqual([t.status.newer])
        expect(buttons(rows(root)[0])).toHaveLength(0)
    })

    test('U1e corrupt entries are removed only together, behind a confirm, and a readable entry is kept', async () => {
        install([ADD_TWO, SHOUT])
        storedScripts().entries[0].input = 'broken'
        const root = open()
        await ready(root)
        expect(statuses(root)).toContain(t.status.corrupt)
        expect(buttons(rows(root)[0])).toHaveLength(0)
        expect(all(root, 'workspace-scripts-remove-unreadable')).toHaveLength(1)
        const before = config()
        vi.mocked(alertConfirm).mockResolvedValue(false)

        await press(byId(root, 'workspace-scripts-remove-unreadable').closest('button')!)
        expect(alertConfirm).toHaveBeenLastCalledWith(t.removeUnreadableConfirm(1))
        expect(config()).toEqual(before)

        vi.mocked(alertConfirm).mockResolvedValue(true)
        await press(byId(root, 'workspace-scripts-remove-unreadable').closest('button')!)

        expect(readScripts(DBState.db.utilityWorkspaces![0].config).entries.map((entry) => entry.script?.name)).toEqual(['shout'])
    })

    test('U1e a corrupt set that changes while the confirm is open is refused as changed and nothing is removed', async () => {
        install([ADD_TWO, SHOUT])
        storedScripts().entries[0].input = 'broken'
        const root = open()
        await ready(root)
        let release = (_value: boolean): void => { }
        vi.mocked(alertConfirm).mockImplementationOnce(() => new Promise<boolean>((resolve) => { release = resolve }))

        await press(byId(root, 'workspace-scripts-remove-unreadable').closest('button')!)
        expect(alertConfirm).toHaveBeenLastCalledWith(t.removeUnreadableConfirm(1))
        storedScripts().entries[1].input = 'broken'
        const before = config()
        release(true)
        await settle()

        expect(byId(root, 'workspace-scripts-notice').textContent).toBe(t.refusal.changed)
        expect(config()).toEqual(before)
        expect(storedScripts().entries).toHaveLength(2)
    })

    test('U1f a corrupt block is removed only behind a confirm', async () => {
        install([], { v: 1, scripts: 'damaged' })
        const root = open()
        await ready(root)
        expect(byId(root, 'workspace-scripts-block-corrupt').textContent).toBe(t.blockCorrupt)
        const before = config()
        vi.mocked(alertConfirm).mockResolvedValue(false)

        await press(byId(root, 'workspace-scripts-remove-block').closest('button')!)
        expect(alertConfirm).toHaveBeenLastCalledWith(t.removeBlockConfirm)
        expect(config()).toEqual(before)

        vi.mocked(alertConfirm).mockResolvedValue(true)
        await press(byId(root, 'workspace-scripts-remove-block').closest('button')!)
        expect(config().scripts).toBeUndefined()
    })

    test('a newer block shows its text and no control', async () => {
        install([], { v: 1, scripts: { v: 2 } })
        const root = open()
        await ready(root)

        expect(byId(root, 'workspace-scripts-block-newer').textContent).toBe(t.blockNewer)
        expect(hasButton(scriptsOf(root), t.add)).toBe(false)
    })

    test('U1g a reserved name reads Rename to use, stays editable and removable, and has no Approve', async () => {
        install([ADD_TWO])
        storedScripts().entries[0].name = 'read_file'
        const root = open()
        await ready(root)

        expect(statuses(root)).toEqual([t.status.rename])
        expect(hasButton(rows(root)[0], t.approve)).toBe(false)
        expect(hasButton(rows(root)[0], t.edit)).toBe(true)
        expect(hasButton(rows(root)[0], t.remove)).toBe(true)
    })

    test('U1l an unreadable config shows the banner and no button of the section', async () => {
        install([], { v: 1, denyTools: 'x' })
        const root = open()
        await ready(root)

        expect(byId(root, 'workspace-scripts-config-unreadable').textContent).toBe(t.configUnreadable('Notes'))
        expect(buttons(scriptsOf(root))).toHaveLength(0)
    })
})

describe('hidden characters', () => {
    const HELD: ScriptDraft = { ...ADD_TWO, name: 'held_one' }

    test('U1h a held entry shows Needs edit with its characters, no Approve, an editable raw form and a disabled Save', async () => {
        install([HELD])
        storedScripts().entries[0].source = `${String(storedScripts().entries[0].source)}​`
        const root = open()
        await ready(root)
        const row = rows(root)[0]

        expect(statuses(root)).toEqual([t.status.held])
        expect(byId(row, 'workspace-script-hidden-chars').textContent).toBe(t.hiddenChars('U+200B'))
        expect(hasButton(row, t.approve)).toBe(false)
        await press(button(row, t.edit))
        const form = formOf(root)

        expect(field(form, t.sourceLabel).value).toContain('​')
        expect(button(form, t.save).disabled).toBe(true)
    })

    test('U1h2 Remove hidden characters changes the draft only; Save then stores the clean text', async () => {
        install([HELD])
        storedScripts().entries[0].source = `${String(storedScripts().entries[0].source)}​`
        const root = open()
        await ready(root)
        await press(button(rows(root)[0], t.edit))
        const form = formOf(root)
        const before = config()
        const writes = store.writes.length

        await press(byId(form, 'workspace-script-strip').closest('button')!)

        expect(field(form, t.sourceLabel).value).not.toContain('​')
        expect(byId(form, 'workspace-script-stripped').textContent).toBe(t.strippedNote)
        expect(button(form, t.save).disabled).toBe(false)
        expect(config()).toEqual(before)
        expect(store.writes.length).toBe(writes)

        await press(button(form, t.save))
        await ready(root)

        expect(statuses(root)).toEqual([t.status.notApproved])
        expect(scriptOf('held_one').source).not.toContain('​')
    })

    test('U1h3 the add form offers the strip as soon as a hidden character is pasted, and only then', async () => {
        install()
        const root = open()
        await press(byId(root, 'workspace-script-add'))
        const form = formOf(root)
        expect(maybe(form, 'workspace-script-strip')).toBeNull()
        const before = config()
        const writes = store.writes.length

        type(field(form, t.descriptionLabel), 'Adds​')
        expect(maybe(form, 'workspace-script-strip')).not.toBeNull()
        await press(byId(form, 'workspace-script-strip').closest('button')!)

        expect(field(form, t.descriptionLabel).value).toBe('Adds')
        expect(byId(form, 'workspace-script-stripped').textContent).toBe(t.strippedNote)
        expect(maybe(form, 'workspace-script-strip')).toBeNull()
        expect(config()).toEqual(before)
        expect(store.writes.length).toBe(writes)
    })
})

describe('the approvals file', () => {
    test('U1i a newer approvals file shows its text, no reset, Approve disabled with the banner as its reason, and writes nothing', async () => {
        install([ADD_TWO])
        put('{"v":2,"approvals":{}}')
        const root = open()
        await ready(root)

        expect(byId(root, 'workspace-scripts-banner').textContent).toContain(t.approvalsNewer)
        expect(maybe(root, 'workspace-scripts-reset')).toBeNull()
        const approve = button(rows(root)[0], t.approve)
        expect(approve.disabled).toBe(true)
        expect(approve.getAttribute('aria-describedby')).toBe(byId(root, 'workspace-scripts-banner').id)
        approve.click()
        await settle()

        expect(maybe(root, 'script-approval-dialog')).toBeNull()
        expect(bytesOf()).toBe('{"v":2,"approvals":{}}')
    })

    test('U1j a damaged approvals file offers Reset: cancel writes nothing, confirm writes the empty file', async () => {
        install([ADD_TWO])
        put('{')
        const root = open()
        await ready(root)

        expect(byId(root, 'workspace-scripts-banner').textContent).toContain(t.approvalsCorrupt)
        expect(button(rows(root)[0], t.approve).disabled).toBe(true)
        vi.mocked(alertConfirm).mockResolvedValue(false)
        await press(byId(root, 'workspace-scripts-reset'))
        expect(alertConfirm).toHaveBeenLastCalledWith(t.resetConfirm)
        expect(bytesOf()).toBe('{')

        vi.mocked(alertConfirm).mockResolvedValue(true)
        await press(byId(root, 'workspace-scripts-reset'))
        await ready(root)

        expect(JSON.parse(bytesOf())).toEqual({ v: 1, approvals: {} })
        expect(maybe(root, 'workspace-scripts-banner')).toBeNull()
        expect(button(rows(root)[0], t.approve).disabled).toBe(false)
    })

    test('U1u a restore in progress and an unreadable store disable Approve with their own reason', async () => {
        install([ADD_TWO])
        store.failRead = (key) => key === SCRIPT_APPROVALS_KEY ? new Error('read failed') : null
        const failed = open()
        await ready(failed)
        expect(byId(failed, 'workspace-scripts-banner').textContent).toContain(t.approvalsReadFailed)
        expect(button(rows(failed)[0], t.approve).disabled).toBe(true)
        await unmount(mounted.pop()!.instance as never)
        failed.remove()

        store.failRead = null
        store.write = async () => await new Promise<never>(() => { })
        void clearScriptApprovalsForRestore()
        const sealed = open()
        await ready(sealed)
        expect(byId(sealed, 'workspace-scripts-banner').textContent).toContain(t.approvalsSealed)
        expect(button(rows(sealed)[0], t.approve).disabled).toBe(true)
    })

    test.each([
        ['a newer file', '{"v":2,"approvals":{}}', t.revokeRefusal.newer],
        ['a damaged file', '{', t.revokeRefusal.unreadable],
    ])('U1k a stale view that finds %s at Revoke shows the matching refusal and keeps the bytes', async (_label, bytes, expected) => {
        install([ADD_TWO])
        await approveReal('add_two')
        const root = open()
        await ready(root)
        await vi.waitFor(() => { flushSync(); expect(hasButton(rows(root)[0], t.revoke)).toBe(true) })

        put(bytes)
        await press(button(rows(root)[0], t.revoke))

        expect(byId(root, 'workspace-scripts-notice').textContent).toBe(expected)
        expect(bytesOf()).toBe(bytes)
    })
    test('Revoke takes the approval back at once and the row says Not approved', async () => {
        install([ADD_TWO])
        await approveReal('add_two')
        const root = open()
        await ready(root)

        await press(button(rows(root)[0], t.revoke))
        await ready(root)

        expect(byId(root, 'workspace-scripts-notice').textContent).toBe(t.revoked)
        expect(statuses(root)).toEqual([t.status.notApproved])
        expect(await lookup('add_two')).toBe(false)
    })
})

describe('leaving a changed form', () => {
    test('U1q Cancel asks when the form changed; no keeps it, yes closes it and writes nothing; an unchanged form closes silently', async () => {
        install([ADD_TWO])
        const root = open()
        await ready(root)
        await press(byId(root, 'workspace-script-add'))
        await press(button(formOf(root), t.cancel))
        expect(alertConfirm).not.toHaveBeenCalled()
        expect(maybe(root, 'workspace-script-form')).toBeNull()

        await press(byId(root, 'workspace-script-add'))
        type(field(formOf(root), t.nameLabel), 'half_done')
        const before = config()
        vi.mocked(alertConfirm).mockResolvedValue(false)
        await press(button(formOf(root), t.cancel))
        expect(alertConfirm).toHaveBeenLastCalledWith(t.discardConfirm)
        expect(field(formOf(root), t.nameLabel).value).toBe('half_done')

        vi.mocked(alertConfirm).mockResolvedValue(true)
        await press(button(formOf(root), t.cancel))
        expect(maybe(root, 'workspace-script-form')).toBeNull()
        expect(config()).toEqual(before)
    })

    test('U1r another row action on a changed form asks, and a refusal keeps the form and its text', async () => {
        install([ADD_TWO, SHOUT])
        const root = open()
        await ready(root)
        await press(button(rowOf(root, 'add_two'), t.edit))
        type(field(formOf(root), t.descriptionLabel), 'Changed text.')
        vi.mocked(alertConfirm).mockResolvedValue(false)

        await press(button(rowOf(root, 'shout'), t.edit))
        expect(alertConfirm).toHaveBeenLastCalledWith(t.discardConfirm)
        expect(field(formOf(root), t.descriptionLabel).value).toBe('Changed text.')

        await press(button(rowOf(root, 'shout'), t.approve))
        expect(alertConfirm).toHaveBeenCalledTimes(2)
        expect(maybe(root, 'script-approval-dialog')).toBeNull()
        expect(field(formOf(root), t.descriptionLabel).value).toBe('Changed text.')
    })
})

describe('stored carriage returns', () => {
    const CR_SOURCE = '-- c\rreturn 1'
    const CR_DESCRIPTION = 'a\rb'
    const WITH_CR: ScriptDraft = {
        name: 'cr_script',
        description: 'Has carriage returns.',
        input: { type: 'object', properties: { text: { type: 'string', description: CR_DESCRIPTION } } },
        source: CR_SOURCE,
    }

    test('U1v leg 1 an edit form makes the fields with a CR read-only and named, leaves the others editable and changes nothing', async () => {
        install([WITH_CR])
        await approveReal('cr_script')
        const root = open()
        await ready(root)
        const writes = store.writes.length
        await press(button(rows(root)[0], t.edit))
        const form = formOf(root)
        const note = byId(form, 'workspace-script-cr-note')

        expect(note.textContent).toContain(t.sourceLabel)
        expect(note.textContent).toContain(t.paramDescriptionOf('text'))
        expect(field(form, t.sourceLabel).readOnly).toBe(true)
        expect(field(form, t.sourceLabel).getAttribute('aria-describedby')).toContain(note.id)
        const paramDescription = form.querySelector<HTMLTextAreaElement>('[data-testid="workspace-script-param"] textarea')!
        expect(paramDescription.tagName).toBe('TEXTAREA')
        expect(paramDescription.readOnly).toBe(true)
        expect(paramDescription.getAttribute('aria-describedby')).toContain(note.id)
        expect(field(form, t.descriptionLabel).readOnly).toBe(false)

        vi.mocked(alertConfirm).mockClear()
        await press(button(form, t.cancel))

        expect(alertConfirm).not.toHaveBeenCalled()
        expect(store.writes.length).toBe(writes)
        expect(await lookup('cr_script')).toBe(true)
    })

    test('U1v leg 2 saving a change made elsewhere keeps the stored source byte-equal', async () => {
        install([WITH_CR])
        await approveReal('cr_script')
        const root = open()
        await ready(root)
        await press(button(rows(root)[0], t.edit))
        const form = formOf(root)

        type(field(form, t.descriptionLabel), 'Changed description.')
        await press(button(form, t.save))
        await ready(root)

        expect(scriptOf('cr_script').source).toBe(CR_SOURCE)
        expect(scriptOf('cr_script').input.properties.text.description).toBe(CR_DESCRIPTION)
        expect(statuses(root)).toEqual([t.status.notApproved])
    })

    test('U1v leg 3 Use standard line breaks converts the draft only; Cancel then asks', async () => {
        install([WITH_CR])
        const root = open()
        await ready(root)
        await press(button(rows(root)[0], t.edit))
        const form = formOf(root)
        const before = config()
        const writes = store.writes.length

        await press(byId(form, 'workspace-script-normalize').closest('button')!)

        expect(field(form, t.sourceLabel).value).toBe('-- c\nreturn 1')
        expect(field(form, t.sourceLabel).readOnly).toBe(false)
        expect(form.querySelector<HTMLTextAreaElement>('[data-testid="workspace-script-param"] textarea')!.value).toBe('a\nb')
        expect(byId(form, 'workspace-script-normalized').textContent).toBe(t.normalizedNote)
        expect(config()).toEqual(before)
        expect(store.writes.length).toBe(writes)

        await press(button(form, t.cancel))
        expect(alertConfirm).toHaveBeenLastCalledWith(t.discardConfirm)
        expect(config()).toEqual(before)
    })
})

describe('a refresh after a change', () => {
    test('U3 an approved script edited while its revoke is held shows Checking approval, never Changed, then Not approved', async () => {
        install([ADD_TWO])
        await approveReal('add_two')
        const root = open()
        await ready(root)
        expect(statuses(root)).toEqual([t.status.approved])
        const gate = holdWrite()

        await press(button(rowOf(root, 'add_two'), t.edit))
        type(field(formOf(root), t.descriptionLabel), 'Adds two other numbers.')
        await press(button(formOf(root), t.save))
        for (let i = 0; i < 5; i++) {
            await new Promise((resolve) => setTimeout(resolve, 0))
            flushSync()
            expect(statuses(root)).toEqual([t.status.checking])
        }
        expect(hasButton(rows(root)[0], t.approve) && !button(rows(root)[0], t.approve).disabled).toBe(false)
        expect(hasButton(rows(root)[0], t.revoke)).toBe(false)
        expect((await listWorkspaceScriptTools(WS)).tools).toHaveLength(0)

        gate.release()
        await vi.waitFor(() => { flushSync(); expect(statuses(root)).toEqual([t.status.notApproved]) })
        expect(statuses(root)).not.toContain(t.status.changed)
    })
})

describe('no consent read without scripts', () => {
    test('a workspace without scripts never reads the approvals file', async () => {
        install([], { v: 1, denyTools: ['write_file'] })
        const root = open()
        await ready(root)
        await settle()

        expect(approvalsReads()).toBe(0)
        expect(scriptsOf(root).textContent).toContain(t.none)
    })
})

describe('switching workspaces with a changed form', () => {
    function installTwo(): void {
        install([ADD_TWO])
        DBState.db.utilityWorkspaces!.push({ id: 'w2', name: 'Other', createdAt: 2, files: [] } as unknown as UtilityWorkspace)
    }

    const rowsOfManager = (root: HTMLElement) => all(root, 'workspace-row')

    test('M a changed form asks before the selection moves; no keeps workspace and text, yes moves and shows the other scripts', async () => {
        installTwo()
        const root = open()
        await ready(root)
        await press(byId(root, 'workspace-script-add'))
        type(field(formOf(root), t.nameLabel), 'half_done')
        vi.mocked(alertConfirm).mockResolvedValue(false)

        await press(rowsOfManager(root)[1])
        expect(alertConfirm).toHaveBeenLastCalledWith(t.discardConfirm)
        expect(rowsOfManager(root)[0].getAttribute('aria-pressed')).toBe('true')
        expect(field(formOf(root), t.nameLabel).value).toBe('half_done')

        vi.mocked(alertConfirm).mockResolvedValue(true)
        await press(rowsOfManager(root)[1])
        await ready(root)
        expect(rowsOfManager(root)[1].getAttribute('aria-pressed')).toBe('true')
        expect(maybe(root, 'workspace-script-form')).toBeNull()
        expect(scriptsOf(root).textContent).toContain(t.none)
    })

    test('M an unchanged form lets the switch happen in the same tick and asks nothing', async () => {
        installTwo()
        const root = open()
        await ready(root)
        await press(byId(root, 'workspace-script-add'))

        rowsOfManager(root)[1].click()
        flushSync()

        expect(rowsOfManager(root)[1].getAttribute('aria-pressed')).toBe('true')
        expect(alertConfirm).not.toHaveBeenCalled()
    })

    test('M selecting the workspace already shown asks nothing and keeps a changed form', async () => {
        installTwo()
        const root = open()
        await ready(root)
        await press(byId(root, 'workspace-script-add'))
        type(field(formOf(root), t.nameLabel), 'half_done')

        await press(rowsOfManager(root)[0])

        expect(alertConfirm).not.toHaveBeenCalled()
        expect(field(formOf(root), t.nameLabel).value).toBe('half_done')
    })

    test('M the approval panel of one workspace is gone after the switch to another', async () => {
        installTwo()
        const root = open()
        await ready(root)
        await press(button(rowOf(root, 'add_two'), t.approve))
        await vi.waitFor(() => { flushSync(); expect(maybe(root, 'script-approval-dialog')).not.toBeNull() })

        await press(rowsOfManager(root)[1])
        await ready(root)

        expect(maybe(root, 'script-approval-dialog')).toBeNull()
        expect(scriptsOf(root).textContent).toContain(t.none)
    })

    test('M the notice of one workspace is gone after the switch to another', async () => {
        installTwo()
        const root = open()
        await ready(root)
        await press(button(rowOf(root, 'add_two'), t.approve))
        await vi.waitFor(() => { flushSync(); expect(maybe(root, 'script-approval-dialog')).not.toBeNull() })
        await press(byId(root, 'script-approval-approve'))
        await vi.waitFor(() => { flushSync(); expect(maybe(root, 'workspace-scripts-notice')?.textContent).toBe(t.approved) })

        await press(rowsOfManager(root)[1])
        await ready(root)

        expect(maybe(root, 'workspace-scripts-notice')).toBeNull()
    })

    test('M creating a workspace with a changed form asks first; no creates nothing', async () => {
        installTwo()
        const root = open()
        await ready(root)
        await press(byId(root, 'workspace-script-add'))
        type(field(formOf(root), t.nameLabel), 'half_done')
        vi.mocked(alertConfirm).mockResolvedValue(false)
        const before = DBState.db.utilityWorkspaces!.length

        await press(button(root, language.utility.workspaces.create))

        expect(alertConfirm).toHaveBeenLastCalledWith(t.discardConfirm)
        expect(DBState.db.utilityWorkspaces!.length).toBe(before)
    })
})
