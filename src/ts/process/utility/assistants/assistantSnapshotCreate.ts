import { isAssistantImageKey, isAssistantStateName, MAX_ASSISTANT_STATE_IMAGES } from './assistantModel'
import { createAssistantRecord, precheckCreateAssistant, type AssistantImageRefusal } from './assistantStore'
import type { AssistantImageDeps, AssistantImageExt, AssistantImageSlot, PrepRefusal, PreparedImage } from './assistantImages'

/**
 * Creates one assistant from a character's chosen text and images, as a snapshot: the record carries no link to the character.
 *
 * The image and asset modules load only when the selection names an image, so a text-only create and the import of this module
 * touch neither. Images are handled one at a time (load, prepare, save), so at most one source and one prepared image are held.
 * A failure or cancel after a save leaves the saved files unreferenced for the asset sweep; nothing is ever deleted here and no
 * record is written. The record is written last by one synchronous call that re-reads the live list and preset.
 */

export interface SnapshotDeps {
    load(key: string): Promise<Uint8Array | null>
    image: AssistantImageDeps
}

export type SnapshotSkipReason = Exclude<PrepRefusal, 'aborted'> | 'missing' | 'bad-key'

export interface SnapshotSkip {
    slot: 'icon' | 'state'
    key: string
    name?: string
    reason: SnapshotSkipReason
}

export type SnapshotRefusal = 'container' | 'limit' | 'preset-gone' | 'bad-name' | 'state-limit' | 'bad-key' | 'save-failed' | 'aborted'

export interface SnapshotSelection {
    presetId: string
    name: string
    persona: string
    icon: string | null
    /** Source asset keys from the mapping, under the names the assistant will carry. */
    states: ReadonlyArray<{ name: string, key: string }>
}

export type SnapshotResult =
    | { ok: true, id: string, skipped: SnapshotSkip[] }
    | { ok: false, reason: SnapshotRefusal, error?: unknown }

type PrepareFn = (file: Blob, slot: AssistantImageSlot, deps: AssistantImageDeps, signal: AbortSignal) => Promise<PreparedImage>

type Prepared =
    | { kind: 'ok', bytes: Uint8Array, ext: AssistantImageExt }
    | { kind: 'skip', reason: SnapshotSkipReason }
    | { kind: 'aborted' }

/** The page's asset reader and image deps, built only when first needed. */
async function defaultSnapshotDeps(): Promise<SnapshotDeps> {
    const [assets, images] = await Promise.all([import('../../../globalApi.svelte'), import('./assistantImages')])
    return {
        load: async (key) => (await assets.loadAsset(key)) ?? null,
        image: images.defaultAssistantImageDeps,
    }
}

/** Loads and prepares one source image; nothing is stored. A load that yields no bytes, or throws, is `missing`. */
async function prepareSource(key: string, slot: AssistantImageSlot, signal: AbortSignal, deps: SnapshotDeps, prepare: PrepareFn): Promise<Prepared> {
    if (!isAssistantImageKey(key)) {
        return { kind: 'skip', reason: 'bad-key' }
    }
    let bytes: Uint8Array | null
    try {
        bytes = await deps.load(key)
    }
    catch {
        bytes = null
    }
    if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
        return { kind: 'skip', reason: 'missing' }
    }
    const result = await prepare(new Blob([bytes as Uint8Array<ArrayBuffer>]), slot, deps.image, signal)
    if (result.ok === false) {
        return result.reason === 'aborted' ? { kind: 'aborted' } : { kind: 'skip', reason: result.reason }
    }
    return { kind: 'ok', bytes: result.bytes, ext: result.ext }
}

/** Whether one source image would be accepted now, for a preview. Loads and prepares it, then discards the bytes. */
export async function checkCharacterImage(
    key: string,
    slot: AssistantImageSlot,
    signal: AbortSignal,
    deps?: SnapshotDeps,
): Promise<{ ok: true } | { ok: false, reason: SnapshotSkipReason | 'aborted' }> {
    if (signal.aborted) {
        return { ok: false, reason: 'aborted' }
    }
    if (!isAssistantImageKey(key)) {
        return { ok: false, reason: 'bad-key' }
    }
    const { prepareAssistantImage } = await import('./assistantImages')
    const result = await prepareSource(key, slot, signal, deps ?? await defaultSnapshotDeps(), prepareAssistantImage)
    if (result.kind === 'ok') {
        return { ok: true }
    }
    return { ok: false, reason: result.kind === 'aborted' ? 'aborted' : result.reason }
}

function refusalOf(reason: AssistantImageRefusal): SnapshotRefusal {
    switch (reason) {
        case 'container':
        case 'limit':
        case 'preset-gone':
        case 'bad-name':
        case 'state-limit':
        case 'bad-key':
            return reason
        default:
            // Creating a new record cannot meet 'absent', 'unreadable' or 'deleting'.
            return 'container'
    }
}

export async function createAssistantFromCharacter(selection: SnapshotSelection, signal: AbortSignal, deps?: SnapshotDeps): Promise<SnapshotResult> {
    if (signal.aborted) {
        return { ok: false, reason: 'aborted' }
    }
    const seen = new Set<string>()
    for (const state of selection.states) {
        if (!isAssistantStateName(state.name) || seen.has(state.name)) {
            return { ok: false, reason: 'bad-name' }
        }
        seen.add(state.name)
    }
    if (selection.states.length > MAX_ASSISTANT_STATE_IMAGES) {
        return { ok: false, reason: 'state-limit' }
    }
    const early = precheckCreateAssistant(selection.presetId)
    if (early !== null) {
        return { ok: false, reason: early }
    }

    const jobs: Array<{ slot: AssistantImageSlot, key: string, name?: string }> = []
    if (selection.icon !== null) {
        jobs.push({ slot: 'icon', key: selection.icon })
    }
    for (const state of selection.states) {
        jobs.push({ slot: 'state', key: state.key, name: state.name })
    }

    const skipped: SnapshotSkip[] = []
    let icon: string | undefined
    const states: Record<string, string> = {}

    if (jobs.length > 0) {
        const { prepareAssistantImage } = await import('./assistantImages')
        let live: SnapshotDeps | undefined = deps
        for (const job of jobs) {
            if (signal.aborted) {
                return { ok: false, reason: 'aborted' }
            }
            if (!isAssistantImageKey(job.key)) {
                skipped.push({ slot: job.slot, key: job.key, name: job.name, reason: 'bad-key' })
                continue
            }
            live ??= await defaultSnapshotDeps()
            const prepared = await prepareSource(job.key, job.slot, signal, live, prepareAssistantImage)
            if (prepared.kind === 'aborted') {
                return { ok: false, reason: 'aborted' }
            }
            if (prepared.kind === 'skip') {
                skipped.push({ slot: job.slot, key: job.key, name: job.name, reason: prepared.reason })
                continue
            }
            if (signal.aborted) {
                return { ok: false, reason: 'aborted' }
            }
            let saved: string
            try {
                saved = await live.image.save(prepared.bytes, prepared.ext)
            }
            catch (error) {
                return { ok: false, reason: 'save-failed', error }
            }
            if (signal.aborted) {
                return { ok: false, reason: 'aborted' }
            }
            if (job.slot === 'icon') {
                icon = saved
            }
            else if (job.name !== undefined) {
                states[job.name] = saved
            }
        }
    }

    if (signal.aborted) {
        return { ok: false, reason: 'aborted' }
    }
    const written = createAssistantRecord({
        presetId: selection.presetId,
        name: selection.name,
        persona: selection.persona,
        icon,
        states,
    })
    if (written.ok === false) {
        return { ok: false, reason: refusalOf(written.reason) }
    }
    return { ok: true, id: written.id, skipped }
}
