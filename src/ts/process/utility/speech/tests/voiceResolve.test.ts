// @vitest-environment node

/**
 * The pure resolver: exact assistant ids only, no fallback, every silent reason distinct. The documents are hand-written v1
 * JSON read through the real decoder. Regression reproducers T1 to T5 and T12; the mutants "falls back to the default or the
 * first binding", "matches by name or case", "duplicate reads as ok", "deleting is skipped", "device-default stands in for a
 * missing selection", "off reads as missing", "manual bypasses off, reading-off or background", "manual is blocked by mute",
 * "a surface raises the level" and "`{}` maps" turn them red.
 */
import { describe, expect, test } from 'vitest'
import { decodeVoiceDoc } from '../voiceDoc'
import { affectedAssistants, affectedProfiles, resolveProfile, resolveVoice, type ResolveInput, type VoiceSnapshot } from '../voiceResolve'
import type { AssistantLookup, VoiceAssistantState, VoiceLevel, VoiceResolution, VoiceSilentReason, VoiceSurface, VoiceTrigger } from '../voiceTypes'

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text)

function snapshotOf(text: string): VoiceSnapshot {
    const decoded = decodeVoiceDoc(bytesOf(text))
    if (decoded.kind !== 'loaded') {
        throw new Error('fixture does not read as loaded')
    }
    return { loaded: true, raw: decoded.raw }
}

function lookupOf(states: Record<string, VoiceAssistantState>): AssistantLookup {
    return { find: (id) => Object.prototype.hasOwnProperty.call(states, id) ? states[id] : 'unknown' }
}

const binding = (extra: Record<string, unknown> = {}) => JSON.stringify({
    selection: 'profile', profileId: 'p1', mode: 'after-reply', quickChat: 'after-reply', content: 'conversation', ...extra,
})

function doc(bindings: string, extra = ''): string {
    return `{"v":1,"defaultProfileId":"pd","connections":{"c1":{"adapter":"device-speech","keep":{"n":1}}},`
        + `"profiles":{"p1":{"connectionId":"c1","voice":"one"},"p2":{"connectionId":"c1","voice":"two"},"pd":{"connectionId":"c1","voice":"dflt"}},`
        + `"bindings":${bindings}${extra}}`
}

function input(over: Partial<ResolveInput> & { snapshot: VoiceSnapshot }): ResolveInput {
    return { assistantId: 'a1', trigger: 'auto', surface: 'hybrid', lookup: lookupOf({ a1: 'ok' }), ...over }
}

const reasonOf = (result: VoiceResolution): string => result.kind === 'silent' ? result.reason : 'speak'

describe('exact id, no fallback (T1, T2, T3)', () => {
    const snapshot = snapshotOf(doc(`{"a1":${binding({ profileId: 'p1' })},"a2":${binding({ profileId: 'p2' })}}`))
    const lookup = lookupOf({ a1: 'ok', a2: 'ok' })

    test('two assistants on one preset get their own voice by exact id', () => {
        const first = resolveVoice(input({ snapshot, lookup, assistantId: 'a1' }))
        const second = resolveVoice(input({ snapshot, lookup, assistantId: 'a2' }))
        expect(first.kind === 'speak' && first.profile.voice).toBe('one')
        expect(second.kind === 'speak' && second.profile.voice).toBe('two')
        expect(first.kind === 'speak' && first.via).toBe('profile')
    })

    test('an assistant without a binding is silent and never takes the default or a neighbour', () => {
        const result = resolveVoice(input({ snapshot, lookup: lookupOf({ a1: 'ok', a2: 'ok', a3: 'ok' }), assistantId: 'a3' }))
        expect(result).toEqual({ kind: 'silent', reason: 'no-binding', repair: 'set-up' })
    })

    test('an unbound id is silent for null and undefined', () => {
        expect(resolveVoice(input({ snapshot, assistantId: null }))).toEqual({ kind: 'silent', reason: 'no-assistant', repair: 'none' })
        expect(reasonOf(resolveVoice(input({ snapshot, assistantId: undefined })))).toBe('no-assistant')
    })

    test.each([
        ['empty id', '', 'invalid-assistant-id'],
        ['numeric id', 5, 'invalid-assistant-id'],
        ['id of 129 units', 'x'.repeat(129), 'invalid-assistant-id'],
        ['control character', 'a\u0001', 'invalid-assistant-id'],
        ['prototype name', '__proto__', 'unknown-assistant'],
        ['constructor name', 'constructor', 'unknown-assistant'],
        ['a name that is not an id', 'Helper', 'unknown-assistant'],
        ['a differently cased id', 'A1', 'unknown-assistant'],
    ])('%s is silent and never reaches a neighbour', (_name, id, reason) => {
        const result = resolveVoice(input({ snapshot, lookup, assistantId: id as unknown as string }))
        expect(reasonOf(result)).toBe(reason)
    })

    test('the binding is found by the exact id even when the lookup accepts any id: no case folding, trimming or prefix match', () => {
        const permissive: AssistantLookup = { find: () => 'ok' }
        for (const id of ['A1', 'a1 ', ' a1', 'a', 'a11', 'a1́']) {
            expect(reasonOf(resolveVoice(input({ snapshot, lookup: permissive, assistantId: id })))).toBe('no-binding')
        }
        expect(resolveVoice(input({ snapshot, lookup: permissive, assistantId: 'a1' })).kind).toBe('speak')
    })

    test('a repeated id, a deleting id and a stale capture are silent with their own reason', () => {
        const states = lookupOf({ a1: 'ok', dup: 'duplicate', gone: 'deleting' })
        expect(reasonOf(resolveVoice(input({ snapshot, lookup: states, assistantId: 'dup' })))).toBe('duplicate-assistant')
        expect(reasonOf(resolveVoice(input({ snapshot, lookup: states, assistantId: 'gone' })))).toBe('assistant-deleting')
        expect(reasonOf(resolveVoice(input({ snapshot, lookup: states, assistantId: 'a1', expectedAssistantId: 'a2' })))).toBe('stale-assistant')
        expect(resolveVoice(input({ snapshot, lookup: states, assistantId: 'a1', expectedAssistantId: 'a1' })).kind).toBe('speak')
    })

    test('a lookup that throws or answers nonsense is unknown', () => {
        const throwing: AssistantLookup = { find: () => { throw new Error('boom') } }
        const nonsense = { find: () => 'yes' } as unknown as AssistantLookup
        expect(reasonOf(resolveVoice(input({ snapshot, lookup: throwing })))).toBe('unknown-assistant')
        expect(reasonOf(resolveVoice(input({ snapshot, lookup: nonsense })))).toBe('unknown-assistant')
    })

    test('hostile snapshots never throw', () => {
        for (const raw of [null, 5, [], 'x', { bindings: [] }, { bindings: 5 }, { bindings: { a1: 5 } }, { v: 1, bindings: { a1: [] } }]) {
            const hostile = { loaded: true, raw } as unknown as VoiceSnapshot
            expect(resolveVoice(input({ snapshot: hostile })).kind).toBe('silent')
        }
        expect(resolveVoice(input({ snapshot: null as unknown as VoiceSnapshot })).kind).toBe('silent')
    })

    test('the background surface is silent even for a manual trigger', () => {
        expect(reasonOf(resolveVoice(input({ snapshot, surface: 'background', trigger: 'manual' })))).toBe('background')
        expect(reasonOf(resolveVoice(input({ snapshot, surface: 'background' })))).toBe('background')
    })
})

describe('the five cases of a choice (T4)', () => {
    const cases: Array<[string, string, VoiceSilentReason | 'speak', string]> = [
        ['Off', binding({ selection: 'off' }), 'voice-off', 'none'],
        ['device default set', binding({ selection: 'device-default', profileId: undefined }), 'speak', 'none'],
        ['selection absent', binding({ selection: undefined }), 'selection-missing', 'set-up'],
        ['unknown selection', binding({ selection: 'whatever' }), 'selection-missing', 'set-up'],
        ['profile without profileId', binding({ profileId: undefined }), 'selection-missing', 'set-up'],
        ['profile id not a string', binding({ profileId: 7 }), 'selection-missing', 'set-up'],
        ['profile missing', binding({ profileId: 'nope' }), 'profile-missing', 'repair'],
        ['profile malformed', binding({ profileId: 'bad' }), 'profile-malformed', 'repair'],
        ['connection missing', binding({ profileId: 'orphan' }), 'connection-missing', 'repair'],
        ['connection malformed', binding({ profileId: 'weak' }), 'connection-malformed', 'repair'],
        ['mode not valid', binding({ mode: 'loud' }), 'malformed-binding', 'repair'],
        ['quickChat not valid', binding({ quickChat: 3 }), 'malformed-binding', 'repair'],
        ['content not valid', binding({ content: 'all' }), 'malformed-binding', 'repair'],
    ]
    const text = `{"v":1,"defaultProfileId":"pd","connections":{"c1":{"adapter":"device-speech"},"cbad":{"label":"no adapter"}},`
        + `"profiles":{"p1":{"connectionId":"c1"},"pd":{"connectionId":"c1"},"bad":[],"orphan":{"connectionId":"zz"},"weak":{"connectionId":"cbad"}},`
        + `"bindings":{"a1":BINDING}}`

    test.each(cases)('%s', (_name, stored, expected, repair) => {
        const snapshot = snapshotOf(text.replace('BINDING', stored))
        const result = resolveVoice(input({ snapshot }))
        expect(reasonOf(result)).toBe(expected)
        if (result.kind === 'silent') {
            expect(result.repair).toBe(repair)
        } else {
            expect(result.via).toBe('device-default')
            expect(result.profileId).toBe('pd')
        }
    })

    test('device default unset is its own reason and a stored binding never substitutes another profile', () => {
        const unset = snapshotOf(`{"v":1,"connections":{"c1":{"adapter":"x"}},"profiles":{"p1":{"connectionId":"c1"}},"bindings":{"a1":${binding({ selection: 'device-default' })}}}`)
        expect(resolveVoice(input({ snapshot: unset }))).toEqual({ kind: 'silent', reason: 'default-unset', repair: 'set-up' })
        const absentSelection = snapshotOf(`{"v":1,"defaultProfileId":"p1","connections":{"c1":{"adapter":"x"}},"profiles":{"p1":{"connectionId":"c1"}},"bindings":{"a1":${binding({ selection: undefined })}}}`)
        expect(reasonOf(resolveVoice(input({ snapshot: absentSelection })))).toBe('selection-missing')
    })

    test('resolveProfile reports the usable pair or the broken part for the typed preview', () => {
        const snapshot = snapshotOf(text.replace('BINDING', '{}'))
        const ok = resolveProfile('p1', snapshot)
        expect(ok.ok && ok.connection.adapter).toBe('device-speech')
        expect(resolveProfile('nope', snapshot)).toEqual({ ok: false, reason: 'profile-missing' })
        expect(resolveProfile('weak', snapshot)).toEqual({ ok: false, reason: 'connection-malformed' })
    })

    test('the route carries the stored objects with their unknown members', () => {
        const snapshot = snapshotOf(doc(`{"a1":${binding()}}`))
        const result = resolveVoice(input({ snapshot }))
        expect(result.kind === 'speak' && result.connection.keep).toEqual({ n: 1 })
    })
})

describe('precedence matrix (T5)', () => {
    const levels: VoiceLevel[] = ['off', 'manual', 'after-reply', 'streaming']
    const reads = (level: VoiceLevel) => level === 'after-reply' || level === 'streaming'
    const allows = (level: VoiceLevel) => level !== 'off'

    function expected(trigger: VoiceTrigger, surface: VoiceSurface, mode: VoiceLevel, quick: VoiceLevel, muted: boolean): string {
        if (surface === 'background') {
            return 'background'
        }
        const modeOk = trigger === 'manual' ? allows(mode) : reads(mode)
        const surfaceOk = surface === 'hybrid' || (trigger === 'manual' ? allows(quick) : reads(quick))
        if (!modeOk) {
            return 'reading-off'
        }
        if (!surfaceOk) {
            return trigger === 'manual' ? 'reading-off' : 'surface-denied'
        }
        return trigger === 'auto' && muted ? 'muted' : 'speak'
    }

    test('every combination matches the hand-written rule', () => {
        let count = 0
        for (const trigger of ['auto', 'manual'] as const) {
            for (const surface of ['hybrid', 'quick-chat', 'background'] as const) {
                for (const mode of levels) {
                    for (const quick of levels) {
                        for (const muted of [false, true]) {
                            const snapshot = snapshotOf(doc(`{"a1":${binding({ mode, quickChat: quick })}}`))
                            const result = resolveVoice(input({ snapshot, trigger, surface, muted }))
                            expect(`${trigger}/${surface}/${mode}/${quick}/${muted}: ${reasonOf(result)}`)
                                .toBe(`${trigger}/${surface}/${mode}/${quick}/${muted}: ${expected(trigger, surface, mode, quick, muted)}`)
                            count += 1
                        }
                    }
                }
            }
        }
        expect(count).toBe(192)
    })

    test('manual replay ignores mute, and a Quick Chat ceiling of off blocks even manual', () => {
        const snapshot = snapshotOf(doc(`{"a1":${binding({ mode: 'streaming', quickChat: 'off' })}}`))
        expect(resolveVoice(input({ snapshot, trigger: 'manual', muted: true })).kind).toBe('speak')
        expect(reasonOf(resolveVoice(input({ snapshot, trigger: 'manual', surface: 'quick-chat' })))).toBe('reading-off')
    })

    test('a surface never raises: the effective level is the lower of mode and the Quick Chat ceiling', () => {
        const snapshot = snapshotOf(doc(`{"a1":${binding({ mode: 'manual', quickChat: 'streaming' })}}`))
        const result = resolveVoice(input({ snapshot, trigger: 'manual', surface: 'quick-chat' }))
        expect(result.kind === 'speak' && result.effective).toBe('manual')
        expect(reasonOf(resolveVoice(input({ snapshot, trigger: 'auto', surface: 'quick-chat' })))).toBe('reading-off')
    })
})

describe('prototype-named ids (T12)', () => {
    test('__proto__ and constructor bind like any id and nothing inherits', () => {
        const text = '{"v":1,"connections":{"__proto__":{"adapter":"a"}},"profiles":{"constructor":{"connectionId":"__proto__"}},'
            + '"bindings":{"__proto__":{"selection":"profile","profileId":"constructor","mode":"manual","quickChat":"manual","content":"conversation"}}}'
        const snapshot = snapshotOf(text)
        const result = resolveVoice(input({ snapshot, assistantId: '__proto__', lookup: lookupOf(JSON.parse('{"__proto__":"ok"}') as Record<string, VoiceAssistantState>), trigger: 'manual' }))
        expect(result.kind).toBe('speak')
        expect(reasonOf(resolveVoice(input({ snapshot, assistantId: 'toString', lookup: lookupOf({ toString: 'ok' as VoiceAssistantState }), trigger: 'manual' })))).toBe('no-binding')
        expect(({} as Record<string, unknown>).adapter).toBeUndefined()
    })
})

describe('affected lists', () => {
    const snapshot = snapshotOf(doc(`{"a1":${binding({ profileId: 'p1' })},"a2":${binding({ selection: 'device-default', profileId: undefined })},"a3":${binding({ profileId: 'p2' })},"a4":5}`))

    test('a profile reaches the assistants that name it and, as the default, those that inherit it', () => {
        expect(affectedAssistants('p1', snapshot)).toEqual([{ assistantId: 'a1', via: 'profile' }])
        expect(affectedAssistants('pd', snapshot)).toEqual([{ assistantId: 'a2', via: 'device-default' }])
        expect(affectedAssistants('none', snapshot)).toEqual([])
    })

    test('a connection reaches the profiles that use it', () => {
        expect(affectedProfiles('c1', snapshot)).toEqual(['p1', 'p2', 'pd'])
        expect(affectedProfiles('zz', snapshot)).toEqual([])
    })
})
