// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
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

import { resetVoiceEventsForTests } from '../voiceEvents'
import { getVoiceSnapshot, resetVoiceStoreForTests, setBinding, setDefaultProfile, upsertConnection, upsertProfile } from '../voiceStore'
import {
    actionLabel, deviceVoiceGroups, dialogView, failureCopy, readRepliesChoice, sectionView, silentCopy, storeNotice, unusableCopy,
    type UnusableReason,
} from '../voiceView'
import type { SpeechFailureKind } from '../types'
import type { VoiceRepair, VoiceSilentReason } from '../voiceTypes'

const SERVER = { baseUrl: 'https://tts.example.com/v1', model: 'tts-1', format: 'mp3', allowPrivate: false }

beforeEach(async () => {
    rig.store = createMemoryByteStore()
    resetVoiceStoreForTests()
    resetVoiceEventsForTests()
    await upsertConnection('dev', { adapter: 'device-speech', label: 'This device' })
    await upsertConnection('srv', { adapter: 'openai-speech', label: 'Home server', settings: SERVER })
    await upsertConnection('odd', { adapter: 'future-kind' })
    await upsertProfile('pdev', { connectionId: 'dev', voice: 'Alex', language: 'en-US', label: 'Alex', settings: { rate: 1.5 } })
    await upsertProfile('psrv', { connectionId: 'srv', voice: 'nova', language: 'ko-KR', label: 'Nova', settings: { rate: 1.5 } })
    await upsertProfile('podd', { connectionId: 'odd' })
    await setDefaultProfile('pdev')
})

describe('copy mapping (T-V1)', () => {
    it('T-V1: every silent reason maps to a key and its action; a repair is offered only where the resolver says so', () => {
        const reasons: VoiceSilentReason[] = [
            'no-assistant', 'invalid-assistant-id', 'stale-assistant', 'unknown-assistant', 'duplicate-assistant', 'assistant-deleting',
            'background', 'no-binding', 'malformed-binding', 'voice-off', 'default-unset', 'selection-missing', 'profile-missing',
            'profile-malformed', 'connection-missing', 'connection-malformed', 'reading-off', 'surface-denied', 'muted',
        ]
        for (const reason of reasons) {
            expect(silentCopy(reason, 'none').key).toMatch(/^silent/)
        }
        expect(silentCopy('no-binding', 'set-up')).toEqual({ key: 'silentSetUp', action: 'set-up' })
        expect(silentCopy('profile-missing', 'repair')).toEqual({ key: 'silentRepair', action: 'repair' })
        expect(silentCopy('voice-off', 'none')).toEqual({ key: 'silentOff', action: null })
        expect(silentCopy('reading-off', 'none')).toEqual({ key: 'silentReadingOff', action: null })
        expect(silentCopy('surface-denied', 'none')).toEqual({ key: 'silentQuickChatOff', action: null })
        expect(silentCopy('stale-assistant', 'none')).toEqual({ key: 'silentAssistant', action: null })
        const repairs: VoiceRepair[] = ['set-up', 'repair', 'none']
        expect(repairs.map((repair) => silentCopy('no-binding', repair).action)).toEqual(['set-up', 'repair', null])
        expect(actionLabel('set-up')).toBe('setUpVoice')
        expect(actionLabel('repair')).toBe('fixVoice')
    })

    it('T-V1: every failure kind has a copy key, and the named ones map to their own', () => {
        const kinds: SpeechFailureKind[] = [
            'aborted', 'stopped', 'timeout', 'unauthorized', 'rejected', 'not-found', 'rate-limited', 'server', 'http',
            'wrong-content-type', 'oversized', 'malformed', 'redirect-refused', 'blocked-private', 'insecure-transport', 'network',
            'credential-unavailable', 'invalid-input', 'input-too-long', 'unavailable', 'voice-unavailable', 'synthesis-error',
            'language-unavailable', 'engine-unavailable', 'hidden',
            'server-blocked-private', 'server-unreachable', 'browser-unreachable',
            'voice-not-here',
        ]
        for (const kind of kinds) expect(failureCopy({ kind })).toMatch(/^fail/)
        expect(failureCopy({ kind: 'blocked-private' })).toBe('failPrivate')
        expect(failureCopy({ kind: 'voice-unavailable' })).toBe('failVoiceMissing')
        expect(failureCopy({ kind: 'malformed' })).toBe('failUnplayable')
        expect(failureCopy({ kind: 'network' })).toBe('failServer')
        expect(failureCopy({ kind: 'redirect-refused' })).toBe('failRedirect')
        expect(failureCopy({ kind: 'server-blocked-private' })).toBe('failServerPrivate')
        expect(failureCopy({ kind: 'server-unreachable' })).toBe('failServerUnreachable')
        expect(failureCopy({ kind: 'browser-unreachable' })).toBe('failBrowserRoute')
        expect(failureCopy({ kind: 'voice-not-here' })).toBe('failVoiceNotHere')
        expect(failureCopy({ kind: 'synthesis-error' })).toBe('failDevice')
        expect(failureCopy({ kind: 'unavailable' })).toBe('failPlayback')
    })

    it('T3: a language without data and a missing engine have their own copy; a clip failure keeps failPlayback', () => {
        expect(failureCopy({ kind: 'language-unavailable' })).toBe('failLanguageData')
        expect(failureCopy({ kind: 'engine-unavailable' })).toBe('failNoDeviceSpeech')
        expect(failureCopy({ kind: 'hidden' })).toBe('failGeneric')
        expect(failureCopy({ kind: 'unavailable' })).toBe('failPlayback')
    })

    it('T14: device voices group by language in code order, voices by label, voices without a language last', () => {
        const groups = deviceVoiceGroups([
            { id: 'z', label: 'Zed', lang: 'ko-KR' },
            { id: 'plain', label: 'Plain' },
            { id: 'b', label: 'Bea', lang: 'en-US' },
            { id: 'a', label: 'Abe', lang: 'en-US' },
            { id: 'gb', label: 'Gus', lang: 'en-GB' },
        ])
        expect(groups).toEqual([
            { language: 'en-GB', voices: [{ id: 'gb', label: 'Gus', lang: 'en-GB' }] },
            { language: 'en-US', voices: [{ id: 'a', label: 'Abe', lang: 'en-US' }, { id: 'b', label: 'Bea', lang: 'en-US' }] },
            { language: 'ko-KR', voices: [{ id: 'z', label: 'Zed', lang: 'ko-KR' }] },
            { language: null, voices: [{ id: 'plain', label: 'Plain' }] },
        ])
        expect(deviceVoiceGroups([])).toEqual([])
    })

    it('T-V2: every unusable reason names the repair copy and the repair action', () => {
        const expected: Record<UnusableReason, string> = {
            'unknown-adapter': 'unknownKind', 'needs-key': 'needsKey', 'endpoint': 'invalidAddress', 'settings': 'silentRepair',
        }
        for (const reason of Object.keys(expected) as UnusableReason[]) {
            expect(unusableCopy(reason)).toEqual({ key: expected[reason], action: 'repair' })
        }
    })

    it('the store notice says where voices are kept and names a session-only or unreadable file', () => {
        expect(storeNotice('persisted', false)).toEqual({ place: 'deviceOnly', status: null })
        expect(storeNotice('persisted', true)).toEqual({ place: 'serverOnly', status: null })
        expect(storeNotice('session-only', false).status).toBe('statusSessionOnly')
        expect(storeNotice('unreadable-kept', true).status).toBe('statusUnreadable')
    })
})

describe('sectionView (T-V2)', () => {
    it('shows language and rate for a device voice and hides both for a server voice, keeping what is stored', async () => {
        await setBinding('a1', { selection: 'profile', profileId: 'pdev', mode: 'manual', quickChat: 'off', content: 'conversation' })
        await setBinding('a2', { selection: 'profile', profileId: 'psrv', mode: 'streaming', quickChat: 'manual', content: 'conversation' })
        const device = sectionView(getVoiceSnapshot(), 'a1')
        expect(device).toMatchObject({ selection: 'profile', profileId: 'pdev', showLanguage: true, language: 'en-US', showRate: true, rate: 1.5, readReplies: 'manual', quickChat: 'off', broken: false })
        const server = sectionView(getVoiceSnapshot(), 'a2')
        expect(server).toMatchObject({ profileId: 'psrv', showLanguage: false, language: 'ko-KR', showRate: false, readReplies: 'streaming', quickChat: 'manual' })
    })

    it('follows the device default and names the other assistants that share the profile', async () => {
        await setBinding('a1', { selection: 'device-default', mode: 'manual', quickChat: 'off', content: 'conversation' })
        await setBinding('a2', { selection: 'profile', profileId: 'pdev', mode: 'manual', quickChat: 'off', content: 'conversation' })
        await setBinding('a3', { selection: 'off', mode: 'manual', quickChat: 'off', content: 'conversation' })
        const view = sectionView(getVoiceSnapshot(), 'a1')
        expect(view.selection).toBe('device-default')
        expect(view.profileId).toBe('pdev')
        expect(view.sharedWith).toEqual([{ assistantId: 'a2', via: 'profile' }])
        expect(sectionView(getVoiceSnapshot(), 'a3')).toMatchObject({ selection: 'off', profileId: null, showLanguage: false })
    })

    it('reads no binding as unset, an unknown profile as broken and an unknown adapter as having no controls', async () => {
        expect(sectionView(getVoiceSnapshot(), 'nobody').selection).toBe('unset')
        await setBinding('a1', { selection: 'profile', profileId: 'gone', mode: 'manual', quickChat: 'off', content: 'conversation' })
        expect(sectionView(getVoiceSnapshot(), 'a1')).toMatchObject({ selection: 'profile', broken: true, showLanguage: false })
        await setBinding('a2', { selection: 'profile', profileId: 'podd', mode: 'manual', quickChat: 'off', content: 'conversation' })
        expect(sectionView(getVoiceSnapshot(), 'a2')).toMatchObject({ broken: false, showLanguage: false, showRate: false })
        await setBinding('a3', { selection: 'profile', mode: 'manual', quickChat: 'off', content: 'conversation' })
        expect(sectionView(getVoiceSnapshot(), 'a3').selection).toBe('missing')
    })
})

describe('readRepliesChoice (T17)', () => {
    it('maps each level for the Read replies select: every level is its own choice', () => {
        expect(readRepliesChoice('off')).toBe('off')
        expect(readRepliesChoice('manual')).toBe('manual')
        expect(readRepliesChoice('after-reply')).toBe('after-reply')
        expect(readRepliesChoice('streaming')).toBe('streaming')
    })

    it('the section view shows each stored level under both selects and says when Quick Chat is above Read replies', async () => {
        await setBinding('a1', { selection: 'profile', profileId: 'pdev', mode: 'after-reply', quickChat: 'after-reply', content: 'conversation' })
        await setBinding('a2', { selection: 'profile', profileId: 'pdev', mode: 'streaming', quickChat: 'streaming', content: 'conversation' })
        expect(sectionView(getVoiceSnapshot(), 'a1')).toMatchObject({ readReplies: 'after-reply', quickChat: 'after-reply', quickChatAboveReplies: false })
        expect(sectionView(getVoiceSnapshot(), 'a2')).toMatchObject({ readReplies: 'streaming', quickChat: 'streaming', quickChatAboveReplies: false })
        await setBinding('a1', { mode: 'manual' })
        expect(sectionView(getVoiceSnapshot(), 'a1')).toMatchObject({ readReplies: 'manual', quickChat: 'after-reply', quickChatAboveReplies: true })
        expect(sectionView(getVoiceSnapshot(), 'nobody').quickChatAboveReplies).toBe(false)
    })
})

describe('dialogView', () => {
    it('lists connections and profiles with kind, readable settings, users and the default; an unknown kind is read-only', async () => {
        await setBinding('a1', { selection: 'profile', profileId: 'psrv', mode: 'manual', quickChat: 'off', content: 'conversation' })
        await setBinding('a2', { selection: 'device-default', mode: 'manual', quickChat: 'off', content: 'conversation' })
        const view = dialogView(getVoiceSnapshot())
        expect(view.defaultProfileId).toBe('pdev')
        const byId = (id: string) => view.connections.find((entry) => entry.id === id)
        expect(byId('dev')).toMatchObject({ kind: 'device', server: null, readOnly: false, label: 'This device', profileIds: ['pdev'] })
        expect(byId('srv')).toMatchObject({ kind: 'server', server: SERVER, readOnly: false, profileIds: ['psrv'] })
        expect(byId('odd')).toMatchObject({ kind: 'unknown', readOnly: true })
        const profile = (id: string) => view.profiles.find((entry) => entry.id === id)
        expect(profile('psrv')).toMatchObject({ kind: 'server', voice: 'nova', language: 'ko-KR', usedBy: [{ assistantId: 'a1', via: 'profile' }], isDefault: false })
        expect(profile('pdev')).toMatchObject({ kind: 'device', usedBy: [{ assistantId: 'a2', via: 'device-default' }], isDefault: true })
        expect(profile('podd')).toMatchObject({ kind: 'unknown', usedBy: [] })
    })

    it('shows a malformed stored entry instead of throwing', async () => {
        const snapshot = { loaded: true, raw: { v: 1, connections: { bad: 5, ok: { adapter: 'device-speech' } }, profiles: { p: { connectionId: 'missing' } }, bindings: {} } }
        const view = dialogView(snapshot)
        expect(view.connections.find((entry) => entry.id === 'bad')).toMatchObject({ kind: null, adapter: null, readOnly: true })
        expect(view.profiles[0]).toMatchObject({ id: 'p', kind: null, connectionId: 'missing' })
        expect(dialogView({ loaded: false, raw: {} })).toEqual({ defaultProfileId: null, connections: [], profiles: [] })
    })
})
