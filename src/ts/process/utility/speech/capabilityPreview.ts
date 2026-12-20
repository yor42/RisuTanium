/**
 * A pure preview of switching a profile from one adapter to another. It reports what would be lost
 * and what needs the user's confirmation; it never changes its inputs, never substitutes a locale and
 * never chooses a new voice.
 */
import type { SpeechCapabilities, SpeechFeature, SpeechLocality, SpeechOptions } from './types'

/** The adapter a profile points at, as far as a preview can tell. */
export interface AdapterSnapshot {
    capabilities: SpeechCapabilities
    /** The destination origin (scheme, host and port) of a network adapter; null for one that has none. */
    destination: string | null
    /** The selected voice id, or null when the adapter uses its implicit voice. */
    voiceId: string | null
    /** The options the profile currently sets. */
    options: SpeechOptions
    /**
     * Whether the connection's private-network decision is enforced for this adapter: `native` in the app,
     * `literal-only` in a browser page (a literal private address, such as RFC 1918, 100.64/10,
     * link-local or unique-local, is refused when the connection does not allow it, as in the app; loopback is
     * always allowed; a name that resolves to a private address is not recognised), `none` when the adapter
     * makes no network request.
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
    if (to.capabilities.locality === 'network' && (from.capabilities.locality !== 'network' || from.destination !== to.destination)) {
        confirm.network = true
    }
    if (from.destination !== to.destination) {
        confirm.destination = { from: from.destination, to: to.destination }
        if (to.privateEnforcement === 'literal-only') confirm.privateEnforcement = 'literal-only'
    }
    const fromLocale = from.options.locale ?? null
    if (fromLocale !== null) {
        const toLocale = to.capabilities.features.has('locale') ? (to.options.locale ?? fromLocale) : null
        if (toLocale !== fromLocale) confirm.locale = { from: fromLocale, to: toLocale }
    }

    const voiceReset = from.voiceId !== null && (
        from.capabilities.output !== to.capabilities.output
        || from.destination !== to.destination
        || to.capabilities.voices === 'implicit'
    )
    return { kept, dropped, confirm, voiceReset }
}
