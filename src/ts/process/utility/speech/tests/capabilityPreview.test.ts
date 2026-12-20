// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { previewAdapterChange, type AdapterSnapshot } from '../capabilityPreview'
import type { SpeechFeature } from '../types'

function snapshot(over: {
    output?: 'native' | 'clip'
    locality?: 'device' | 'network' | 'unknown'
    features?: SpeechFeature[]
    voices?: 'implicit' | 'manual' | 'discoverable'
    host?: string | null
    voiceId?: string | null
    options?: AdapterSnapshot['options']
    privateEnforcement?: AdapterSnapshot['privateEnforcement']
}): AdapterSnapshot {
    return {
        capabilities: {
            output: over.output ?? 'clip',
            voices: over.voices ?? 'manual',
            locality: over.locality ?? 'network',
            features: new Set(over.features ?? []),
            availability: 'available',
        },
        destinationHost: over.host === undefined ? 'tts.example.com' : over.host,
        voiceId: over.voiceId === undefined ? 'alloy' : over.voiceId,
        options: over.options ?? {},
        privateEnforcement: over.privateEnforcement ?? 'native',
    }
}

describe('previewAdapterChange', () => {
    it('drops an unsupported option and requires a locale confirmation without substituting a locale', () => {
        const from = snapshot({ output: 'native', locality: 'unknown', features: ['rate', 'pitch', 'locale'], host: null, options: { rate: 1.2, pitch: 0.9, locale: 'ko-KR' } })
        const to = snapshot({ features: ['rate'] })
        const preview = previewAdapterChange(from, to)
        expect(preview.kept).toEqual({ rate: 1.2 })
        expect(preview.dropped).toEqual([
            { option: 'pitch', reason: 'unsupported' },
            { option: 'locale', reason: 'unsupported' },
        ])
        expect(preview.confirm.locale).toEqual({ from: 'ko-KR', to: null })
    })

    it('requires a confirmation for a locality change, a network switch and a new destination host', () => {
        const device = snapshot({ locality: 'device', host: '127.0.0.1' })
        const hosted = snapshot({ locality: 'network', host: 'api.example.com' })
        const preview = previewAdapterChange(device, hosted)
        expect(preview.confirm.locality).toEqual({ from: 'device', to: 'network' })
        expect(preview.confirm.network).toBe(true)
        expect(preview.confirm.destination).toEqual({ from: '127.0.0.1', to: 'api.example.com' })
    })

    it('requires a confirmation for another network host even when locality is unchanged', () => {
        const preview = previewAdapterChange(snapshot({ host: 'a.example.com' }), snapshot({ host: 'b.example.com' }))
        expect(preview.confirm.locality).toBeUndefined()
        expect(preview.confirm.network).toBe(true)
        expect(preview.confirm.destination).toEqual({ from: 'a.example.com', to: 'b.example.com' })
    })

    it('asks for nothing when the same host keeps its locale and locality', () => {
        const same = snapshot({ features: ['locale'], options: { locale: 'en-US' } })
        const preview = previewAdapterChange(same, snapshot({ features: ['locale'], options: { locale: 'en-US' } }))
        expect(preview.confirm).toEqual({})
        expect(preview.dropped).toEqual([])
        expect(preview.voiceReset).toBe(false)
    })

    it('confirms a locale the target sets differently and keeps the source locale otherwise', () => {
        const from = snapshot({ features: ['locale'], options: { locale: 'en-US' } })
        expect(previewAdapterChange(from, snapshot({ features: ['locale'], options: { locale: 'ja-JP' } })).confirm.locale)
            .toEqual({ from: 'en-US', to: 'ja-JP' })
        expect(previewAdapterChange(from, snapshot({ features: ['locale'] })).confirm.locale).toBeUndefined()
    })

    it('resets the voice when the output or destination changes, and says when private blocking is literal-only', () => {
        const preview = previewAdapterChange(
            snapshot({ host: 'a.example.com', voiceId: 'alloy' }),
            snapshot({ host: 'b.example.com', privateEnforcement: 'literal-only' }),
        )
        expect(preview.voiceReset).toBe(true)
        expect(preview.confirm.privateEnforcement).toBe('literal-only')
        expect(previewAdapterChange(snapshot({ voiceId: null, host: 'a' }), snapshot({ host: 'b' })).voiceReset).toBe(false)
    })

    it('never mutates its inputs', () => {
        const from = snapshot({ features: ['rate'], options: { rate: 1, pitch: 2, locale: 'ko-KR' } })
        const to = snapshot({ host: 'other.example.com', options: { locale: 'en-US' } })
        const before = JSON.stringify([from, to, [...from.capabilities.features]])
        previewAdapterChange(from, to)
        expect(JSON.stringify([from, to, [...from.capabilities.features]])).toBe(before)
    })
})
