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
vi.mock('src/ts/platform', () => ({ isTauri: false }))

import { previewAdapterChange } from '../capabilityPreview'
import {
    NO_ROUTE, buildVoiceAdapter, mergeSettings, needsConfirm, profileRate, readServerSettings, requestOptions, routeSnapshot,
    type BuildSeams, type BuiltVoice,
} from '../voiceAdapters'
import { resetVoiceEventsForTests } from '../voiceEvents'
import { resolveProfile } from '../voiceResolve'
import { getVoiceSnapshot, resetVoiceStoreForTests, upsertConnection, upsertProfile } from '../voiceStore'
import type { NativeHost } from '../adapters/nativeSpeech'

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

function built(profileId: string, env = { inApp: false }, seams: BuildSeams = {}): BuiltVoice {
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
        const result = built('pdev', { inApp: true }, { native: { host: () => NATIVE_HOST } })
        if (!result.ok) throw new Error('not built')
        expect(result.caps.output).toBe('native')
        expect(result.caps.availability).toBe('available')
        expect(result.snapshot).toMatchObject({ destination: null, voiceId: 'Alex', privateEnforcement: 'none', options: { rate: 1.5, locale: 'en-US' } })
    })

    it('T-A1: a server profile builds a keyless clip adapter whose snapshot names the origin and the enforcement', () => {
        const page = built('pa', { inApp: false })
        const app = built('pa', { inApp: true })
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
        const result = built('pa', { inApp: false }, {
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
        const device = built('pdev', { inApp: false }, { native: { host: () => NATIVE_HOST } })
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
    const env = { inApp: true }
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
