// @vitest-environment jsdom

/**
 * The held-runs notice through its real carrier (MC-15723): failed scheduled runs that changed files are listed in ONE task
 * toast that stays, so no number of them can queue or evict a warning, an error or an Undo toast. REAL: `reportRunChanges`, the
 * report listener, the journal reader over the rig's store (rows written by `entryOf` over the real index codec), the consent
 * store, the schedule and conversation readers, the toast host and the held-runs store (reached only through the carrier).
 * FAKE: the platform probe (a Node page) and the saved conversation. Every test loads a fresh module graph, so the store and the
 * host start empty without the test reaching into the store.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createRig, entryOf, putIndex, readIndexOf, sha, type Rig } from 'src/ts/process/mcp/folder/tests/folderUndoRig'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    db: {} as Record<string, unknown>,
    boundWs: '',
    boundCanon: '',
    saved: new Map<string, { id: string, record: Record<string, unknown>, turns: unknown[] }>(),
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { get db() { return h.db } }, selIdState: { selId: 0 } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: true }))
vi.mock('../../conversations/conversationStore', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../conversations/conversationStore')>()),
    getSavedConversation: (id: string) => h.saved.get(id),
}))
vi.mock('../../../mcp/folder/folderConsent', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../mcp/folder/folderConsent')>()),
    getFolderConsent: async (ws: string) => ws === h.boundWs ? h.boundCanon : null,
}))
vi.mock('../../../mcp/toolAudit', () => ({ appendAudit: () => { }, listAudit: async () => [] }))

import { language } from 'src/lang'
import { FOLDER_UNDO_BLOB_PREFIX } from '../../../mcp/folder/folderUndoPlan'
import type { ScheduleOutcomeReport } from '../scheduleLedger'
import { schedRunId } from '../schedTools'

const ASSISTANT = '11111111-1111-4111-8111-111111111111'
const WS = `assistant:${ASSISTANT}`
const CANON = `node-workspace:${ASSISTANT}`
const SLOT = '2026-12-22T08:00'
const SLOT_AT = 1_766_390_400_000
const enc = (text: string) => new TextEncoder().encode(text)
let rig: Rig

const ids = (count: number): string[] => Array.from({ length: count }, (_, index) => `r${index + 1}`)
// Each report has its own slot instant: the event door treats a repeated (id, slot, instant) as one outcome.
const atOf = (id: string) => SLOT_AT + Number(id.slice(1)) * 60_000
const runOf = (id: string) => schedRunId(id, SLOT, atOf(id))
const failed = (id: string): ScheduleOutcomeReport => ({ id, slot: SLOT, slotAt: atOf(id), state: 'failed', at: atOf(id) + 1, reason: 'timeout' })

function scheduleItem(id: string): Record<string, unknown> {
    return {
        v: 1, id, action: 'run', target: { kind: 'utility', conversationId: 'c1' }, trigger: { kind: 'wall', time: { h: 8, m: 0 }, repeat: { kind: 'daily' } },
        run: { presetId: 'p1' }, createdAt: 1, updatedAt: 1, text: `plan ${id}`, tools: true,
    }
}

/** One settled replace of this run's own file, with its undo copy in the store. */
async function seedRun(id: string): Promise<void> {
    const { folderRootKey } = await import('../../../mcp/folder/folderUndo')
    const rootKey = await folderRootKey(CANON)
    const copyKey = `${FOLDER_UNDO_BLOB_PREFIX}${id}-copy`
    rig.store.files.set(copyKey, enc('v0'))
    const entry = entryOf({ ws: WS, op: 'replace', rel: `${id}.md`, rootKey, run: runOf(id), preKey: copyKey, preHash: sha('v0'), postHash: sha('v1') })
    putIndex(rig.store, [...readIndexOf(rig.store).entries, entry])
}

async function modules() {
    const host = await import('src/ts/toast/toastHost.svelte')
    const carrier = await import('../scheduleToolReport')
    const notices = await import('../runNotices')
    const events = await import('../scheduleRunEvents')
    return { ...host, ...carrier, ...notices, ...events }
}

beforeEach(() => {
    vi.resetModules()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    setPageStorageMode({ kind: 'store2' })
    rig = createRig(h, { canon: CANON })
    h.boundWs = WS
    h.boundCanon = CANON
    h.db = { utilitySchedules: ids(25).map(scheduleItem) }
    h.saved = new Map([['c1', { id: 'c1', record: { assistantId: ASSISTANT }, turns: [] }]])
})

afterEach(() => {
    rig.dispose()
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

describe('T1 many failed runs that changed files make one notice that stays', () => {
    test('eight reports: each is listed at report time (the carrier returns null), one task entry, and an error and a warning still show', async () => {
        const m = await modules()
        for (const [index, id] of ids(8).entries()) {
            await seedRun(id)
            expect(await m.reportRunChanges(failed(id)), `run ${id}`).toBeNull()
            expect(m.toastHost.tasks.map((task) => task.title)).toEqual([language.scheduledRuns.runsChangedNotice(index + 1)])
        }
        m.postToast({ kind: 'error', text: 'an error' })
        m.postToast({ kind: 'warning', text: 'a warning' })
        expect(m.toastHost.visible.map((toast) => toast.text)).toEqual(['an error', 'a warning'])
        expect(m.toastHost.count().queued).toBe(0)
        expect(m.toastHost.tasks).toHaveLength(1)
        expect(m.toastHost.tasks[0].phase).toBe('stays')
    })

    test('nine failed outcomes through the listener with the real carrier are all listed', async () => {
        const m = await modules()
        for (const id of ids(9)) {
            await seedRun(id)
        }
        const uninstall = m.installRunNotices()
        try {
            // One outcome at a time: the mocked platform module answers a burst of concurrent first imports before it has settled.
            for (const [index, id] of ids(9).entries()) {
                expect(m.emitScheduleRunEvent({ kind: 'outcome', report: failed(id) })).toBe(true)
                await vi.waitFor(() => expect(m.toastHost.tasks.map((task) => task.title)).toEqual([language.scheduledRuns.runsChangedNotice(index + 1)]), { timeout: 5000 })
            }
        } finally {
            uninstall()
        }
    })
})

describe('T2 the notice and the other toasts leave each other alone', () => {
    /** Six Undo toasts on the stack after `held` runs were listed: what the stack shows and queues at each step. */
    async function stackAfterUndoToasts(held: number): Promise<{ steps: Array<[number, number]>, visible: string[], tasks: string[] }> {
        vi.resetModules()
        const m = await modules()
        for (const id of ids(held)) {
            await seedRun(id)
            await m.reportRunChanges(failed(id))
        }
        const steps: Array<[number, number]> = []
        for (let index = 0; index < 6; index++) {
            m.postUndoToast({ text: `undo ${index}`, actionLabel: 'Undo', action: { id: `a${index}`, run: async () => ({ ok: true, text: 'done' }), failedText: 'no' } })
            const { visible, queued } = m.toastHost.count()
            steps.push([visible, queued])
        }
        return { steps, visible: m.toastHost.visible.map((toast) => toast.text), tasks: m.toastHost.tasks.map((task) => task.title) }
    }

    test('three runs are held, then six Undo toasts fill the stack: the stack and its queue are exactly those of a page with no held run', async () => {
        const without = await stackAfterUndoToasts(0)
        const withNotice = await stackAfterUndoToasts(3)
        expect(without.tasks).toEqual([])
        expect(withNotice.tasks).toEqual([language.scheduledRuns.runsChangedNotice(3)])
        expect(withNotice.steps).toEqual(without.steps)
        expect(withNotice.visible).toEqual(without.visible)
        expect(withNotice.visible.length).toBeGreaterThan(0)
    })
})
