// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore } from '../../../files/tests/memoryByteStore'

const rig = vi.hoisted(() => ({ store: null as unknown }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => 'tauri',
    }
})
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/process/utility/assistants/assistantLifecycle', () => ({ assistantLabel: () => 'Assistant' }))
vi.mock('src/ts/process/utility/assistants/assistantModel', () => ({ findAssistant: () => undefined }))

import {
    changeDefault, confirmLines, connectionEditConfirms, profileEditConfirm, routeConfirm, type RouteConfirm,
} from 'src/ts/manager/voiceEdits'
import { language } from 'src/lang'
import { previewAdapterChange } from '../capabilityPreview'
import * as voiceApi from '../voiceUiEntry'
import {
    NO_ROUTE, buildVoiceAdapter, mergeSettings, needsConfirm, profileRate, readServerSettings, requestOptions, routeSnapshot,
    type BuildSeams, type BuiltVoice,
} from '../voiceAdapters'
import { resetVoiceEventsForTests } from '../voiceEvents'
import { resolveProfile } from '../voiceResolve'
import { getVoiceSnapshot, resetVoiceStoreForTests, upsertConnection, upsertProfile } from '../voiceStore'
import type { NativeHost, NativeUtterance, NativeVoice } from '../adapters/nativeSpeech'
import { cancelTTSPlayback } from '../../../ttsPlayback'

/** Voice-file fixtures are written by the real writers over a memory byte store, then read back through the resolver. */
const SERVER_A = { baseUrl: 'http://192.168.1.21:8880/v1', model: 'tts-1', format: 'mp3', allowPrivate: true }
const SERVER_B = { baseUrl: 'http://192.168.1.20:8880/v1', model: 'tts-1', format: 'mp3', allowPrivate: false }

const NATIVE_HOST: NativeHost = {
    synth: { getVoices: () => [], speak: () => {}, cancel: () => {} },
    Utterance: class { text: string; voice = null; lang = ''; rate = 1; pitch = 1; onend = null; onerror = null; constructor(text: string) { this.text = text } },
}

async function seed(): Promise<void> {
    await upsertConnection('dev', { adapter: 'device-speech' })
    await upsertConnection('a', { adapter: 'openai-speech', settings: SERVER_A })
    await upsertConnection('b', { adapter: 'openai-speech', settings: SERVER_B })
    await upsertProfile('pdev', { connectionId: 'dev', voice: 'Alex', language: 'en-US', settings: { rate: 1.5, future: [1] } })
    await upsertProfile('pa', { connectionId: 'a', voice: 'nova', language: 'en-US', settings: { rate: 1.5 } })
    await upsertProfile('pb', { connectionId: 'b', voice: 'nova' })
}

function built(profileId: string, env = { inApp: false, nodePage: false }, seams: BuildSeams = {}): BuiltVoice {
    const resolved = resolveProfile(profileId, getVoiceSnapshot())
    if (resolved.ok === false) throw new Error(`fixture: ${resolved.reason}`)
    return buildVoiceAdapter(resolved.profile, resolved.connection, env, seams)
}

beforeEach(async () => {
    rig.store = createMemoryByteStore()
    resetVoiceStoreForTests()
    resetVoiceEventsForTests()
    await seed()
})

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('buildVoiceAdapter (T-A1, T-A2)', () => {
    it('T-A1: a device profile builds a native adapter with no destination and no private enforcement', () => {
        const result = built('pdev', { inApp: true, nodePage: false }, { native: { host: () => NATIVE_HOST } })
        if (!result.ok) throw new Error('not built')
        expect(result.caps.output).toBe('native')
        expect(result.caps.availability).toBe('available')
        expect(result.snapshot).toMatchObject({ destination: null, voiceId: 'Alex', privateEnforcement: 'none', options: { rate: 1.5, locale: 'en-US' } })
    })

    it('T-A1: a server profile builds a keyless clip adapter whose snapshot names the origin and the enforcement', () => {
        const page = built('pa', { inApp: false, nodePage: false })
        const app = built('pa', { inApp: true, nodePage: false })
        if (!page.ok || !app.ok) throw new Error('not built')
        expect(page.caps.output).toBe('clip')
        expect(page.snapshot.destination).toBe('http://192.168.1.21:8880')
        expect(page.snapshot.voiceId).toBe('nova')
        expect(page.snapshot.privateEnforcement).toBe('literal-only')
        expect(app.snapshot.privateEnforcement).toBe('native')
    })

    it('T-A1: every unusable connection is refused with its reason and is never used anonymously', async () => {
        await upsertConnection('keyed', { adapter: 'openai-speech', settings: SERVER_A, credentialRef: 'secret-ref-1' })
        await upsertProfile('pkeyed', { connectionId: 'keyed', voice: 'nova' })
        await upsertConnection('future', { adapter: 'someone-else' })
        await upsertProfile('pfuture', { connectionId: 'future' })
        await upsertConnection('nosettings', { adapter: 'openai-speech' })
        await upsertProfile('pnosettings', { connectionId: 'nosettings', voice: 'nova' })
        await upsertProfile('pnovoice', { connectionId: 'a' })
        await upsertConnection('badurl', { adapter: 'openai-speech', settings: { ...SERVER_A, baseUrl: 'ftp://tts.example.com/v1' } })
        await upsertProfile('pbadurl', { connectionId: 'badurl', voice: 'nova' })
        const reason = (id: string): string => {
            const result = built(id)
            return result.ok === false ? result.reason : 'built'
        }
        expect(reason('pkeyed')).toBe('needs-key')
        expect(reason('pfuture')).toBe('unknown-adapter')
        expect(reason('pnosettings')).toBe('settings')
        expect(reason('pnovoice')).toBe('settings')
        expect(reason('pbadurl')).toBe('endpoint')
    })

    it('T-A1: the request carries no Authorization header', async () => {
        const headers: Array<Record<string, string>> = []
        const result = built('pa', { inApp: false, nodePage: false }, {
            clip: {
                transport: async (_url: string, request: { headers: Record<string, string> }) => {
                    headers.push(request.headers)
                    return new Response(new Uint8Array([1]), { headers: { 'content-type': 'audio/mpeg' } })
                },
            },
        })
        if (!result.ok) throw new Error('not built')
        expect((await result.adapter.start({ text: 'Hi.' }, new AbortController().signal)).ok).toBe(true)
        expect(Object.keys(headers[0]).map((name) => name.toLowerCase())).not.toContain('authorization')
    })

    it('T-A2: a request carries the rate and language only where the adapter supports them', () => {
        const device = built('pdev', { inApp: false, nodePage: false }, { native: { host: () => NATIVE_HOST } })
        const server = built('pa')
        if (!device.ok || !server.ok) throw new Error('not built')
        const resolvedDevice = resolveProfile('pdev', getVoiceSnapshot())
        const resolvedServer = resolveProfile('pa', getVoiceSnapshot())
        if (!resolvedDevice.ok || !resolvedServer.ok) throw new Error('fixture')
        expect(requestOptions(resolvedDevice.profile, device.caps)).toEqual({ rate: 1.5, locale: 'en-US' })
        expect(requestOptions(resolvedServer.profile, server.caps)).toEqual({})
    })
})

describe('allowPrivate comes only from the connection being built (T-A3)', () => {
    it('T-A3: through the real transport selection, B refuses a private literal and A sends it', async () => {
        const fetchStub = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'audio/mpeg' } }))
        vi.stubGlobal('window', {})
        vi.stubGlobal('fetch', fetchStub)
        const b = built('pb')
        const a = built('pa')
        if (!a.ok || !b.ok) throw new Error('not built')
        const refused = await b.adapter.start({ text: 'Hi.' }, new AbortController().signal)
        expect(!refused.ok && refused.failure.kind).toBe('blocked-private')
        expect(fetchStub).not.toHaveBeenCalled()
        const sent = await a.adapter.start({ text: 'Hi.' }, new AbortController().signal)
        expect(sent.ok).toBe(true)
        expect(fetchStub).toHaveBeenCalledTimes(1)
        const refusedAgain = await b.adapter.start({ text: 'Hi.' }, new AbortController().signal)
        expect(!refusedAgain.ok && refusedAgain.failure.kind).toBe('blocked-private')
        expect(fetchStub).toHaveBeenCalledTimes(1)
    })

    it('T-A3: mergeSettings keeps an unknown member and removes a null one', () => {
        expect(mergeSettings({ rate: 1, future: { deep: [1] } }, { rate: 1.25 })).toEqual({ rate: 1.25, future: { deep: [1] } })
        expect(mergeSettings({ rate: 1, future: 2 }, { rate: null })).toEqual({ future: 2 })
        expect(mergeSettings({ rate: 1 }, { rate: null })).toBeNull()
        expect(mergeSettings(undefined, { rate: 1.5 })).toEqual({ rate: 1.5 })
        expect(mergeSettings('not an object', { rate: 1.5 })).toEqual({ rate: 1.5 })
    })

    it('reads the connection settings strictly and the rate within its range', () => {
        expect(readServerSettings(SERVER_A)).toEqual(SERVER_A)
        expect(readServerSettings({ ...SERVER_A, allowPrivate: 'yes' })).toBeNull()
        expect(readServerSettings({ ...SERVER_A, format: 'ogg' })).toBeNull()
        expect(readServerSettings({ baseUrl: 'http://x', model: 'm', format: 'mp3' })).toBeNull()
        expect(readServerSettings(undefined)).toBeNull()
        expect(readServerSettings([1])).toBeNull()
        expect(profileRate({ connectionId: 'c', settings: { rate: 2 } })).toBe(2)
        expect(profileRate({ connectionId: 'c', settings: { rate: 2.5 } })).toBeNull()
        expect(profileRate({ connectionId: 'c', settings: { rate: 0.4 } })).toBeNull()
        expect(profileRate({ connectionId: 'c', settings: { rate: '1' } })).toBeNull()
        expect(profileRate({ connectionId: 'c' })).toBeNull()
    })
})

describe('route snapshots and when a switch asks first (T-A4)', () => {
    const env = { inApp: true, nodePage: false }
    const seams = { native: { host: () => NATIVE_HOST } }
    const snap = (id: string | null) => routeSnapshot(getVoiceSnapshot(), id, env, seams)

    it('T-A4: from no route, a network target needs a confirm and a device target does not', () => {
        const toServer = previewAdapterChange(NO_ROUTE, snap('pa'))
        expect(toServer.confirm.network).toBe(true)
        expect(toServer.confirm.destination).toBeDefined()
        expect(needsConfirm(toServer, 'route')).toBe(true)
        expect(needsConfirm(toServer, 'adapter')).toBe(true)
        expect(needsConfirm(previewAdapterChange(NO_ROUTE, snap('pdev')), 'route')).toBe(false)
    })

    it('T-A4: a missing, broken or unset profile is NO_ROUTE', () => {
        expect(snap(null)).toBe(NO_ROUTE)
        expect(snap('missing')).toBe(NO_ROUTE)
    })

    it('T-A4: moving to device speech never confirms a route; a loopback server confirms by its destination', async () => {
        expect(needsConfirm(previewAdapterChange(snap('pa'), snap('pdev')), 'route')).toBe(false)
        await upsertConnection('loop', { adapter: 'openai-speech', settings: { ...SERVER_A, baseUrl: 'http://127.0.0.1:8880/v1' } })
        await upsertProfile('ploop', { connectionId: 'loop', voice: 'nova' })
        const toLoop = previewAdapterChange(snap('pdev'), snap('ploop'))
        expect(toLoop.confirm.network).toBeUndefined()
        expect(needsConfirm(toLoop, 'route')).toBe(true)
    })

    it('T-A4: an adapter change also confirms for dropped options; an unchanged route confirms nothing', async () => {
        await upsertConnection('b2', { adapter: 'openai-speech', settings: SERVER_B })
        await upsertProfile('pb2', { connectionId: 'b2', voice: 'nova', language: 'en-US' })
        const dropsLocale = previewAdapterChange(snap('pdev'), snap('pb2'))
        expect(dropsLocale.dropped.length).toBeGreaterThan(0)
        const sameOrigin = previewAdapterChange(snap('pb'), snap('pb2'))
        expect(sameOrigin.dropped).toEqual([])
        expect(needsConfirm(dropsLocale, 'adapter')).toBe(true)
        const languageOnly = { ...previewAdapterChange(snap('pb2'), snap('pb')), confirm: {} }
        expect(needsConfirm(languageOnly, 'route')).toBe(false)
        expect(needsConfirm(languageOnly, 'adapter')).toBe(true)
        expect(needsConfirm(sameOrigin, 'adapter')).toBe(false)
        expect(needsConfirm(sameOrigin, 'route')).toBe(false)
    })
})

describe('the route of a speech connection on a Node page (T11, T17)', () => {
    const page = { inApp: false, nodePage: true }
    const settings = { baseUrl: 'http://127.0.0.1:8880/v1', model: 'tts-1', format: 'mp3', allowPrivate: false }

    async function seedServer(route: string | null): Promise<void> {
        await upsertConnection('r', { adapter: 'openai-speech', settings: mergeSettings(undefined, { ...settings, route }) })
        await upsertProfile('pr', { connectionId: 'r', voice: 'nova' })
    }

    it('T11b: in the app the server route is ignored, and on a Node page it is a network route', async () => {
        await seedServer('server')
        const app = built('pr', { inApp: true, nodePage: true })
        const node = built('pr', page)
        const browser = built('pr', { inApp: false, nodePage: false })
        if (!app.ok || !node.ok || !browser.ok) throw new Error('not built')
        expect(app.caps.locality).toBe('device')
        expect(node.caps.locality).toBe('network')
        expect(browser.caps.locality).toBe('device')
    })

    it('T17: the form\'s patch writes the route into a version 1 file that keeps the released members', async () => {
        await seedServer('server')
        const raw = getVoiceSnapshot().raw as { v: number, connections: Record<string, { adapter: string, settings: Record<string, unknown> }> }
        expect(raw.v).toBe(1)
        const stored = raw.connections.r
        expect(stored.adapter).toBe('openai-speech')
        expect(stored.settings.route).toBe('server')
        expect(typeof stored.settings.baseUrl).toBe('string')
        expect(typeof stored.settings.model).toBe('string')
        expect(typeof stored.settings.format).toBe('string')
        expect(typeof stored.settings.allowPrivate).toBe('boolean')
    })
})

describe('which changes of the sender ask first on a Node page (T13)', () => {
    const env = { inApp: false, nodePage: true }
    const LOOP = 'http://127.0.0.1:8880/v1'
    const PUBLIC = 'https://tts.example.com/v1'
    const originOf = (address: string) => new URL(address).origin

    const settingsOf = (baseUrl: string, route?: string) => ({ baseUrl, model: 'tts-1', format: 'mp3', allowPrivate: true, ...(route === undefined ? {} : { route }) })
    const serverPatch = (baseUrl: string, route?: string) => ({ adapter: 'openai-speech', settings: settingsOf(baseUrl, route) })

    /** A speech server connection and one voice on it, named or not. */
    async function seedServer(id: string, baseUrl: string, route?: string, voice?: string): Promise<void> {
        await upsertConnection(id, serverPatch(baseUrl, route))
        await upsertProfile(`p-${id}`, { connectionId: id, ...(voice === undefined ? {} : { voice }) })
    }

    const sendersOf = (confirms: readonly RouteConfirm[]) => confirms.map((confirm) => confirm.sender)
    const sender = (by: 'server' | 'browser', baseUrl: string) => ({ by, origin: originOf(baseUrl), loopback: baseUrl === LOOP })

    const DIRECTIONS = [
        ['the browser to the server', undefined, 'server', 'server'],
        ['the server to the browser', 'server', undefined, 'browser'],
    ] as const

    describe.each([['named', 'nova'], ['without a voice name', undefined]] as const)('(a, b) a voice %s', (_name, voice) => {
        describe.each([['a loopback address', LOOP], ['a public address', PUBLIC]])('at %s', (_address, baseUrl) => {
            it.each(DIRECTIONS)('asks on a change from %s', async (_direction, from, to, by) => {
                await seedServer('r', baseUrl, from, voice)
                const confirms = connectionEditConfirms(voiceApi, getVoiceSnapshot(), 'r', serverPatch(baseUrl, to === 'server' ? 'server' : undefined), env)
                expect(sendersOf(confirms)).toEqual([sender(by, baseUrl)])
            })
        })
    })

    it('(c) asks when a device connection in use becomes a speech server', async () => {
        await upsertConnection('d', { adapter: 'device-speech' })
        await upsertProfile('pd', { connectionId: 'd' })
        const confirms = connectionEditConfirms(voiceApi, getVoiceSnapshot(), 'd', serverPatch(LOOP, 'server'), env)
        expect(sendersOf(confirms)).toEqual([sender('server', LOOP)])
    })

    it('(d) asks when the address of a voice without a name changes', async () => {
        await seedServer('r', PUBLIC)
        const confirms = connectionEditConfirms(voiceApi, getVoiceSnapshot(), 'r', serverPatch('https://other.example.com/v1'), env)
        expect(sendersOf(confirms)).toEqual([sender('browser', 'https://other.example.com/v1')])
    })

    it('(e) asks on a switch to a server voice without a name, from no voice', async () => {
        await seedServer('r', PUBLIC, 'server')
        expect(routeConfirm(voiceApi, getVoiceSnapshot(), null, 'p-r', env)?.sender).toEqual(sender('server', PUBLIC))
    })

    it('(e) asks on a switch to a server voice without a name, from a device voice', async () => {
        await upsertConnection('d', { adapter: 'device-speech' })
        await upsertProfile('pd', { connectionId: 'd' })
        await seedServer('r', PUBLIC, 'server')
        expect(routeConfirm(voiceApi, getVoiceSnapshot(), 'pd', 'p-r', env)?.sender).toEqual(sender('server', PUBLIC))
    })

    it('(e) asks before the device default becomes a server voice without a name', async () => {
        await seedServer('r', PUBLIC, 'server')
        const change = await changeDefault(voiceApi, 'p-r', env, false)
        expect(change.kind).toBe('confirm')
        expect(change.kind === 'confirm' && change.confirm.sender).toEqual(sender('server', PUBLIC))
    })

    it('(f) asks on a switch between connections with one address and different routes', async () => {
        await seedServer('one', PUBLIC, undefined, 'nova')
        await seedServer('two', PUBLIC, 'server', 'nova')
        expect(routeConfirm(voiceApi, getVoiceSnapshot(), 'p-one', 'p-two', env)?.sender).toEqual(sender('server', PUBLIC))
    })

    it('(f) asks when a voice moves between connections with one address and different routes', async () => {
        await seedServer('one', PUBLIC, undefined, 'nova')
        await seedServer('two', PUBLIC, 'server', 'nova')
        expect(profileEditConfirm(voiceApi, getVoiceSnapshot(), 'p-one', { connectionId: 'two' }, env)?.sender).toEqual(sender('server', PUBLIC))
    })

    it('N2: a confirm shown for another reason still names the sender that stays the same', async () => {
        await seedServer('one', PUBLIC, 'server', 'nova')
        await seedServer('two', PUBLIC, 'server', 'nova')
        await upsertProfile('p-one', { connectionId: 'one', voice: 'nova', language: 'en-US' })
        expect(profileEditConfirm(voiceApi, getVoiceSnapshot(), 'p-one', { connectionId: 'two' }, env)?.sender).toEqual(sender('server', PUBLIC))
    })

    it('T13g a: no confirm for a connection no voice uses', async () => {
        await upsertConnection('r', serverPatch(PUBLIC))
        expect(connectionEditConfirms(voiceApi, getVoiceSnapshot(), 'r', serverPatch(PUBLIC, 'server'), env)).toEqual([])
    })

    it('T13g b: once the route change is saved, naming the voice needs no confirm', async () => {
        await seedServer('r', PUBLIC)
        await upsertConnection('r', serverPatch(PUBLIC, 'server'))
        expect(profileEditConfirm(voiceApi, getVoiceSnapshot(), 'p-r', { voice: 'nova' }, env)).toBeNull()
    })

    it('T13g d: an edit that keeps the sender and the address adds no confirm', async () => {
        await seedServer('r', PUBLIC, 'server', 'nova')
        await seedServer('s', PUBLIC, 'server', 'nova')
        const patch = { adapter: 'openai-speech', settings: { ...settingsOf(PUBLIC, 'server'), model: 'other' } }
        expect(connectionEditConfirms(voiceApi, getVoiceSnapshot(), 'r', patch, env)).toEqual([])
        expect(routeConfirm(voiceApi, getVoiceSnapshot(), 'p-r', 'p-s', env)).toBeNull()
        expect(profileEditConfirm(voiceApi, getVoiceSnapshot(), 'p-r', { connectionId: 's' }, env)).toBeNull()
    })
})

describe.each([['in the app', { inApp: true, nodePage: false }], ['on a plain web page', { inApp: false, nodePage: false }]])('which changes ask first for a server voice without a voice name, %s', (_where, env) => {
    const LOOP = 'http://127.0.0.1:8880/v1'
    const PUBLIC = 'https://tts.example.com/v1'
    const OTHER = 'https://other.example.com/v1'
    const originOf = (address: string) => new URL(address).origin
    const text = () => language.utility.voice
    const serverPatch = (baseUrl: string, route?: string) => ({ adapter: 'openai-speech', settings: { baseUrl, model: 'tts-1', format: 'mp3', allowPrivate: true, ...(route === undefined ? {} : { route }) } })
    async function seedServer(id: string, baseUrl: string, route?: string, voice?: string): Promise<void> {
        await upsertConnection(id, serverPatch(baseUrl, route))
        await upsertProfile(`p-${id}`, { connectionId: id, ...(voice === undefined ? {} : { voice }) })
    }
    async function seedDevice(profile: object = {}): Promise<void> {
        await upsertConnection('d', { adapter: 'device-speech' })
        await upsertProfile('pd', { connectionId: 'd', ...profile })
    }
    const edit = (id: string, patch: Record<string, unknown>) => confirmLines(connectionEditConfirms(voiceApi, getVoiceSnapshot(), id, patch, env), 'adapter')
    const pick = (from: string | null, to: string) => { const c = routeConfirm(voiceApi, getVoiceSnapshot(), from, to, env); return c === null ? null : confirmLines([c], 'route') }

    it.each([PUBLIC, LOOP])('R: asks, naming the server, when a device connection in use becomes a speech server at %s', async (address) => {
        await seedDevice()
        expect(edit('d', serverPatch(address))).toEqual([text().confirmNetwork(originOf(address))])
    })
    it('R: a voice with a rate and a language is told the server before what would be lost', async () => {
        await seedDevice({ settings: { rate: 1.2 }, language: 'en-US' })
        const lines = edit('d', serverPatch(PUBLIC))
        expect(lines).toHaveLength(3)
        expect(lines[0]).toBe(text().confirmNetwork(originOf(PUBLIC)))
    })
    it('R: asks when the address changes to another origin', async () => {
        await seedServer('n', PUBLIC)
        expect(edit('n', serverPatch(OTHER))).toEqual([text().confirmNetwork(originOf(OTHER))])
    })
    it.each([['no voice', null], ['a device voice', 'pd'], ['a named voice on another server', 'p-o']])('R: asks on a pick from %s', async (_from, from) => {
        await seedDevice()
        await seedServer('n', PUBLIC)
        await seedServer('o', OTHER, undefined, 'nova')
        expect(pick(from, 'p-n')).toEqual([text().confirmNetwork(originOf(PUBLIC))])
    })
    it('R: asks before the voice becomes the device default', async () => {
        await seedServer('n', PUBLIC)
        const change = await changeDefault(voiceApi, 'p-n', env, false)
        expect(change.kind === 'confirm' && confirmLines([change.confirm], 'route')).toEqual([text().confirmNetwork(originOf(PUBLIC))])
    })
    it('G: naming a voice whose connection is already a speech server asks nothing', async () => {
        await seedServer('n', PUBLIC)
        expect(profileEditConfirm(voiceApi, getVoiceSnapshot(), 'p-n', { voice: 'nova' }, env)).toBeNull()
    })
    it('G: a difference in the stored route alone asks nothing', async () => {
        await seedServer('n', PUBLIC)
        await seedServer('m', PUBLIC, 'server')
        await seedServer('r', PUBLIC, undefined, 'nova')
        await seedServer('s', PUBLIC, 'server', 'nova')
        expect(edit('n', serverPatch(PUBLIC, 'server'))).toEqual([])
        expect(edit('r', serverPatch(PUBLIC, 'server'))).toEqual([])
        expect(pick('p-n', 'p-m')).toBeNull()
        expect(pick('p-r', 'p-s')).toBeNull()
        expect(profileEditConfirm(voiceApi, getVoiceSnapshot(), 'p-r', { connectionId: 's' }, env)).toBeNull()
    })
    it('G: a pick or an edit that keeps the origin asks nothing', async () => {
        await seedDevice()
        await seedServer('n', PUBLIC)
        await seedServer('m', PUBLIC)
        expect(pick('p-n', 'p-m')).toBeNull()
        expect(edit('n', serverPatch('https://tts.example.com/v2'))).toEqual([])
        expect(pick('p-n', 'pd')).toBeNull()
    })
    it('G: a confirm for a named voice keeps its lines', async () => {
        await seedDevice({ voice: 'Alex' })
        await seedServer('n', LOOP, undefined, 'nova')
        expect(edit('d', serverPatch(LOOP))).toEqual([text().confirmDestination(text().placeDevice, originOf(LOOP)), text().confirmVoiceReset])
        expect(pick(null, 'p-n')).toEqual([text().confirmDestination(text().placeDevice, originOf(LOOP))])
        expect(edit('n', serverPatch(PUBLIC))).toEqual([text().confirmNetwork(originOf(PUBLIC)), text().confirmDestination(originOf(LOOP), originOf(PUBLIC)), text().confirmOffDevice, text().confirmVoiceReset])
    })
    it('G: a pick from an unnamed voice to a named voice on the same server still asks', async () => {
        await seedServer('n', PUBLIC)
        await seedServer('m', PUBLIC, undefined, 'nova')
        expect(pick('p-n', 'p-m')).toEqual([text().confirmNetwork(originOf(PUBLIC)), text().confirmDestination(text().placeDevice, originOf(PUBLIC))])
    })

    it('R: a pick between two loopback servers does not say that speech leaves the device', async () => {
        const next = 'http://127.0.0.1:9000/v1'
        await seedServer('n', LOOP, undefined, 'nova')
        await seedServer('m', next)
        expect(pick('p-n', 'p-m')).toEqual([text().confirmNetwork(originOf(next))])
    })
})

describe('a device voice this browser lacks on a Node page (T18 to T22)', () => {
    const KEY = 'risutanium.speech.browserVoices.v1'
    const page = { inApp: false, nodePage: true }

    class Spoken implements NativeUtterance {
        voice: NativeVoice | null = null
        lang = ''
        rate = 1
        pitch = 1
        onend: (() => void) | null = null
        onerror: ((event: { error?: string }) => void) | null = null
        constructor(public text: string) {}
    }

    /** A device whose listed voices are `names`; `arrive` replaces the list and announces it. */
    function device(names: Array<string | NativeVoice>) {
        const voiceOf = (entry: string | NativeVoice): NativeVoice => (typeof entry === 'string' ? { name: entry, voiceURI: entry, lang: 'en-US' } : entry)
        let voices: NativeVoice[] = names.map(voiceOf)
        let hidden = false
        let listeners: Array<() => void> = []
        const spoken: Spoken[] = []
        const host: NativeHost = {
            synth: {
                getVoices: () => voices,
                speak: (utterance) => { spoken.push(utterance as Spoken) },
                cancel: () => {},
                addEventListener: (_type, listener) => { listeners.push(listener) },
                removeEventListener: (_type, listener) => { listeners = listeners.filter((entry) => entry !== listener) },
            },
            Utterance: Spoken,
            hidden: () => hidden,
        }
        return {
            spoken,
            hide: () => { hidden = true },
            seams: { native: { host: () => host } } satisfies BuildSeams,
            arrive: (next: Array<string | NativeVoice>) => {
                voices = next.map(voiceOf)
                listeners.slice().forEach((listener) => listener())
            },
        }
    }

    function choices(text: string | null) {
        const map = new Map<string, string>()
        if (text !== null) map.set(KEY, text)
        const getItem = vi.fn((key: string) => map.get(key) ?? null)
        vi.stubGlobal('localStorage', { getItem, setItem: (key: string, value: string) => { map.set(key, value) }, removeItem: (key: string) => { map.delete(key) } })
        return { getItem }
    }

    const chosen = (use: string | null) => JSON.stringify({ v: 1, voices: [{ for: 'Alex', use }] })

    function adapterOf(profileId: string, rigged: ReturnType<typeof device>, env = page) {
        const result = built(profileId, env, rigged.seams)
        if (!result.ok) throw new Error('not built')
        return result.adapter
    }

    const live = () => new AbortController().signal

    async function speak(rigged: ReturnType<typeof device>, profileId = 'pdev') {
        const result = await adapterOf(profileId, rigged).start({ text: 'Hi.' }, live())
        if (result.ok && result.output.kind === 'native') void result.output.handle.play()
        return result
    }

    afterEach(() => {
        vi.useRealTimers()
        cancelTTSPlayback()
    })

    it('T18: a stored voice speaks for the missing one', async () => {
        choices(chosen('Sam'))
        const rigged = device(['Sam', 'Kim'])
        expect((await speak(rigged)).ok).toBe(true)
        expect(rigged.spoken.map((utterance) => utterance.voice?.name)).toEqual(['Sam'])
    })

    it('T18: a stored default speaks with an installed voice of this browser', async () => {
        choices(chosen(null))
        const rigged = device(['Sam', { name: 'Cloud', voiceURI: 'Cloud', lang: 'en-US', localService: false }])
        expect((await speak(rigged)).ok).toBe(true)
        expect(rigged.spoken.map((utterance) => utterance.voice?.name)).toEqual(['Sam'])
    })

    it.each([['no choice', null], ['a chosen voice that is gone too', chosen('Gone')]])('T18: %s is voice-not-here with the missing id and speaks nothing', async (_name, text) => {
        choices(text)
        const rigged = device(['Sam'])
        const result = await speak(rigged)
        expect(!result.ok && result.failure.kind).toBe('voice-not-here')
        expect(!result.ok && result.failure.voice).toBe('Alex')
        expect(rigged.spoken).toHaveLength(0)
    })

    it('T18: one pick covers every saved voice with that missing device voice', async () => {
        choices(chosen('Sam'))
        await upsertProfile('pdev2', { connectionId: 'dev', voice: 'Alex' })
        const rigged = device(['Sam'])
        expect((await speak(rigged, 'pdev2')).ok).toBe(true)
        expect(rigged.spoken.map((utterance) => utterance.voice?.name)).toEqual(['Sam'])
    })

    it('T19: a shared voice that is present speaks although another is stored', async () => {
        choices(chosen('Sam'))
        const rigged = device(['Alex', 'Sam'])
        expect((await speak(rigged)).ok).toBe(true)
        expect(rigged.spoken.map((utterance) => utterance.voice?.name)).toEqual(['Alex'])
    })

    it('T20: a voice list that arrives with voiceschanged is waited for', async () => {
        choices(null)
        const rigged = device([])
        const pending = speak(rigged)
        await Promise.resolve()
        rigged.arrive(['Alex'])
        expect((await pending).ok).toBe(true)
        expect(rigged.spoken.map((utterance) => utterance.voice?.name)).toEqual(['Alex'])
    })

    it.each([
        ['the caller aborting', 'aborted'],
        ['Stop all speech', 'stopped'],
        ['the page going hidden', 'hidden'],
    ])('T21: %s during the wait speaks nothing', async (name, kind) => {
        choices(null)
        const rigged = device([])
        const controller = new AbortController()
        const pending = adapterOf('pdev', rigged).start({ text: 'Hi.' }, controller.signal)
        await Promise.resolve()
        if (name === 'the caller aborting') controller.abort()
        else if (name === 'Stop all speech') cancelTTSPlayback()
        else rigged.hide()
        rigged.arrive(['Alex'])
        const result = await pending
        expect(!result.ok && result.failure.kind).toBe(kind)
        expect(rigged.spoken).toHaveLength(0)
    })

    it('T21: a wait that found nothing in its full time is not repeated by the same adapter', async () => {
        choices(chosen(null))
        vi.useFakeTimers()
        const rigged = device([])
        const adapter = adapterOf('pdev', rigged)
        let first = false
        const one = adapter.start({ text: 'One.' }, live()).then((result) => { first = true; return result })
        await vi.advanceTimersByTimeAsync(1_999)
        expect(first).toBe(false)
        await vi.advanceTimersByTimeAsync(1)
        expect((await one).ok).toBe(true)
        let second = false
        void adapter.start({ text: 'Two.' }, live()).then(() => { second = true })
        await vi.advanceTimersByTimeAsync(0)
        expect(second).toBe(true)
    })

    it('T21: an aborted wait does not switch the next wait off', async () => {
        choices(chosen(null))
        vi.useFakeTimers()
        const rigged = device([])
        const adapter = adapterOf('pdev', rigged)
        const controller = new AbortController()
        const one = adapter.start({ text: 'One.' }, controller.signal)
        await vi.advanceTimersByTimeAsync(10)
        controller.abort()
        await one
        let second = false
        void adapter.start({ text: 'Two.' }, live()).then(() => { second = true })
        await vi.advanceTimersByTimeAsync(10)
        expect(second).toBe(false)
        await vi.advanceTimersByTimeAsync(2_000)
        expect(second).toBe(true)
    })

    it.each([
        ['the app', { inApp: true, nodePage: false }],
        ['the app with a Node flag', { inApp: true, nodePage: true }],
        ['a plain web page', { inApp: false, nodePage: false }],
    ])('T22: in %s a missing voice is unavailable at once and the stored choices are not read', async (_name, env) => {
        const { getItem } = choices(chosen('Sam'))
        vi.useFakeTimers()
        const rigged = device([])
        let result: Awaited<ReturnType<ReturnType<typeof adapterOf>['start']>> | null = null
        void adapterOf('pdev', rigged, env).start({ text: 'Hi.' }, live()).then((value) => { result = value })
        await vi.advanceTimersByTimeAsync(0)
        expect(result).toMatchObject({ ok: false, failure: { kind: 'voice-unavailable' } })
        expect(getItem).not.toHaveBeenCalled()
    })
})

describe('installed voices only on a Node page (MC-16698)', () => {
    const KEY = 'risutanium.speech.browserVoices.v1'
    const page = { inApp: false, nodePage: true }
    const elsewhere = [
        ['the app', { inApp: true, nodePage: false }],
        ['the app with a Node flag', { inApp: true, nodePage: true }],
        ['a plain web page', { inApp: false, nodePage: false }],
    ] as const

    const local = (name: string, lang = 'en-US', extra: Partial<NativeVoice> = {}): NativeVoice => ({ name, voiceURI: name, lang, localService: true, ...extra })
    const online = (name: string, lang = 'en-US', extra: Partial<NativeVoice> = {}): NativeVoice => ({ ...local(name, lang, extra), localService: false })

    function device(voices: NativeVoice[]) {
        const spoken: NativeUtterance[] = []
        let list = voices
        let listeners: Array<() => void> = []
        const host: NativeHost = {
            synth: {
                getVoices: () => list,
                speak: (utterance) => { spoken.push(utterance) },
                cancel: () => {},
                addEventListener: (_type, listener) => { listeners.push(listener) },
                removeEventListener: (_type, listener) => { listeners = listeners.filter((entry) => entry !== listener) },
            },
            Utterance: class { text: string; voice: NativeVoice | null = null; lang = ''; rate = 1; pitch = 1; onend = null; onerror = null; constructor(text: string) { this.text = text } },
        }
        return {
            spoken,
            seams: { native: { host: () => host } } satisfies BuildSeams,
            arrive: (next: NativeVoice[]) => {
                list = next
                listeners.slice().forEach((listener) => listener())
            },
        }
    }

    function choices(use?: string | null) {
        const map = new Map<string, string>()
        if (use !== undefined) map.set(KEY, JSON.stringify({ v: 1, voices: [{ for: 'Alex', use }] }))
        vi.stubGlobal('localStorage', { getItem: (key: string) => map.get(key) ?? null, setItem: () => {}, removeItem: () => {} })
    }

    /** `voice: null` is a profile that names no voice; `locale: null` one that names no language. */
    async function adapterFor(rigged: ReturnType<typeof device>, voice: string | null, locale: string | null, env: { inApp: boolean, nodePage: boolean } = page) {
        await upsertProfile('n', { connectionId: 'dev', ...(voice === null ? {} : { voice }), ...(locale === null ? {} : { language: locale }) })
        const resolved = resolveProfile('n', getVoiceSnapshot())
        if (resolved.ok === false) throw new Error(`fixture: ${resolved.reason}`)
        const result = buildVoiceAdapter(resolved.profile, resolved.connection, env, rigged.seams)
        if (!result.ok) throw new Error('not built')
        return { adapter: result.adapter, options: requestOptions(resolved.profile, result.caps) }
    }

    async function speak(rigged: ReturnType<typeof device>, voice: string | null, locale: string | null, env: { inApp: boolean, nodePage: boolean } = page) {
        const { adapter, options } = await adapterFor(rigged, voice, locale, env)
        const result = await adapter.start({ text: 'Hi.', options }, new AbortController().signal)
        if (result.ok && result.output.kind === 'native') void result.output.handle.play()
        return result
    }

    const said = (rigged: ReturnType<typeof device>) => rigged.spoken.map((utterance) => utterance.voice?.name ?? null)

    afterEach(() => {
        vi.useRealTimers()
        cancelTTSPlayback()
    })

    it('R: a Node page lists no online voice; an unstated kind of voice counts as installed', async () => {
        const rigged = device([online('Cloud'), local('Sam'), { name: 'Plain', voiceURI: 'Plain', lang: 'en-US' }])
        const { adapter } = await adapterFor(rigged, null, null)
        expect((await adapter.listVoices!(new AbortController().signal)).map((voice) => voice.id)).toEqual(['Sam', 'Plain'])
    })

    it.each(elsewhere)('G: %s lists and speaks an online voice', async (_name, env) => {
        choices()
        const rigged = device([online('Cloud'), local('Sam')])
        const { adapter } = await adapterFor(rigged, 'Cloud', null, env)
        expect((await adapter.listVoices!(new AbortController().signal)).map((voice) => voice.id)).toEqual(['Cloud', 'Sam'])
        expect((await speak(rigged, 'Cloud', null, env)).ok).toBe(true)
        expect(said(rigged)).toEqual(['Cloud'])
    })

    it.each(elsewhere)('G: %s leaves the default voice to the engine', async (_name, env) => {
        const rigged = device([online('Cloud')])
        expect((await speak(rigged, null, 'en-US', env)).ok).toBe(true)
        expect(said(rigged)).toEqual([null])
    })

    it('R: a saved online voice is voice-not-here', async () => {
        choices()
        const rigged = device([online('Alex'), local('Sam')])
        const result = await speak(rigged, 'Alex', null)
        expect(!result.ok && result.failure.kind).toBe('voice-not-here')
        expect(rigged.spoken).toHaveLength(0)
    })

    it('R: a stored choice of an online voice is voice-not-here', async () => {
        choices('Cloud')
        const rigged = device([online('Cloud'), local('Sam')])
        const result = await speak(rigged, 'Alex', null)
        expect(!result.ok && result.failure.kind).toBe('voice-not-here')
        expect(rigged.spoken).toHaveLength(0)
    })

    it.each([['no saved voice', null], ['a stored choice of the default', 'Alex']])('R: with %s, a language only online voices have speaks with an installed voice', async (_name, voice) => {
        choices(null)
        const rigged = device([online('Cloud', 'ko-KR', { default: true }), local('Sam')])
        expect((await speak(rigged, voice, 'ko-KR')).ok).toBe(true)
        expect(said(rigged)).toEqual(['Sam'])
    })

    it.each([['no saved voice', null], ['a stored choice of the default', 'Alex']])('R: with %s and only online voices nothing is spoken', async (_name, voice) => {
        choices(null)
        const rigged = device([online('Cloud'), online('Other', 'ko-KR')])
        const result = await speak(rigged, voice, 'en-US')
        expect(!result.ok && result.failure.kind).toBe('engine-unavailable')
        expect(rigged.spoken).toHaveLength(0)
    })

    const ORDER = [
        local('First', 'fr-FR'), local('Marked', 'de-DE', { default: true }), local('Language', 'ko-KP'), local('Exact', 'ko_KR'),
    ]
    it.each([
        ['the request locale, without case and with `_` as `-`', ORDER, 'KO-kr', 'Exact'],
        ['the same primary language', ORDER, 'ko', 'Language'],
        ['the default voice for a language no voice has', ORDER, 'ja-JP', 'Marked'],
        ['the default voice without a locale', ORDER, null, 'Marked'],
        ['the first voice where none is marked', [local('First', 'fr-FR'), local('Second', 'de-DE')], 'ja-JP', 'First'],
        ['the first voice without a locale or a mark', [local('First', ''), local('Second', 'de-DE')], null, 'First'],
    ])('G: with an online voice listed, the default voice is %s', async (_name, voices, locale, expected) => {
        // A browser language that no listed voice has, so the order below is what decides.
        vi.stubGlobal('navigator', { language: 'xx' })
        const rigged = device([...voices, online('Cloud')])
        expect((await speak(rigged, null, locale)).ok).toBe(true)
        expect(said(rigged)).toEqual([expected])
    })

    it('R: the default voice waits for a list that is still loading', async () => {
        const rigged = device([])
        const pending = speak(rigged, null, null)
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(rigged.spoken).toHaveLength(0)
        rigged.arrive([local('Sam'), online('Cloud')])
        expect((await pending).ok).toBe(true)
        expect(said(rigged)).toEqual(['Sam'])
    })

    it('G: a list that stays empty speaks with the engine default', async () => {
        vi.useFakeTimers()
        const rigged = device([])
        const pending = speak(rigged, null, 'en-US')
        await vi.advanceTimersByTimeAsync(2_000)
        expect((await pending).ok).toBe(true)
        expect(said(rigged)).toEqual([null])
    })

    it('lists a repeated voice id once, the first, on every page', async () => {
        for (const env of [page, { inApp: false, nodePage: false }]) {
            const rigged = device([local('Sam'), { ...local('Sam', 'en-GB'), name: 'Sam again' }, local('Kim')])
            const { adapter } = await adapterFor(rigged, null, null, env)
            expect((await adapter.listVoices!(new AbortController().signal)).map((voice) => voice.label)).toEqual(['Sam', 'Kim'])
        }
    })
})
