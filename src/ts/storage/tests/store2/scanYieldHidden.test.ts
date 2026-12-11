// @vitest-environment node
/**
 * The scan budget of the startup clean-up on a hidden Android page. The system may freeze a hidden WebView's event loop
 * mid-yield, so `scanBudgetOf()` skips its yields there and the scans run unsplit; on a visible page the same scans do
 * wait on the event loop. `@tauri-apps/plugin-os` is a switchable double whose default throws, which is what the plugin
 * does outside a Tauri shell (the transport is then `'other'`); the document and `scheduler.yield` are stubs. Nothing here
 * says anything about a real frozen WebView.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'

const os = vi.hoisted(() => ({ value: null as string | null }))

vi.mock('@tauri-apps/plugin-os', () => ({
    type: () => {
        if (os.value === null) {
            throw new Error('no OS plugin')
        }
        return os.value
    },
}))

import { createMemoryBackend, type Store2Backend, type Store2Read } from 'src/ts/storage/store2/backend'
import { classifyCommitRead, firstCommitKey } from 'src/ts/storage/store2/commitKey'
import { encodeUnit, UNIT_TYPE, type KeyEnv } from 'src/ts/storage/store2/format'
import { markLiveKeys } from 'src/ts/storage/store2/gc/mark'
import { scanBudgetOf } from 'src/ts/storage/store2/oldData/delete'
import { createBackendClosureReader } from 'src/ts/storage/store2/sweep/backendReader'
import { buildClosureAssetKeepSet } from 'src/ts/storage/store2/sweep/keepSet'
import { createClock, testEnv } from './commitFixtures'
import { plantTree } from './recoveryFixtures'

afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    os.value = null
})

async function world(): Promise<{ backend: Store2Backend, read: Store2Read, names: string[] }> {
    const backend = createMemoryBackend()
    const env: KeyEnv = testEnv(createClock(), 9)
    const planted = await plantTree(backend, env)
    const key = firstCommitKey({ current: { key: planted.manifestKey, at: 1 }, retained: [], pins: [], staging: null }, env)
    await backend.casCommit((await backend.readCommit()).token, encodeUnit(UNIT_TYPE.commit, key))
    return { backend, read: await backend.readCommit(), names: [...planted.assetNames, 'not-named.png'] }
}

/** Every budget check finds its 8 ms elapsed; a yield on the event loop never resolves; the page is hidden or visible. */
function stubPage(visibility: 'hidden' | 'visible'): void {
    os.value = 'android'
    vi.stubGlobal('document', { visibilityState: visibility })
    vi.stubGlobal('scheduler', { yield: () => new Promise<void>(() => { }) })
    let clock = 0
    vi.spyOn(performance, 'now').mockImplementation(() => (clock += 10))
}

type Race<T> = { status: 'settled', value: T } | { status: 'pending' }

/** Whether `work` settles within a real-timer window. */
function settling<T>(work: Promise<T>): Promise<Race<T>> {
    return Promise.race([
        work.then((value): Race<T> => ({ status: 'settled', value })),
        new Promise<Race<T>>(resolve => setTimeout(() => resolve({ status: 'pending' }), 400)),
    ])
}

async function keepSetOf(backend: Store2Backend, read: Store2Read, budget: ReturnType<typeof scanBudgetOf> | undefined) {
    const parsed = classifyCommitRead(read)
    if (parsed.status !== 'parsed') {
        throw new Error('The commit key does not parse.')
    }
    return buildClosureAssetKeepSet({ commitKey: parsed.value, reader: createBackendClosureReader(backend), scanBudget: budget })
}

describe('scanBudgetOf on a hidden Android page', () => {
    test('H1: the mark and the keep-set walk settle with the result of an unbudgeted scan although scheduler.yield never resolves', async () => {
        const { backend, read, names } = await world()
        const plainMark = await markLiveKeys(backend, read)
        const plainKeep = await keepSetOf(backend, read, undefined)
        expect(plainMark.status).toBe('marked')
        expect(plainKeep.status).toBe('complete')
        stubPage('hidden')

        const mark = await settling(markLiveKeys(backend, read, scanBudgetOf()))
        const keep = await settling(keepSetOf(backend, read, scanBudgetOf()))

        expect(mark).toEqual({ status: 'settled', value: plainMark })
        expect(keep.status).toBe('settled')
        const held = (result: Awaited<ReturnType<typeof keepSetOf>>): boolean[] => result.status === 'complete' ? names.map(name => result.keep.holds(name)) : []
        expect(keep.status === 'settled' && keep.value.status).toBe('complete')
        expect(keep.status === 'settled' && held(keep.value)).toEqual(held(plainKeep))
        expect(held(plainKeep)).toContain(true)
        expect(held(plainKeep)).toContain(false)
    })

    test('control: the same scans on a visible page wait on the never-resolving yield', async () => {
        const { backend, read } = await world()
        stubPage('visible')

        const mark = await settling(markLiveKeys(backend, read, scanBudgetOf()))
        const keep = await settling(keepSetOf(backend, read, scanBudgetOf()))

        expect(mark).toEqual({ status: 'pending' })
        expect(keep).toEqual({ status: 'pending' })
    })

    test('control: with no operating-system plugin a hidden page is not an Android page, so the scan yields', async () => {
        const { backend, read } = await world()
        stubPage('hidden')
        os.value = null

        const mark = await settling(markLiveKeys(backend, read, scanBudgetOf()))

        expect(mark).toEqual({ status: 'pending' })
    })
})
