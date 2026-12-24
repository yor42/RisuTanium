// The only module that imports the RapidCBS SDK. It is reached only through a dynamic import in loader.ts, so the glue
// and the wasm asset live in one lazy chunk and are fetched only while the setting is effective. It holds no Memory or
// instance of its own: the SDK owns the single instance and `dropEngine` releases it.
//
// While the loader is `ready` this module holds the parse engine hook. Every hooked dispatch first syncs the loader with
// the live settings, so turning the setting off or tripping the breaker removes the hook at the next parse; leaving
// `ready` always removes it. The hook refuses (returns null, never logs) whatever it cannot prove equal to the fork, and
// the dispatcher then renders the whole text with the fork.
import { untrack } from 'svelte'
import { dropPanpkaRcbs, initPanpkaRcbs, rcbsChatParser } from '@panpka/rapidcbs'
import rcbsWasmUrl from '@panpka/rapidcbs/rcbs.wasm?url'
import { setParseEngineHook, type RisuChatParserArg } from '../parser.svelte'
import { DBState } from '../../stores.svelte'
import { keptTagHit } from './backstop'
import { noteEngineError, resetBreaker } from './breaker'
import { noteAttempt, type RcbsAttempt } from './diag'
import { createHost, ctxOf } from './host'
import { onRcbsReset, rcbsLoaderState, sync, tripRcbs } from './loader'
import { cacheKey, clearCache, isCached, remember } from './negativeCache'
import { HostRefusal } from './refusal'
import { optionsRowHit, tierBHit } from './route'

export type { RcbsAttempt } from './diag'

// The engine's allocation ceiling for one render, in bytes.
const ALLOC_BYTES = 64 * 1024 * 1024
const GROUP = 'display'

let running = false
let abandoned = false
let last: RcbsAttempt | undefined

onRcbsReset(() => {
    clearCache()
    resetBreaker()
})

function ownerIdOf(copy: RisuChatParserArg): string {
    return ctxOf(copy).char?.chaId ?? ''
}

function flagsOf(copy: RisuChatParserArg): string {
    return `${copy.rmVar ? 1 : 0}${copy.runVar ? 1 : 0}`
}

function recordOf(record: RcbsAttempt): RcbsAttempt {
    last = record
    noteAttempt(record)
    return record
}

// One engine attempt for a display parse. `undefined` means the negative cache answered and no attempt was made.
// `running` is set for the whole attempt and cleared on every exit, so a failed attempt never blocks the next one.
export function attempt(da: string, copy: RisuChatParserArg): RcbsAttempt | undefined {
    running = true
    abandoned = false
    let key = ''
    try {
        key = cacheKey(GROUP, flagsOf(copy), da, ownerIdOf(copy))
        if (isCached(key)) {
            return undefined
        }
        if (tierBHit(da) !== null) {
            throw new HostRefusal('host-text', 'template')
        }
        const out = rcbsChatParser(da, { ...copy, compat: 'compat', budget: { alloc: ALLOC_BYTES } })
        if (abandoned) {
            throw new HostRefusal('re-entry', 'engine')
        }
        if (keptTagHit(out)) {
            throw new HostRefusal('kept-tag', 'backstop')
        }
        return recordOf({ ok: true, out })
    } catch (error) {
        const refusal = error instanceof HostRefusal ? error : undefined
        const kind = refusal?.kind ?? 'engine'
        if (key !== '') {
            remember(key, kind)
        }
        if (kind === 'engine' && noteEngineError()) {
            tripRcbs()
        }
        return recordOf({ ok: false, kind, stage: refusal?.stage ?? 'engine' })
    } finally {
        running = false
    }
}

// The last attempt's record; `undefined` when the last eligible hooked parse made none (refused by the options row
// or answered by the negative cache). An ineligible parse leaves the previous record in place.
export function lastAttempt(): RcbsAttempt | undefined {
    return last
}

export function engineHook(da: string, copy: RisuChatParserArg): string | null {
    if (running) {
        // A parse started from inside a host callback: the outer attempt is discarded and the fork renders from the
        // original state.
        abandoned = true
        throw new HostRefusal('re-entry', 'engine')
    }
    untrack(() => sync(DBState.db))
    if (rcbsLoaderState() !== 'ready' || copy.engineGroup !== 'display') {
        return null
    }
    last = undefined
    if (optionsRowHit(copy)) {
        return null
    }
    const result = attempt(da, copy)
    return result?.ok ? result.out : null
}

export async function loadEngine(source: string | BufferSource = rcbsWasmUrl): Promise<void> {
    await initPanpkaRcbs(source, createHost())
    setParseEngineHook(engineHook)
}

export function dropEngine(): boolean {
    setParseEngineHook(null)
    return dropPanpkaRcbs()
}
