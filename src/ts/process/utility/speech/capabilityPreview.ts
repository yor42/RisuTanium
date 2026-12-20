/**
 * A pure preview of switching a profile from one adapter to another. It reports what would be lost
 * and what needs the user's confirmation; it never changes its inputs, never substitutes a locale and
 * never chooses a new voice.
 */
import type { SpeechCapabilities, SpeechFeature, SpeechLocality, SpeechOptions } from './types'

/** The adapter a profile points at, as far as a preview can tell. */
export interface AdapterSnapshot {
    capabilities: SpeechCapabilities
    /** The destination host of a network adapter; null for one that has none. */
    destinationHost: string | null
    /** The selected voice id, or null when the adapter uses its implicit voice. */
    voiceId: string | null
    /** The options the profile currently sets. */
    options: SpeechOptions
    /**
     * Whether a private-address block is enforced for this adapter: `native` in the app, `literal-only` in a
     * browser page (only literal addresses are recognised, a name that resolves to one is not), `none` when
     * the adapter makes no network request.
     */
    privateEnforcement: 'native' | 'literal-only' | 'none'
}

export interface DroppedOption {
    option: keyof SpeechOptions
    reason: 'unsupported'
}

export interface AdapterChangePreview {
    /** The options the target adapter supports and keeps. */
    kept: SpeechOptions
    dropped: DroppedOption[]
    confirm: {
        locality?: { from: SpeechLocality, to: SpeechLocality }
        /** Set whenever the switch lands on a network adapter, which may be paid or hosted. */
        network?: true
        destination?: { from: string | null, to: string | null }
        locale?: { from: string | null, to: string | null }
        /** Set when the destination changes to one whose private-address block is only literal-address based. */
        privateEnforcement?: 'literal-only'
    }
    /** True when the old voice id has no meaning for the target; the caller keeps the old value until the user saves. */
    voiceReset: boolean
}

const OPTION_FEATURE: Record<keyof SpeechOptions, SpeechFeature> = {
    rate: 'rate',
    pitch: 'pitch',
    locale: 'locale',
    style: 'style',
}

const OPTION_KEYS = Object.keys(OPTION_FEATURE) as (keyof SpeechOptions)[]

export function previewAdapterChange(from: AdapterSnapshot, to: AdapterSnapshot): AdapterChangePreview {
    const kept: SpeechOptions = {}
    const dropped: DroppedOption[] = []
    for (const option of OPTION_KEYS) {
        const value = from.options[option]
        if (value === undefined) continue
        if (to.capabilities.features.has(OPTION_FEATURE[option])) {
            Object.assign(kept, { [option]: value })
        } else {
            dropped.push({ option, reason: 'unsupported' })
        }
    }

    const confirm: AdapterChangePreview['confirm'] = {}
    if (from.capabilities.locality !== to.capabilities.locality) {
        confirm.locality = { from: from.capabilities.locality, to: to.capabilities.locality }
    }
    if (to.capabilities.locality === 'network' && (from.capabilities.locality !== 'network' || from.destinationHost !== to.destinationHost)) {
        confirm.network = true
    }
    if (from.destinationHost !== to.destinationHost) {
        confirm.destination = { from: from.destinationHost, to: to.destinationHost }
        if (to.privateEnforcement === 'literal-only') confirm.privateEnforcement = 'literal-only'
    }
    const fromLocale = from.options.locale ?? null
    if (fromLocale !== null) {
        const toLocale = to.capabilities.features.has('locale') ? (to.options.locale ?? fromLocale) : null
        if (toLocale !== fromLocale) confirm.locale = { from: fromLocale, to: toLocale }
    }

    const voiceReset = from.voiceId !== null && (
        from.capabilities.output !== to.capabilities.output
        || from.destinationHost !== to.destinationHost
        || to.capabilities.voices === 'implicit'
    )
    return { kept, dropped, confirm, voiceReset }
}
