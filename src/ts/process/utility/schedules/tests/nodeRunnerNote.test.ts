/**
 * `readNodeRunnerNote`: what a Node page knows about the server's runner from one status read, and the caches it keeps (the last
 * answered note and the runner's zone). REAL: the note module and the gate holder. MOCKED: the store kind and the transport's
 * `runnerGet` (the transport's own reading of the answer is covered in `nodeRunnerBoot.test.ts`). The mutants "offline at 120000
 * or null read as online", "offline shown for a non-holder", "the cache accepts a zone Intl rejects", "an unknown answer clears the
 * cache" and "caches apply answers in arrival order" turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { RunnerStatus } from '../nodeRunnerTransport'

const h = vi.hoisted(() => ({ kind: 'node' as string, kindFails: false, get: vi.fn() }))

vi.mock('src/ts/storage/store/appStore', () => ({
    getAppStoreKind: async (): Promise<string> => {
        if (h.kindFails) {
            throw new Error('store')
        }
        return h.kind
    },
}))
vi.mock('../nodeRunnerTransport', () => ({ runnerGet: h.get }))

import { resetNodeRunnerGateForTests, setNodeRunnerGateForTests } from '../nodeRunnerGate'
import { lastNodeRunnerNote, lastNodeRunnerZone, readNodeRunnerNote, resetNodeRunnerNoteForTests, RUNNER_OFFLINE_MS } from '../nodeRunnerNote'

const status = (extra: Partial<RunnerStatus> = {}): RunnerStatus => ({
    paired: true, holder: true, isMe: false, outboxFull: false, zone: 'Asia/Seoul', heartbeatAgeMs: 1000, ...extra,
})

beforeEach(() => {
    h.kind = 'node'
    h.kindFails = false
    h.get.mockReset()
    resetNodeRunnerNoteForTests()
    resetNodeRunnerGateForTests()
    setNodeRunnerGateForTests(true)
})

afterEach(() => {
    resetNodeRunnerGateForTests()
    resetNodeRunnerNoteForTests()
})

describe('T4-8 the note kinds', () => {
    test('offline is a heartbeat older than 120000 ms or none at all', async () => {
        expect(RUNNER_OFFLINE_MS).toBe(120_000)
        h.get.mockResolvedValueOnce(status({ heartbeatAgeMs: 120_000 }))
        expect(await readNodeRunnerNote()).toMatchObject({ kind: 'paired', offline: false })
        h.get.mockResolvedValueOnce(status({ heartbeatAgeMs: 120_001 }))
        expect(await readNodeRunnerNote()).toMatchObject({ kind: 'paired', offline: true })
        h.get.mockResolvedValueOnce(status({ heartbeatAgeMs: null, zone: null }))
        expect(await readNodeRunnerNote()).toEqual({ kind: 'paired', offline: true, zone: null, zoneRejected: null })
    })

    test('a process that does not hold the lock is not-holder, whatever the heartbeat says', async () => {
        h.get.mockResolvedValueOnce(status({ holder: false, heartbeatAgeMs: null }))
        expect(await readNodeRunnerNote()).toEqual({ kind: 'not-holder' })
    })

    test('no longer paired with the gate open is unpaired, and it wins over not-holder', async () => {
        h.get.mockResolvedValueOnce(status({ paired: false, holder: false }))
        expect(await readNodeRunnerNote()).toEqual({ kind: 'unpaired' })
    })

    test('a closed gate is no-runner and makes no status request', async () => {
        setNodeRunnerGateForTests(false)
        expect(await readNodeRunnerNote()).toEqual({ kind: 'no-runner' })
        expect(h.get).not.toHaveBeenCalled()
    })

    test('a failed or unreadable read is unknown', async () => {
        h.get.mockResolvedValueOnce(null)
        expect(await readNodeRunnerNote()).toEqual({ kind: 'unknown' })
        h.get.mockRejectedValueOnce(new Error('down'))
        expect(await readNodeRunnerNote()).toEqual({ kind: 'unknown' })
    })

    test('a page whose store is not a Node server reads nothing and caches nothing', async () => {
        h.kind = 'tauri'
        expect(await readNodeRunnerNote()).toEqual({ kind: 'not-node' })
        h.kindFails = true
        expect(await readNodeRunnerNote()).toEqual({ kind: 'not-node' })
        expect(h.get).not.toHaveBeenCalled()
        expect(lastNodeRunnerNote()).toBeNull()
        expect(lastNodeRunnerZone()).toBeNull()
    })

    test('a zone this page cannot use gives no zone and keeps the rejected name', async () => {
        h.get.mockResolvedValueOnce(status({ zone: 'Not/AZone' }))
        expect(await readNodeRunnerNote()).toEqual({ kind: 'paired', offline: false, zone: null, zoneRejected: 'Not/AZone' })
        expect(lastNodeRunnerZone()).toBeNull()
    })
})

describe('T4-8 the caches', () => {
    test('the zone cache is set from a paired answer and nulled by unpaired, no-runner and not-holder', async () => {
        h.get.mockResolvedValueOnce(status())
        await readNodeRunnerNote()
        expect(lastNodeRunnerZone()).toBe('Asia/Seoul')
        h.get.mockResolvedValueOnce(status({ paired: false }))
        await readNodeRunnerNote()
        expect(lastNodeRunnerZone()).toBeNull()
        h.get.mockResolvedValueOnce(status())
        await readNodeRunnerNote()
        h.get.mockResolvedValueOnce(status({ holder: false }))
        await readNodeRunnerNote()
        expect(lastNodeRunnerZone()).toBeNull()
        h.get.mockResolvedValueOnce(status())
        await readNodeRunnerNote()
        setNodeRunnerGateForTests(false)
        await readNodeRunnerNote()
        expect(lastNodeRunnerZone()).toBeNull()
        expect(lastNodeRunnerNote()).toEqual({ kind: 'no-runner' })
    })

    test('E5 an unknown answer never replaces the last answered note or its zone', async () => {
        h.get.mockResolvedValueOnce(status())
        await readNodeRunnerNote()
        h.get.mockResolvedValueOnce(null)
        expect(await readNodeRunnerNote()).toEqual({ kind: 'unknown' })
        expect(lastNodeRunnerNote()).toMatchObject({ kind: 'paired' })
        expect(lastNodeRunnerZone()).toBe('Asia/Seoul')
        h.get.mockResolvedValueOnce(status({ holder: false }))
        await readNodeRunnerNote()
        h.get.mockRejectedValueOnce(new Error('down'))
        await readNodeRunnerNote()
        expect(lastNodeRunnerNote()).toEqual({ kind: 'not-holder' })
    })

    test('before any read answered there is no last note', () => {
        expect(lastNodeRunnerNote()).toBeNull()
        expect(lastNodeRunnerZone()).toBeNull()
    })

    test('two overlapping reads leave the later-started answer in both caches, whichever returns last', async () => {
        let releaseFirst: (value: RunnerStatus) => void = () => { }
        h.get.mockImplementationOnce(() => new Promise<RunnerStatus>((resolve) => { releaseFirst = resolve }))
        h.get.mockResolvedValueOnce(status({ zone: 'Europe/Berlin' }))
        const first = readNodeRunnerNote()
        await vi.waitFor(() => expect(h.get).toHaveBeenCalledTimes(1))
        const second = readNodeRunnerNote()
        await second
        expect(lastNodeRunnerZone()).toBe('Europe/Berlin')
        releaseFirst(status({ zone: 'Asia/Seoul' }))
        await first
        expect(lastNodeRunnerZone()).toBe('Europe/Berlin')
        expect(lastNodeRunnerNote()).toMatchObject({ kind: 'paired', zone: 'Europe/Berlin' })
    })
})
