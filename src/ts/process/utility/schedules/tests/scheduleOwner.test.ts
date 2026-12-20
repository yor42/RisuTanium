/**
 * T9: the page's schedule owner: the host from the transport kind, one random incarnation and instance per page load, and ids
 * that need no `randomUUID`. The mutants "the ids come from randomUUID" and "the host ignores the transport" turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const rig = vi.hoisted(() => ({ kind: 'android' as 'android' | 'desktop' | 'other', asked: 0, failNext: false }))

vi.mock('src/ts/storage/tauriByteTransport', () => ({
    transportKind: () => {
        rig.asked++
        if (rig.failNext) {
            rig.failNext = false
            throw new Error('transport down')
        }
        return rig.kind
    },
}))
vi.mock('src/ts/storage/store/appStore', () => ({
    AppStoreUnavailableError: class extends Error { }, getAppStore: async () => { throw new Error('unused') }, getAppStoreKind: async () => 'tauri',
}))

beforeEach(() => {
    vi.resetModules()
    rig.asked = 0
    rig.kind = 'android'
    rig.failNext = false
})

afterEach(() => {
    vi.unstubAllGlobals()
})

async function registry() {
    return await import('../scheduleClaimRegistry')
}

describe('pageScheduleOwner', () => {
    test.each<['android' | 'desktop' | 'other', string]>([['android', 'page'], ['desktop', 'desktop'], ['other', 'node']])(
        'the %s transport is the %s host', async (kind, host) => {
            rig.kind = kind
            const { pageScheduleOwner } = await registry()
            expect((await pageScheduleOwner()).host).toBe(host)
        },
    )

    test('the ids are 128-bit hex, differ from each other and stay the same for a page load', async () => {
        const { pageScheduleOwner } = await registry()
        const first = await pageScheduleOwner()
        expect(first.incarnation).toMatch(/^[0-9a-f]{32}$/)
        expect(first.instance).toMatch(/^[0-9a-f]{32}$/)
        expect(first.incarnation).not.toBe(first.instance)
        expect(await pageScheduleOwner()).toBe(first)
    })

    test('a new page load has new ids', async () => {
        const first = await (await registry()).pageScheduleOwner()
        vi.resetModules()
        const second = await (await registry()).pageScheduleOwner()
        expect(second.incarnation).not.toBe(first.incarnation)
        expect(second.instance).not.toBe(first.instance)
    })

    test('A1-T1 a failed owner build is not kept: the next call builds the owner again', async () => {
        rig.failNext = true
        const { pageScheduleOwner } = await registry()
        await expect(pageScheduleOwner()).rejects.toThrow('transport down')
        const owner = await pageScheduleOwner()
        expect(owner.incarnation).toMatch(/^[0-9a-f]{32}$/)
        expect(await pageScheduleOwner()).toBe(owner)
    })

    test('it works where randomUUID is missing, and the transport is asked only when the owner is', async () => {
        const source = globalThis.crypto
        vi.stubGlobal('crypto', { getRandomValues: source.getRandomValues.bind(source) })
        const { pageScheduleOwner } = await registry()
        expect(rig.asked).toBe(0)
        const owner = await pageScheduleOwner()
        expect(owner.incarnation).toMatch(/^[0-9a-f]{32}$/)
        expect(rig.asked).toBe(1)
    })
})
