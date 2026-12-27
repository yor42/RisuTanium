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

import { prepareAutoReading, prepareEarlyReading, type AutoReadEnv, type AutoReadResult } from '../autoRead'
import { buildVoiceAdapter } from '../voiceAdapters'
import type { NativeHost, NativeUtterance } from '../adapters/nativeSpeech'
import { resetSpeechPlayerForTest } from '../player'
import { measureSpeech } from '../segmenter'
import { resetVoiceEventsForTests } from '../voiceEvents'
import { getVoiceSnapshot, refreshVoiceSnapshot, resetVoiceStoreForTests, setBinding, upsertConnection, upsertProfile, type BindingPatch } from '../voiceStore'
import type { AssistantLookup } from '../voiceTypes'
import type { SpeechAdapter, SpeechCapabilities } from '../types'
import { cancelTTSPlayback } from '../../../ttsPlayback'
import { resetInFlightForTest } from '../../../inFlightWork'

const lookup: AssistantLookup = { find: () => 'ok' }
const always = (): boolean => true

class FakeUtterance implements NativeUtterance {
    voice = null
    lang = ''
    rate = 1
    pitch = 1
    onend: (() => void) | null = null
    onerror: ((event: { error?: string }) => void) | null = null
    constructor(public text: string) { }
}

function makeEnv(overrides: Partial<AutoReadEnv> = {}): { env: AutoReadEnv, spoken: FakeUtterance[] } {
    const spoken: FakeUtterance[] = []
    const host: NativeHost = {
        synth: { getVoices: () => [], speak: (utterance) => { spoken.push(utterance as FakeUtterance) }, cancel: () => {} },
        Utterance: FakeUtterance,
    }
    return {
        spoken,
        env: {
            inApp: false,
            nodePage: false,
            refresh: () => refreshVoiceSnapshot(),
            snapshot: getVoiceSnapshot,
            lookup,
            seams: { native: { host: () => host } },
            ...overrides,
        },
    }
}

/** Fixtures come from the real writers over a memory byte store. */
async function seed(binding: BindingPatch = {}): Promise<void> {
    await upsertConnection('dev', { adapter: 'device-speech' })
    await upsertProfile('pdev', { connectionId: 'dev', voice: null, language: 'en-US', settings: { rate: 1.25 } })
    await setBinding('a1', { selection: 'profile', profileId: 'pdev', mode: 'after-reply', quickChat: 'off', content: 'conversation', ...binding })
}

function ready(result: AutoReadResult): Extract<AutoReadResult, { kind: 'ready' }> {
    if (result.kind !== 'ready') throw new Error(`not ready: ${result.kind}`)
    return result
}

/** The real registry's build with the adapter's declared input limit replaced. */
function withLimit(maxInput: SpeechCapabilities['maxInput']): AutoReadEnv['build'] {
    return (...args) => {
        const built = buildVoiceAdapter(...args)
        return built.ok ? { ...built, caps: { ...built.caps, maxInput } } : built
    }
}

beforeEach(() => {
    rig.store = createMemoryByteStore()
    resetVoiceStoreForTests()
    resetVoiceEventsForTests()
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    resetSpeechPlayerForTest()
    cancelTTSPlayback()
    resetInFlightForTest()
    vi.restoreAllMocks()
})

describe('prepareAutoReading: the opt-in gate (T14)', () => {
    it('reads for After reply and for Streaming, builds the source and the profile options', async () => {
        await seed()
        const { env } = makeEnv()
        const result = ready(await prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text: 'Hello there.', isCurrent: always }, env))
        expect(result.source).toEqual({ assistantId: 'a1', profileId: 'pdev', connectionId: 'dev' })
        expect(result.items).toEqual([{ text: 'Hello there.', options: { rate: 1.25, locale: 'en-US' } }])
        await setBinding('a1', { mode: 'streaming' })
        expect((await prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text: 'Hello there.', isCurrent: always }, env)).kind).toBe('ready')
    })

    it('is off, with no notice class, for no binding and for modes below After reply, even with a broken voice (K22)', async () => {
        const { env } = makeEnv()
        await refreshVoiceSnapshot()
        expect(await prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text: 'Hello.', isCurrent: always }, env)).toEqual({ kind: 'off' })
        await seed({ mode: 'manual', profileId: 'gone' })
        expect(await prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text: 'Hello.', isCurrent: always }, env)).toEqual({ kind: 'off' })
        await setBinding('a1', { mode: 'off' })
        expect(await prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text: 'Hello.', isCurrent: always }, env)).toEqual({ kind: 'off' })
    })

    it('reads the held copy when the refresh fails', async () => {
        await seed()
        const { env } = makeEnv({ refresh: async () => { throw new Error('disk') } })
        expect((await prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text: 'Hello.', isCurrent: always }, env)).kind).toBe('ready')
    })

    it('reads only the conversation content: headings-lists and selection are off (fail closed)', async () => {
        const { env } = makeEnv()
        await seed({ content: 'headings-lists' })
        expect(await prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text: 'Hello.', isCurrent: always }, env)).toEqual({ kind: 'off' })
        await setBinding('a1', { content: 'selection' })
        expect(await prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text: 'Hello.', isCurrent: always }, env)).toEqual({ kind: 'off' })
    })
})

describe('prepareAutoReading: cannot-start classes once opted in (T14)', () => {
    it('notifies for a removed or damaged voice (K21) and for an unset default', async () => {
        const { env } = makeEnv()
        await seed({ profileId: 'gone' })
        expect(await prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text: 'Hello.', isCurrent: always }, env))
            .toEqual({ kind: 'silent', reason: 'profile-missing', repair: 'repair', notify: true })
        await setBinding('a1', { selection: 'device-default', profileId: null })
        expect(await prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text: 'Hello.', isCurrent: always }, env))
            .toEqual({ kind: 'silent', reason: 'default-unset', repair: 'set-up', notify: true })
    })

    it('stays quiet for an explicit Off voice and for the assistant reasons', async () => {
        await seed({ selection: 'off', profileId: null })
        const { env } = makeEnv()
        expect(await prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text: 'Hello.', isCurrent: always }, env))
            .toEqual({ kind: 'silent', reason: 'voice-off', repair: 'none', notify: false })
        await setBinding('a1', { selection: 'profile', profileId: 'pdev' })
        for (const state of ['unknown', 'duplicate', 'deleting'] as const) {
            const quiet = makeEnv({ lookup: { find: () => state } }).env
            const result = await prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text: 'Hello.', isCurrent: always }, quiet)
            expect(result).toMatchObject({ kind: 'silent', notify: false })
        }
    })

    it('reports an unusable adapter, an unavailable engine and an empty reply as their own results', async () => {
        await seed()
        await upsertConnection('odd', { adapter: 'no-such-adapter' })
        await upsertProfile('podd', { connectionId: 'odd' })
        await setBinding('a1', { profileId: 'podd' })
        expect(await prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text: 'Hello.', isCurrent: always }, makeEnv().env))
            .toEqual({ kind: 'unusable', reason: 'unknown-adapter' })
        await setBinding('a1', { profileId: 'pdev' })
        const none = makeEnv({ seams: { native: { host: () => null } } }).env
        expect(await prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text: 'Hello.', isCurrent: always }, none)).toEqual({ kind: 'unavailable' })
        expect(await prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text: '```\ncode()\n```', isCurrent: always }, makeEnv().env)).toEqual({ kind: 'empty' })
        expect(await prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text: '', isCurrent: always }, makeEnv().env)).toEqual({ kind: 'empty' })
    })
})

describe('prepareAutoReading: a reply that finishes while the page is hidden (MC-14439)', () => {
    it('a device engine that is broken is not an unavailable result while hidden: the reading starts and ends hidden, nothing is spoken', async () => {
        await seed()
        const spoken: FakeUtterance[] = []
        const host: NativeHost = {
            synth: { getVoices: () => [], speak: (utterance) => { spoken.push(utterance as FakeUtterance) }, cancel: () => {} },
            Utterance: FakeUtterance,
            ready: async () => 'no-engine',
            availability: () => 'unknown',
            hidden: () => true,
        }
        const { env } = makeEnv({ seams: { native: { host: () => host } } })
        const result = ready(await prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text: 'Hello.', isCurrent: always }, env))
        const session = result.start()
        await vi.waitFor(() => expect(session.snapshot()).toMatchObject({ state: 'failed', failure: { kind: 'hidden' } }))
        expect(spoken).toHaveLength(0)
        session.stop()
    })
})

describe('prepareAutoReading: items (T14)', () => {
    it('builds one request per sentence and never one with the whole reply', async () => {
        await seed()
        const text = 'First sentence. Second sentence. Third sentence.'
        const result = ready(await prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text, isCurrent: always }, makeEnv().env))
        expect(result.items.map((item) => item.text)).toEqual(['First sentence.', 'Second sentence.', 'Third sentence.'])
        expect(result.items.some((item) => item.text === text)).toBe(false)
    })

    it('splits a long sentence to a code point limit and to a UTF-8 byte limit', async () => {
        await seed()
        const text = 'aa bb cc dd ee ff gg hh.'
        const byPoints = ready(await prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text, isCurrent: always }, makeEnv({ build: withLimit({ value: 10, unit: 'codePoints' }) }).env))
        expect(byPoints.items.length).toBeGreaterThan(1)
        for (const item of byPoints.items) expect(Array.from(item.text).length).toBeLessThanOrEqual(10)
        const accented = 'éé éé éé éé éé éé.'
        const byBytes = ready(await prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text: accented, isCurrent: always }, makeEnv({ build: withLimit({ value: 9, unit: 'utf8Bytes' }) }).env))
        expect(byBytes.items.length).toBeGreaterThan(1)
        for (const item of byBytes.items) expect(measureSpeech(item.text, 'utf8-bytes')).toBeLessThanOrEqual(9)
    })

    it('counts a provider token as one code point, so a provider-token limit still splits', async () => {
        await seed()
        const text = 'aa bb cc dd ee ff gg hh.'
        const result = ready(await prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text, isCurrent: always }, makeEnv({ build: withLimit({ value: 10, unit: 'providerTokens' }) }).env))
        expect(result.items.length).toBeGreaterThan(1)
        for (const item of result.items) expect(Array.from(item.text).length).toBeLessThanOrEqual(10)
    })

    it('starts the session through the adapter it built, with every item', async () => {
        await seed()
        const { env, spoken } = makeEnv()
        const result = ready(await prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text: 'One. Two.', isCurrent: always }, env))
        const states: string[] = []
        const session = result.start({ onChange: (snapshot) => { states.push(snapshot.state) } })
        await vi.waitFor(() => expect(spoken.map((utterance) => utterance.text)).toEqual(['One.']))
        expect(session.snapshot()).toMatchObject({ state: 'running', index: 0, count: 2 })
        session.stop()
    })
})

describe('prepareAutoReading: currency and failure (T14)', () => {
    it('drops a reply that stopped being current during the refresh, before any lookup', async () => {
        await seed()
        const snapshot = vi.fn(getVoiceSnapshot)
        const { env } = makeEnv({ snapshot })
        expect(await prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text: 'Hello.', isCurrent: () => false }, env)).toEqual({ kind: 'dropped' })
        expect(snapshot).not.toHaveBeenCalled()
    })

    it('drops a reply that stopped being current after the voice was prepared', async () => {
        await seed()
        let calls = 0
        const isCurrent = (): boolean => { calls += 1; return calls < 2 }
        expect(await prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text: 'Hello.', isCurrent }, makeEnv().env)).toEqual({ kind: 'dropped' })
        expect(calls).toBe(2)
    })

    it('resolves error, with a console error, for a throw after the opt-in is known, and starts nothing', async () => {
        await seed()
        let calls = 0
        const isCurrent = (): boolean => { calls += 1; if (calls > 1) throw new Error('page gone'); return true }
        const { env, spoken } = makeEnv()
        expect(await prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text: 'Hello.', isCurrent }, env)).toEqual({ kind: 'error' })
        expect(console.error).toHaveBeenCalled()
        expect(spoken).toEqual([])
    })

    it('rejects, so the caller can stay silent, for a throw before the opt-in is known', async () => {
        await seed()
        const broken = makeEnv({ snapshot: () => { throw new Error('store') } }).env
        await expect(prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text: 'Hello.', isCurrent: always }, broken)).rejects.toThrow('store')
        const first = (): boolean => { throw new Error('page') }
        await expect(prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text: 'Hello.', isCurrent: first }, makeEnv().env)).rejects.toThrow('page')
    })
})

describe('prepareEarlyReading (T20)', () => {
    const input = { surface: 'hybrid' as const, assistantId: 'a1', isCurrent: always }

    it('is ready for Streaming only; it speaks a sentence with the profile options and opens a session that takes more', async () => {
        await seed({ mode: 'streaming' })
        const { env, spoken } = makeEnv()
        const result = await prepareEarlyReading(input, env)
        if (result.kind !== 'ready') throw new Error(`not ready: ${result.kind}`)
        expect(result.source).toEqual({ assistantId: 'a1', profileId: 'pdev', connectionId: 'dev' })
        const first = result.requestsOf('One.')
        expect(first).toEqual([{ text: 'One.', options: { rate: 1.25, locale: 'en-US' } }])
        const session = result.open(first)
        session.append(result.requestsOf('Two.'))
        await vi.waitFor(() => expect(spoken.map((utterance) => utterance.text)).toEqual(['One.']))
        expect(session.snapshot()).toMatchObject({ state: 'running', count: 2 })
        session.stop()
    })

    it.each(['off', 'manual', 'after-reply'] as const)('is off for %s', async (mode) => {
        await seed({ mode })
        expect(await prepareEarlyReading(input, makeEnv().env)).toEqual({ kind: 'off' })
    })

    it('is not ready for any silent, unusable, unavailable, dropped or failing cause', async () => {
        await refreshVoiceSnapshot()
        expect(await prepareEarlyReading(input, makeEnv().env)).toEqual({ kind: 'off' })
        await seed({ mode: 'streaming', content: 'selection' })
        expect(await prepareEarlyReading(input, makeEnv().env)).toEqual({ kind: 'off' })
        await setBinding('a1', { content: 'conversation', profileId: 'gone' })
        expect(await prepareEarlyReading(input, makeEnv().env)).toMatchObject({ kind: 'silent', reason: 'profile-missing', notify: true })
        await setBinding('a1', { selection: 'off', profileId: null })
        expect(await prepareEarlyReading(input, makeEnv().env)).toMatchObject({ kind: 'silent', reason: 'voice-off', notify: false })
        await setBinding('a1', { selection: 'profile', profileId: 'pdev' })
        const none = makeEnv({ seams: { native: { host: () => null } } }).env
        expect(await prepareEarlyReading(input, none)).toEqual({ kind: 'unavailable' })
        expect(await prepareEarlyReading({ surface: 'hybrid', assistantId: 'a1', isCurrent: () => false }, makeEnv().env)).toEqual({ kind: 'dropped' })
        let calls = 0
        const later = (): boolean => { calls += 1; return calls < 2 }
        expect(await prepareEarlyReading({ surface: 'hybrid', assistantId: 'a1', isCurrent: later }, makeEnv().env)).toEqual({ kind: 'dropped' })
        let asked = 0
        const throws = (): boolean => { asked += 1; if (asked > 1) throw new Error('page gone'); return true }
        expect(await prepareEarlyReading({ surface: 'hybrid', assistantId: 'a1', isCurrent: throws }, makeEnv().env)).toEqual({ kind: 'error' })
        await upsertConnection('odd', { adapter: 'no-such-adapter' })
        await upsertProfile('podd', { connectionId: 'odd' })
        await setBinding('a1', { profileId: 'podd' })
        expect(await prepareEarlyReading(input, makeEnv().env)).toEqual({ kind: 'unusable', reason: 'unknown-adapter' })
    })
})

describe('prepareAutoReading with the real player (T15)', () => {
    it('plays item 0 while item 1 has not started, then item 1 after item 0 ends', async () => {
        await seed()
        const { env, spoken } = makeEnv()
        const starts: string[] = []
        const build: AutoReadEnv['build'] = (...args) => {
            const built = buildVoiceAdapter(...args)
            if (!built.ok) return built
            const real = built.adapter
            const adapter: SpeechAdapter = {
                capabilities: () => real.capabilities(),
                start(request, signal) {
                    starts.push(request.text)
                    return starts.length === 1 ? real.start(request, signal) : new Promise(() => {})
                },
            }
            return { ...built, adapter }
        }
        const text = 'First sentence. Second sentence.'
        const result = ready(await prepareAutoReading({ surface: 'hybrid', assistantId: 'a1', text, isCurrent: always }, { ...env, build }))
        const session = result.start()
        await vi.waitFor(() => expect(spoken.map((utterance) => utterance.text)).toEqual(['First sentence.']))
        expect(session.snapshot()).toMatchObject({ state: 'running', index: 0, count: 2 })
        expect(starts).not.toContain(text)
        spoken[0].onend?.()
        await vi.waitFor(() => expect(session.snapshot().index).toBe(1))
        expect(starts).toEqual(['First sentence.', 'Second sentence.'])
        expect(spoken).toHaveLength(1)
        session.stop()
    })
})

describe('the level of the surface that reads (#2924)', () => {
    const LEVELS = ['off', 'manual', 'after-reply', 'streaming'] as const
    const rank = (level: typeof LEVELS[number]): number => LEVELS.indexOf(level)

    it('reads by the lower of Read replies and the Quick Chat level in Quick Chat, by Read replies on the full screen', async () => {
        for (const mode of LEVELS) {
            for (const quickChat of LEVELS) {
                await seed({ mode, quickChat })
                for (const surface of ['hybrid', 'quick-chat'] as const) {
                    const effective = surface === 'quick-chat' && rank(quickChat) < rank(mode) ? quickChat : mode
                    const input = { assistantId: 'a1', isCurrent: always, surface }
                    const after = await prepareAutoReading({ ...input, text: 'Hello.' }, makeEnv().env)
                    const early = await prepareEarlyReading(input, makeEnv().env)
                    expect([surface, mode, quickChat, after.kind, early.kind]).toEqual([
                        surface, mode, quickChat,
                        rank(effective) >= rank('after-reply') ? 'ready' : 'off',
                        effective === 'streaming' ? 'ready' : 'off',
                    ])
                }
            }
        }
    })
})
