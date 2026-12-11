import { readColdStorageItem } from '../process/coldstorage.svelte'
import { MEMO_MAX, charMetaEntry, charMetaIndex, editCharMeta, setThumb } from '../characterMeta'
import type { CharMetaHost } from '../characterMeta'
import { carriedCharId } from '../characterMetaRefs'
import { renderLibraryThumb } from '../characterMetaThumb'
import type { ThumbDeps } from '../characterMetaThumb'
import { readPluginStorageValue, readPluginUnitFromDb } from '../plugins/apiV3/pluginColdStorage'
import { getResidency } from '../storage/store2/residencyActive'
import { DBState } from '../stores.svelte'

/**
 * The pure cores of the Character Manager (CMv5) import: reading its two plugin-storage maps and planning the writes of a
 * memo or a thumbnail into the per-character meta. Nothing here writes plugin storage, and the app's own value always wins.
 */

export const CMV5_MEMOS_KEY = 'cmv5_memos'
export const CMV5_THUMBS_KEY = 'cmv5_thumbs'

/** A data URL of text above this is not decoded: the thumbnail is rendered from it in memory. */
export const DATA_URL_MAX_CHARS = 20 * 1024 * 1024

/** A plain object or a null-prototype object. A Svelte state proxy reports its target's prototype, so it passes. */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return false
    }
    const proto = Object.getPrototypeOf(value)
    return proto === Object.prototype || proto === null
}

/** An own data property, so an own `__proto__` key reads as an ordinary key and an inherited one never reads at all. */
export function ownValue(object: object, key: string): unknown {
    return Object.getOwnPropertyDescriptor(object, key)?.value
}

/** `absent`: nothing stored. `unreadable`: stored, but not a plain object of strings. */
export type PluginMap = Map<string, string> | 'absent' | 'unreadable'

export type Cmv5Read = { memos: PluginMap, thumbs: PluginMap } | { error: true }

function toPluginMap(value: unknown): PluginMap {
    if (value === null || value === undefined) {
        return 'absent'
    }
    if (!isPlainObject(value)) {
        return 'unreadable'
    }
    const map = new Map<string, string>()
    for (const key of Object.keys(value)) {
        const item = ownValue(value, key)
        if (typeof item !== 'string') {
            return 'unreadable'
        }
        map.set(key, item)
    }
    return map
}

async function readPluginValue(key: string): Promise<unknown> {
    const read = getResidency() !== null ? readPluginUnitFromDb(() => DBState.db) : readColdStorageItem
    return readPluginStorageValue(DBState.db, key, read)
}

/** Reads both CMv5 maps. A read that throws is `{ error: true }`: the caller counts it as transient and imports nothing. */
export async function readCmv5(): Promise<Cmv5Read> {
    try {
        const memos = toPluginMap(await readPluginValue(CMV5_MEMOS_KEY))
        const thumbs = toPluginMap(await readPluginValue(CMV5_THUMBS_KEY))
        return { memos, thumbs }
    } catch {
        return { error: true }
    }
}

export interface MemoPlan {
    /** `[chaId, plugin text]` for every character with no app memo; the text is clipped at write time. */
    write: [string, string][]
    kept: number
    /** Ids no slot carries. */
    gone: number
    shortened: number
    /** The meta root is unreadable: nothing can be imported and nothing is written. */
    unreadable: boolean
}

function hostCarries(host: CharMetaHost, chaId: string): boolean {
    if (!Array.isArray(host.characters)) {
        return false
    }
    return host.characters.some((slot) => typeof slot === 'object' && slot !== null && carriedCharId(Reflect.get(slot, 'chaId')) === chaId)
}

/** Which memos would be imported: an empty plugin memo is nothing, an empty app memo counts as no app value. */
export function planMemoImport(host: CharMetaHost, memos: ReadonlyMap<string, string>): MemoPlan {
    const plan: MemoPlan = { write: [], kept: 0, gone: 0, shortened: 0, unreadable: false }
    if (charMetaIndex(host).kind === 'unreadable') {
        plan.unreadable = true
        return plan
    }
    for (const [chaId, text] of memos) {
        if (text === '') {
            continue
        }
        if (!hostCarries(host, chaId)) {
            plan.gone++
            continue
        }
        if ((charMetaEntry(host, chaId)?.memo ?? '') !== '') {
            plan.kept++
            continue
        }
        if (text.length > MEMO_MAX) {
            plan.shortened++
        }
        plan.write.push([chaId, text])
    }
    return plan
}

export interface MemoApplied {
    status: 'written' | 'unchanged' | 'unreadable'
    /** `[chaId, memo as stored]`: the clipped value Undo compares against. */
    written: [string, string][]
    kept: number
    gone: number
}

/** One meta batch. Each entry re-checks "app memo empty" at the write, so a memo typed since the plan is never replaced. */
export function applyMemoImport(host: CharMetaHost, plan: MemoPlan): MemoApplied {
    const applied: MemoApplied = { status: 'unchanged', written: [], kept: 0, gone: 0 }
    const wrote: string[] = []
    applied.status = editCharMeta(host, (batch) => {
        for (const [chaId, text] of plan.write) {
            if ((charMetaEntry(host, chaId)?.memo ?? '') !== '') {
                applied.kept++
                continue
            }
            const result = batch.setMemo(chaId, text)
            if (result === 'gone') {
                applied.gone++
            } else if (result === 'written') {
                wrote.push(chaId)
            }
        }
    })
    for (const chaId of wrote) {
        const stored = charMetaEntry(host, chaId)?.memo
        if (stored !== undefined) {
            applied.written.push([chaId, stored])
        }
    }
    return applied
}

export interface ImportThumbDeps extends ThumbDeps {
    /** Stores the rendered JPEG and resolves to its asset path. */
    save(bytes: Uint8Array): Promise<string>
}

export type ImportThumbResult = 'written' | 'kept' | 'unusable' | 'failed' | 'gone' | 'unreadable'

/** The bytes of a base64 data URL, or null for any other shape. No network and no `fetch`. */
export function decodeDataUrl(dataUrl: string): Blob | null {
    if (dataUrl.length > DATA_URL_MAX_CHARS) {
        return null
    }
    const match = /^data:([^,;]*)((?:;[^,;]*)*),/.exec(dataUrl)
    if (match === null || !match[2].split(';').includes('base64')) {
        return null
    }
    try {
        const binary = atob(dataUrl.slice(match[0].length))
        const bytes = new Uint8Array(binary.length)
        for (let at = 0; at < binary.length; at++) {
            bytes[at] = binary.charCodeAt(at)
        }
        return new Blob([bytes], { type: match[1] })
    } catch {
        return null
    }
}

/**
 * Turns a plugin data-URL thumbnail into the library thumbnail of `chaId`. The path is set only after the save resolved, and
 * the host is read again then: an app thumbnail set during the save wins (the saved file is left to reference GC).
 */
export async function importThumb(host: () => CharMetaHost, chaId: string, dataUrl: string, deps: ImportThumbDeps, signal: AbortSignal): Promise<ImportThumbResult> {
    const before = charMetaIndex(host())
    if (before.kind === 'unreadable') {
        return 'unreadable'
    }
    if (before.entry(chaId)?.thumb !== undefined) {
        return 'kept'
    }
    const blob = decodeDataUrl(dataUrl)
    if (blob === null) {
        return 'unusable'
    }
    const bytes = await renderLibraryThumb(blob, deps, signal)
    if (signal.aborted) {
        return 'failed'
    }
    if (bytes === null) {
        return 'unusable'
    }
    let path: string
    try {
        path = await deps.save(bytes)
    } catch {
        return 'failed'
    }
    const live = host()
    const after = charMetaIndex(live)
    if (after.kind === 'unreadable') {
        return 'unreadable'
    }
    if (after.entry(chaId)?.thumb !== undefined) {
        return 'kept'
    }
    const result = setThumb(live, chaId, path)
    return result === 'unchanged' ? 'kept' : result
}
