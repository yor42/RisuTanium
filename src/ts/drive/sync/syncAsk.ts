import { canonicalJson } from '../../storage/store2/format/canonicalJson'
import { isId26 } from './objectIds'
import type { PullItem } from './syncNative'
import type { PullStop } from './syncPull'

/**
 * The questions of a sync run (#410 S5): what an ask carries, what an answer says, the fingerprint that binds one to the
 * other, and the reading of the choice a pending holds. Nothing here does I/O.
 */

export type SyncCase =
    | 'publish' | 'join' | 'diverged' | 'superseded' | 'unlinked' | 'rollback' | 'rolled-back' | 'own-unreadable'
    | 'competing' | 'broken-sync' | 'restored-pull' | 'neutral' | 'mixed' | 'worn' | 'empty-publish' | 'held-store'

/** The cases a table forms and `key` can hold; `empty-publish` follows one of them and carries its fingerprint. */
export type KeyedCase = Exclude<SyncCase, 'empty-publish'>

/** Facts about this PC the next run computes again; all are in `key`, and any of them turns a publish without a question into `publish`. */
export interface SyncWarnings {
    readonly restored: null | 'yes' | 'possible'
    readonly table: boolean
    readonly recordDamaged: boolean
    readonly ownUnreadable: boolean
}

/** The root of this PC's last sync in this view; null without a base. */
export type OwnState = null | 'ok' | 'damaged' | 'absent'

/** `newer`: descends from this PC's base or replaced it; `older`: the base names it; `own`: the base itself; `separate`: unlinked, or no base. */
export type TipRelation = 'newer' | 'older' | 'own' | 'separate'

export interface TipChoice {
    readonly snapId: string
    readonly device: string
    readonly createdAt: number
    readonly relation: TipRelation
    readonly broken: null | PullStop['code']
}

/** The sync a pull was about, on the asks of an unfinished pull. */
export interface SyncTarget {
    readonly snapId: string
    /** Null, like `createdAt`, when its root is not an ok root of this view. */
    readonly device: string | null
    readonly createdAt: number | null
    /** The current tips its recorded choice supersedes; empty without one. */
    readonly settles: readonly string[]
}

/** A half-written store that changed since. `synced` false: the whole copy can no longer be had, so only this PC's is offered. */
export interface StoreChoice {
    readonly id: string
    readonly synced: boolean
}

/** A named store without an entry stays undecided. */
export type StoreAnswer = Readonly<Record<string, 'mine' | 'synced'>>

/** The sync that did not come in during this run: shown, never compared. */
export interface BrokenSync {
    readonly snapId: string
    readonly code: PullStop['code']
    readonly detail?: PullStop['detail']
    readonly device: string | null
    readonly createdAt: number | null
    readonly count: number
}

export interface UnreadableSync {
    readonly snapId: string
    readonly sightings: number | null
    readonly firstSeen: number | null
    /** True while the file may still be on its way. */
    readonly arriving: boolean
}

/** With the base readable a difference has a direction (`here`, `there`, `both`), else it `differs`. */
export type DiffChange = 'here' | 'there' | 'both' | 'differs' | 'onlyHere' | 'onlyThere'

export interface ChatDiff {
    readonly cid: string
    /** Empty when the chat's name cannot be read. */
    readonly name: string
    readonly change: DiffChange
}

export interface CharacterDiff {
    readonly chaId: string
    readonly name: string
    readonly change: DiffChange
    /** The chats that differ, the first 50 named. */
    readonly chats: readonly ChatDiff[]
    readonly totalChats: number
}

/** What one sync differs in from this PC. A side that cannot be read has no list, and the ask is still returned. */
export type SyncDiff =
    | { readonly unlisted: true }
    | {
        readonly unlisted: false
        /** The characters that differ, the first 500 named. */
        readonly characters: readonly CharacterDiff[]
        readonly total: number
        /** The other parts that differ, by name: settings, modules, presets, plugins and the like, and side ids. */
        readonly other: readonly string[]
    }

/** The characters and chats one sync of the folder holds; null where they cannot be read. */
export interface SyncCount {
    readonly snapId: string
    readonly characters: number | null
    readonly chats: number | null
}

export interface SyncFingerprint {
    readonly key: string
    /** This PC's state digest when the ask was made: an answer that discards this PC's changes is bound to it. */
    readonly state: string | null
    readonly held: Readonly<Record<string, string>>
}

export interface SyncAsk {
    readonly case: SyncCase
    /** Cancel is always there and the default; `use` is the part of `tips` that may be picked. */
    readonly options: { readonly use: readonly TipChoice[], readonly finish: string | null, readonly mine: boolean }
    /** Every current tip, on every ask. */
    readonly tips: readonly TipChoice[]
    readonly own: OwnState
    /** Of `restored-pull`, `neutral`, `mixed` and `worn` only. */
    readonly target: SyncTarget | null
    /**
     * Of `mixed` only: the sync whose named items `use` overwrites from this PC's local copy, offered also when that sync is no
     * longer a tip or has left the folder, where `options.use` cannot name it.
     */
    readonly namedUse?: string
    readonly warnings: SyncWarnings
    /** This run dropped a pull that had not landed, or a `mine` choice; a notice, never compared. */
    readonly interrupted: boolean
    readonly dirty: boolean
    /** Of `mixed` and `worn`. */
    readonly items: readonly PullItem[]
    readonly stores: readonly StoreChoice[]
    readonly broken: BrokenSync | null
    readonly unreadable: readonly UnreadableSync[]
    /** By snapId; null when no list was made. */
    readonly diff: Readonly<Record<string, SyncDiff>> | null
    /** Of `empty-publish`; null otherwise. */
    readonly counts: readonly SyncCount[] | null
    readonly fingerprint: SyncFingerprint
}

export type SyncAnswer = { readonly fingerprint: SyncFingerprint } & (
    | { readonly act: 'use', readonly snapId: string }
    | { readonly act: 'finish' }
    | { readonly act: 'mine', readonly stores?: StoreAnswer, readonly confirmedEmpty?: true }
    /** Of the `held-store` ask only. */
    | { readonly act: 'stores', readonly stores: StoreAnswer })

/** The facts `key` is made of, and no others. */
export interface KeyFacts {
    readonly case: KeyedCase
    readonly base: string | null
    readonly tips: readonly string[]
    /** The pending pull as it stands when the ask is returned; it counts on the asks of an unfinished pull only. */
    readonly pull: { readonly snapId: string, readonly phase: 'pending' | 'committing' | 'landed' } | null
    readonly mark: string
    readonly warnings: SyncWarnings
    readonly stores: readonly StoreChoice[]
}

const PULL_CASES: ReadonlySet<SyncCase> = new Set<SyncCase>(['restored-pull', 'neutral', 'mixed', 'worn'])

export function keyOf(facts: KeyFacts): string {
    const { warnings } = facts
    return canonicalJson({
        case: facts.case,
        base: facts.base,
        tips: [...facts.tips].sort(),
        pull: PULL_CASES.has(facts.case) && facts.pull !== null ? { snapId: facts.pull.snapId, phase: facts.pull.phase } : null,
        mark: facts.mark,
        warnings: {
            restored: warnings.restored, table: warnings.table, recordDamaged: warnings.recordDamaged, ownUnreadable: warnings.ownUnreadable,
        },
        stores: facts.stores.map(store => ({ id: store.id, synced: store.synced })).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    })
}

/** The decision a push or a pull was answered with, as its pending holds it. */
export type SyncChoice = {
    kind: 'mine' | 'theirs'
    /** The root the decision keeps; null for a Mine whose base root could not be read. */
    kept: string | null
    /** The root that is to supersede the losers; null when a pull needs none. */
    snapId: string | null
    supersedes: string[]
    tipsAtChoice: string[]
    /** The warnings the ask showed. */
    noted: ('restored' | 'table')[]
}

const SUPERSEDES_LIMIT = 256

function idText(value: unknown): value is string {
    return typeof value === 'string' && isId26(value)
}

function idOrNull(value: unknown): value is string | null {
    return value === null || idText(value)
}

function ids(value: unknown): value is string[] {
    return Array.isArray(value) && value.every(idText)
}

/** Reads a pending's choice; null when it is not one this build writes. */
export function parseChoice(value: unknown): SyncChoice | null {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        return null
    }
    const { kind, kept, snapId, supersedes, tipsAtChoice, noted } = value as Record<string, unknown>
    if ((kind !== 'mine' && kind !== 'theirs') || !idOrNull(kept) || !idOrNull(snapId) || !ids(supersedes)
        || supersedes.length > SUPERSEDES_LIMIT || !ids(tipsAtChoice)
        || !Array.isArray(noted) || !noted.every(item => item === 'restored' || item === 'table')) {
        return null
    }
    // A Mine publishes a root of its own; a Theirs keeps a root.
    if (kind === 'mine' ? snapId === null : kept === null) {
        return null
    }
    return {
        kind, kept, snapId, supersedes: [...supersedes], tipsAtChoice: [...tipsAtChoice],
        noted: [...noted] as SyncChoice['noted'],
    }
}
