// The save chip of the active preset in the Settings preset pages. The working settings are the live value and the slot
// follows them once per save pass, so an edit is "saved" only after a commit that covers its mark. One holder per page
// that shows the chip; it follows the active preset: a switch gives a fresh idle chip, and an edit of any preset record
// field notes an edit on the current one.
//
// The edit is noted in a microtask, not in the effect: effects of other roots (the change effects that count the save
// mark) are not ordered against this one, so only a count read after the flush is the same in either order.

import { untrack } from 'svelte'
import { DBState } from '../stores.svelte'
import { PRESET_RECORD_FIELDS } from '../storage/store2/fastForward/records'
import type { HistoryClock } from '../studio/history/historyModel'
import type { SaveAck } from '../studio/edit/saveAck.svelte'

/** What the holder needs from the page. Tests inject their own. */
export interface ActivePresetAckDeps {
    /** The meta id of the active preset, or null when there is none. Reactive: reads the list and the selected index. */
    activeId(): string | null
    /** Deep-reads every preset record field of the working settings, so a change anywhere in them re-runs the effect. */
    readRecord(): void
    /** The page's save mark count; null while the save machinery is not loaded. */
    markCount(): number | null
    /** Builds an ack for one preset; resolves once the save machinery is loaded. */
    loadAck(): Promise<() => SaveAck>
}

export interface ActivePresetAckHolder {
    /** The chip's ack for the active preset, or null before it is built. Reactive. */
    readonly ack: SaveAck | null
    dispose(): void
}

const pageClock: HistoryClock = {
    now: () => Date.now(),
    setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>),
}

let saveMachinery: Promise<{ markCount: () => number, factory: () => SaveAck }> | null = null

function loadSaveMachinery(): Promise<{ markCount: () => number, factory: () => SaveAck }> {
    if (saveMachinery === null) {
        const attempt = import('../studio/edit/saveAck.svelte').then((loaded) => {
            const deps = loaded.productionSaveAckDeps(pageClock)
            return {
                markCount: deps.getMarkCount,
                factory: (): SaveAck => loaded.createSaveAck(loaded.productionSaveAckDeps(pageClock), loaded.productionPresetAckSubject()),
            }
        })
        saveMachinery = attempt
        attempt.catch(() => {
            if (saveMachinery === attempt) {
                saveMachinery = null
            }
        })
    }
    return saveMachinery
}

/** The production wiring: the real working settings and the lazily loaded save machinery. */
export function productionActivePresetAckDeps(): ActivePresetAckDeps {
    let markCount: (() => number) | null = null
    return {
        activeId() {
            const db = DBState.db
            const id = db.botPresets?.[db.botPresetsId]?.id
            return typeof id === 'string' && id !== '' ? id : null
        },
        readRecord() {
            const db = DBState.db
            for (const field of PRESET_RECORD_FIELDS) {
                $state.snapshot(db[field])
            }
        },
        markCount: () => (markCount === null ? null : markCount()),
        async loadAck() {
            const loaded = await loadSaveMachinery()
            markCount = loaded.markCount
            return loaded.factory
        },
    }
}

class Holder implements ActivePresetAckHolder {
    ack = $state.raw<SaveAck | null>(null)

    private disposed = false
    // `undefined` before the first run, so the first run is a reset like a switch.
    private activeId: string | null | undefined = undefined
    private lastSeen = 0
    private token = 0
    // The earliest count before an edit that landed while the ack was still being built.
    private earliestBefore: number | null = null

    constructor(private readonly deps: ActivePresetAckDeps) {
        $effect(() => {
            const id = deps.activeId()
            try {
                deps.readRecord()
            } catch (error) {
                // A failed read is rethrown from a microtask: a throw in a flush abandons the effects queued behind it.
                queueMicrotask(() => { throw error })
            }
            untrack(() => {
                if (id !== this.activeId) {
                    this.reset(id)
                } else {
                    queueMicrotask(() => this.afterEdit(id))
                }
            })
        })
    }

    // A fresh chip for another preset. The count is read in a microtask, after the switch's own marks, and nothing is noted.
    private reset(id: string | null): void {
        this.activeId = id
        this.token += 1
        const token = this.token
        this.earliestBefore = null
        this.ack?.dispose()
        this.ack = null
        queueMicrotask(() => {
            if (!this.disposed && this.token === token) {
                this.lastSeen = this.deps.markCount() ?? 0
            }
        })
        if (id === null) {
            return
        }
        this.deps.loadAck().then((factory) => {
            if (this.disposed || this.token !== token) {
                return
            }
            const built = factory()
            this.ack = built
            const earliest = this.earliestBefore
            this.earliestBefore = null
            if (earliest !== null) {
                built.noteEdit(id, earliest)
            } else {
                // Nothing was noted while the machinery loaded, so the chip starts idle at the current count.
                this.lastSeen = this.deps.markCount() ?? this.lastSeen
            }
        }).catch((error) => {
            console.error(error)
        })
    }

    private afterEdit(id: string | null): void {
        if (this.disposed || id === null || this.activeId !== id) {
            return
        }
        const n = this.deps.markCount()
        // No mark counted since the last look (a quiet write, or a page without marks): nothing to confirm.
        if (n === null || n <= this.lastSeen) {
            return
        }
        const before = this.lastSeen
        this.lastSeen = n
        if (this.ack !== null) {
            this.ack.noteEdit(id, before)
        } else {
            this.earliestBefore = this.earliestBefore === null ? before : Math.min(this.earliestBefore, before)
        }
    }

    dispose(): void {
        this.disposed = true
        this.token += 1
        this.ack?.dispose()
        this.ack = null
    }
}

/** Creates the holder; call it from a component's script (it owns an effect) and `dispose` it when the page goes. */
export function createActivePresetAckHolder(deps: ActivePresetAckDeps = productionActivePresetAckDeps()): ActivePresetAckHolder {
    const holder = new Holder(deps)
    return holder
}
