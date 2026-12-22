// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

// The dispatch reaches the page store selection only through the legacy block owner it disables.
vi.mock(import('src/ts/storage/store/appStore'), () => ({
    getAppStore: async () => { throw new Error('The page store is not selected in this test.') },
    getAppStoreKind: async () => { throw new Error('The page store is not selected in this test.') },
}) as unknown as typeof import('src/ts/storage/store/appStore'))

// The runner shell is real except for the marker: the dispatch and the boot port read the page's state and reload rule through it.
vi.mock('src/ts/process/utility/schedules/runnerPage', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/utility/schedules/runnerPage')>()),
    isRunnerPage: () => false,
}))

import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import type { Database } from 'src/ts/storage/database.svelte'
import { getPageStorageMode, resetPageStorageModeForTests } from 'src/ts/storage/pageStorageMode'
import type { GuardedOperations } from 'src/ts/storage/store/contract'
import { createMemoryBackend, type MemoryBackend } from 'src/ts/storage/store2/backend'
import { resetStore2BootForTest, type BlockedReason, type Store2BootResult } from 'src/ts/storage/store2/bootActive'
import { dispatchStore2Boot, recordingBackend, type Store2DispatchDeps } from 'src/ts/storage/store2/bootDispatch'
import { firstCommitKey } from 'src/ts/storage/store2/commitKey'
import { encodeUnit, keyOfRef, newStagingId, stagingPrefix, UNIT_TYPE, FRAME_HEADER_BYTES, type ShardEntry } from 'src/ts/storage/store2/format'
import { COMMIT_KEY } from 'src/ts/storage/store2/format/keys'
import { freshOwnerId } from 'src/ts/storage/store2/owner'
import { OWNER_KEY } from 'src/ts/storage/store2/ownerStore'
import { getActiveStore2Save, resetStore2SaveForTest } from 'src/ts/storage/store2/saveActive'
import { resetResidencyForTest } from 'src/ts/storage/store2/residencyActive'
import type { PeerParkPrompt } from 'src/ts/storage/store2/saveLoop'
import { createRunnerBootUi, runnerDispatchDeps } from 'src/ts/storage/store2/ui/runnerBootUi'
import {
    installRunnerHooks, runnerTicketReleased, setRunnerTicketProbe, type RunnerHooks,
} from 'src/ts/process/utility/schedules/runnerPage'
import { createClock, seedTree, testEnv } from '../store2SaveKit'
import { buildSmall, bytesOf, fakeLists } from './codecFixtures'

/**
 * The runner page's boot policy: only an existing store2 profile opens, every other store state stops the boot with the
 * page `blocked` and nothing written, and a parked runner exports nothing and reloads only through the idle rule.
 */

function capableGuarded(): GuardedOperations {
    const refuse = async () => { throw new Error('not used') }
    return {
        probe: async () => ({ checkOnly: true, retire: true, pieces: false }),
        writeChecked: refuse,
        removeChecked: refuse,
        retireChecked: refuse,
    }
}

async function seedWorld(memory: MemoryBackend, source: Database = buildSmall(2)) {
    const env = testEnv(createClock(), 4242)
    const db = { ...source, archiveCharacters: false } as Database
    return seedTree(memory, JSON.parse(JSON.stringify(db)) as Database, env, fakeLists)
}

/** The runner's port with the three questions only a seed, a conversion or an import asks made fatal, so a refusal that fails ends the test and never loops. */
function strictRunnerUi() {
    const refuse = async (): Promise<never> => { throw new Error('The runner boot asked a question only a write path asks.') }
    return { ...createRunnerBootUi(), offerRestoreOrImport: refuse, confirmConvert: refuse, declined: refuse }
}

function markerKey(owner: string, current: { key: string, at: number } | null): Uint8Array {
    const staging = { owner, prefix: stagingPrefix(newStagingId(testEnv(createClock(), 5))), startedAt: 1_700_000_000_000, label: 'seed' as const }
    return encodeUnit(UNIT_TYPE.commit, firstCommitKey({ current, staging }, testEnv(createClock(), 6)))
}

interface Rig {
    memory: MemoryBackend
    writes: string[]
    store: ReturnType<typeof createMemoryByteStore>
    dispatch(overrides?: Partial<Store2DispatchDeps>): Promise<Store2BootResult>
    allWrites(): string[]
}

function rig(options: { memory?: MemoryBackend, mainFile?: boolean, backups?: number[] } = {}): Rig {
    const memory = options.memory ?? createMemoryBackend()
    const store = createMemoryByteStore()
    store.guarded = capableGuarded()
    for (const time of options.backups ?? []) {
        store.files.set(`database/dbbackup-${time}.bin`, new Uint8Array([1]))
    }
    if (options.mainFile === true) {
        store.files.set('database/database.bin', new Uint8Array([1, 2, 3]))
    }
    const writes: string[] = []
    return {
        memory,
        writes,
        store,
        dispatch: (overrides = {}) => dispatchStore2Boot({
            store,
            upstreamMainFile: async () => options.mainFile === true,
            readColdStorageItem: async () => ({ status: 'missing' }),
            listBackupTimes: async () => (await store.list('database/dbbackup-')).map(key => Number(/dbbackup-(\d+)\.bin$/.exec(key)?.[1])).sort((a, b) => b - a),
        }, {
            ...runnerDispatchDeps(),
            ui: strictRunnerUi(),
            kind: 'node',
            backend: async () => recordingBackend(memory, () => { writes.push('backend write') }),
            keyEnv: testEnv(createClock(), 9001),
            lists: fakeLists,
            ...overrides,
        }),
        allWrites: () => [
            ...writes,
            ...store.writes.filter(key => key !== OWNER_KEY).map(key => `store write ${key}`),
            ...store.deletes.map(key => `store delete ${key}`),
        ],
    }
}

let hooks: RunnerHooks
let reload: ReturnType<typeof vi.fn<() => void>>
let ticket = false

beforeEach(() => {
    resetStore2SaveForTest()
    resetResidencyForTest()
    resetStore2BootForTest()
    resetPageStorageModeForTests()
    sessionStorage.clear()
    reload = vi.fn<() => void>()
    hooks = installRunnerHooks({ headlessPrompts: () => { }, reload })
    ticket = false
    setRunnerTicketProbe(() => ticket)
})

afterEach(() => {
    resetStore2SaveForTest()
    resetResidencyForTest()
    resetStore2BootForTest()
    resetPageStorageModeForTests()
})

function expectBlocked(reason: string): void {
    expect(hooks.state).toBe('blocked')
    expect(hooks.reason).toBe(reason)
}

describe('new behaviour: the runner boot opens only an existing store2 profile', () => {
    test('an empty store is refused: zero writes, the page is blocked, nothing is seeded', async () => {
        const test = rig()
        expect(await test.dispatch()).toEqual({ kind: 'stopped' })
        expect(test.allWrites()).toEqual([])
        expect((await test.memory.readCommit()).bytes).toBeNull()
        expectBlocked('runner-refused')
        expect(getActiveStore2Save()).toBeNull()
    })

    test('an empty store with numbered backups is refused the same way', async () => {
        const test = rig({ backups: [100, 200] })
        expect(await test.dispatch()).toEqual({ kind: 'stopped' })
        expect(test.allWrites()).toEqual([])
        expectBlocked('runner-refused')
    })

    test('a legacy main file is not converted: zero writes, blocked', async () => {
        const test = rig({ mainFile: true })
        expect(await test.dispatch()).toEqual({ kind: 'stopped' })
        expect(test.allWrites()).toEqual([])
        expect((await test.memory.readCommit()).bytes).toBeNull()
        expectBlocked('runner-refused')
    })

    test('a standing marker of another owner is not cleared and no wait is asked: zero writes, blocked', async () => {
        const memory = createMemoryBackend()
        memory.poke(COMMIT_KEY, markerKey(freshOwnerId(testEnv(createClock(), 55)), null))
        const before = (await memory.readCommit()).bytes
        const test = rig({ memory })
        expect(await test.dispatch()).toEqual({ kind: 'stopped' })
        expect(test.allWrites()).toEqual([])
        expect((await memory.readCommit()).bytes).toEqual(before)
        expectBlocked('runner-refused')
    })

    test('a too-new tree is refused before the read-only mode is set: zero writes, blocked', async () => {
        const memory = createMemoryBackend()
        const world = await seedWorld(memory)
        const bytes = new Uint8Array(memory.snapshot().get(COMMIT_KEY) as Uint8Array)
        bytes[4] = 9
        new DataView(bytes.buffer, bytes.byteOffset + 12, 4).setUint32(0, 0, true)
        memory.poke(COMMIT_KEY, bytes)
        expect(world.manifestKey).toBeTruthy()
        const test = rig({ memory })
        expect(await test.dispatch()).toEqual({ kind: 'stopped' })
        expect(test.allWrites()).toEqual([])
        expect(getPageStorageMode().kind).not.toBe('store2')
        expect(hooks.state).toBe('blocked')
    })

    test('row 5: an existing store2 profile opens and the runner stays unblocked', async () => {
        const memory = createMemoryBackend()
        await seedWorld(memory)
        const test = rig({ memory })
        const result = await test.dispatch()
        expect(result.kind).toBe('store2')
        expect(getActiveStore2Save()).not.toBeNull()
        expect(test.allWrites()).toEqual([])
        expect(hooks.state).not.toBe('blocked')
    })

    test('row 5 over a standing marker of another owner opens without clearing it', async () => {
        const memory = createMemoryBackend()
        const world = await seedWorld(memory)
        memory.poke(COMMIT_KEY, markerKey(freshOwnerId(testEnv(createClock(), 56)), { key: world.manifestKey, at: 1 }))
        const before = (await memory.readCommit()).bytes
        const test = rig({ memory })
        const result = await test.dispatch()
        expect(result.kind).toBe('store2')
        expect(test.allWrites()).toEqual([])
        expect((await memory.readCommit()).bytes).toEqual(before)
    })

    test('a tree with a damaged leaf is declined, never continued: zero writes, blocked', async () => {
        const memory = createMemoryBackend()
        const world = await seedWorld(memory)
        const entries = world.tree.manifest.shards.flatMap(ref => {
            const unit = world.tree.units.find(candidate => candidate.key === keyOfRef(ref))
            const payload = bytesOf(unit as NonNullable<typeof unit>)
            return (JSON.parse(new TextDecoder().decode(payload.subarray(FRAME_HEADER_BYTES, payload.length - 4))) as { entries: ShardEntry[] }).entries
        })
        const key = keyOfRef(entries[0].core)
        const bytes = new Uint8Array(memory.snapshot().get(key) as Uint8Array)
        bytes[FRAME_HEADER_BYTES + 1] ^= 0xff
        memory.poke(key, bytes)
        const test = rig({ memory })
        expect(await test.dispatch()).toEqual({ kind: 'stopped' })
        expect(test.allWrites()).toEqual([])
        expectBlocked('flagged-open')
        expect(getActiveStore2Save()).toBeNull()
    })

    test('without the runner deps the same empty store is seeded: the refusal is the runner\'s alone', async () => {
        const test = rig()
        const ui = createRunnerBootUi()
        const result = await test.dispatch({ ui, openOnly: undefined, runner: undefined })
        expect(result.kind).toBe('store2')
        expect(test.allWrites().length).toBeGreaterThan(0)
    })

    test('the offer and the declined question block the page and never settle with a writing choice', async () => {
        const ui = createRunnerBootUi()
        const answers: string[] = []
        void ui.offerRestoreOrImport({} as never).then((answer) => answers.push(String(answer)))
        void ui.declined({} as never).then((answer) => answers.push(String(answer)))
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(answers).toEqual([])
        expectBlocked('declined')
    })

    test('the refusal reaches the port as the reason runner-refused', async () => {
        const reasons: BlockedReason[] = []
        const ui = createRunnerBootUi()
        const inner = ui.blocked
        ui.blocked = async (blocked) => { reasons.push(blocked.reason); await inner(blocked) }
        await rig().dispatch({ ui })
        expect(reasons).toEqual(['runner-refused'])
    })
})

describe('new behaviour: a parked runner exports nothing and reloads only when idle', () => {
    const prompt: PeerParkPrompt = { reason: 'peer-commit', unsaved: true, offers: ['reload', 'export-first'] }

    test('decide parks the page, never settles and offers no export; the handler has no resolve and no autoExport', async () => {
        const peer = createRunnerBootUi().peer
        expect(peer.autoExport).toBeUndefined()
        expect(peer.resolve).toBeUndefined()
        ticket = true
        let settled = false
        void peer.decide(prompt).then(() => { settled = true })
        await Promise.resolve()
        await new Promise(resolve => setTimeout(resolve, 5))
        expect(settled).toBe(false)
        expect(hooks.state).toBe('parked')
        expect(await peer.exportThisTab('key')).toBe('declined')
    })

    test('while a ticket is held a parked page does not reload; released, it reloads once', async () => {
        const peer = createRunnerBootUi().peer
        ticket = true
        void peer.decide(prompt)
        peer.parkedClean(prompt, () => ({ parked: true, dirty: false, drafts: false }), async () => 'clean')
        expect(reload).not.toHaveBeenCalled()
        ticket = false
        runnerTicketReleased()
        expect(reload).toHaveBeenCalledTimes(1)
    })

    test('with no ticket held a parked page asks for an idle reload at once', async () => {
        void createRunnerBootUi().peer.decide(prompt)
        expect(reload).toHaveBeenCalledTimes(1)
        expect(hooks.state).toBe('reloading')
    })

    test('module notices change nothing in the state', () => {
        const peer = createRunnerBootUi().peer
        peer.moduleEdited({ moduleId: 'm', moduleName: 'M' }, () => true)
        peer.moduleNotSaved({ moduleId: 'm', moduleName: 'M' })
        expect(hooks.state).toBe('enrolling')
        expect(reload).not.toHaveBeenCalled()
    })
})
