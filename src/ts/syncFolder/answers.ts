import type { StoreAnswer, SyncAnswer, SyncAsk, SyncCase, TipChoice, TipRelation } from '../drive/sync/syncAsk'
import type { PullStopCode } from '../drive/sync/syncPull'

/**
 * What a question of a Sync offers and what the answer to it says, without any text. An answer sends the ask's fingerprint
 * back as it came, so the engine acts only on what was shown.
 */

export interface CancelOption {
    readonly kind: 'cancel'
}

/** A sync to take instead of this PC's data, or, on `mixed`, the sync whose items are to overwrite this PC's. */
export interface UseOption {
    readonly kind: 'use'
    readonly snapId: string
    readonly device: string | null
    readonly createdAt: number | null
    /** Null when the sync is not a current one. */
    readonly relation: TipRelation | null
    readonly broken: PullStopCode | null
    /** The sync this PC last had. False when the ask cannot say so. */
    readonly isBase: boolean
}

export interface FinishOption {
    readonly kind: 'finish'
    readonly snapId: string
    readonly device: string | null
    readonly createdAt: number | null
}

export type AskOption =
    | CancelOption
    | UseOption
    | FinishOption
    | { readonly kind: 'mine' }
    /** The second confirmation of a Publish from a PC with nothing in it. */
    | { readonly kind: 'upload-empty' }
    /** Sends the store choices of the `held-store` question. */
    | { readonly kind: 'apply-stores' }

/** `later` leaves the store undecided; it is never sent. */
export type StorePick = 'mine' | 'synced' | 'later'

/** The picks a person made, by store id. */
export type StorePicks = Readonly<Record<string, StorePick>>

/** One half-written store's choices. `initial` is null where nothing is selected. */
export interface StoreGroup {
    readonly id: string
    readonly picks: readonly StorePick[]
    readonly initial: StorePick | null
}

export interface AskOptions {
    /** The first choice is Cancel, which is also the default. */
    readonly choices: readonly [CancelOption, ...AskOption[]]
    readonly stores: readonly StoreGroup[]
}

function useOf(tip: TipChoice): UseOption {
    return {
        kind: 'use', snapId: tip.snapId, device: tip.device, createdAt: tip.createdAt, relation: tip.relation, broken: tip.broken,
        isBase: tip.relation === 'own',
    }
}

/** The sync of `mixed`, which need not be a current one, so its facts come from the interrupted pull. */
function namedUseOf(ask: SyncAsk): UseOption[] {
    const snapId = ask.namedUse
    if (snapId === undefined) {
        return []
    }
    const tip = ask.tips.find(held => held.snapId === snapId)
    if (tip !== undefined) {
        return [useOf(tip)]
    }
    return [{
        kind: 'use', snapId, device: ask.target?.device ?? null, createdAt: ask.target?.createdAt ?? null, relation: null,
        broken: ask.broken?.snapId === snapId ? ask.broken.code : null, isBase: false,
    }]
}

const mineOf = (ask: SyncAsk): AskOption[] => (ask.options.mine ? [{ kind: 'mine' }] : [])

const pickAny = (ask: SyncAsk): AskOption[] => [...ask.options.use.map(useOf), ...mineOf(ask)]

const unfinished = (ask: SyncAsk): AskOption[] => {
    const { finish } = ask.options
    if (finish === null) {
        return pickAny(ask)
    }
    const target = ask.target
    return [
        { kind: 'finish', snapId: finish, device: target?.device ?? null, createdAt: target?.createdAt ?? null },
        ...mineOf(ask),
    ]
}

/** One entry for each case, so a new case does not compile until it says what it offers besides Cancel. */
export const CHOICES: { readonly [K in SyncCase]: (ask: SyncAsk) => readonly AskOption[] } = {
    join: pickAny,
    diverged: pickAny,
    superseded: pickAny,
    unlinked: pickAny,
    'rolled-back': pickAny,
    competing: pickAny,
    publish: mineOf,
    rollback: mineOf,
    'own-unreadable': mineOf,
    'broken-sync': mineOf,
    'restored-pull': unfinished,
    neutral: unfinished,
    mixed: ask => [...namedUseOf(ask), ...mineOf(ask)],
    worn: mineOf,
    'empty-publish': () => [{ kind: 'upload-empty' }],
    'held-store': () => [{ kind: 'apply-stores' }],
}

function storeGroups(ask: SyncAsk): StoreGroup[] {
    // The second confirmation sends the picks of the question it follows, so it shows none of its own.
    if (ask.case === 'empty-publish') {
        return []
    }
    const alone = ask.case === 'held-store'
    return ask.stores.map(store => {
        const sides: StorePick[] = store.synced ? ['mine', 'synced'] : ['mine']
        return { id: store.id, picks: alone ? sides : ['later', ...sides], initial: alone ? null : 'later' }
    })
}

export function optionsFor(ask: SyncAsk): AskOptions {
    return { choices: [{ kind: 'cancel' }, ...CHOICES[ask.case](ask)], stores: storeGroups(ask) }
}

/** The decisions of `picks` over the stores the ask names; an undecided store, or a copy that is gone, is left out. */
function decisionsOf(ask: SyncAsk, picks: StorePicks): StoreAnswer {
    const decided: Record<string, 'mine' | 'synced'> = {}
    for (const store of ask.stores) {
        const pick = picks[store.id]
        if (pick === 'mine' || (pick === 'synced' && store.synced)) {
            decided[store.id] = pick
        }
    }
    return decided
}

/**
 * The answer that pressing `option` gives; null for Cancel, and for the store question while no store is decided. `stores` are
 * the picks made beside the question, and for `empty-publish` those of the answer it follows.
 */
export function answerFor(ask: SyncAsk, option: AskOption, stores: StorePicks = {}): SyncAnswer | null {
    const { fingerprint } = ask
    const decided = decisionsOf(ask, stores)
    const any = Object.keys(decided).length > 0
    switch (option.kind) {
        case 'cancel':
            return null
        case 'use':
            return { act: 'use', snapId: option.snapId, fingerprint }
        case 'finish':
            return { act: 'finish', fingerprint }
        case 'mine':
            return { act: 'mine', fingerprint, ...(any ? { stores: decided } : {}) }
        case 'upload-empty':
            return { act: 'mine', confirmedEmpty: true, fingerprint, ...(any ? { stores: decided } : {}) }
        case 'apply-stores':
            return any ? { act: 'stores', stores: decided, fingerprint } : null
    }
}

/**
 * Whether `next`, asked after the answer to `previous`, opens with the line that something changed since the person chose.
 * The answer counted, and there is no line, for the second confirmation, for anything after the store question, and for a
 * question about a sync that could not come in.
 */
export function changedSinceChoice(previous: SyncAsk, next: SyncAsk): boolean {
    return next.case !== 'empty-publish' && previous.case !== 'held-store' && next.broken === null
}
