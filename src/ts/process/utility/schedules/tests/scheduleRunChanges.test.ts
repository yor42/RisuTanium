// @vitest-environment happy-dom

/**
 * T3b-37 the journal carrier: what a failed run of a tools item changed, read from the real folder change log. A run Undo can still
 * reverse is listed in the held-runs notice at report time (the carrier answers null); the plain warnings come back as closures.
 * REAL: the carrier, the journal reader, the consent store, the schedule and conversation readers. FAKE: the toast host's
 * `postToast`, the held-runs store (it records what it was handed; its own rules are in heldRunChanges.svelte.test.ts), the
 * platform probe (a Node page), the saved conversation. The journal rows are the shape the engine writes (`entryOf` over the real
 * index codec); a settled write's own journaling is covered by the folder undo suites.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createRig, entryOf, putIndex, sha, type Rig } from 'src/ts/process/mcp/folder/tests/folderUndoRig'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    db: {} as Record<string, unknown>,
    node: true,
    boundWs: '',
    boundCanon: '',
    posted: [] as Array<{ kind: 'plain', init: Record<string, unknown> }>,
    held: [] as Array<Record<string, unknown>>,
    realLog: false,
    tasks: 0,
    saved: new Map<string, { id: string, record: Record<string, unknown>, turns: unknown[] }>(),
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { get db() { return h.db } }, selIdState: { selId: 0 } }))
vi.mock('src/ts/platform', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/platform')>()), get isNodeServer() { return h.node } }))
vi.mock('src/ts/toast/toastHost.svelte', () => ({
    postToast: (init: Record<string, unknown>) => { h.posted.push({ kind: 'plain', init }); return 1 },
    toastHost: { postTask: () => { h.tasks += 1; return 9 }, updateTask: () => { }, endTask: () => { } },
}))
vi.mock('../heldRunChanges.svelte', () => ({
    holdRun: (held: Record<string, unknown>) => { h.held.push(held) },
}))
vi.mock('../../conversations/conversationStore', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../conversations/conversationStore')>()),
    getSavedConversation: (id: string) => h.saved.get(id),
}))
vi.mock('../../../mcp/folder/folderConsent', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../mcp/folder/folderConsent')>()),
    // A Node workspace is bound by the server's switches; this fixture binds the assistant's workspace to its canon.
    getFolderConsent: async (ws: string) => ws === h.boundWs ? h.boundCanon : null,
}))
vi.mock('../../../mcp/toolAudit', async (importOriginal) => {
    const real = await importOriginal<typeof import('../../../mcp/toolAudit')>()
    return { ...real, appendAudit: () => { }, listAudit: async () => h.realLog ? await real.listAudit() : [] }
})

import { language } from 'src/lang'
import { FOLDER_UNDO_BLOB_PREFIX, newEntryId } from '../../../mcp/folder/folderUndoPlan'
import { folderRootKey } from '../../../mcp/folder/folderUndo'
import type { ScheduleOutcomeReport } from '../scheduleLedger'
import { schedRunId } from '../schedTools'
import { reportRunChanges, reportRunServers } from '../scheduleToolReport'
import { appendAuditAwaited, bindAuditRunId, resetToolAuditForTests, type AuditDecision } from '../../../mcp/toolAudit'
import { newToolLoop } from '../../../request/toolLoop'
import { heldServices, resetHeldServicesForTests } from '../heldRunServices.svelte'

const ASSISTANT = '11111111-1111-4111-8111-111111111111'
const WS = `assistant:${ASSISTANT}`
const CANON = `node-workspace:${ASSISTANT}`
const SLOT = '2026-12-22T08:00'
const SLOT_AT = 1_766_390_400_000
const RUN = schedRunId('r1', SLOT, SLOT_AT)
const enc = (text: string) => new TextEncoder().encode(text)
let rig: Rig

const failed = (reason: string | undefined, over: Partial<ScheduleOutcomeReport> = {}): ScheduleOutcomeReport => ({
    id: 'r1', slot: SLOT, slotAt: SLOT_AT, state: 'failed', at: SLOT_AT + 1, ...(reason === undefined ? {} : { reason }), ...over,
})

function scheduleItem(over: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        v: 1, id: 'r1', action: 'run', target: { kind: 'utility', conversationId: 'c1' }, trigger: { kind: 'wall', time: { h: 8, m: 0 }, repeat: { kind: 'daily' } },
        run: { presetId: 'p1' }, createdAt: 1, updatedAt: 1, text: 'water the plants\nthen the ferns', tools: true, ...over,
    }
}

beforeEach(async () => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
    setPageStorageMode({ kind: 'store2' })
    rig = createRig(h, { canon: CANON })
    h.boundWs = WS
    h.boundCanon = CANON
    h.node = true
    h.posted = []
    h.held = []
    h.realLog = false
    h.tasks = 0
    resetToolAuditForTests()
    resetHeldServicesForTests()
    h.db = { utilitySchedules: [scheduleItem()] }
    h.saved = new Map([['c1', { id: 'c1', record: { assistantId: ASSISTANT }, turns: [] }]])
})

afterEach(() => {
    rig.dispose()
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

/** A settled replace of `rel` of this run, with its undo copy in the store. */
async function seedDone(rel: string, over: { run?: string, keepCopy?: boolean } = {}): Promise<string> {
    const rootKey = await folderRootKey(CANON)
    const copyKey = `${FOLDER_UNDO_BLOB_PREFIX}${rel}-copy`
    const entry = entryOf({ ws: WS, op: 'replace', rel, rootKey, run: over.run ?? RUN, preKey: copyKey, preHash: sha('v0'), postHash: sha('v1') })
    if (over.keepCopy !== false) {
        rig.store.files.set(copyKey, enc('v0'))
    }
    const existing = [...(await currentEntries())]
    putIndex(rig.store, [...existing, entry])
    return entry.id
}

async function currentEntries() {
    const { readIndexOf } = await import('src/ts/process/mcp/folder/tests/folderUndoRig')
    return readIndexOf(rig.store).entries
}

async function seedPending(rel: string): Promise<void> {
    const rootKey = await folderRootKey(CANON)
    const entry = entryOf({ ws: WS, op: 'replace', rel, rootKey, run: RUN, state: 'pending', tmp: 'tmp-1' })
    putIndex(rig.store, [...(await currentEntries()), entry])
}

function post(closure: (() => void) | null): void {
    expect(closure).not.toBeNull()
    closure!()
}

describe('T3b-37 a failed run that changed files is reported with Undo, whatever ended it', () => {
    test.each(['stopped', 'timeout', 'interrupted', 'not-delivered', 'cap-tokens', 'rounds', 'request failed', undefined])('a run ended by %s', async (reason) => {
        await seedDone('a.md')
        await seedDone('b.md')
        h.held = []
        expect(await reportRunChanges(failed(reason))).toBeNull()
        expect(h.posted).toEqual([])
        expect(h.held).toEqual([{ run: RUN, assistantId: ASSISTANT, text: language.scheduledRuns.runChangedFiles(2), name: 'water the plants' }])
    })

    test('copies removed: the run is still reported, with the line that Undo is gone and no Undo listing', async () => {
        await seedDone('a.md', { keepCopy: false })
        const closure = await reportRunChanges(failed('timeout'))
        expect(h.held).toEqual([])
        post(closure)
        expect(h.posted).toEqual([{ kind: 'plain', init: { kind: 'warning', text: language.scheduledRuns.runChangedFiles(1), sub: language.scheduledRuns.runUndoGoneSub('water the plants') } }])
    })

    test('a write whose outcome is not known reads "may have changed", and mixes into settled ones the same way', async () => {
        await seedPending('a.md')
        post(await reportRunChanges(failed('timeout')))
        expect(h.posted[0]).toEqual({ kind: 'plain', init: { kind: 'warning', text: language.scheduledRuns.runMayHaveChanged, sub: 'water the plants' } })
        expect(h.held).toEqual([])
        await seedDone('b.md')
        h.posted = []
        expect(await reportRunChanges(failed('timeout'))).toBeNull()
        expect(h.posted).toEqual([])
        expect(h.held).toEqual([{ run: RUN, assistantId: ASSISTANT, text: language.scheduledRuns.runMayHaveChanged, name: 'water the plants' }])
    })

    test('entries of another run, or of nothing, say nothing', async () => {
        expect(await reportRunChanges(failed('timeout'))).toBeNull()
        await seedDone('a.md', { run: schedRunId('r1', SLOT, SLOT_AT + 60_000) })
        expect(await reportRunChanges(failed('timeout'))).toBeNull()
        expect(h.held).toEqual([])
    })

    test('a run whose changes were all undone says nothing', async () => {
        await seedDone('a.md')
        // The Node address has no native fake behind it, so the undone state is the index an undo leaves: the entry reversed by a done undo entry.
        const entries = await currentEntries()
        const rootKey = await folderRootKey(CANON)
        putIndex(rig.store, [...entries, entryOf({ ws: WS, op: 'replace', rel: 'a.md', rootKey, run: 'undo-run', undoOf: [entries[0].id], preHash: sha('v1'), postHash: sha('v0') })])
        expect(await reportRunChanges(failed('timeout'))).toBeNull()
        expect(h.held).toEqual([])
    })

    test.each([
        ['an item without tools', () => { h.db = { utilitySchedules: [scheduleItem({ tools: undefined })] } }],
        ['an item the page no longer holds', () => { h.db = { utilitySchedules: [] } }],
        ['a schedule list the page cannot read', () => { h.db = { utilitySchedules: { not: 'a list' } } }],
        ['a conversation not bound to an assistant', () => { h.saved.set('c1', { id: 'c1', record: {}, turns: [] }) }],
        ['a conversation the page no longer holds', () => { h.saved.clear() }],
        ['a page that is not on Node', () => { h.node = false }],
    ])('%s: nothing is reported', async (_name, arrange) => {
        await seedDone('a.md')
        arrange()
        expect(await reportRunChanges(failed('timeout'))).toBeNull()
        expect(h.held).toEqual([])
    })

    test.each(['skipped', 'missed', 'done', 'claimed'] as const)('an outcome that is %s is never reported', async (state) => {
        await seedDone('a.md')
        expect(await reportRunChanges(failed('timeout', { state }))).toBeNull()
        expect(h.held).toEqual([])
    })

    test('a run with no readable name is listed with an empty name', async () => {
        h.db = { utilitySchedules: [scheduleItem({ text: '   ' })] }
        await seedDone('a.md')
        expect(await reportRunChanges(failed('timeout'))).toBeNull()
        expect(h.held).toHaveLength(1)
        expect(h.held[0].name).toBe('')
    })
})

describe('T34 a run that could send no record lists what the approval log let through', () => {
    const HASH = 'a'.repeat(64)
    const urlOfServer = (id: string): string => `wsmcp:http/${id}/${HASH}`

    async function log(dec: AuditDecision, server: string, tool: string, run = RUN): Promise<void> {
        const loop = newToolLoop(new AbortController().signal)
        bindAuditRunId(loop, run)
        expect(await appendAuditAwaited({ dec, src: 'settings', cap: 'network', tool, url: urlOfServer(server), toolLoop: loop })).toBe(true)
    }

    beforeEach(() => {
        h.realLog = true
        h.db = { utilitySchedules: [scheduleItem()], utilityMcpServers: [{ id: 's1', name: 'Search' }] }
    })

    test.each(['interrupted', 'not-delivered'])('an %s run lists servers and tools by library name, a removed server as null', async (reason) => {
        await log('covered', 's1', 'find')
        await log('covered', 's1', 'find')
        await log('covered', 'gone', 'push')
        await reportRunServers(failed(reason))
        expect(h.tasks).toBe(1)
        expect(heldServices.runs).toEqual([{ run: RUN, name: 'water the plants', log: [{ name: 'Search', tools: ['find'] }, { name: null, tools: ['push'] }] }])
    })

    test('a revoked entry takes back the covered entry of the same tool and server before it', async () => {
        await log('covered', 's1', 'find')
        await log('covered', 's1', 'write')
        await log('revoked', 's1', 'write')
        await log('covered', 'gone', 'write')
        await reportRunServers(failed('interrupted'))
        expect(heldServices.runs).toEqual([{ run: RUN, name: 'water the plants', log: [{ name: 'Search', tools: ['find'] }, { name: null, tools: ['write'] }] }])
    })

    test('another run\'s entries, a cancelled call, another reason and an empty log show nothing', async () => {
        await reportRunServers(failed('interrupted'))
        await log('covered', 's1', 'find', schedRunId('r1', SLOT, SLOT_AT + 1))
        await reportRunServers(failed('interrupted'))
        await log('covered', 's1', 'find')
        await log('revoked', 's1', 'find')
        await reportRunServers(failed('interrupted'))
        await log('covered', 's1', 'other')
        await reportRunServers(failed('timeout'))
        expect(heldServices.runs).toEqual([])
        expect(h.tasks).toBe(0)
    })
})

describe('a failed run whose first changes left the history says at least (#2888)', () => {
    const hex = (n: number) => n.toString(16).padStart(16, '0')
    const FIRST = newEntryId(SLOT_AT, hex(1))
    let serial = 1

    /** Changes of this run linked to the one before them; the first link names a change that is not in the journal. */
    async function seedLinked(rels: string[], over: { keepCopy?: boolean, state?: 'pending' } = {}): Promise<void> {
        const rootKey = await folderRootKey(CANON)
        let previous = FIRST
        for (const rel of rels) {
            serial++
            const id = newEntryId(SLOT_AT + serial, hex(serial), previous)
            previous = id
            const copyKey = `${FOLDER_UNDO_BLOB_PREFIX}${rel}-copy`
            if (over.keepCopy !== false) {
                rig.store.files.set(copyKey, enc('v0'))
            }
            putIndex(rig.store, [...(await currentEntries()), entryOf({
                id, ws: WS, op: 'replace', rel, rootKey, run: RUN, preKey: copyKey, preHash: sha('v0'), postHash: sha('v1'), ...(over.state === undefined ? {} : { state: over.state }),
            })])
        }
    }

    test.each([[1, 'at least 1 file'], [2, 'at least 2 files']])('(RR) R1 %i changed, listed for Undo', async (count, phrase) => {
        await seedLinked(['a.md', 'b.md'].slice(0, count))
        expect(await reportRunChanges(failed('timeout'))).toBeNull()
        expect(h.held).toHaveLength(1)
        expect(h.held[0].text).toBe(`A scheduled run stopped after changing ${phrase}`)
    })

    test('(RR) R1 copies removed: the warning toast says at least', async () => {
        await seedLinked(['a.md'], { keepCopy: false })
        post(await reportRunChanges(failed('timeout')))
        expect(h.posted[0].init.text).toBe('A scheduled run stopped after changing at least 1 file')
    })

    test('(CG) R1 a pending write keeps the may-have text, and nothing left says nothing', async () => {
        await seedLinked(['a.md'])
        await seedLinked(['b.md'], { state: 'pending' })
        expect(await reportRunChanges(failed('timeout'))).toBeNull()
        expect(h.held[0].text).toBe(language.scheduledRuns.runMayHaveChanged)

        h.held = []
        putIndex(rig.store, [])
        expect(await reportRunChanges(failed('timeout'))).toBeNull()
        expect(h.held).toEqual([])
        expect(h.posted).toEqual([])
    })

    test('(CG) R1 older changes gone and every kept change undone says nothing', async () => {
        await seedLinked(['a.md'])
        const [kept] = await currentEntries()
        const rootKey = await folderRootKey(CANON)
        putIndex(rig.store, [kept, entryOf({ ws: WS, op: 'replace', rel: 'a.md', rootKey, run: 'undo-run', undoOf: [kept.id], preHash: sha('v1'), postHash: sha('v0') })])
        expect(await reportRunChanges(failed('timeout'))).toBeNull()
        expect(h.held).toEqual([])
        expect(h.posted).toEqual([])
    })

    test('(CG) R1 only pending writes with older changes gone read may have', async () => {
        await seedLinked(['a.md'], { state: 'pending' })
        post(await reportRunChanges(failed('timeout')))
        expect(h.posted[0].init.text).toBe(language.scheduledRuns.runMayHaveChanged)
    })
})
