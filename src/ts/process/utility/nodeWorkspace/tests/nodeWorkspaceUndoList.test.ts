import { beforeEach, describe, expect, test, vi } from 'vitest'
import { encodeIndex, type FolderUndoEntry } from 'src/ts/process/mcp/folder/folderUndoPlan'
import { schedRunId } from '../../schedules/schedTools'
import { groupUndoByRun, isScheduledItem, nodeWorkspaceUndoAddress } from '../nodeWorkspaceUndoList'

/**
 * The pure parts of the assistant Undo list (U-T1, U-T2), and the real journal read for the scope and root the list addresses
 * (U-T4). (NR) = new-rule test: the base has no such module. The U-T4 rows are compatibility guards: they pass before and
 * after. For them the byte store (one index value, no conditional writes, so the list uses the fixed limits) and the consent
 * are mocked; the consent answers the Node canon only while the workspace switch is on.
 */

const held = vi.hoisted(() => ({ index: null as Uint8Array | null, answers: new Map<string, string | null>() }))

vi.mock('src/lang', () => ({ language: {} }))
vi.mock('src/ts/alert', () => ({ alertError: vi.fn(), alertInput: vi.fn(), waitAlert: vi.fn(async () => { }) }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('src/ts/storage/store/appStore', async () => {
    const { FOLDER_UNDO_INDEX_KEY } = await import('src/ts/process/mcp/folder/folderUndoPlan')
    return {
        getAppStore: async () => ({
            capabilities: { conditionalWrites: false },
            read: async (key: string) => key === FOLDER_UNDO_INDEX_KEY ? { bytes: held.index, version: held.index === null ? null : 'v1' } : { bytes: null, version: null },
        }),
    }
})
vi.mock('src/ts/process/mcp/folder/folderConsent', () => ({ getFolderConsent: async (ws: string) => held.answers.get(ws) ?? null }))

import { folderRootKey, listFolderUndo, type FolderUndoItem } from 'src/ts/process/mcp/folder/folderUndo'

const ID = 'aaaaaaaa-1111-4111-8111-11111111111a'

function item(id: string, run: string | null, extra: Partial<FolderUndoItem> = {}): FolderUndoItem {
    return { id, at: 1000, run, conv: null, op: 'replace', rel: `${id}.txt`, isUndo: false, undoable: 'yes', ...extra }
}

describe('nodeWorkspaceUndoAddress', () => {
    test('(NR) names the journal scope and the folder root of the assistant', () => {
        expect(nodeWorkspaceUndoAddress(ID)).toEqual({ ws: `assistant:${ID}`, canon: `node-workspace:${ID}` })
    })

    test('(NR) a non-UUID id has no address', () => {
        expect(nodeWorkspaceUndoAddress('not-a-uuid')).toBeNull()
        expect(nodeWorkspaceUndoAddress(ID.toUpperCase())).toBeNull()
        expect(nodeWorkspaceUndoAddress('')).toBeNull()
    })
})

describe('groupUndoByRun', () => {
    test('(NR) an Undo run is never a reply group, a lone item gets no reply flag, and a split run is one group at its newest item', () => {
        const rows = groupUndoByRun([
            item('u2', 'u-aa', { isUndo: true }),
            item('a1', 'r-a'),
            item('u1', 'u-aa', { isUndo: true }),
            item('solo', 'r-solo'),
            item('none', null),
            item('a2', 'r-a', { undoable: 'no-live-effect' }),
            item('b1', 'r-b'),
            item('a3', 'r-a'),
        ])
        expect(rows.map((row) => row.kind === 'group' ? `group:${row.run}:${row.items.map((entry) => entry.id).join(',')}` : `single:${row.item.id}`)).toEqual([
            'single:u2',
            'group:r-a:a1,a2,a3',
            'single:u1',
            'single:solo',
            'single:none',
            'single:b1',
        ])
        const reply = rows[1]
        expect(reply.kind === 'group' && reply.replyable).toBe(true)
    })

    test('(NR) a group with nothing restorable carries no reply flag', () => {
        const rows = groupUndoByRun([item('a1', 'r-a', { undoable: 'no-copy' }), item('a2', 'r-a', { undoable: 'no-live-effect' })])
        expect(rows).toHaveLength(1)
        expect(rows[0].kind === 'group' && rows[0].replyable).toBe(false)
    })

    test('(NR) an empty listing has no rows', () => {
        expect(groupUndoByRun([])).toEqual([])
    })
})

describe('isScheduledItem', () => {
    const scheduled = schedRunId('schedule-1', '09:00', 1_700_000_000_000)

    test('(NR) accepts the run id a scheduled run writes', () => {
        expect(isScheduledItem(item('s1', scheduled))).toBe(true)
    })

    test('(NR) refuses an attended run, an Undo run and an entry without a run', () => {
        expect(isScheduledItem(item('a1', '0a1b2c'))).toBe(false)
        expect(isScheduledItem(item('u1', 'u-0a1b2c'))).toBe(false)
        expect(isScheduledItem(item('n1', null))).toBe(false)
    })

    test('(NR) refuses an Undo entry that carries a scheduled run id', () => {
        expect(isScheduledItem(item('u2', scheduled, { isUndo: true }))).toBe(false)
    })
})

const MINE = 'aaaaaaaa-1111-4111-8111-11111111111a'
const OTHER = 'bbbbbbbb-2222-4222-8222-22222222222b'

function journalEntry(id: string, ws: string, rootKey: string, extra: { state?: FolderUndoEntry['state'] } = {}): FolderUndoEntry {
    return {
        id, at: 1000, state: 'done', run: 'r1', conv: null, rootKey, op: 'create', rel: `${id}.txt`,
        preKey: null, preHash: 'absent', postHash: 'a'.repeat(64), mode: null, tmp: null, size: 0, ws, ...extra,
    }
}

async function seed(): Promise<{ mine: { ws: string, canon: string }, other: { ws: string, canon: string } }> {
    const mine = nodeWorkspaceUndoAddress(MINE)
    const other = nodeWorkspaceUndoAddress(OTHER)
    if (mine === null || other === null) {
        throw new Error('fixture ids are valid')
    }
    const keyMine = await folderRootKey(mine.canon)
    const keyOther = await folderRootKey(other.canon)
    held.index = encodeIndex([
        journalEntry('older', mine.ws, keyMine),
        journalEntry('theirs', other.ws, keyOther),
        journalEntry('newer', mine.ws, keyMine),
        journalEntry('pending', mine.ws, keyMine, { state: 'pending' }),
    ])
    return { mine, other }
}

describe('U-T4 the Node-scope journal read', () => {
    beforeEach(() => {
        held.index = null
        held.answers.clear()
    })

    test('lists the entries of this assistant only, newest first, while the consent answers its canon', async () => {
        const { mine, other } = await seed()
        held.answers.set(mine.ws, mine.canon)
        held.answers.set(other.ws, other.canon)

        const listed = await listFolderUndo(mine.ws, mine.canon)

        expect(listed.status).toBe('ok')
        expect(listed.items.map((listedItem) => listedItem.id)).toEqual(['newer', 'older'])
        expect(listed.items.every((listedItem) => listedItem.undoable === 'yes' && !listedItem.isUndo)).toBe(true)
    })

    test('lists nothing while the consent answers no canon (the switch is off)', async () => {
        const { mine } = await seed()

        expect(await listFolderUndo(mine.ws, mine.canon)).toEqual({ status: 'ok', items: [], hiddenOtherFolder: 0 })
    })
})

describe('groupUndoByRun with older changes gone (#2888)', () => {
    const shape = (items: FolderUndoItem[], gone?: ReadonlySet<string>) => groupUndoByRun(items, gone)
        .map((row) => row.kind === 'group' ? `group:${row.run}:${row.replyable}` : `single:${row.item.id}`)

    test('(NR) L2 one undoable item of a run that lost changes is a group with a reply flag', () => {
        expect(shape([item('a1', 'r-a')], new Set(['r-a']))).toEqual(['group:r-a:true'])
    })

    test('(NR) L2 an item that cannot be undone stays single', () => {
        for (const undoable of ['no-copy', 'no-live-effect', 'copy-unreadable'] as const) {
            expect(shape([item('a1', 'r-a', { undoable })], new Set(['r-a']))).toEqual(['single:a1'])
        }
    })

    test('(NR) L2 a run with nothing known gone, an Undo entry and an entry without a run stay single', () => {
        expect(shape([item('a1', 'r-a')], new Set(['r-b']))).toEqual(['single:a1'])
        expect(shape([item('a1', 'r-a')])).toEqual(['single:a1'])
        expect(shape([item('u1', 'r-a', { isUndo: true }), item('n1', null)], new Set(['r-a']))).toEqual(['single:u1', 'single:n1'])
    })
})
