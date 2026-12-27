/**
 * Where the requests of a scheduled run's picked servers may go, on the desktop app and on a Node page.
 *
 * Real: the object, the address checks, the transport, `MCPClient`, the record writers. MOCKED: the platform flags, the two
 * permission stores, the fetch that stands in for the native and server routes, the vault, the alert and global API modules.
 */
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../../storage/database.svelte'

vi.mock(import('../../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selectedCharID: writable(-1), selIdState: { selId: -1 } } as typeof import('../../../../stores.svelte')
})

const h = vi.hoisted(() => ({ tauri: false, privateProxy: false, appWide: false, own: false, fail: false, asked: [] as string[] }))

vi.mock('../../../../platform', () => ({ get isTauri() { return h.tauri }, get isNodeServer() { return !h.tauri } }))
vi.mock('../../../../network/privateNetworkConsent', () => ({
    getAllowPrivate: async () => {
        h.asked.push('app-wide')
        if (h.fail) {
            throw new Error('unreadable')
        }
        return h.appWide
    },
}))
vi.mock('../../../../network/mcpServerNetworkConsent', () => ({
    hasServerLanConsent: async (id: string, url: string) => {
        h.asked.push(`own ${id} ${new URL(url).origin}`)
        return h.own
    },
}))
// On the desktop page the capability read answers null; a Node page has its server's.
vi.mock(import('../../../../network/untrustedFetch'), async (importOriginal) => ({
    ...await importOriginal(),
    nodeLibraryCaps: async () => (h.tauri ? null : { ok: true, workspace: true, libraryProxy: true, privateProxy: h.privateProxy, scheduleRunner: false, serverClockOffset: 0, workspaceUndo: 'default' }),
    nodeLibraryAvailable: async () => !h.tauri,
}))
vi.mock('../../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../../../skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('../../../../globalApi.svelte', () => ({
    fetchNative: vi.fn(), globalFetch: vi.fn(), openURL: vi.fn(),
    addFetchLog: vi.fn(() => ({ success: true, response: '' })),
    fetchLogRedactor: () => (_field: string, text: string) => text,
}))
vi.mock('../../../../alert', () => ({ alertInput: vi.fn(async () => ''), alertError: vi.fn(), waitUnreadNotice: vi.fn(async () => {}), alertConfirm: vi.fn(async () => false) }))
vi.mock('../../../../util', () => ({ sleep: async () => {} }))
vi.mock('../../../../storage/tauriByteTransport', () => ({ isAndroidTransport: () => false }))

import { DBState } from '../../../../stores.svelte'
import { NativeDestinationError, type libraryNativeFetch } from '../../../../network/untrustedFetch'
import { createRunServices, type RunServices } from '../runServices'
import type { ScheduleArmAuth } from '../scheduleState'
import { addHttp, armOf, connectionKey, fetchSeam, originOf, resetWire, streamable, urlOf, wire } from './runServicesRig'

const LAN = 'http://192.168.1.5'
let controller: AbortController
let current: ScheduleArmAuth | null
let made: RunServices[]
let policies: boolean[]

/** The native route: a private address goes out only when the request's own policy allows it. */
const route = (async (url: string, arg: Parameters<typeof libraryNativeFetch>[1], policy: Parameters<typeof libraryNativeFetch>[2]) => {
    policies.push(policy.allowPrivate)
    if (url.startsWith(LAN) && !policy.allowPrivate) {
        throw new NativeDestinationError('blocked-private', '192.168.1.5', 'refused')
    }
    return await fetchSeam(url, arg, policy)
}) as typeof libraryNativeFetch

function make(): RunServices {
    const services = createRunServices(controller.signal, { fetch: route, connectionKey })
    services.sync(current)
    made.push(services)
    return services
}

const open = async (services: RunServices) => (await services.open(async () => current)).map((entry) => entry.name)
const whyOf = (services: RunServices) => services.report()?.servers[0].why

function serveLan(): void {
    addHttp('lan', 'Lan', { url: `${LAN}/mcp` })
    wire.handlers.set(LAN, streamable())
    current = armOf('lan')
}

beforeEach(() => {
    DBState.db = {} as unknown as Database
    resetWire()
    Object.assign(h, { tauri: true, privateProxy: false, appWide: false, own: false, fail: false, asked: [] })
    controller = new AbortController()
    current = null
    made = []
    policies = []
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    for (const services of made) {
        services.close()
    }
    vi.restoreAllMocks()
})

describe('T6: the desktop app', () => {
    test('a public address works with no Node capabilities, and stays private-blocked in its policy', async () => {
        addHttp('one', 'First')
        wire.handlers.set(originOf('one'), streamable())
        current = armOf('one')

        const services = make()

        expect(await open(services)).toEqual(['a_tool'])
        expect(policies.length).toBeGreaterThan(0)
        expect(policies.every((allowed) => allowed === false)).toBe(true)
    })

    test('a private address with no permission is refused before anything is sent', async () => {
        serveLan()
        const services = make()

        expect(await open(services)).toEqual([])
        expect(whyOf(services)).toBe('private-address')
        expect(wire.calls).toEqual([])
    })

    test.each([['the server\'s own permission', 'own'], ['the app-wide switch', 'appWide']] as const)('a private address works with %s', async (_label, flag) => {
        h[flag] = true
        serveLan()
        const services = make()

        expect(await open(services)).toEqual(['a_tool'])
        expect(policies.every((allowed) => allowed === true)).toBe(true)
    })

    test('the server\'s permission is asked for that server\'s own address', async () => {
        h.own = true
        serveLan()
        await open(make())

        expect(h.asked).toContain(`own lan ${LAN}`)
    })

    test('a permission removed during the run refuses the next request', async () => {
        h.own = true
        serveLan()
        const services = make()
        expect(await open(services)).toEqual(['a_tool'])
        const sent = wire.calls.length

        h.own = false
        const answer = await services.call(urlOf('lan'), 'a_tool', {})

        expect(answer.outcome).toBe('refused')
        expect(wire.calls.length).toBe(sent)
        expect(whyOf(services)).toBe('private-address')
    })

    test('a permission that cannot be read is no', async () => {
        h.fail = true
        h.own = true
        serveLan()
        const services = make()

        expect(await open(services)).toEqual([])
        expect(whyOf(services)).toBe('private-address')
    })
})

describe('T7: a Node page', () => {
    test.each([[true, 'open'], [false, 'refused']] as const)('privateProxy %s alone decides, and the page permissions are never read', async (proxy, outcome) => {
        h.tauri = false
        h.privateProxy = proxy
        h.appWide = true
        h.own = true
        serveLan()
        const services = make()

        const tools = await open(services)

        expect(tools.length > 0).toBe(outcome === 'open')
        expect(h.asked).toEqual([])
        if (outcome === 'open') {
            expect(wire.calls.length).toBeGreaterThan(0)
        }
    })
})
