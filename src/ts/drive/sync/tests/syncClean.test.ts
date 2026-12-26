// @vitest-environment node
/**
 * The clean-up flow of the sync folder (#410 S6): `syncClean` over the recording fake, whose list and apply are scripted; only
 * Rust holds the rules. Synthetic data only. "Guard" has no pre-fix base and is falsified by the scratch mutant named beside it.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { sha256 } from '@noble/hashes/sha2.js'
import { busyKinds } from 'src/ts/process/memory/busyActions'
import type { Kdf } from '../../rtb/sealed/kdf'
import { clearLandedPageForTests, markLandedPageForTests } from '../pullCommit'
import { syncCleanApply, syncCleanList, type SyncCleanInput } from '../syncClean'
import { SyncNativeError, type CleanApplyReply, type CleanItem, type CleanListReply } from '../syncNative'
import { bytesOfText, PUSH_PASSWORD, runWorld, type RunWorld } from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
const begun = vi.hoisted(() => [] as string[])
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))
vi.mock('src/ts/process/memory/busyActions', async importOriginal => {
    const actual = await importOriginal<typeof import('src/ts/process/memory/busyActions')>()
    return {
        ...actual,
        withBusy: (kind: Parameters<typeof actual.withBusy>[0], work: Parameters<typeof actual.withBusy>[1]) => {
            begun.push(kind)
            return actual.withBusy(kind, work)
        },
    }
})

afterEach(() => {
    clearLandedPageForTests()
    vi.restoreAllMocks()
})

const cheapKdf: Kdf = async (password, salt) => sha256(Uint8Array.from([...password, ...salt]))

const item = (kind: CleanItem['kind'], name: string): CleanItem => ({ kind, name, size: 1, bytes: 2, firstSeen: 3, why: null })
const ITEMS: CleanItem[] = [item('pack', 'a'.repeat(26) + '.rtp'), item('half', 'b'.repeat(26) + '.rti'), item('stray', 'c')]

const listed: CleanListReply = { stop: null, by: null, items: ITEMS, held: [], waiting: { count: 0, bytes: 0 }, gaps: [] }
const applied: CleanApplyReply = { stop: null, by: null, moved: 1, deleted: 1, failed: 0, skipped: 0, freedBytes: 2, logged: true }

async function world(): Promise<{ run: RunWorld, input: SyncCleanInput }> {
    const run = await runWorld()
    run.native.cleanListReply = listed
    run.native.cleanApplyReply = applied
    run.native.log.length = 0
    run.native.closes.length = 0
    begun.length = 0
    return { run, input: { slots: run.native, session: run.native, password: PUSH_PASSWORD, slotOptions: { kdf: cheapKdf } } }
}

/** The commands of the key session and nothing else: no view, no read of the record. */
const sessionCommands = (run: RunWorld): string[] => run.native.log.filter(name => name !== 'slotsList')

describe('S6-CLEANFLOW: the clean-up asks for one command under the busy entry (guard; mutant G-T5)', () => {
    test('list: one command in a session, under the sync busy entry, with no flush and no view', async () => {
        const { run, input } = await world()
        const flushes = run.a.flushes
        const kinds: string[][] = []
        run.native.onCall = name => { if (name === 'cleanList') { kinds.push(busyKinds()) } }
        expect(await syncCleanList(input)).toEqual({ kind: 'done', reply: listed })
        expect(sessionCommands(run)).toEqual(['sessionOpen', 'cleanList', 'sessionClose'])
        expect(kinds).toEqual([['sync']])
        expect(busyKinds()).toEqual([])
        expect(run.a.flushes).toBe(flushes)
        expect(run.native.closes).toEqual([{ discard: false }])
    })

    test('apply sends exactly the chosen items, in their order, and nothing else', async () => {
        const { run, input } = await world()
        const chosen = [ITEMS[2], ITEMS[0]]
        expect(await syncCleanApply(input, chosen)).toEqual({ kind: 'done', reply: applied })
        expect(sessionCommands(run)).toEqual(['sessionOpen', 'cleanApply', 'sessionClose'])
        expect(run.native.cleanCalls.map(call => [call.command, call.items])).toEqual([['cleanApply', chosen]])
    })

    test('a page that holds a landed pull restarts before the busy entry and before any command', async () => {
        const { run, input } = await world()
        markLandedPageForTests()
        const stop = { kind: 'stopped', stop: { code: 'restart' } }
        expect(await syncCleanList(input)).toEqual(stop)
        expect(await syncCleanApply(input, ITEMS)).toEqual(stop)
        expect(begun).toEqual([])
        expect(run.native.log).toEqual([])
    })

    test.each(['newer', 'set-up-twice'] as const)('a %s stop of the reply closes the session discarding', async code => {
        const { run, input } = await world()
        run.native.cleanListReply = { ...listed, stop: code, items: [] }
        run.native.cleanApplyReply = { ...applied, stop: code }
        expect(await syncCleanList(input)).toMatchObject({ kind: 'done', reply: { stop: code } })
        expect(await syncCleanApply(input, ITEMS)).toMatchObject({ kind: 'done', reply: { stop: code } })
        expect(run.native.closes).toEqual([{ discard: true }, { discard: true }])
    })

    test('any other stop of the reply closes ordinarily', async () => {
        const { run, input } = await world()
        run.native.cleanListReply = { ...listed, stop: 'clock' }
        await syncCleanList(input)
        expect(run.native.closes).toEqual([{ discard: false }])
    })

    test.each([['io', false], ['busy', false], ['newer', true]] as const)('a command that fails %s is a stop', async (code, discard) => {
        const { run, input } = await world()
        run.native.failAt('cleanList', code)
        expect(await syncCleanList(input)).toEqual({ kind: 'stopped', stop: { code, message: code } })
        expect(run.native.closes).toEqual([{ discard }])
    })

    test('a session that cannot open is a stop, and a wrong password is the unlock result', async () => {
        const { run, input } = await world()
        vi.spyOn(run.native, 'sessionOpen').mockRejectedValue(new SyncNativeError('folder-changed'))
        expect(await syncCleanList(input)).toMatchObject({ kind: 'stopped', stop: { code: 'folder-changed' } })
        vi.restoreAllMocks()
        expect((await syncCleanList({ ...input, password: bytesOfText('not the password') })).kind).toBe('unlock')
        expect(run.native.cleanCalls).toEqual([])
    })
})
