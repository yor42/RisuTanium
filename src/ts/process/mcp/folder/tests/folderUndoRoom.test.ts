// @vitest-environment happy-dom
/**
 * An Undo takes no room in the Undo history (MC-16830), at the default limits, over the real journal, consent and backend code
 * and the write fake. Synthetic data only.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { executeFolderUndo, folderJournalAtBoot, folderRootKey, listFolderUndo, settleFolderJournalForTests } from '../folderUndo'
import { createRig, entryOf, journalOps, putIndex, readIndexOf, type Rig } from './folderUndoRig'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('../../toolAudit', () => ({ appendAudit: () => { } }))

let rig: Rig
const ops = journalOps(() => rig)

beforeEach(async () => {
    setPageStorageMode({ kind: 'store2' })
    rig = createRig(h)
    await rig.bind()
})

afterEach(() => {
    rig.dispose()
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

const all = () => readIndexOf(rig.store).entries
const ids = () => all().map((entry) => entry.id)
const kept = (run: string) => all().filter((entry) => entry.run === run).length
/** One reply that edits `count` files of its own; the ids of its changes. */
async function reply(run: string, count: number, body = '') {
    const out: string[] = []
    for (let i = 0; i < count; i++) {
        const rel = `${run}-${i}.md`
        rig.fake.file(rel, `v0 ${run} ${i}${body}`)
        out.push(await ops.edit(rel, `v0 ${run} ${i}${body}`, `v1 ${run} ${i}`, run))
    }
    await settleFolderJournalForTests()
    return out
}
async function undone(pre: Parameters<typeof ops.done>[0]) {
    const result = ops.done(pre)
    await settleFolderJournalForTests()
    return result
}

describe('an Undo on a full history (#2983)', () => {
    test('undoing a 20-file reply leaves three older 10-file replies whole', async () => {
        const older = ['a', 'b', 'c']
        for (const run of older) { await reply(run, 10) }
        await reply('big', 20)
        await undone(await ops.reply('big'))
        for (const run of older) { expect.soft(kept(run)).toBe(10) }
    })

    test('undoing the newest of ten 5-file replies leaves the other nine whole', async () => {
        const runs = Array.from({ length: 10 }, (_, i) => `r${i}`)
        for (const run of runs) { await reply(run, 5) }
        await undone(await ops.reply('r9'))
        for (const run of runs.slice(0, 9)) { expect.soft(kept(run)).toBe(5) }
    })

    test('an Undo on a history full by bytes removes nothing of other replies', async () => {
        const body = 'x'.repeat(4 * 1024 * 1024)
        const runs = Array.from({ length: 12 }, (_, i) => `b${i}`)
        for (const run of runs) {
            rig.fake.file(`${run}.md`, `${run}0${body}`)
            await ops.edit(`${run}.md`, `${run}0${body}`, `${run}1${body}`, run)
        }
        await undone(await ops.reply('b11'))
        for (const run of runs.slice(0, 11)) { expect.soft(kept(run)).toBe(1) }
    })

    test('answering one open panel leaves the other answerable', async () => {
        await reply('a', 10)
        await reply('b', 20)
        await reply('c', 20)
        rig.fake.file('a-0.md', 'mine a')
        rig.fake.file('c-0.md', 'mine c')
        const first = await ops.reply('a')
        const second = await ops.reply('c')
        if (first.kind !== 'choose' || second.kind !== 'choose') { throw new Error('expected two panels') }
        await executeFolderUndo(second.ticket, 'restore-anyway')
        await settleFolderJournalForTests()
        expect(await executeFolderUndo(first.ticket, 'restore-anyway')).toMatchObject({ restored: 10 })
    })

    test('the Undo of an Undo costs one change, the oldest', async () => {
        const old = await reply('old', 49)
        const [change] = await reply('new', 1)
        await undone(await ops.stepOf(change))
        expect(ids()).toHaveLength(51)
        await undone(await ops.stepOf(ids()[50]))
        expect(ids()).not.toContain(old[0])
        expect(kept('old')).toBe(48)
        expect(ids()).toContain(change)
    })

    test('after 20 undone moves each new AI change costs one other change', async () => {
        for (let i = 0; i < 20; i++) {
            rig.fake.file(`m${i}.md`, `m${i}`)
            await ops.move(`m${i}.md`, `t${i}.md`, `m${i}`, 'mv')
        }
        await reply('d', 30)
        expect(await undone(await ops.reply('mv'))).toMatchObject({ restored: 40 })
        expect(ids()).toHaveLength(90)
        expect(kept('d')).toBe(30)
        await reply('n', 1)
        expect(kept('d')).toBe(29)
        await reply('n2', 1)
        expect(kept('d')).toBe(28)
    })

    test('several edits of one file, undone as one entry, take no room', async () => {
        await reply('d', 40)
        rig.fake.file('p.md', '0')
        for (let i = 0; i < 10; i++) { await ops.edit('p.md', `${i}`, `${i + 1}`, 'p') }
        expect(await undone(await ops.reply('p'))).toMatchObject({ restored: 1 })
        expect(ids()).toHaveLength(51)
        expect(kept('d')).toBe(40)
        await reply('n', 1)
        expect(kept('d')).toBe(39)
    })

    test('a launch keeps a history of 100 entries, and the list shows all of them', async () => {
        await reply('a', 50)
        await undone(await ops.reply('a'))
        const before = ids()
        expect(before).toHaveLength(100)
        rig.newLaunch()
        await folderJournalAtBoot({ desktop: () => true, runnerPage: () => false })
        expect(ids()).toEqual(before)
        expect((await listFolderUndo('ws1', rig.canon)).items).toHaveLength(100)
    })

    test('own text saved by Restore anyway is still undoable after later AI changes', async () => {
        const [change] = await reply('a', 1)
        await reply('d', 49)
        rig.fake.file('a-0.md', 'mine')
        const pre = await ops.stepOf(change)
        if (pre.kind !== 'choose') { throw new Error(`expected a choice, got ${pre.kind}`) }
        await executeFolderUndo(pre.ticket, 'restore-anyway')
        await settleFolderJournalForTests()
        await reply('n', 3)
        expect(ids()).not.toContain(change)
        const saved = all().find((entry) => entry.undoOf?.includes(change))
        if (saved === undefined || saved.preKey === null) { throw new Error('the saved copy of the own text is gone') }
        expect(new TextDecoder().decode(rig.store.files.get(saved.preKey))).toBe('mine')
        await undone(await ops.stepOf(saved.id))
        expect(ops.text('a-0.md')).toBe('mine')
    })

    test('an undone change that left gives no notice while another change of its reply stays', async () => {
        const [first] = await reply('r', 1)
        const [other] = await reply('x', 1)
        rig.fake.file('r-9.md', 'v0')
        const second = await ops.edit('r-9.md', 'v0', 'v1', 'r')
        await undone(await ops.stepOf(first))
        await reply('d', 48)
        expect(ids()).not.toContain(first)
        expect(ids()).not.toContain(other)
        expect(ids()).toContain(second)
        expect((await ops.reply('r')).kind).toBe('done')
    })

    test('the workspace list shows every kept change, more than the entries limit', async () => {
        const rootKey = await folderRootKey(rig.canon)
        putIndex(rig.store, Array.from({ length: 60 }, (_, i) => entryOf({ op: 'create', rel: `f${i}.md`, rootKey })))
        expect((await listFolderUndo('ws1', rig.canon)).items).toHaveLength(60)
    })
})
