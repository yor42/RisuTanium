// @vitest-environment jsdom

/**
 * What the 0.1.6 build does with the repeats it does not know. The files in fixtures/reader016 are that build's own reader, copied
 * unchanged (their git blob ids are checked), and the entries come from this build's `createRun`.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rig } from './scheduledRunRig'

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})
vi.mock('../../../request/request', () => ({ requestChatDataMain: rig.request, requestChatData: rig.outer }))
vi.mock('../../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../../../../globalApi.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../globalApi.svelte')>()),
    afterNextSaveCommit: vi.fn(),
    getCommittedSaveMarkCount: vi.fn(() => 0),
    getSaveMarkCount: vi.fn(() => 0),
    isSavingStopped: vi.fn(() => false),
    onSavingStopped: vi.fn(() => () => {}),
    requestSaveNow: vi.fn(),
}))
vi.mock('../../../../storage/store2/saveLoop', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../storage/store2/saveLoop')>()),
    isSaveLoopStopped: () => rig.stopped,
    isSaveLoopParked: () => rig.parked,
}))
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))

import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { createRun, type RunInput } from '../runCommands'
import { readWallTrigger } from './fixtures/reader016/scheduleDue'
import { readSchedules } from './fixtures/reader016/scheduleList'
import { NOW, buildWorld, listOf } from './runCommandsFixture'

/** The git blob ids of the 0.1.6 files at commit 85fd31b75. */
const BLOBS: Record<string, string> = {
    'scheduleRunRule.ts': '89fb6b2b16f847f58b44d1a6b1f21c39376d34fe',
    'scheduleList.ts': 'cd065d8ab7f7df2da0a281ce9454b87d5e37d174',
    'scheduleActions.ts': 'cb775637ec39375784efae5f52b7c72d84209c9a',
    'remindRule.ts': '94ca2c1fbc76b261d94e8bb6da2f51d5e045eae9',
    'scheduleDue.ts': '26817e181524fec01be457c2b57682efb9be7689',
}

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
})

describe('the 0.1.6 reader (T15)', () => {
    test.each(Object.entries(BLOBS))('T15 %s is that build\'s file', (name, id) => {
        // A Windows checkout has CRLF; the blob has LF.
        const bytes = Buffer.from(readFileSync(join(__dirname, 'fixtures', 'reader016', name), 'utf-8').replace(/\r\n/g, '\n'), 'utf-8')
        expect(createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')).toBe(id)
    })

    test('T15 it keeps the new repeats as stored and does not read them, and still reads a daily run', async () => {
        buildWorld()
        let ids = 0
        const repeats: RunInput['repeat'][] = [{ kind: 'hours', every: 4 }, { kind: 'monthly', day: 31 }, { kind: 'daily' }]
        for (const repeat of repeats) {
            const made = await createRun(
                { conversationId: 'c1', text: 'Check the plants', h: 13, m: 0, repeat },
                { now: () => NOW, zone: () => 'UTC', newId: () => `run${++ids}` },
            )
            expect(made.ok).toBe(true)
        }
        const stored = structuredClone(listOf())

        const read = readSchedules(listOf())
        const items = read.kind === 'list' ? read.items : []

        expect(items.map((item) => item.status)).toEqual(['inert', 'inert', 'readable'])
        expect(items.map((item) => (item.status === 'unreadable' ? null : item.raw))).toEqual(stored)
        expect(items.map((item) => (item.status === 'unreadable' ? null : readWallTrigger(item.raw.trigger)))).toEqual([
            null, null, { kind: 'wall', time: { h: 13, m: 0 }, repeat: { kind: 'daily' } },
        ])
    })
})
