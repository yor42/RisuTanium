import { untrack } from 'svelte'
import { motionPrefs, resolveReducedMotion } from '../../ts/chatShell/motionPrefs.svelte'

/**
 * Which assistant image may animate. At most one claim is live at a time: the highest tier wins (3 an active editor
 * preview, 2 the Quick Chat chibi, 1 the screen face), and within a tier the most recent claim wins. Releasing hands
 * the playback back to the next claim.
 */
export type PlaybackTier = 1 | 2 | 3

export interface PlaybackClaim {
    /** Whether this claim is the live one right now; reactive. */
    readonly live: boolean
    /** Gives the claim up; idempotent. */
    release(): void
}

interface ClaimEntry {
    id: number
    tier: PlaybackTier
}

let nextId = 1
const claims: { list: ClaimEntry[] } = $state({ list: [] })

function liveId(list: readonly ClaimEntry[]): number | null {
    let best: ClaimEntry | null = null
    for (const entry of list) {
        if (best === null || entry.tier >= best.tier) {
            best = entry
        }
    }
    return best === null ? null : best.id
}

/** Registers a claim at `tier`; the caller releases it when the image goes away. */
export function claimLive(tier: PlaybackTier): PlaybackClaim {
    const id = nextId++
    untrack(() => {
        claims.list = [...claims.list, { id, tier }]
    })
    let released = false
    return {
        get live() {
            return liveId(claims.list) === id
        },
        release() {
            if (released) {
                return
            }
            released = true
            untrack(() => {
                claims.list = claims.list.filter((entry) => entry.id !== id)
            })
        },
    }
}

/** Whether every assistant image must be still: low power, or reduced motion (the setting, or the system's under "system"). */
export function imagesStill(): boolean {
    return motionPrefs.lowPower || resolveReducedMotion(motionPrefs.reducedMotion, motionPrefs.systemReduced)
}
