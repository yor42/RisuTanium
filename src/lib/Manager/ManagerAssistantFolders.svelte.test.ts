// @vitest-environment jsdom

/**
 * B-T1, B-T2, B-T3 and the section half of B-T6 (G): the assistant's folder access section. Every case has pre-fix base "none";
 * the evidence is the named mutant kill. Killed here: MB1 (Read not forced), MB2 (widen by narrow), MB3 (Remove all without a
 * confirm), MB4 (Remember enabled while not held), MB6 (no off-desktop guard), MB7 (a duplicate accepted), MB8 (a re-pick omits
 * the name), MB9 (the label sent when unedited), MB10 (length counted in characters), MB14 (no replace detection), MB15
 * (Narrow or Remove asks to confirm), MB17 (the own alias not excluded at replace).
 *
 * REAL: the section, the snapshot module, `grantAlias`, the form helpers, the assistant store and the en.ts copy. MOCKED: the
 * grant wrappers (list, pick, create, narrow, revoke, revoke of a subject, revoke all; rows in the exact `FolderGrantView` shape
 * `parseList` emits), `grantsAvailable`, the confirm dialog and `DBState`.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { FolderCode } from 'src/ts/process/mcp/folder/folderBackend'
import type { CreateFolderGrantInput, FolderGrantView, FolderGrantsStore } from 'src/ts/process/mcp/folder/folderGrants'
import { folderRootKey, type FolderUndoItem, type FolderUndoListing } from 'src/ts/process/mcp/folder/folderUndo'

type PickReply = { ok: true, cancelled: true } | { ok: true, cancelled: false, claim: string, canon: string, label: string } | { ok: false, code: FolderCode }

const h = vi.hoisted(() => ({
    available: true,
    rows: [] as unknown[],
    store: 'loaded' as string,
    listFails: false,
    pickReply: { ok: true, cancelled: true } as unknown,
    createReply: null as null | { ok: false, code: string },
    narrowKept: true,
    revokeKept: true,
    revokeSubjectKept: true,
    list: vi.fn(),
    pick: vi.fn(),
    create: vi.fn(),
    narrow: vi.fn(),
    revoke: vi.fn(),
    revokeSubject: vi.fn(),
    revokeAll: vi.fn(),
    confirm: vi.fn(async (_message: string) => true),
    undoList: vi.fn(),
    clearAlways: vi.fn(),
    switchEpoch: null as string | null,
}))

vi.mock('src/ts/process/mcp/folder/folderDeleteSwitch', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/mcp/folder/folderDeleteSwitch')>()),
    readFolderDeleteSwitch: async () => h.switchEpoch,
}))

vi.mock('src/ts/process/mcp/folder/folderUndo', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/mcp/folder/folderUndo')>()),
    listGrantFolderUndo: (...args: unknown[]) => h.undoList(...args),
}))

vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('src/ts/alert', () => ({ alertConfirm: (message: string) => h.confirm(message) }))
vi.mock('src/ts/process/mcp/folder/folderGrants', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/mcp/folder/folderGrants')>()),
    grantsAvailable: () => h.available,
    listFolderGrants: (...args: unknown[]) => h.list(...args),
    pickFolderGrant: (...args: unknown[]) => h.pick(...args),
    createFolderGrant: (...args: unknown[]) => h.create(...args),
    narrowFolderGrant: (...args: unknown[]) => h.narrow(...args),
    revokeFolderGrant: (...args: unknown[]) => h.revoke(...args),
    revokeFolderGrantsOfSubject: (...args: unknown[]) => h.revokeSubject(...args),
    revokeAllFolderGrants: (...args: unknown[]) => h.revokeAll(...args),
    clearFolderGrantAlways: (...args: unknown[]) => h.clearAlways(...args),
}))

import { language } from 'src/lang'
import { createAssistantNav } from 'src/ts/manager/assistantNav.svelte'
import { resetFolderGrantsCacheForTests } from 'src/ts/manager/assistantFolders.svelte'
import { folderGrantRunEnded, folderGrantRunStarted } from 'src/ts/process/mcp/folder/folderGrants'
import { FOLDER_RIGHTS } from 'src/ts/process/mcp/folder/folderRights'
import { createAssistant } from 'src/ts/process/utility/assistants/assistantStore'
import { DBState } from 'src/ts/stores.svelte'
import { newToolLoop, type ToolLoopState } from 'src/ts/process/request/toolLoop'
import { grantAllowance, hasAllowance } from 'src/ts/process/mcp/toolAllowance.svelte'
import { folderGrantScope, folderTierAllowanceKey } from 'src/ts/process/mcp/folder/folderTier'
import { folderDeleteAllowanceKey } from 'src/ts/process/mcp/folder/folderDeleteSwitch'
import ManagerAssistantFolders from './ManagerAssistantFolders.svelte'

const text = language.utility.manager.folders
const mounted: Array<{ instance: object, target: HTMLElement }> = []
let A = ''

function grant(id: string, over: Partial<FolderGrantView> = {}): FolderGrantView {
    return {
        id,
        subject: { kind: 'assistant', id: A },
        label: `label-${id}`,
        canon: `C:\\canon\\${id}`,
        rights: ['discover', 'read'],
        duration: 'session',
        state: 'ok',
        at: 1,
        name: null,
        auto: null,
        always: { changes: false, delete: null },
        ...over,
    }
}

/** The exact `FolderUndoListing` shape the engine's grant listing answers; the default of every case is no items. */
function listing(undoable: FolderUndoItem['undoable'][]): FolderUndoListing {
    return {
        status: 'ok',
        items: undoable.map((state, index) => ({ id: `e${index}`, at: index, run: 'r1', conv: null, op: 'replace', rel: `f${index}.md`, isUndo: false, undoable: state })),
        hiddenOtherFolder: 0,
    }
}

function pickOf(canon: string, label: string, claim = 'claim-1'): PickReply {
    return { ok: true, cancelled: false, claim, canon, label }
}

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(ManagerAssistantFolders as never, { target, props: { nav: createAssistantNav(), id: A } })
    mounted.push({ instance, target })
    flushSync()
    return target
}

async function settle(): Promise<void> {
    for (let round = 0; round < 3; round++) {
        flushSync()
        await tick()
        await new Promise((resolve) => setTimeout(resolve, 0))
    }
    flushSync()
}

const byId = (root: ParentNode, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const button = (root: ParentNode, testId: string) => byId(root, testId) as HTMLButtonElement
const input = (root: ParentNode, testId: string) => byId(root, testId) as HTMLInputElement
const rowOf = (root: ParentNode, index = 0) => root.querySelectorAll<HTMLElement>('[data-testid="manager-folder-row"]')[index]
const withinRow = (row: HTMLElement, testId: string) => row.querySelector<HTMLElement>(`[data-testid="${testId}"]`)!

async function click(element: HTMLElement | null): Promise<void> {
    element!.click()
    await settle()
}

async function setName(root: ParentNode, value: string): Promise<void> {
    const field = input(root, 'manager-folder-name')
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
}

/** Taps Add folder and waits for the form the pick opens. */
async function openAdd(root: HTMLElement, reply: PickReply): Promise<void> {
    h.pickReply = reply
    await click(button(root, 'manager-folder-add'))
}

async function give(root: HTMLElement): Promise<void> {
    await click(button(root, 'manager-folder-give'))
}

function lastCreate(): CreateFolderGrantInput {
    return h.create.mock.calls[h.create.mock.calls.length - 1][0] as CreateFolderGrantInput
}

// The row's listing loads the engine module on first use; loading it here keeps the first case from racing the import.
beforeAll(async () => {
    await import('src/ts/process/mcp/folder/folderUndo')
}, 60000)

beforeEach(() => {
    for (const fn of [h.list, h.pick, h.create, h.narrow, h.revoke, h.revokeSubject, h.revokeAll, h.undoList, h.clearAlways]) fn.mockReset()
    h.switchEpoch = null
    // The clear stand-in empties the named slot (both without one), as the native side does.
    h.clearAlways.mockImplementation(async (id: string, slot?: 'changes' | 'delete') => {
        h.rows = (h.rows as FolderGrantView[]).map((row) => row.id !== id ? row : {
            ...row, always: { changes: slot === 'delete' ? row.always.changes : false, delete: slot === 'changes' ? row.always.delete : null },
        })
        return { ok: true, kept: true }
    })
    h.undoList.mockResolvedValue(listing([]))
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    h.available = true
    h.rows = []
    h.store = 'loaded'
    h.listFails = false
    h.createReply = null
    h.narrowKept = true
    h.revokeKept = true
    h.revokeSubjectKept = true
    h.pickReply = { ok: true, cancelled: true }
    h.list.mockImplementation(async () => h.listFails ? { ok: false, code: 'io' } : { ok: true, grants: h.rows, store: h.store as FolderGrantsStore })
    h.pick.mockImplementation(async () => h.pickReply)
    // The create stand-in replaces a row of the same canon and otherwise appends, as the native side does.
    h.create.mockImplementation(async (request: CreateFolderGrantInput) => {
        if (h.createReply !== null) return h.createReply
        const pick = h.pickReply as { canon: string, label: string }
        const old = (h.rows as FolderGrantView[]).find((row) => row.canon === pick.canon)
        const made = grant(old?.id ?? `new-${(h.rows as unknown[]).length}`, {
            canon: pick.canon, label: pick.label, rights: [...request.rights], duration: request.duration, name: request.name ?? old?.name ?? null,
        })
        h.rows = [...(h.rows as FolderGrantView[]).filter((row) => row !== old), made]
        return { ok: true, grant: made, kept: true }
    })
    h.narrow.mockImplementation(async (id: string, rights: string[]) => {
        h.rows = (h.rows as FolderGrantView[]).map((row) => row.id === id ? { ...row, rights } : row)
        return { ok: true, grant: grant(id, { rights: rights as FolderGrantView['rights'] }), kept: h.narrowKept }
    })
    h.revoke.mockImplementation(async (id: string) => {
        h.rows = (h.rows as FolderGrantView[]).filter((row) => row.id !== id)
        return { ok: true, kept: h.revokeKept }
    })
    h.revokeSubject.mockImplementation(async () => {
        h.rows = []
        return { ok: true, revoked: 1, kept: h.revokeSubjectKept }
    })
    h.revokeAll.mockImplementation(async () => {
        h.rows = []
        h.store = 'loaded'
        return { ok: true }
    })
    resetFolderGrantsCacheForTests()
    ;(DBState as unknown as { db: object }).db = { taskPresets: [{ id: 'p-1', name: 'One' }] }
    A = (createAssistant({ presetId: 'p-1', name: 'Ann' }) as { id: string }).id
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
})

describe('B-T1: the add form sends what it shows', () => {
    test('manager_sends_shown_name_rights_duration: the edited name, the checked rights in native order and the chosen duration, in one create', async () => {
        const root = open()
        await settle()
        await openAdd(root, pickOf('C:\\docs', 'docs'))

        await setName(root, 'Notes')
        await click(input(root, 'manager-folder-form-right-create'))
        await click(input(root, 'manager-folder-duration-remembered'))
        await give(root)

        expect(h.create).toHaveBeenCalledTimes(1)
        expect(h.create.mock.calls[0][0]).toEqual({
            claim: 'claim-1',
            subject: { kind: 'assistant', id: A },
            rights: ['discover', 'read', 'create'],
            duration: 'remembered',
            name: 'Notes',
        })
    })

    test('unedited_name_not_sent: the name key is absent when the field still holds the label, and when it is emptied', async () => {
        const root = open()
        await settle()
        await openAdd(root, pickOf('C:\\docs', 'docs'))
        await give(root)
        expect('name' in lastCreate()).toBe(false)

        await openAdd(root, pickOf('C:\\more', 'more', 'claim-2'))
        await setName(root, '')
        await give(root)
        expect('name' in lastCreate()).toBe(false)
    })

    test('defaults_discover_and_read: a new folder starts with Discover and Read on and nothing else, for the session', async () => {
        const root = open()
        await settle()
        await openAdd(root, pickOf('C:\\docs', 'docs'))

        for (const right of FOLDER_RIGHTS) {
            expect(input(root, `manager-folder-form-right-${right}`).checked, right).toBe(right === 'discover' || right === 'read')
        }
        expect(input(root, 'manager-folder-duration-session').checked).toBe(true)
        expect(input(root, 'manager-folder-name').value).toBe('docs')
    })

    test('write_right_forces_read: a write right turns Read on and keeps it on', async () => {
        const root = open()
        await settle()
        await openAdd(root, pickOf('C:\\docs', 'docs'))
        await click(input(root, 'manager-folder-form-right-read'))
        expect(input(root, 'manager-folder-form-right-read').checked).toBe(false)

        await click(input(root, 'manager-folder-form-right-modify'))

        expect(input(root, 'manager-folder-form-right-read').checked).toBe(true)
        expect(input(root, 'manager-folder-form-right-read').disabled).toBe(true)
        expect(root.textContent).toContain(text.readRequired)
        await give(root)
        expect(lastCreate().rights).toEqual(['discover', 'read', 'modify'])
    })

    test('no_once_offered: only Session and Remember are choices', async () => {
        const root = open()
        await settle()
        await openAdd(root, pickOf('C:\\docs', 'docs'))

        const values = Array.from(root.querySelectorAll<HTMLInputElement>('input[type="radio"]')).map((radio) => radio.value)

        expect(values).toEqual(['session', 'remembered'])
    })

    test('duplicate_name_refused: an exact, a case-only and an unedited label that equals another alias are refused, and nothing is sent', async () => {
        h.rows = [grant('g1', { name: 'Notes', canon: 'C:\\one' }), grant('g2', { label: 'Plans', canon: 'C:\\two', duration: 'remembered' })]
        const root = open()
        await settle()

        await openAdd(root, pickOf('C:\\docs', 'docs'))
        await setName(root, 'Notes')
        await give(root)
        expect(byId(root, 'manager-folder-form-error')!.textContent).toBe(text.nameDuplicate)

        await setName(root, 'notes')
        await give(root)
        expect(byId(root, 'manager-folder-form-error')!.textContent).toBe(text.nameDuplicate)

        await click(button(root, 'manager-folder-cancel'))
        await openAdd(root, pickOf('C:\\three', 'plans', 'claim-3'))
        await give(root)
        expect(byId(root, 'manager-folder-form-error')!.textContent).toBe(text.nameDuplicate)

        expect(h.create).not.toHaveBeenCalled()
    })

    test('name_over_128_bytes_refused: 43 Hangul syllables (129 bytes) are refused and 42 are sent', async () => {
        const root = open()
        await settle()
        await openAdd(root, pickOf('C:\\docs', 'docs'))

        await setName(root, '\uAC00'.repeat(43))
        await give(root)
        expect(byId(root, 'manager-folder-form-error')!.textContent).toBe(text.nameTooLong)
        expect(h.create).not.toHaveBeenCalled()

        await setName(root, '\uAC00'.repeat(42))
        await give(root)
        expect(h.create).toHaveBeenCalledTimes(1)
    })

    test('a claim that is gone closes the form with its text, and a successful add focuses the new row', async () => {
        const root = open()
        await settle()
        await openAdd(root, pickOf('C:\\docs', 'docs'))
        h.createReply = { ok: false, code: 'claim-gone' }
        await give(root)
        expect(byId(root, 'manager-folder-form')).toBeNull()
        expect(byId(root, 'manager-folders-notice')!.textContent).toBe(text.claimGone)

        h.createReply = null
        await openAdd(root, pickOf('C:\\docs', 'docs', 'claim-2'))
        await give(root)
        expect(rowOf(root)).toBeDefined()
        expect(document.activeElement).toBe(withinRow(rowOf(root), 'manager-folder-alias'))
    })
})

describe('B-T2: changes', () => {
    const named = (over: Partial<FolderGrantView> = {}) => grant('g1', { canon: 'C:\\docs', label: 'docs', name: 'Notes', ...over })

    test('widen_only_by_repick: a right the folder lacks cannot be turned on in Change access; a re-pick can add it', async () => {
        h.rows = [named()]
        const root = open()
        await settle()
        await click(withinRow(rowOf(root), 'manager-folder-change-access'))

        const create = input(root, 'manager-folder-right-create')
        expect(create.disabled).toBe(true)
        expect(rowOf(root).textContent).toContain(text.rightNotHeld)
        create.click()
        await settle()
        expect(h.narrow).not.toHaveBeenCalled()
        expect(h.create).not.toHaveBeenCalled()

        h.pickReply = pickOf('C:\\docs', 'docs')
        await click(withinRow(rowOf(root), 'manager-folder-choose-again'))
        await click(input(root, 'manager-folder-form-right-create'))
        await give(root)
        expect(lastCreate().rights).toEqual(['discover', 'read', 'create'])
    })

    test('repick_sends_current_name: a named row sends its name; a row with no name sends no key', async () => {
        h.rows = [named()]
        const root = open()
        await settle()
        h.pickReply = pickOf('C:\\docs', 'docs')
        await click(withinRow(rowOf(root), 'manager-folder-choose-again'))
        expect(input(root, 'manager-folder-name').value).toBe('Notes')
        await give(root)
        expect(lastCreate().name).toBe('Notes')

        h.rows = [named({ name: null })]
        h.create.mockClear()
        const second = open()
        await settle()
        h.pickReply = pickOf('C:\\docs', 'docs', 'claim-2')
        await click(withinRow(rowOf(second), 'manager-folder-choose-again'))
        await give(second)
        expect('name' in lastCreate()).toBe(false)
    })

    test('repick_own_alias_not_duplicate: a re-pick of a named row, unedited, and of an unnamed row, unedited, each create once', async () => {
        for (const over of [{ name: 'Notes' }, { name: null }]) {
            h.create.mockClear()
            h.rows = [named(over)]
            const root = open()
            await settle()
            h.pickReply = pickOf('C:\\docs', 'docs')
            await click(withinRow(rowOf(root), 'manager-folder-choose-again'))
            await give(root)
            expect(h.create).toHaveBeenCalledTimes(1)
        }
    })

    test('add_of_held_folder_keeps_name: Add folder on a held folder is a replace, titled and named as the row', async () => {
        h.rows = [named()]
        const root = open()
        await settle()

        await openAdd(root, pickOf('C:\\docs', 'docs'))

        expect(root.querySelector('[data-testid="manager-folder-form"] h4')!.textContent).toBe(text.formReplace('docs'))
        expect(input(root, 'manager-folder-name').value).toBe('Notes')
        await give(root)
        expect(lastCreate().name).toBe('Notes')
        expect(root.querySelectorAll('[data-testid="manager-folder-row"]').length).toBe(1)
    })

    test('other_folder_from_choose_again_is_add: another folder is an add form and the old row is not revoked', async () => {
        h.rows = [named()]
        const root = open()
        await settle()
        h.pickReply = pickOf('C:\\elsewhere', 'elsewhere')

        await click(withinRow(rowOf(root), 'manager-folder-choose-again'))

        expect(root.querySelector('[data-testid="manager-folder-form"] h4')!.textContent).toBe(text.formAdd('elsewhere'))
        expect(input(root, 'manager-folder-form-right-discover').checked).toBe(true)
        expect(input(root, 'manager-folder-form-right-read').checked).toBe(true)
        await give(root)
        expect(h.revoke).not.toHaveBeenCalled()
        expect(root.querySelectorAll('[data-testid="manager-folder-row"]').length).toBe(2)
    })

    test('narrow_and_remove_act_without_dialog: unchecking a held right narrows at once and Remove revokes at once', async () => {
        h.rows = [named()]
        const root = open()
        await settle()
        await click(withinRow(rowOf(root), 'manager-folder-change-access'))

        await click(input(root, 'manager-folder-right-read'))
        expect(h.narrow).toHaveBeenCalledWith('g1', ['discover'])
        expect(h.confirm).not.toHaveBeenCalled()

        await click(withinRow(rowOf(root), 'manager-folder-remove'))
        expect(h.revoke).toHaveBeenCalledWith('g1')
        expect(h.confirm).not.toHaveBeenCalled()
        expect(rowOf(root)).toBeUndefined()
    })

    test('the last held right and Read under a write right cannot be unchecked', async () => {
        h.rows = [named({ rights: ['discover'] }), grant('g2', { canon: 'C:\\w', rights: ['read', 'modify'] })]
        const root = open()
        await settle()
        await click(withinRow(rowOf(root, 0), 'manager-folder-change-access'))
        await click(withinRow(rowOf(root, 1), 'manager-folder-change-access'))

        expect((withinRow(rowOf(root, 0), 'manager-folder-right-discover') as HTMLInputElement).disabled).toBe(true)
        expect((withinRow(rowOf(root, 1), 'manager-folder-right-read') as HTMLInputElement).disabled).toBe(true)
        expect((withinRow(rowOf(root, 1), 'manager-folder-right-modify') as HTMLInputElement).disabled).toBe(false)
    })

    test('remove_all_confirms: a declined confirm sends nothing; an accepted one revokes the subject', async () => {
        h.rows = [named(), grant('g2', { canon: 'C:\\two' })]
        const root = open()
        await settle()
        h.confirm.mockResolvedValue(false)

        await click(button(root, 'manager-folder-remove-all'))
        expect(h.confirm).toHaveBeenCalledTimes(1)
        expect(h.confirm).toHaveBeenCalledWith(text.removeAllConfirm('Ann', 2))
        expect(h.revokeSubject).not.toHaveBeenCalled()

        h.confirm.mockResolvedValue(true)
        await click(button(root, 'manager-folder-remove-all'))
        expect(h.revokeSubject).toHaveBeenCalledWith({ kind: 'assistant', id: A })
        expect(root.querySelectorAll('[data-testid="manager-folder-row"]').length).toBe(0)
    })
})

describe('B-T3: store states, texts and failures', () => {
    test('unreadable_notice_confirmed_revoke_all: the notice offers one action; declined sends nothing, accepted revokes all and lists again', async () => {
        h.store = 'unreadable'
        const root = open()
        await settle()
        expect(byId(root, 'manager-folders-unreadable')!.textContent).toContain(text.unreadable)
        h.confirm.mockResolvedValueOnce(false)

        const action = byId(root, 'manager-folders-unreadable')!.querySelector('button')!
        await click(action)
        expect(h.revokeAll).not.toHaveBeenCalled()

        const lists = h.list.mock.calls.length
        await click(action)
        expect(h.revokeAll).toHaveBeenCalledTimes(1)
        expect(h.list.mock.calls.length).toBeGreaterThan(lists)
        expect(byId(root, 'manager-folders-unreadable')).toBeNull()
    })

    test('revoke_all_confirm_names_every_assistant: the confirm says it covers every assistant, saved and session', async () => {
        h.store = 'unreadable'
        const root = open()
        await settle()

        await click(byId(root, 'manager-folders-unreadable')!.querySelector('button'))

        expect(h.confirm).toHaveBeenCalledWith(text.removeAllSavedConfirm)
        expect(text.removeAllSavedConfirm).toContain('every assistant')
        expect(text.removeAllSavedConfirm).toContain('saved and session')
    })

    test('a failed revoke-all says it could not clear', async () => {
        h.store = 'unreadable'
        h.revokeAll.mockResolvedValue({ ok: false, code: 'io' })
        const root = open()
        await settle()

        await click(byId(root, 'manager-folders-unreadable')!.querySelector('button'))

        expect(byId(root, 'manager-folders-notice')!.textContent).toBe(text.removeAllSavedFailed)
    })

    test('kept_false_text: Narrow, Remove and Remove all say the change may not be saved', async () => {
        h.rows = [grant('g1', { canon: 'C:\\docs' }), grant('g2', { canon: 'C:\\two' })]
        h.narrowKept = false
        const root = open()
        await settle()
        await click(withinRow(rowOf(root, 0), 'manager-folder-change-access'))
        await click(input(root, 'manager-folder-right-read'))
        expect(byId(root, 'manager-folders-notice')!.textContent).toBe(text.narrowedNotKept)

        h.revokeKept = false
        await click(withinRow(rowOf(root, 1), 'manager-folder-remove'))
        expect(byId(root, 'manager-folders-notice')!.textContent).toBe(text.removedNotKept)

        h.revokeSubjectKept = false
        await click(button(root, 'manager-folder-remove-all'))
        expect(byId(root, 'manager-folders-notice')!.textContent).toBe(text.removedNotKept)
    })

    test('a refused narrow puts the checkbox back: the box shows what the row still holds', async () => {
        h.rows = [grant('g1', { canon: 'C:\\docs' })]
        h.narrow.mockResolvedValueOnce({ ok: false, code: 'io' })
        const root = open()
        await settle()
        await click(withinRow(rowOf(root), 'manager-folder-change-access'))
        expect(input(root, 'manager-folder-right-read').checked).toBe(true)

        await click(input(root, 'manager-folder-right-read'))

        expect(h.narrow).toHaveBeenCalledTimes(1)
        expect(byId(root, 'manager-folders-notice')!.textContent).toBe(text.refusedIo)
        expect(input(root, 'manager-folder-right-read').checked).toBe(true)
        expect(withinRow(rowOf(root), 'manager-folder-rights').textContent).toContain(text.rights.read)
    })

    test('remember_disabled_with_reason_when_not_held: not-held and unreadable disable Remember with a reason; loaded enables it', async () => {
        const expectations: Array<[string, string | null]> = [['not-held', text.rememberNotHeld], ['unreadable', text.rememberUnreadable], ['loaded', null]]
        for (const [store, reason] of expectations) {
            h.store = store
            const root = open()
            await settle()
            await openAdd(root, pickOf('C:\\docs', 'docs'))

            const remember = input(root, 'manager-folder-duration-remembered')
            expect(remember.disabled, store).toBe(reason !== null)
            if (reason !== null) {
                expect(byId(root, 'manager-folder-remember-why')!.textContent, store).toBe(reason)
                expect(remember.getAttribute('aria-describedby'), store).toBe(byId(root, 'manager-folder-remember-why')!.id)
            }
            await click(button(root, 'manager-folder-cancel'))
            h.pickReply = { ok: true, cancelled: true }
            await unmount(mounted.pop()!.instance as never)
            document.body.innerHTML = ''
            resetFolderGrantsCacheForTests()
        }
    })

    test('remembered_repick_unheld_store_blocks_submit: no duration can be chosen, both reasons show and nothing is sent', async () => {
        h.rows = [grant('g1', { canon: 'C:\\docs', label: 'docs', duration: 'remembered' })]
        h.store = 'not-held'
        const root = open()
        await settle()
        h.pickReply = pickOf('C:\\docs', 'docs')

        await click(withinRow(rowOf(root), 'manager-folder-choose-again'))

        expect(button(root, 'manager-folder-give').disabled).toBe(true)
        expect(byId(root, 'manager-folder-session-why')!.textContent).toBe(text.sessionLocked)
        expect(byId(root, 'manager-folder-remember-why')!.textContent).toBe(text.rememberNotHeld)
        button(root, 'manager-folder-give').click()
        await settle()
        expect(h.create).not.toHaveBeenCalled()
    })

    test('a Session row can be re-picked as Remembered when the store holds, and a Remembered row cannot drop to Session', async () => {
        h.rows = [grant('g1', { canon: 'C:\\docs', label: 'docs', duration: 'remembered' })]
        const root = open()
        await settle()
        h.pickReply = pickOf('C:\\docs', 'docs')

        await click(withinRow(rowOf(root), 'manager-folder-choose-again'))

        expect(input(root, 'manager-folder-duration-session').disabled).toBe(true)
        expect(input(root, 'manager-folder-duration-remembered').checked).toBe(true)
        await give(root)
        expect(lastCreate().duration).toBe('remembered')
    })

    test('list_failed_shows_retry_add_disabled: a failed list shows its text and Retry, Add stays off until a list succeeds', async () => {
        h.listFails = true
        const root = open()
        await settle()

        expect(byId(root, 'manager-folders-failed')!.textContent).toContain(text.listFailed)
        expect(button(root, 'manager-folder-add').disabled).toBe(true)

        h.listFails = false
        await click(byId(root, 'manager-folders-failed')!.querySelector('button'))

        expect(byId(root, 'manager-folders-failed')).toBeNull()
        expect(button(root, 'manager-folder-add').disabled).toBe(false)
    })

    test('refusal_texts_io_invalid_unsupported: each code has its own text, and the form stays open', async () => {
        const root = open()
        await settle()
        await openAdd(root, pickOf('C:\\docs', 'docs'))
        for (const [code, expected] of [['io', text.refusedIo], ['invalid', text.refusedInvalid], ['folder-unsupported', text.refusedUnsupported]] as const) {
            h.createReply = { ok: false, code }
            await give(root)
            expect(byId(root, 'manager-folder-form-error')!.textContent, code).toBe(expected)
            expect(expected, code).not.toBe(language.utility.workspaces.folderRefusedUnusable)
            expect(byId(root, 'manager-folder-form')).not.toBeNull()
        }
    })

    test('a refused or cancelled pick opens no form', async () => {
        const root = open()
        await settle()

        await openAdd(root, { ok: false, code: 'drive-root' })
        expect(byId(root, 'manager-folder-form')).toBeNull()
        expect(byId(root, 'manager-folders-notice')!.textContent).toBe(language.utility.workspaces.folderRefusedDriveRoot)

        await openAdd(root, { ok: true, cancelled: true })
        expect(byId(root, 'manager-folder-form')).toBeNull()
        expect(h.create).not.toHaveBeenCalled()
    })
})

describe('G-T3: a Remove that ends Undo says so first (MC-14947)', () => {
    /** Each row lists in its own async step (a dynamic import, then the stub); wait for every row's listing, then for the render. */
    async function settleUndo(listings: number): Promise<void> {
        await vi.waitFor(() => expect(h.undoList.mock.calls.length).toBeGreaterThanOrEqual(listings))
        await settle()
    }
    const lineOf = (root: ParentNode) => byId(root, 'manager-folder-undo-line')
    const allLine = (root: ParentNode) => byId(root, 'manager-folders-undo-line-all')

    test('(NR) remove_line_only_with_undoable_changes and remove_described_by_line: the line shows for an undoable change and Remove refers to it', async () => {
        h.rows = [grant('g1')]
        h.undoList.mockResolvedValue(listing(['yes']))
        const root = open()
        await settleUndo(1)

        const line = lineOf(root)
        expect(line?.textContent).toBe(text.removeEndsUndo)
        expect(line?.getAttribute('data-part')).toBe('manager-folder-undo-line')
        const remove = withinRow(rowOf(root), 'manager-folder-remove')
        expect(remove.getAttribute('aria-describedby')).toBe(line?.id)
        expect(line?.id).not.toBe('')
    })

    test('(NR) remove_line_only_with_undoable_changes: no change, a change with no copy or an unreadable copy shows no line', async () => {
        h.rows = [grant('g1')]
        for (const states of [[], ['no-copy'], ['copy-unreadable'], ['no-live-effect'], ['no-copy', 'copy-unreadable']] as FolderUndoItem['undoable'][][]) {
            h.undoList.mockResolvedValue(listing(states))
            h.undoList.mockClear()
            const root = open()
            await settleUndo(1)

            expect(lineOf(root), states.join()).toBeNull()
            expect(withinRow(rowOf(root), 'manager-folder-remove').hasAttribute('aria-describedby'), states.join()).toBe(false)
            const entry = mounted.pop()!
            await unmount(entry.instance as never)
            entry.target.remove()
        }
    })

    test('(NR) remove_all_line_only_with_undoable_changes: one line above Remove all when any row is undoable, none when no row is', async () => {
        h.rows = [grant('g1'), grant('g2')]
        const second = await folderRootKey('C:\\canon\\g2')
        h.undoList.mockImplementation(async (_sub: unknown, key: string) => key === second ? listing(['yes']) : listing([]))
        const root = open()
        await settleUndo(2)

        expect(allLine(root)?.textContent).toBe(text.removeAllEndsUndo)
        expect(button(root, 'manager-folder-remove-all').getAttribute('aria-describedby')).toBe(allLine(root)?.id)
        expect(root.querySelectorAll('[data-testid="manager-folder-undo-line"]')).toHaveLength(1)
        expect(withinRow(rowOf(root, 0), 'manager-folder-remove').hasAttribute('aria-describedby')).toBe(false)
        expect(withinRow(rowOf(root, 1), 'manager-folder-remove').hasAttribute('aria-describedby')).toBe(true)

        const entry = mounted.pop()!
        await unmount(entry.instance as never)
        entry.target.remove()
        h.undoList.mockResolvedValue(listing([]))
        h.undoList.mockClear()
        const none = open()
        await settleUndo(2)

        expect(allLine(none)).toBeNull()
        expect(button(none, 'manager-folder-remove-all').hasAttribute('aria-describedby')).toBe(false)
    })

    test('(NR) narrow_shows_no_undo_line: the line is outside the access fieldset and a narrow neither adds nor removes it', async () => {
        h.rows = [grant('g1', { rights: ['discover', 'read', 'modify'] })]
        h.undoList.mockResolvedValue(listing(['yes']))
        const root = open()
        await settleUndo(1)
        await click(withinRow(rowOf(root), 'manager-folder-change-access'))

        const fieldset = byId(root, 'manager-folder-access')!
        expect(fieldset.querySelector('[data-testid="manager-folder-undo-line"]')).toBeNull()
        expect(lineOf(root)).not.toBeNull()
        expect(fieldset.contains(lineOf(root))).toBe(false)

        await click(input(root, 'manager-folder-right-modify'))

        expect(h.narrow).toHaveBeenCalledTimes(1)
        expect(lineOf(root)?.textContent).toBe(text.removeEndsUndo)
        expect(byId(root, 'manager-folder-access')!.querySelector('[data-testid="manager-folder-undo-line"]')).toBeNull()
    })

    test('(NR) remove_line_follows_a_run_without_opening_the_list: a change the subject journals during a run shows the line when that run ends', async () => {
        h.rows = [grant('g1')]
        const root = open()
        await settleUndo(1)
        expect(lineOf(root)).toBeNull()
        const subject = { kind: 'assistant', id: A } as const

        folderGrantRunStarted(subject)
        await settle()
        h.undoList.mockResolvedValue(listing(['yes']))
        expect(lineOf(root)).toBeNull()
        folderGrantRunEnded(subject)
        await settle()

        expect(lineOf(root)?.textContent).toBe(text.removeEndsUndo)
    })
})

describe('D-T6 always_line_on_narrow_and_remove: saved approvals and the line before an action that ends them (MC-14947)', () => {
    const EPOCH = '0123456789abcdef0123456789abcdef'
    const both = { always: { changes: true, delete: EPOCH } }
    const savedOf = (root: ParentNode) => byId(root, 'manager-folder-saved')
    const alwaysLine = (root: ParentNode) => byId(root, 'manager-folder-always-line')
    const describes = (element: Element, id: string | undefined) => (element.getAttribute('aria-describedby') ?? '').split(' ').includes(id ?? '\u0000')

    test('(NR) both saved approvals show with their own Remove and the line, which every action that ends them refers to', async () => {
        h.rows = [grant('g1', { ...both, rights: ['discover', 'read', 'modify', 'delete'] })]
        h.switchEpoch = EPOCH
        const root = open()
        await settle()

        const saved = savedOf(root)!
        expect(saved.getAttribute('data-part')).toBe('manager-folder-saved')
        expect(saved.textContent).toContain(text.savedApprovals)
        expect(byId(saved, 'manager-folder-saved-changes')!.textContent).toBe(text.savedChanges)
        expect(byId(saved, 'manager-folder-saved-deletes')!.textContent).toBe(text.savedDeletes)
        expect(button(saved, 'manager-folder-saved-remove-changes').getAttribute('aria-label')).toBe(text.removeSavedChangesFor('label-g1'))
        expect(button(saved, 'manager-folder-saved-remove-delete').getAttribute('aria-label')).toBe(text.removeSavedDeletesFor('label-g1'))
        const line = alwaysLine(root)!
        expect(line.textContent).toBe(text.endsAlways)
        expect(line.getAttribute('data-part')).toBe('manager-folder-always-line')
        expect(line.id).not.toBe('')
        const row = rowOf(root)
        for (const testId of ['manager-folder-remove', 'manager-folder-choose-again', 'manager-folder-change-access']) {
            expect(describes(withinRow(row, testId), line.id), testId).toBe(true)
        }
        await click(withinRow(row, 'manager-folder-change-access'))
        expect(describes(input(root, 'manager-folder-right-modify'), line.id)).toBe(true)
        const reasoned = input(root, 'manager-folder-right-create')
        expect(describes(reasoned, line.id)).toBe(true)
        expect(describes(reasoned, `${reasoned.id}-why`)).toBe(true)
        const all = byId(root, 'manager-folders-always-line-all')!
        expect(all.textContent).toBe(text.removeAllEndsAlways)
        expect(describes(button(root, 'manager-folder-remove-all'), all.id)).toBe(true)
    })

    test('(NR) each saved Remove clears its own slot; a clear not kept and a refusal say so', async () => {
        h.rows = [grant('g1', both)]
        h.switchEpoch = EPOCH
        const root = open()
        await settle()

        await click(button(root, 'manager-folder-saved-remove-changes'))
        expect(h.clearAlways.mock.calls).toEqual([['g1', 'changes']])
        expect(byId(root, 'manager-folders-live')!.textContent).toBe(text.announceSavedRemoved)
        h.clearAlways.mockResolvedValueOnce({ ok: true, kept: false })
        await click(button(root, 'manager-folder-saved-remove-delete'))
        expect(h.clearAlways.mock.calls[1]).toEqual(['g1', 'delete'])
        expect(byId(root, 'manager-folders-notice')!.textContent).toBe(text.savedRemovedNotKept)

        const entry = mounted.pop()!
        await unmount(entry.instance as never)
        entry.target.remove()
        h.rows = [grant('g1', both)]
        h.clearAlways.mockResolvedValueOnce({ ok: false, code: 'io' })
        const again = open()
        await settle()
        await click(button(again, 'manager-folder-saved-remove-changes'))
        expect(byId(again, 'manager-folders-notice')!.textContent).toBe(text.refusedIo)
    })

    test('(NR) nothing shows without a saved approval, and a delete approval of another switch epoch is not shown', async () => {
        for (const [label, over, epoch] of [
            ['none', {}, EPOCH],
            ['stale delete epoch', { always: { changes: false, delete: 'f'.repeat(32) } }, EPOCH],
            ['switch off', { always: { changes: false, delete: EPOCH } }, null],
        ] as [string, Partial<FolderGrantView>, string | null][]) {
            h.rows = [grant('g1', over)]
            h.switchEpoch = epoch
            const root = open()
            await settle()

            expect(savedOf(root), label).toBeNull()
            expect(alwaysLine(root), label).toBeNull()
            expect(byId(root, 'manager-folders-always-line-all'), label).toBeNull()
            expect(withinRow(rowOf(root), 'manager-folder-remove').hasAttribute('aria-describedby'), label).toBe(false)
            expect(withinRow(rowOf(root), 'manager-folder-choose-again').hasAttribute('aria-describedby'), label).toBe(false)
            const entry = mounted.pop()!
            await unmount(entry.instance as never)
            entry.target.remove()
        }
    })
})

describe('D-T6b removal_ends_this_reply_and_moves_focus (MC-14243)', () => {
    const EPOCH = '0123456789abcdef0123456789abcdef'
    const keysOf = (grantId: string) => [folderTierAllowanceKey(folderGrantScope(grantId)), folderDeleteAllowanceKey(folderGrantScope(grantId))]
    const liveOf = (loop: ToolLoopState, grantId: string) => keysOf(grantId).map((key) => hasAllowance(loop, key))

    function holdAll(loop: ToolLoopState, ...grantIds: string[]): void {
        for (const grantId of grantIds) {
            for (const key of keysOf(grantId)) grantAllowance(loop, key)
        }
    }

    test('(NR) (i) and (ii) a saved Remove ends that slot\'s permission before the clear, then focus moves to the other slot\'s Remove, then to the alias', async () => {
        h.rows = [grant('g1', { always: { changes: true, delete: EPOCH } })]
        h.switchEpoch = EPOCH
        const loop = newToolLoop(null)
        holdAll(loop, 'g1')
        const atClear: boolean[][] = []
        const clear = h.clearAlways.getMockImplementation()!
        h.clearAlways.mockImplementation(async (id: string, slot?: 'changes' | 'delete') => {
            atClear.push(liveOf(loop, 'g1'))
            return await clear(id, slot)
        })
        const root = open()
        await settle()

        await click(button(root, 'manager-folder-saved-remove-changes'))

        expect(atClear).toEqual([[false, true]])
        expect(liveOf(loop, 'g1')).toEqual([false, true])
        expect(document.activeElement).toBe(button(root, 'manager-folder-saved-remove-delete'))

        await click(button(root, 'manager-folder-saved-remove-delete'))

        expect(atClear[1]).toEqual([false, false])
        expect(byId(root, 'manager-folder-saved')).toBeNull()
        expect(document.activeElement).toBe(withinRow(rowOf(root), 'manager-folder-alias'))
    })

    test('(NR) (iii) Remove, a narrow and a re-pick that replaces each end both permissions of that grant before the native call and leave another grant\'s', async () => {
        const seen: Record<string, boolean[]> = {}
        const loop = newToolLoop(null)
        const wrap = (fn: typeof h.revoke, name: string) => {
            const inner = fn.getMockImplementation()!
            fn.mockImplementation(async (...args: unknown[]) => {
                seen[name] = [...liveOf(loop, 'g1'), ...liveOf(loop, 'g2')]
                return await inner(...args)
            })
        }
        wrap(h.narrow, 'narrow')
        wrap(h.create, 'create')
        wrap(h.revoke, 'revoke')
        h.rows = [grant('g1', { rights: ['discover', 'read', 'modify'], canon: 'C:\\one' }), grant('g2', { canon: 'C:\\two' })]
        const root = open()
        await settle()

        holdAll(loop, 'g1', 'g2')
        await click(withinRow(rowOf(root), 'manager-folder-change-access'))
        await click(input(root, 'manager-folder-right-modify'))
        expect(seen.narrow).toEqual([false, false, true, true])

        holdAll(loop, 'g1', 'g2')
        h.pickReply = pickOf('C:\\one', 'one')
        await click(withinRow(rowOf(root), 'manager-folder-choose-again'))
        await give(root)
        expect(h.create).toHaveBeenCalledTimes(1)
        expect(seen.create).toEqual([false, false, true, true])

        holdAll(loop, 'g1', 'g2')
        const g1Row = Array.from(root.querySelectorAll<HTMLElement>('[data-testid="manager-folder-row"]')).find((row) => withinRow(row, 'manager-folder-path').textContent === 'C:\\one')!
        await click(withinRow(g1Row, 'manager-folder-remove'))
        expect(seen.revoke).toEqual([false, false, true, true])
    })

    test('(NR) (v) Remove all ends both permissions of every grant of the subject before the native call and leaves another subject\'s', async () => {
        h.rows = [grant('g1', { canon: 'C:\\one' }), grant('g2', { canon: 'C:\\two' }), grant('g9', { subject: { kind: 'assistant', id: 'someone-else' } })]
        const loop = newToolLoop(null)
        let atRevoke: boolean[] = []
        const inner = h.revokeSubject.getMockImplementation()!
        h.revokeSubject.mockImplementation(async (...args: unknown[]) => {
            atRevoke = [...liveOf(loop, 'g1'), ...liveOf(loop, 'g2'), ...liveOf(loop, 'g9')]
            return await inner(...args)
        })
        h.confirm.mockResolvedValue(true)
        const root = open()
        await settle()
        holdAll(loop, 'g1', 'g2', 'g9')

        await click(button(root, 'manager-folder-remove-all'))

        expect(h.revokeSubject).toHaveBeenCalledTimes(1)
        expect(atRevoke).toEqual([false, false, false, false, true, true])
    })

    test('(NR) (iv) Remove all saved ends every grant\'s permissions of a ready list, of every assistant, before the native call', async () => {
        h.store = 'unreadable'
        h.rows = [grant('g1'), grant('g9', { subject: { kind: 'assistant', id: 'someone-else' } })]
        const loop = newToolLoop(null)
        let atRevoke: boolean[] = []
        const inner = h.revokeAll.getMockImplementation()!
        h.revokeAll.mockImplementation(async () => {
            atRevoke = [...liveOf(loop, 'g1'), ...liveOf(loop, 'g9')]
            return await inner()
        })
        const root = open()
        await settle()
        holdAll(loop, 'g1', 'g9')

        await click(byId(root, 'manager-folders-unreadable')!.querySelector('button'))

        expect(h.revokeAll).toHaveBeenCalledTimes(1)
        expect(atRevoke).toEqual([false, false, false, false])
    })
})

describe('E-T7: the new files per reply control (stage E2, #2677)', () => {
    const CREATE_RIGHTS: FolderGrantView['rights'] = ['discover', 'read', 'create']
    /** The control the test reaches for, asserted present first so a missing control fails as a missing control. */
    const control = (root: ParentNode, testId: string): HTMLInputElement => {
        const found = byId(root, testId)
        expect(found, testId).not.toBeNull()
        return found as HTMLInputElement
    }
    const countField = (root: ParentNode) => control(root, 'manager-folder-form-auto-count')
    const toggle = (root: ParentNode) => control(root, 'manager-folder-form-auto-toggle')
    const absent = (root: ParentNode, testId: string) => expect(byId(root, testId), testId).toBeNull()

    async function setValue(field: HTMLInputElement, value: string): Promise<void> {
        field.value = value
        field.dispatchEvent(new Event('input', { bubbles: true }))
        await settle()
    }

    test('(G) E-T7a manager_auto_control_only_with_create_session_remember: the control and its statement show only while Create is a chosen right, for Session and Remember alike', async () => {
        const root = open()
        await settle()
        await openAdd(root, pickOf('C:\\docs', 'docs'))

        absent(root, 'manager-folder-form-auto-toggle')
        absent(root, 'manager-folder-form-auto-statement')

        await click(input(root, 'manager-folder-form-right-create'))
        expect(toggle(root).checked).toBe(false)
        const statement = byId(root, 'manager-folder-form-auto-statement')!.textContent ?? ''
        for (const line of [text.autoStatement(20), text.autoLasts, text.autoContinue, text.autoFolders, text.autoUndo(50), text.autoRunnable]) {
            expect(statement).toContain(line)
        }
        absent(root, 'manager-folder-form-auto-count')
        await click(input(root, 'manager-folder-duration-remembered'))
        expect(toggle(root)).toBeDefined()
        expect(Array.from(root.querySelectorAll<HTMLInputElement>('input[type="radio"]')).map((radio) => radio.value)).toEqual(['session', 'remembered'])

        await click(input(root, 'manager-folder-form-right-create'))
        absent(root, 'manager-folder-form-auto-toggle')
        absent(root, 'manager-folder-form-auto-statement')
    })

    test('(G) E-T7b repick_sends_current_auto_and_none_without_create: a re-pick starts from the row\'s count and sends it; without Create nothing is sent', async () => {
        h.rows = [grant('g1', { canon: 'C:\\docs', label: 'docs', rights: [...CREATE_RIGHTS], auto: { create: 7 } })]
        const root = open()
        await settle()
        h.pickReply = pickOf('C:\\docs', 'docs')
        await click(withinRow(rowOf(root), 'manager-folder-choose-again'))

        expect(toggle(root).checked).toBe(true)
        expect(countField(root).value).toBe('7')
        await give(root)
        expect(lastCreate().auto).toEqual({ create: 7 })

        h.rows = [grant('g3', { canon: 'C:\\three', label: 'three', rights: [...CREATE_RIGHTS], auto: { create: 7 } })]
        const second = open()
        await settle()
        h.create.mockClear()
        h.pickReply = pickOf('C:\\three', 'three', 'claim-2')
        await click(withinRow(rowOf(second), 'manager-folder-choose-again'))
        await click(input(second, 'manager-folder-form-right-create'))
        absent(second, 'manager-folder-form-auto-toggle')
        await give(second)
        expect('auto' in lastCreate()).toBe(false)

        h.rows = [grant('g2', { canon: 'C:\\plain', label: 'plain', rights: ['discover', 'read'], auto: null })]
        const third = open()
        await settle()
        h.create.mockClear()
        h.pickReply = pickOf('C:\\plain', 'plain', 'claim-3')
        await click(withinRow(rowOf(third), 'manager-folder-choose-again'))
        absent(third, 'manager-folder-form-auto-toggle')
        await give(third)
        expect('auto' in lastCreate()).toBe(false)
    })

    test('(G) E-T7c add_sends_auto_only_when_on_and_in_range: off by default, 20 when turned on, and a count outside 1 to 50 or not whole is refused with nothing sent', async () => {
        const root = open()
        await settle()
        await openAdd(root, pickOf('C:\\docs', 'docs'))
        await click(input(root, 'manager-folder-form-right-create'))

        await give(root)
        expect('auto' in lastCreate()).toBe(false)

        await openAdd(root, pickOf('C:\\more', 'more', 'claim-2'))
        await click(input(root, 'manager-folder-form-right-create'))
        await click(toggle(root))
        expect(countField(root).value).toBe('20')
        h.create.mockClear()
        for (const bad of ['0', '51', '2.5', '']) {
            await setValue(countField(root), bad)
            await give(root)
            expect(byId(root, 'manager-folder-form-error'), 'error shown for ' + bad).not.toBeNull()
            expect(byId(root, 'manager-folder-form-error')!.textContent, bad).toBe(text.autoOutOfRange(1, 50))
        }
        expect(h.create).not.toHaveBeenCalled()

        await setValue(countField(root), '5')
        await give(root)
        expect(lastCreate().auto).toEqual({ create: 5 })
    })

    describe('(G) E-T7d auto_lower_and_off_use_fresh_row_keep_allowances', () => {
        const RIGHTS: FolderGrantView['rights'] = ['discover', 'read', 'create', 'modify']
        const keys = [folderTierAllowanceKey(folderGrantScope('g1')), folderDeleteAllowanceKey(folderGrantScope('g1'))]
        const meta = (root: ParentNode) => byId(root, 'manager-folder-auto')
        const live = (loop: ToolLoopState) => keys.map((key) => hasAllowance(loop, key))

        function armedRow(over: Partial<FolderGrantView> = {}): FolderGrantView {
            return grant('g1', { canon: 'C:\\docs', label: 'docs', rights: [...RIGHTS], auto: { create: 10 }, ...over })
        }

        beforeEach(() => {
            // The native stand-in keeps the rights it is sent and applies the allowance as the native narrow does: 0 removes it.
            h.narrow.mockImplementation(async (id: string, rights: string[], auto?: number) => {
                h.rows = (h.rows as FolderGrantView[]).map((row) => row.id !== id ? row : {
                    ...row, rights: rights as FolderGrantView['rights'], auto: auto === undefined ? row.auto : auto === 0 ? null : { create: auto },
                })
                return { ok: true, grant: grant(id), kept: h.narrowKept }
            })
        })

        test('the row shows its count, and Lower sends the fresh row\'s rights with the new count and ends no reply permission', async () => {
            h.rows = [armedRow()]
            const loop = newToolLoop(null)
            for (const key of keys) grantAllowance(loop, key)
            const root = open()
            await settle()
            await click(withinRow(rowOf(root), 'manager-folder-change-access'))
            expect(control(root, 'manager-folder-auto').textContent).toBe(text.autoRow(10))
            expect(control(root, 'manager-folder-auto-hint').textContent).toBe(text.autoRaiseHint)
            // The list widens the rights after the row was drawn: the narrow must carry the fresh rights.
            h.rows = [armedRow({ rights: [...RIGHTS, 'move'] })]

            await setValue(control(root, 'manager-folder-auto-count'), '4')
            await click(control(root, 'manager-folder-auto-lower'))

            expect(h.narrow).toHaveBeenCalledTimes(1)
            expect(h.narrow).toHaveBeenCalledWith('g1', ['discover', 'read', 'create', 'modify', 'move'], 4)
            expect(live(loop)).toEqual([true, true])
            expect(control(root, 'manager-folder-auto').textContent).toBe(text.autoRow(4))
            expect(byId(root, 'manager-folders-live')!.textContent).toBe(text.announceAutoLowered)
            expect(byId(root, 'manager-folder-always-line')).toBeNull()
        })

        test('Turn off sends 0 with the fresh rights, keeps the reply permissions and removes the control', async () => {
            h.rows = [armedRow()]
            const loop = newToolLoop(null)
            for (const key of keys) grantAllowance(loop, key)
            const root = open()
            await settle()
            await click(withinRow(rowOf(root), 'manager-folder-change-access'))

            await click(control(root, 'manager-folder-auto-off'))

            expect(h.narrow).toHaveBeenCalledWith('g1', ['discover', 'read', 'create', 'modify'], 0)
            expect(live(loop)).toEqual([true, true])
            expect(meta(root)).toBeNull()
            expect(byId(root, 'manager-folder-auto-lower')).toBeNull()
            expect(byId(root, 'manager-folders-live')!.textContent).toBe(text.announceAutoOff)
        })

        test('a fresh row that is already off, or already at or below the new count, sends nothing', async () => {
            h.rows = [armedRow()]
            const root = open()
            await settle()
            await click(withinRow(rowOf(root), 'manager-folder-change-access'))

            h.rows = [armedRow({ auto: { create: 3 } })]
            await setValue(control(root, 'manager-folder-auto-count'), '4')
            await click(control(root, 'manager-folder-auto-lower'))
            expect(h.narrow).not.toHaveBeenCalled()

            h.rows = [armedRow({ auto: null })]
            await click(control(root, 'manager-folder-auto-off'))
            expect(h.narrow).not.toHaveBeenCalled()
        })

        test('Turn off and Lower on a row that is not ok yet (a Remembered grant loaded unchecked) still narrow once with the fresh rights', async () => {
            for (const state of ['unchecked', 'root-missing'] as const) {
                h.narrow.mockClear()
                h.rows = [armedRow({ state, duration: 'remembered' })]
                const root = open()
                await settle()
                await click(withinRow(rowOf(root), 'manager-folder-change-access'))
                expect(control(root, 'manager-folder-auto').textContent, state).toBe(text.autoRow(10))

                h.rows = [armedRow({ state, duration: 'remembered', rights: [...RIGHTS, 'move'] })]
                await setValue(control(root, 'manager-folder-auto-count'), '4')
                await click(control(root, 'manager-folder-auto-lower'))
                expect(h.narrow, state).toHaveBeenCalledTimes(1)
                expect(h.narrow, state).toHaveBeenLastCalledWith('g1', ['discover', 'read', 'create', 'modify', 'move'], 4)

                await click(control(root, 'manager-folder-auto-off'))
                expect(h.narrow, state).toHaveBeenCalledTimes(2)
                expect(h.narrow, state).toHaveBeenLastCalledWith('g1', ['discover', 'read', 'create', 'modify', 'move'], 0)
            }
        })

        test('a count that is not a whole number from 1 to the current count is refused with nothing sent', async () => {
            h.rows = [armedRow()]
            const root = open()
            await settle()
            await click(withinRow(rowOf(root), 'manager-folder-change-access'))

            for (const bad of ['0', '2.5', '', '11']) {
                await setValue(control(root, 'manager-folder-auto-count'), bad)
                await click(control(root, 'manager-folder-auto-lower'))
                expect(byId(root, 'manager-folders-notice')!.textContent, bad).toBe(text.autoOutOfRange(1, 10))
            }
            expect(h.narrow).not.toHaveBeenCalled()
        })

        test('a lower that could not be saved says so; a row with no allowance shows no control', async () => {
            h.rows = [armedRow()]
            h.narrowKept = false
            const root = open()
            await settle()
            await click(withinRow(rowOf(root), 'manager-folder-change-access'))
            await setValue(control(root, 'manager-folder-auto-count'), '4')
            await click(control(root, 'manager-folder-auto-lower'))
            expect(byId(root, 'manager-folders-notice')!.textContent).toBe(text.narrowedNotKept)

            h.rows = [armedRow({ auto: null })]
            const plain = open()
            await settle()
            await click(withinRow(rowOf(plain), 'manager-folder-change-access'))
            expect(byId(plain, 'manager-folder-auto')).toBeNull()
            expect(byId(plain, 'manager-folder-auto-lower')).toBeNull()
            expect(byId(plain, 'manager-folder-auto-off')).toBeNull()
        })
    })
})

describe('B-T6 (section): off the desktop app the section is absent', () => {
    test('section_hidden_off_desktop: no node renders and no list or pick call is made', async () => {
        h.available = false
        const root = open()
        await settle()

        expect(byId(root, 'manager-folders')).toBeNull()
        expect(root.textContent).toBe('')
        expect(h.list).not.toHaveBeenCalled()
        expect(h.pick).not.toHaveBeenCalled()
    })
})
