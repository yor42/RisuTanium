/**
 * The adapter registry of the voice UI: it turns a stored connection and profile into a speech adapter and into the snapshot the
 * capability preview compares. It is keyless by construction (`key: null`), and a connection that names a credential is refused,
 * never used anonymously. The private-network decision is read only from the connection being built. Node-safe at load: it reads
 * no window, speech or audio global until an adapter method runs.
 */
import { createNativeSpeechAdapter, type NativeSpeechSeams } from './adapters/nativeSpeech'
import { createOpenAIClipAdapter, type ClipAdapterSeams, type ClipFormat } from './adapters/openaiClip'
import type { AdapterChangePreview, AdapterSnapshot } from './capabilityPreview'
import { resolveProfile, type VoiceSnapshot } from './voiceResolve'
import type { VoiceConnection, VoiceJson, VoiceProfile } from './voiceTypes'
import type { SpeechAdapter, SpeechCapabilities, SpeechFailure, SpeechFeature, SpeechOptions } from './types'

export const DEVICE_SPEECH_ADAPTER = 'device-speech'
export const SPEECH_SERVER_ADAPTER = 'openai-speech'

export const CLIP_FORMATS: readonly ClipFormat[] = ['mp3', 'opus', 'aac', 'flac', 'wav']

export const RATE_MIN = 0.5
export const RATE_MAX = 2

export interface SpeechServerSettings {
    baseUrl: string
    model: string
    format: ClipFormat
    allowPrivate: boolean
}

type JsonObject = { [key: string]: VoiceJson }

function isJsonObject(value: VoiceJson | undefined): value is JsonObject {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function ownMember(object: JsonObject, key: string): VoiceJson | undefined {
    return Object.prototype.hasOwnProperty.call(object, key) ? object[key] : undefined
}

function putMember(object: JsonObject, key: string, value: VoiceJson): void {
    Object.defineProperty(object, key, { value, enumerable: true, writable: true, configurable: true })
}

/** The server connection settings, or null unless every member is present and typed. */
export function readServerSettings(settings: VoiceJson | undefined): SpeechServerSettings | null {
    if (!isJsonObject(settings)) return null
    const baseUrl = ownMember(settings, 'baseUrl')
    const model = ownMember(settings, 'model')
    const format = ownMember(settings, 'format')
    const allowPrivate = ownMember(settings, 'allowPrivate')
    if (typeof baseUrl !== 'string' || typeof model !== 'string' || typeof allowPrivate !== 'boolean') return null
    if (typeof format !== 'string') return null
    const known = CLIP_FORMATS.find((candidate) => candidate === format)
    if (known === undefined) return null
    return { baseUrl, model, format: known, allowPrivate }
}

/**
 * The settings after a patch. A null member is removed, any other value is set, and every member the patch does not name is kept
 * as stored: the writer replaces `settings` wholesale, so a caller that dropped an unknown member would erase it. An empty result is null.
 */
export function mergeSettings(previous: VoiceJson | undefined, patch: Record<string, VoiceJson | null>): VoiceJson | null {
    const merged: JsonObject = {}
    if (isJsonObject(previous)) {
        for (const key of Object.keys(previous)) putMember(merged, key, previous[key])
    }
    for (const key of Object.keys(patch)) {
        const value = patch[key]
        if (value === null) {
            delete merged[key]
        } else {
            putMember(merged, key, value)
        }
    }
    return Object.keys(merged).length === 0 ? null : merged
}

/** The stored speaking rate, a finite number within the supported range, or null. */
export function profileRate(profile: VoiceProfile): number | null {
    const settings = profile.settings
    if (!isJsonObject(settings)) return null
    const rate = ownMember(settings, 'rate')
    return typeof rate === 'number' && Number.isFinite(rate) && rate >= RATE_MIN && rate <= RATE_MAX ? rate : null
}

/** What the adapter of an id can honour, known without building one. An unknown id has no features. */
export function adapterFeatures(adapterId: string): ReadonlySet<SpeechFeature> {
    if (adapterId === DEVICE_SPEECH_ADAPTER) return new Set<SpeechFeature>(['rate', 'pitch', 'locale'])
    return new Set<SpeechFeature>()
}

export type BuiltVoice =
    | { ok: true, adapter: SpeechAdapter, caps: SpeechCapabilities, snapshot: AdapterSnapshot }
    | { ok: false, reason: 'unknown-adapter' | 'needs-key' | 'settings' | 'endpoint', failure?: SpeechFailure }

export interface BuildEnv {
    /** True in the app, where the private-network block is enforced natively; false in a browser page (literal addresses only). */
    inApp: boolean
}

export interface BuildSeams {
    native?: NativeSpeechSeams
    clip?: ClipAdapterSeams
}

/** The options a request may carry: the profile's rate and language, each only when the adapter supports it. */
export function requestOptions(profile: VoiceProfile, caps: SpeechCapabilities): SpeechOptions {
    const options: SpeechOptions = {}
    const rate = profileRate(profile)
    if (rate !== null && caps.features.has('rate')) options.rate = rate
    if (typeof profile.language === 'string' && profile.language !== '' && caps.features.has('locale')) options.locale = profile.language
    return options
}

function profileOptions(profile: VoiceProfile): SpeechOptions {
    const options: SpeechOptions = {}
    const rate = profileRate(profile)
    if (rate !== null) options.rate = rate
    if (typeof profile.language === 'string' && profile.language !== '') options.locale = profile.language
    return options
}

function voiceIdOf(profile: VoiceProfile): string | null {
    return typeof profile.voice === 'string' && profile.voice !== '' ? profile.voice : null
}

export function buildVoiceAdapter(
    profile: VoiceProfile,
    connection: VoiceConnection,
    env: BuildEnv,
    seams: BuildSeams = {},
): BuiltVoice {
    const voiceId = voiceIdOf(profile)
    if (connection.adapter === DEVICE_SPEECH_ADAPTER) {
        const adapter = createNativeSpeechAdapter({ voiceId }, seams.native)
        const caps = adapter.capabilities()
        return {
            ok: true,
            adapter,
            caps,
            snapshot: {
                capabilities: caps,
                destination: null,
                voiceId,
                options: profileOptions(profile),
                privateEnforcement: 'none',
            },
        }
    }
    if (connection.adapter !== SPEECH_SERVER_ADAPTER) return { ok: false, reason: 'unknown-adapter' }
    if (connection.credentialRef !== undefined) return { ok: false, reason: 'needs-key' }
    const settings = readServerSettings(connection.settings)
    if (settings === null || voiceId === null) return { ok: false, reason: 'settings' }
    const built = createOpenAIClipAdapter({
        baseUrl: settings.baseUrl,
        model: settings.model,
        voice: voiceId,
        format: settings.format,
        key: null,
        allowPrivate: settings.allowPrivate,
    }, seams.clip)
    if (!built.ok) return { ok: false, reason: 'endpoint', failure: built.failure }
    let destination: string
    try {
        destination = new URL(settings.baseUrl).origin
    } catch {
        return { ok: false, reason: 'endpoint' }
    }
    const caps = built.adapter.capabilities()
    return {
        ok: true,
        adapter: built.adapter,
        caps,
        snapshot: {
            capabilities: caps,
            destination,
            voiceId,
            options: profileOptions(profile),
            privateEnforcement: env.inApp ? 'native' : 'literal-only',
        },
    }
}

/** The "from" of every switch that starts with no working route; it has no destination and no features. */
export const NO_ROUTE: AdapterSnapshot = {
    capabilities: { output: 'native', voices: 'implicit', locality: 'unknown', features: new Set(), availability: 'unavailable' },
    destination: null,
    voiceId: null,
    options: {},
    privateEnforcement: 'none',
}

/** The snapshot of one profile's route, or NO_ROUTE for no profile or one that cannot be built. It never starts anything. */
export function routeSnapshot(
    snapshot: VoiceSnapshot,
    profileId: string | null,
    env: BuildEnv,
    seams: BuildSeams = {},
): AdapterSnapshot {
    if (profileId === null) return NO_ROUTE
    const resolved = resolveProfile(profileId, snapshot)
    if (resolved.ok === false) return NO_ROUTE
    const built = buildVoiceAdapter(resolved.profile, resolved.connection, env, seams)
    return built.ok ? built.snapshot : NO_ROUTE
}

/**
 * Whether a preview needs the user's confirmation. `route` is switching an assistant or the device default to another profile: it
 * asks when the target is a network destination, since the target profile keeps its own options. `adapter` is one profile changing
 * its connection, or a connection changing kind or address, and also asks when options or the voice would be lost.
 */
export function needsConfirm(preview: AdapterChangePreview, kind: 'route' | 'adapter'): boolean {
    const { confirm } = preview
    const destination = confirm.destination !== undefined && confirm.destination.to !== null
    const toNetwork = confirm.network === true || destination
    if (kind === 'route') return toNetwork
    return toNetwork || confirm.locale !== undefined || preview.dropped.length > 0 || preview.voiceReset
}
