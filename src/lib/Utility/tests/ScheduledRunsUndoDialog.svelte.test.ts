// @vitest-environment jsdom

/**
 * The held-runs dialog (MC-15723): each held run with its own Undo, the conflict choice in its row, and what closing does.
 *
 * REAL: the dialog, the row, the run store and undo panel, the held-runs store and the toast host, the undo engine, the folder
 * change log over the rig's in-memory store (settled writes come from the real `journaledWrite`), the control read
 * (`scheduledReplyControl`). FAKE: the platform probe, the workspace consent (a Node workspace is bound by the server's switches;
 * here the assistant's scope is bound to the rig's folder) and the engine's entry points, which are spies that call through (and
 * may wait on a gate the test opens). The test plays the app's one `{#if heldRuns.open}` block by mounting and unmounting the
 * dialog after each step; the app's own wiring is covered in App.runNotices.svelte.test.ts.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { ByteStore } from 'src/ts/storage/store/contract'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    boundWs: '',
    boundCanon: '',
    gate: { pre: null as Promise<void> | null, exec: null as Promise<void> | null },
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { }, pageCovered: () => false }))
vi.mock('src/ts/alertBack', () => ({ closeDialogForBack: () => { } }))
vi.mock('src/ts/caughtErrors', () => ({ recordCaughtError: vi.fn() }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: true }))
vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true), alertSelect: vi.fn(async () => '0'), alertToast: vi.fn() }))
vi.mock('src/ts/globalApi.svelte', () => ({ downloadFile: vi.fn(), saveAsset: vi.fn(), loadAsset: vi.fn(), getFileSrc: vi.fn(), readImage: vi.fn() }))
vi.mock('src/ts/util', () => ({ selectMultipleFileObjects: vi.fn(), selectSingleFileObject: vi.fn() }))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: vi.fn() }))
vi.mock('src/ts/process/mcp/folder/folderConsent', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/mcp/folder/folderConsent')>()),
    getFolderConsent: async (ws: string) => ws === h.boundWs ? h.boundCanon : null,
}))
vi.mock('src/ts/process/mcp/folder/folderUndo', async (importOriginal) => {
    const real = await importOriginal<typeof import('src/ts/process/mcp/folder/folderUndo')>()
    return {
        ...real,
        precheckFolderUndo: vi.fn(async (...args: Parameters<typeof real.precheckFolderUndo>) => {
            await h.gate.pre
            return real.precheckFolderUndo(...args)
        }),
        executeFolderUndo: vi.fn(async (...args: Parameters<typeof real.executeFolderUndo>) => {
            await h.gate.exec
            return real.executeFolderUndo(...args)
        }),
        cancelFolderUndo: vi.fn(real.cancelFolderUndo),
    }
})

import { language } from 'src/lang'
import { cancelFolderUndo, executeFolderUndo, journaledWrite, precheckFolderUndo } from 'src/ts/process/mcp/folder/folderUndo'
import { createRig, putIndex, readIndexOf, sha, type Rig } from 'src/ts/process/mcp/folder/tests/folderUndoRig'
import { FOLDER_UNDO_BLOB_PREFIX } from 'src/ts/process/mcp/folder/folderUndoPlan'
import { closeHeldRuns, heldRuns, holdRun, resetHeldRunsForTests } from 'src/ts/process/utility/schedules/heldRunChanges.svelte'
import { schedRunId } from 'src/ts/process/utility/schedules/schedTools'
import { utilityConversation } from 'src/ts/process/utility/utilityConversation.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { resetToastHostForTests, toastHost } from 'src/ts/toast/toastHost.svelte'
import ScheduledRunsUndoDialog from '../ScheduledRunsUndoDialog.svelte'

const ASSISTANT = '11111111-1111-4111-8111-111111111111'
const WS = `assistant:${ASSISTANT}`
const CANON = `node-workspace:${ASSISTANT}`
const SLOT = '2026-12-22T08:00'
const SLOT_AT = 1_766_390_400_000
const RUN_A = schedRunId('a', SLOT, SLOT_AT)
const RUN_B = schedRunId('b', SLOT, SLOT_AT)
const RUN_C = schedRunId('c', SLOT, SLOT_AT)
const text = language.scheduledRuns
// A copy in the page's own realm: the write fake checks `instanceof Uint8Array`, which a TextEncoder result fails under jsdom.
const enc = (value: string) => new Uint8Array(new TextEncoder().encode(value))
let rig: Rig
let dialog: object | null = null

beforeAll(async () => {
    await import('src/ts/process/utility/utilityConversation.svelte')
}, 60000)

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    setPageStorageMode({ kind: 'store2' })
    rig = createRig(h, { canon: CANON })
    h.boundWs = WS
    h.boundCanon = rig.canon
    h.gate.pre = null
    h.gate.exec = null
    utilityConversation.runId = null
    utilityConversation.workspaceId = null
    utilityConversation.assistantId = null
    resetToastHostForTests()
    resetHeldRunsForTests()
    vi.mocked(precheckFolderUndo).mockClear()
    vi.mocked(executeFolderUndo).mockClear()
    vi.mocked(cancelFolderUndo).mockClear()
})

afterEach(async () => {
    h.gate.pre = null
    h.gate.exec = null
    if (dialog !== null) {
        await unmount(dialog).catch(() => { })
        dialog = null
    }
    document.body.innerHTML = ''
    utilityConversation.runId = null
    utilityConversation.assistantId = null
    resetToastHostForTests()
    resetHeldRunsForTests()
    rig.dispose()
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

/** A settled replace of `rel` journaled under `run`, written by the real engine. */
async function edit(rel: string, run: string): Promise<void> {
    rig.fake.file(rel, enc(`${rel}-0`))
    const result = await journaledWrite({
        ws: WS, conv: 'c1', canon: rig.canon, undo: 'keep', signal: new AbortController().signal, run,
        op: { op: 'replace', rel, bytes: enc(`${rel}-1`), preHash: sha(`${rel}-0`), preImage: enc(`${rel}-0`) },
    })
    if (!result.ok) {
        throw new Error(`setup edit failed: ${JSON.stringify(result)}`)
    }
}

const fileText = (rel: string) => rig.fake.dump().files[rel]?.text

/** The undo copies a step of the test added, so one run's copies can be removed alone. */
async function copiesAdded(step: () => Promise<void>): Promise<string[]> {
    const before = new Set(rig.store.files.keys())
    await step()
    return [...rig.store.files.keys()].filter((key) => key.startsWith(FOLDER_UNDO_BLOB_PREFIX) && !before.has(key))
}

function hold(run: string, name = `name of ${run.slice(0, 4)}`): void {
    holdRun({ run, assistantId: ASSISTANT, text: text.runChangedFiles(1), name })
}

/** Plays the app's `{#if heldRuns.open}` block. */
async function sync(): Promise<void> {
    flushSync()
    if (heldRuns.open && dialog === null) {
        dialog = mount(ScheduledRunsUndoDialog, { target: document.body, props: {} })
        flushSync()
    } else if (!heldRuns.open && dialog !== null) {
        await unmount(dialog)
        dialog = null
        flushSync()
    }
}

async function openDialog(): Promise<void> {
    toastHost.openTask(toastHost.tasks[0].id)
    await sync()
}

const byId = (root: ParentNode, id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-testid="scheduled-runs-undo-item"]')]
const closeButton = () => byId(document, 'scheduled-runs-undo-close') as HTMLButtonElement

async function until(check: () => void): Promise<void> {
    await vi.waitFor(() => {
        flushSync()
        check()
    }, { timeout: 5000 })
}

async function untilUndoButtons(count: number): Promise<void> {
    await until(() => expect(rows().filter((row) => byId(row, 'scheduled-reply-undo-button') !== null)).toHaveLength(count))
}

/** Closes through the dialog's own button and plays the app's block. */
async function closeDialog(): Promise<void> {
    closeButton().click()
    await sync()
}

function deferred(): { promise: Promise<void>, open: () => void } {
    let open = () => { }
    const promise = new Promise<void>((resolve) => { open = resolve })
    return { promise, open }
}

async function quiet(): Promise<void> {
    await new Promise<void>((resolve) => setTimeout(resolve, 150))
    flushSync()
}

describe('the dialog lists the held runs', () => {
    test('one row per run with its text, its name when it has one, and Undo labelled "Undo"; the heading names the dialog; no consequence line', async () => {
        await edit('a.md', RUN_A)
        await edit('b.md', RUN_B)
        hold(RUN_A)
        hold(RUN_B, '')
        await openDialog()
        await untilUndoButtons(2)
        expect(rows()).toHaveLength(2)
        expect(document.querySelector('h2')?.textContent).toBe(text.runsChangedTitle)
        expect(rows()[0].textContent).toContain(text.runChangedFiles(1))
        expect(rows()[0].textContent).toContain('name of')
        expect(rows()[1].querySelectorAll('span')).toHaveLength(1)
        for (const row of rows()) {
            expect(byId(row, 'scheduled-reply-undo-button')?.textContent?.trim()).toBe(language.utility.workspaces.folderUndo)
        }
        // Where else to undo is said by the notice and its announcement, not by the dialog.
        expect(byId(document, 'scheduled-runs-undo-dialog')?.textContent).not.toContain(text.runsChangedEnds(2))
        expect(toastHost.polite.text).toContain(text.runsChangedEnds(2))
    })

    test('runs past the bound are counted in one line and have no row', async () => {
        await edit('a.md', RUN_A)
        hold(RUN_A)
        heldRuns.unlisted = 2
        await openDialog()
        await until(() => expect(byId(document, 'scheduled-runs-undo-unlisted')?.textContent).toBe(text.runsNotListed(2)))
        expect(rows()).toHaveLength(1)
    })
})

describe('T7 a conflict shows in its own row only', () => {
    test('row 1 shows the panel, both choices and the conflict file; rows 2 and 3 keep Undo', async () => {
        await edit('a.md', RUN_A)
        await edit('b.md', RUN_B)
        await edit('c.md', RUN_C)
        hold(RUN_A)
        hold(RUN_B)
        hold(RUN_C)
        await openDialog()
        await untilUndoButtons(3)
        rig.fake.file('a.md', enc('external'))
        byId(rows()[0], 'scheduled-reply-undo-button')!.click()
        await until(() => expect(byId(rows()[0], 'folder-undo-panel')).not.toBeNull())
        expect(byId(rows()[0], 'folder-undo-restore-anyway')).not.toBeNull()
        expect(byId(rows()[0], 'folder-undo-skip')).not.toBeNull()
        expect(byId(rows()[0], 'folder-undo-panel')?.textContent).toContain('a.md')
        for (const row of rows().slice(1)) {
            expect(byId(row, 'folder-undo-panel')).toBeNull()
            expect(byId(row, 'scheduled-reply-undo-button')).not.toBeNull()
        }
        expect(rows()).toHaveLength(3)
    })
})

describe('T8 the choice runs on the pre-check the person saw', () => {
    test('Skip changed files restores the other file, keeps the conflicting one, keeps the row with its result line and the run listed after close', async () => {
        await edit('a.md', RUN_A)
        await edit('a2.md', RUN_A)
        await edit('b.md', RUN_B)
        hold(RUN_A)
        hold(RUN_B)
        await openDialog()
        await untilUndoButtons(2)
        rig.fake.file('a.md', enc('external'))
        byId(rows()[0], 'scheduled-reply-undo-button')!.click()
        await until(() => expect(byId(rows()[0], 'folder-undo-skip')).not.toBeNull())
        byId(rows()[0], 'folder-undo-skip')!.click()
        await until(() => expect(byId(rows()[0], 'folder-undo-status')).not.toBeNull())
        expect(fileText('a2.md')).toBe('a2.md-0')
        expect(fileText('a.md')).toBe('external')
        // The choice executed the ticket of the pre-check the person saw; no second pre-check ran.
        expect(vi.mocked(precheckFolderUndo)).toHaveBeenCalledTimes(1)
        expect(vi.mocked(executeFolderUndo)).toHaveBeenCalledTimes(1)
        expect(rows()).toHaveLength(2)
        await closeDialog()
        expect(heldRuns.runs.map((entry) => entry.run)).toEqual([RUN_A, RUN_B])
        expect(toastHost.tasks[0].title).toBe(text.runsChangedNotice(2))
    })

    test('Restore anyway restores the conflicting file; after close the count drops, and undoing the last run ends the notice', async () => {
        await edit('a.md', RUN_A)
        await edit('b.md', RUN_B)
        hold(RUN_A)
        hold(RUN_B)
        await openDialog()
        await untilUndoButtons(2)
        rig.fake.file('a.md', enc('external'))
        byId(rows()[0], 'scheduled-reply-undo-button')!.click()
        await until(() => expect(byId(rows()[0], 'folder-undo-restore-anyway')).not.toBeNull())
        byId(rows()[0], 'folder-undo-restore-anyway')!.click()
        await until(() => expect(fileText('a.md')).toBe('a.md-0'))
        await until(() => expect(byId(rows()[0], 'folder-undo-status')).not.toBeNull())
        expect(vi.mocked(precheckFolderUndo)).toHaveBeenCalledTimes(1)
        // The row stays, with its result line, until the dialog closes.
        expect(rows()).toHaveLength(2)
        await closeDialog()
        expect(heldRuns.runs.map((entry) => entry.run)).toEqual([RUN_B])
        expect(toastHost.tasks[0].title).toBe(text.runsChangedNotice(1))

        await openDialog()
        await untilUndoButtons(1)
        byId(rows()[0], 'scheduled-reply-undo-button')!.click()
        await until(() => expect(fileText('b.md')).toBe('b.md-0'))
        await until(() => expect(byId(rows()[0], 'folder-undo-status')).not.toBeNull())
        expect(rows()).toHaveLength(1)
        await closeDialog()
        expect(toastHost.tasks).toEqual([])
        expect(heldRuns.runs).toEqual([])
    })
})

describe('a run with a file that can\'t be restored (MC-16639)', () => {
    test('(RR) T64 Undo the rest works in its own row, and the row then says that Undo is gone for what is left', async () => {
        const [copy] = await copiesAdded(() => edit('a.md', RUN_A))
        await edit('a2.md', RUN_A)
        await edit('b.md', RUN_B)
        hold(RUN_A)
        hold(RUN_B)
        await openDialog()
        await untilUndoButtons(2)
        rig.store.files.set(copy, enc('damaged'))
        byId(rows()[0], 'scheduled-reply-undo-button')!.click()
        await until(() => expect(byId(rows()[0], 'folder-undo-panel')).not.toBeNull())
        await until(() => expect((byId(rows()[0], 'folder-undo-rest') as HTMLButtonElement | null)?.disabled).toBe(false))
        expect(byId(rows()[0], 'folder-undo-panel')?.textContent).toContain('Some files can\'t be restored')
        expect(byId(rows()[1], 'folder-undo-panel')).toBeNull()
        byId(rows()[0], 'folder-undo-rest')!.click()
        await until(() => expect(byId(rows()[0], 'folder-undo-status')?.textContent).toContain('Restored 1 of 1 file.'))
        expect([fileText('a.md'), fileText('a2.md'), fileText('b.md')]).toEqual(['a.md-1', 'a2.md-0', 'b.md-1'])
        await until(() => expect(byId(rows()[0], 'scheduled-reply-undo-gone')?.textContent).toBe(text.runUndoGoneSub('')))
        await closeDialog()
        expect(heldRuns.runs.map((entry) => entry.run)).toEqual([RUN_B])
    })
})

describe('T9 closing never waits for an undo', () => {
    async function conflictRow(): Promise<void> {
        await edit('a.md', RUN_A)
        await edit('b.md', RUN_B)
        hold(RUN_A)
        hold(RUN_B)
        await openDialog()
        await untilUndoButtons(2)
        rig.fake.file('a.md', enc('external'))
    }

    test('Close is enabled and works while a pre-check is pending: the ticket is released once, when the pre-check returns', async () => {
        await conflictRow()
        const gate = deferred()
        h.gate.pre = gate.promise
        byId(rows()[0], 'scheduled-reply-undo-button')!.click()
        flushSync()
        await until(() => expect(vi.mocked(precheckFolderUndo)).toHaveBeenCalledTimes(1))
        expect(closeButton().disabled).toBe(false)
        await closeDialog()
        expect(document.querySelector('[data-testid="scheduled-runs-undo-dialog"]')).toBeNull()
        expect(vi.mocked(cancelFolderUndo)).not.toHaveBeenCalled()
        gate.open()
        await vi.waitFor(() => expect(vi.mocked(cancelFolderUndo)).toHaveBeenCalledTimes(1), { timeout: 5000 })
        expect(fileText('a.md')).toBe('external')
        expect(heldRuns.runs).toHaveLength(2)
    })

    test('Escape works while a pre-check is pending', async () => {
        await conflictRow()
        const gate = deferred()
        h.gate.pre = gate.promise
        byId(rows()[0], 'scheduled-reply-undo-button')!.click()
        await until(() => expect(vi.mocked(precheckFolderUndo)).toHaveBeenCalledTimes(1))
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
        await sync()
        expect(heldRuns.open).toBe(false)
        expect(document.querySelector('[data-testid="scheduled-runs-undo-dialog"]')).toBeNull()
        gate.open()
        await vi.waitFor(() => expect(vi.mocked(cancelFolderUndo)).toHaveBeenCalledTimes(1), { timeout: 5000 })
    })

    test('Close works while an execution is pending: it completes, nothing throws, and the run stays listed', async () => {
        await conflictRow()
        byId(rows()[0], 'scheduled-reply-undo-button')!.click()
        await until(() => expect(byId(rows()[0], 'folder-undo-restore-anyway')).not.toBeNull())
        const gate = deferred()
        h.gate.exec = gate.promise
        byId(rows()[0], 'folder-undo-restore-anyway')!.click()
        await until(() => expect(vi.mocked(executeFolderUndo)).toHaveBeenCalledTimes(1))
        expect(closeButton().disabled).toBe(false)
        await closeDialog()
        gate.open()
        await vi.waitFor(() => expect(fileText('a.md')).toBe('a.md-0'), { timeout: 5000 })
        await quiet()
        expect(vi.mocked(cancelFolderUndo)).not.toHaveBeenCalled()
        expect(heldRuns.runs.map((entry) => entry.run)).toEqual([RUN_A, RUN_B])
    })

    test('a conflict panel open at close releases its ticket', async () => {
        await conflictRow()
        byId(rows()[0], 'scheduled-reply-undo-button')!.click()
        await until(() => expect(byId(rows()[0], 'folder-undo-panel')).not.toBeNull())
        await closeDialog()
        expect(vi.mocked(cancelFolderUndo)).toHaveBeenCalledTimes(1)
        expect(document.querySelector('[data-testid="scheduled-runs-undo-dialog"]')).toBeNull()
    })
})

describe('T10 a reply running in the same assistant', () => {
    test('row Undo is off, starts nothing and removes nothing; it is back when the reply ends', async () => {
        await edit('a.md', RUN_A)
        hold(RUN_A)
        await openDialog()
        await untilUndoButtons(1)
        const button = () => byId(rows()[0], 'scheduled-reply-undo-button') as HTMLButtonElement
        utilityConversation.runId = 'live'
        utilityConversation.assistantId = ASSISTANT
        flushSync()
        expect(button().disabled).toBe(true)
        button().click()
        await quiet()
        expect(vi.mocked(precheckFolderUndo)).not.toHaveBeenCalled()
        expect(rows()).toHaveLength(1)
        expect(heldRuns.runs).toHaveLength(1)
        utilityConversation.runId = null
        utilityConversation.assistantId = null
        flushSync()
        expect(button().disabled).toBe(false)
    })
})

describe('T11 a run whose copies are gone', () => {
    test('shows the plain gone line, not the reply wording, and is removed when the dialog closes while the others stay', async () => {
        const gone = await copiesAdded(() => edit('a.md', RUN_A))
        expect(gone.length).toBeGreaterThan(0)
        await edit('b.md', RUN_B)
        for (const key of gone) {
            rig.store.files.delete(key)
        }
        hold(RUN_A)
        hold(RUN_B)
        await openDialog()
        await until(() => expect(byId(rows()[0], 'scheduled-reply-undo-gone')).not.toBeNull())
        expect(byId(rows()[0], 'scheduled-reply-undo-gone')?.textContent?.trim()).toBe(text.runUndoGoneSub(''))
        expect(rows()[0].textContent).not.toContain(text.replyUndoGone)
        expect(byId(rows()[0], 'scheduled-reply-undo-button')).toBeNull()
        await until(() => expect(byId(rows()[1], 'scheduled-reply-undo-button')).not.toBeNull())
        // Nothing settles before the dialog closes, and only the gone run goes at close.
        expect(rows()).toHaveLength(2)
        await closeDialog()
        expect(heldRuns.runs.map((entry) => entry.run)).toEqual([RUN_B])
        expect(toastHost.tasks[0].title).toBe(text.runsChangedNotice(1))
    })
})

describe('closing from the store', () => {
    test('closeHeldRuns from outside the dialog unmounts it and releases its panel', async () => {
        await edit('a.md', RUN_A)
        hold(RUN_A)
        await openDialog()
        await untilUndoButtons(1)
        rig.fake.file('a.md', enc('external'))
        byId(rows()[0], 'scheduled-reply-undo-button')!.click()
        await until(() => expect(byId(rows()[0], 'folder-undo-panel')).not.toBeNull())
        closeHeldRuns()
        await sync()
        expect(vi.mocked(cancelFolderUndo)).toHaveBeenCalledTimes(1)
    })
})

describe('older changes gone in the dialog (#2888)', () => {
    async function trimmed(): Promise<void> {
        for (let index = 0; index < 51; index++) {
            await edit(`f${index}.md`, RUN_A)
        }
        hold(RUN_A)
        await openDialog()
        await untilUndoButtons(1)
    }
    const undo = () => byId(rows()[0], 'scheduled-reply-undo-button') as HTMLButtonElement

    test('(NR) U5 the notice says run', async () => {
        await trimmed()
        undo().click()
        await until(() => expect(byId(document, 'folder-undo-older-gone')).not.toBeNull())

        expect(byId(document, 'folder-undo-older-gone')?.textContent).toBe('Older changes of this run are no longer kept, so they can\'t be undone. Some files may not return to how they were before the run.')
        expect(fileText('f50.md')).toBe('f50.md-1')
    })

    test('(NR) U11 a panel takes focus from a shell that caught it', async () => {
        const scroll = vi.fn()
        Element.prototype.scrollIntoView = scroll as unknown as Element['scrollIntoView']
        try {
            await trimmed()
            const gate = deferred()
            h.gate.pre = gate.promise
            undo().focus()
            undo().click()
            flushSync()
            const shell = byId(document, 'scheduled-runs-undo-dialog') as HTMLElement
            shell.tabIndex = -1
            shell.focus()
            expect(document.activeElement).toBe(shell)

            gate.open()
            await until(() => expect(byId(document, 'folder-undo-rest')).not.toBeNull())
            await until(() => expect(document.activeElement).toBe(byId(document, 'folder-undo-panel')))
            expect(scroll).toHaveBeenCalled()
        }
        finally {
            Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
        }
    })
})

describe('a run whose changes are removed while its panel is open (#2951)', () => {
    test('(RR) T30 the answer restores nothing, says why, and the run leaves the held runs', async () => {
        await edit('a.md', RUN_A)
        await edit('b.md', RUN_B)
        hold(RUN_A)
        hold(RUN_B)
        await openDialog()
        await untilUndoButtons(2)
        rig.fake.file('a.md', enc('external'))
        byId(rows()[0], 'scheduled-reply-undo-button')!.click()
        await until(() => expect(byId(rows()[0], 'folder-undo-restore-anyway')).not.toBeNull())
        const entries = readIndexOf(rig.store).entries
        putIndex(rig.store, entries.filter((entry) => entry.run !== RUN_A))
        for (const entry of entries) {
            if (entry.run === RUN_A && entry.preKey !== null) {
                rig.store.files.delete(entry.preKey)
            }
        }
        byId(rows()[0], 'folder-undo-restore-anyway')!.click()
        await until(() => expect(byId(rows()[0], 'folder-undo-status')).not.toBeNull())
        expect(byId(rows()[0], 'folder-undo-status')!.textContent?.trim()).toBe('Nothing was restored. Changes this Undo needs are no longer kept.')
        expect(fileText('a.md')).toBe('external')
        await until(() => expect(byId(rows()[0], 'scheduled-reply-undo-button')).toBeNull())
        expect(rows()).toHaveLength(2)
        await closeDialog()
        expect(heldRuns.runs.map((entry) => entry.run)).toEqual([RUN_B])
    })
})
