// @vitest-environment node
/**
 * The production wrapper chain of a Tauri session: the session builds its backend on the real `createTauriFilesStore`
 * and wraps it with `trackFlushes`, and the page's committer reaches the batched unit write only through that wrapper. On
 * the desktop command stand-ins, so a pass says nothing about the native command.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = await vi.hoisted(async () => {
    const fs = (await import('src/ts/storage/tests/tauriFsFake')).createFakeTauriFs({ strict: true })
    const fake = await import('src/ts/storage/tests/tauriDesktopFake')
    const desktop = fake.createDesktopInvoke(fs)
    const paths = (await import('src/ts/storage/tests/tauriPathFake')).createFakeTauriPaths()
    const os: { kind: string } = { kind: 'android' }
    const knobs = new Map<string, string>()
    async function invoke(command: string, args?: unknown, options?: { headers?: Record<string, string> }): Promise<unknown> {
        const reply = await desktop.invoke(command, args, options)
        return command === 'write_durable' || command === 'store2_write_top_raw' ? { flushed: true } : reply
    }
    return { fs, desktop, paths, os, knobs, invoke }
})

vi.mock('@tauri-apps/plugin-fs', () => h.fs.module)
vi.mock('@tauri-apps/api/path', () => h.paths.pathModule)
vi.mock('@tauri-apps/api/core', () => ({ ...h.paths.coreModule, invoke: h.invoke }))
vi.mock('@tauri-apps/plugin-os', () => ({ type: () => h.os.kind }))

import { createTauriBackend } from 'src/ts/storage/store2/backend'
import { Store2Session } from 'src/ts/storage/store2/session'
import { createTauriFilesStore } from 'src/ts/storage/store/tauriFilesStore'
import { resetByteTransportForTests } from 'src/ts/storage/tauriByteTransport'
import { PUT_KNOB_KEY } from 'src/ts/storage/tauriStore2Batch'
import { unit, unitKey } from './backendConformance'
import { IMPORT_REPLACES_BASE } from 'src/ts/storage/store2/commit'
import { buildTree, createClock, seedStore, testEnv, treeRequest, treeUnitCount } from './commitFixtures'

const env = testEnv(createClock(), 61)

beforeEach(() => {
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => h.knobs.get(key) ?? null,
        setItem: (key: string, value: string) => { h.knobs.set(key, value) },
        removeItem: (key: string) => { h.knobs.delete(key) },
    })
})

afterEach(() => {
    vi.unstubAllGlobals()
})

async function openSession(os: string, platform: 'windows' | 'posix'): Promise<Store2Session> {
    h.os.kind = os
    h.knobs.clear()
    h.fs.reset()
    h.desktop.reset()
    h.paths.reset()
    h.desktop.chunk.reportFlushes()
    h.fs.setPlatform(platform)
    resetByteTransportForTests()
    const store = createTauriFilesStore({ platform })
    await seedStore(await createTauriBackend(store), env)
    return Store2Session.open(store, { kind: 'tauri', upstreamMainFile: async () => false })
}

describe.each([['android', 'posix'], ['windows', 'windows']] as const)('S1 a Tauri session on %s', (os, platform) => {
    test('its backend reaches putUnits through the flush tracker and one call is one native invoke', async () => {
        const session = await openSession(os, platform)
        const backend = session.backend
        expect(backend).not.toBeNull()
        expect(backend !== null && 'putUnits' in backend).toBe(true)

        h.desktop.commands.length = 0
        const units = [unit(1), unit(2), unit(3)]
        const outcomes = await backend?.putUnits?.(units)

        expect(outcomes).toEqual(units.map(() => ({ status: 'written', flushed: true })))
        expect(h.desktop.commands).toEqual(['put_store2_units_b64'])
        expect([...(h.fs.files.get(unitKey(2)) ?? [])]).toEqual([...units[1].bytes])
    })

    test('S1: a streamed and a bulk commit of 70 units send put_store2_units_b64 and no per-unit existence check', async () => {
        const session = await openSession(os, platform)
        const committer = session.committer
        expect(committer).not.toBeNull()
        if (committer === null || committer.commitStreamed === undefined) {
            throw new Error('The session has no streaming committer.')
        }
        const count = (command: string): number => h.desktop.commands.filter(name => name === command).length

        h.desktop.commands.length = 0
        const streamed = await committer.commitStreamed(await committer.readCommit(), {
            newUnits: treeUnitCount(60),
            label: 'import',
            force: true,
            carry: IMPORT_REPLACES_BASE,
            async build(context) {
                const built = buildTree(60, context, 'streamed')
                for (const unit of built.units) {
                    await context.put(unit)
                }
                return { units: [], manifest: built.manifest }
            },
        })
        expect(streamed.status).toBe('committed')
        expect(count('put_store2_units_b64')).toBe(2)
        expect(count('app_fs_exists')).toBeLessThan(10)

        h.desktop.commands.length = 0
        const bulk = await committer.commit(await committer.readCommit(), treeRequest(69, { label: 'import' }))
        expect(bulk.status).toBe('committed')
        expect(bulk.status === 'committed' && bulk.mode).toBe('bulk')
        expect(count('put_store2_units_b64')).toBe(2)
        expect(count('app_fs_exists')).toBeLessThan(10)
    })

    test('with the measurement knob off at open, the session backend has no putUnits', async () => {
        h.knobs.set(PUT_KNOB_KEY, 'off')
        h.os.kind = os
        h.fs.reset()
        h.desktop.reset()
        h.paths.reset()
        h.desktop.chunk.reportFlushes()
        h.fs.setPlatform(platform)
        resetByteTransportForTests()
        const store = createTauriFilesStore({ platform })
        await seedStore(await createTauriBackend(store), env)
        const session = await Store2Session.open(store, { kind: 'tauri', upstreamMainFile: async () => false })

        expect(session.backend).not.toBeNull()
        expect(session.backend !== null && 'putUnits' in session.backend).toBe(false)
    })
})
