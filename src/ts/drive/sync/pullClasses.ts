import { inlayMetaKey } from '../../process/files/inlayKeys'
import { tauriAddressableViolation, tauriCreatableViolation, type FilePlatform } from '../../storage/store/keyRules'
import type { SizedAssetKey } from '../../storage/tauriAssetBatch'
import { assetOidFromName } from './buckets'
import { id32ToText } from './objectIds'
import type { TargetItem } from './pullTree'
import type { OmittedItem } from './snapshotRoot'
import { probeKeyViolation, type PullOmitted, type PullRefKind, type SyncSessionNative } from './syncNative'
import { localOidOf, type LocalRun } from './syncPush'
import { SYNCED_SIDE_IDS } from './syncSides'

/**
 * The pull's classification of the target against this PC (#410 S4a, step 1.6). Every ref of the target (an asset key, an
 * inlay id, a side id) gets exactly one class, decided from this PC's value for that ref alone: an oid is a fetch and
 * presence key and never an identity (INV-REF), so two refs that share an oid are classified, written and recorded
 * separately. Nothing here writes.
 *
 * - additive: this PC holds nothing at the ref; the pull writes it.
 * - equal: this PC already holds the target's value; the pull leaves it.
 * - replacing: this PC holds another value (or one it cannot read, or a legacy-only inlay); the pull never writes it before
 *   the commit and records `preOid` (null when this PC's value is not an oid) beside the target's oid.
 */

export type RefClass = 'additive' | 'equal' | 'replacing'

export interface ClassifiedRef {
    readonly kind: PullRefKind
    readonly ref: string
    readonly cls: RefClass
    /** This PC's oid at the ref when the pull decided; only a replacing ref carries it, and null when it has no oid to give. */
    readonly preOid: string | null
    readonly targetOid: string
    /** The bucket's size of an asset or inlay; null for a side. */
    readonly size: number | null
}

// ---------------------------------------------------------------- the key-set check (step 1.6a)

export type KeyReason = 'store' | 'fold' | 'folder'

/** One key the stop names. `origin` says whose key it is: the target's, or one this PC already holds. */
export interface KeyEntry {
    readonly origin: 'target' | 'local'
    readonly kind: 'asset' | 'inlay'
    readonly ref: string
    readonly reasons: readonly KeyReason[]
}

export interface KeySetInput {
    readonly platform: FilePlatform
    /** Every bucket asset key of the target. */
    readonly assetKeys: readonly string[]
    /** Every asset ref of the target's omitted list. */
    readonly omittedAssets: readonly string[]
    readonly inlayIds: readonly string[]
    /** Every key of this PC's full asset listing (files, at any depth). */
    readonly local: readonly string[]
    /** The target keys the native probe answered `folder`. */
    readonly folder: ReadonlySet<string>
    /** The target keys the native probe answered `cannot-hold`. */
    readonly cannotHold: ReadonlySet<string>
}

/**
 * The name a file system that folds case and Unicode normalization gives a whole key (MC-15632). The locale never takes part.
 * The name is the composed lower case of the decomposed key, with the final sigma folded to the lower sigma: it joins every
 * pair the earlier fold (NFC, then lower case) joined, and also a case pair before a combining mark where only one case has a
 * precomposed form, and a final sigma beside a lower one. Every pair that NFC-then-lower-case joins (MC-15345) is still joined
 * (checked on millions of sampled keys, not proven). The name only compares keys: it is never stored and never builds a path.
 */
export function foldKey(key: string): string {
    return key.normalize('NFD').toLowerCase().normalize('NFC').replaceAll('\u03C2', '\u03C3')
}

/** The refusal reason of an inlay's meta key, or null when the store can create it. */
function inlayKeyViolation(id: string, platform: FilePlatform): string | null {
    const meta = inlayMetaKey(id)
    if (meta === null) {
        return 'an inlay id has a usable meta key'
    }
    return tauriAddressableViolation(meta, platform) ?? tauriCreatableViolation(meta)
}

/** The distinct asset keys of the target: bucket keys and omitted refs. */
function targetKeysOf(input: Pick<KeySetInput, 'assetKeys' | 'omittedAssets'>): Set<string> {
    return new Set([...input.assetKeys, ...input.omittedAssets])
}

/**
 * The target asset keys the native probe is asked about: those the store rule admits and this PC's listing does not hold.
 * A listed key is a file the store itself listed; a key the rule refuses is named by rule 1 and never reaches the host.
 */
export function probeSetOf(input: Pick<KeySetInput, 'platform' | 'assetKeys' | 'omittedAssets' | 'local'>): string[] {
    const local = new Set(input.local)
    return [...targetKeysOf(input)].filter(key => !local.has(key) && probeKeyViolation(key, input.platform) === null).sort(compare)
}

/** The probe's answers over `keys`: the keys a folder sits at, and the keys this host cannot name. A failed call is the caller's stop. */
export async function probeTargetKeys(
    native: Pick<SyncSessionNative, 'pullProbeKeys'>, token: number, keys: readonly string[],
): Promise<Pick<KeySetInput, 'folder' | 'cannotHold'>> {
    const folder = new Set<string>()
    const cannotHold = new Set<string>()
    if (keys.length === 0) {
        return { folder, cannotHold }
    }
    const answers = await native.pullProbeKeys(token, keys)
    if (answers.length !== keys.length) {
        throw new RangeError('The probe answered another number of keys than it was asked.')
    }
    answers.forEach((answer, index) => {
        if (answer === 'folder') {
            folder.add(keys[index])
        } else if (answer === 'cannot-hold') {
            cannotHold.add(keys[index])
        }
    })
    return { folder, cannotHold }
}

function compare(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0
}

interface Named {
    readonly key: string
    readonly origin: 'target' | 'local'
}

const REASON_ORDER: readonly KeyReason[] = ['store', 'fold', 'folder']

/**
 * Whether this PC's file system can hold the target's asset keys beside the keys it already holds. Every violation is
 * collected, never the first only. One entry per (origin, kind, ref) with every reason that applies, sorted by origin, kind
 * and ref. Empty when the target can be written here.
 *
 * 1. store: the store's create rule for the platform and the sync commands' key bound, per target asset key, and the inlay
 *    meta key's create rule, per target inlay id;
 * 2. fold: two distinct target keys with one folded name;
 * 3. folder: a folded name used as a file by one key and as a folder by another, where one of the two is a target key;
 * 4. the native probe's answers: a folder at a target key (reason folder), a path the host cannot hold (reason store).
 */
export function keySetViolations(input: KeySetInput): KeyEntry[] {
    const found = new Map<string, { entry: Omit<KeyEntry, 'reasons'>, reasons: Set<KeyReason> }>()
    const add = (origin: 'target' | 'local', kind: 'asset' | 'inlay', ref: string, reason: KeyReason): void => {
        const id = `${origin}\n${kind}\n${ref}`
        let slot = found.get(id)
        if (slot === undefined) {
            slot = { entry: { origin, kind, ref }, reasons: new Set() }
            found.set(id, slot)
        }
        slot.reasons.add(reason)
    }

    const target = targetKeysOf(input)
    for (const key of target) {
        if (probeKeyViolation(key, input.platform) !== null) {
            add('target', 'asset', key, 'store')
        }
    }
    for (const id of input.inlayIds) {
        if (inlayKeyViolation(id, input.platform) !== null) {
            add('target', 'inlay', id, 'store')
        }
    }

    const folds = new Map<string, string[]>()
    for (const key of target) {
        const name = foldKey(key)
        const group = folds.get(name)
        if (group === undefined) {
            folds.set(name, [key])
        } else {
            group.push(key)
        }
    }
    for (const group of folds.values()) {
        if (group.length >= 2) {
            for (const key of group) {
                add('target', 'asset', key, 'fold')
            }
        }
    }

    // A key of both sets is the target's. A name is a file for the keys that fold to it and a folder for every deeper key.
    const used = new Map<string, { files: Named[], folders: Named[] }>()
    const use = (name: string): { files: Named[], folders: Named[] } => {
        let slot = used.get(name)
        if (slot === undefined) {
            slot = { files: [], folders: [] }
            used.set(name, slot)
        }
        return slot
    }
    const walk = (key: string, origin: 'target' | 'local'): void => {
        const parts = foldKey(key).split('/')
        use(parts.join('/')).files.push({ key, origin })
        for (let end = 1; end < parts.length; end++) {
            use(parts.slice(0, end).join('/')).folders.push({ key, origin })
        }
    }
    for (const key of target) {
        walk(key, 'target')
    }
    for (const key of new Set(input.local)) {
        if (!target.has(key)) {
            walk(key, 'local')
        }
    }
    for (const { files, folders } of used.values()) {
        if (files.length === 0 || folders.length === 0) {
            continue
        }
        for (const file of files) {
            for (const folder of folders) {
                if (file.origin === 'target' || folder.origin === 'target') {
                    add(file.origin, 'asset', file.key, 'folder')
                    add(folder.origin, 'asset', folder.key, 'folder')
                }
            }
        }
    }

    for (const key of input.folder) {
        add('target', 'asset', key, 'folder')
    }
    for (const key of input.cannotHold) {
        add('target', 'asset', key, 'store')
    }

    return [...found.values()]
        .map(({ entry, reasons }): KeyEntry => ({ ...entry, reasons: REASON_ORDER.filter(reason => reasons.has(reason)) }))
        .sort((a, b) => compare(a.origin, b.origin) || compare(a.kind, b.kind) || compare(a.ref, b.ref))
}

// ---------------------------------------------------------------- the hash-name binding (step 1.6b)

/**
 * The hash-named target asset keys whose bucket oid is not the oid their name gives. An honest root carries a hash-named key
 * at its name oid only, so a key listed here is a root that lies; with the oid check on the bytes, the name binds the bytes.
 */
export function hashBindViolations(kId: Uint8Array, assets: readonly TargetItem[]): string[] {
    const bad: string[] = []
    for (const item of assets) {
        const named = assetOidFromName(kId, item.ref)
        if (named !== null && id32ToText(named) !== item.oid) {
            bad.push(item.ref)
        }
    }
    return bad
}

// ---------------------------------------------------------------- the classes (step 1.6)

/** Every target asset against this PC's full listing, not the referenced-filtered one: an unreferenced present key is never additive. */
export async function classifyAssets(
    run: LocalRun, targets: readonly TargetItem[], listing: readonly SizedAssetKey[],
): Promise<ClassifiedRef[]> {
    const sizes = new Map(listing.map(item => [item.key, item.size]))
    const out: ClassifiedRef[] = []
    for (const item of targets) {
        const size = sizes.get(item.ref)
        let cls: RefClass
        let preOid: string | null = null
        if (size === undefined) {
            cls = 'additive'
        } else {
            const named = assetOidFromName(run.kId, item.ref)
            if (named !== null) {
                // A hash-named key holds its name's bytes: the size alone tells equal from another value.
                cls = size === item.size ? 'equal' : 'replacing'
                preOid = cls === 'replacing' ? id32ToText(named) : null
            } else {
                const local = await localOidOf(run, { kind: 'asset', key: item.ref, size })
                const text = local.status === 'ok' ? id32ToText(local.oid) : null
                cls = text === item.oid ? 'equal' : 'replacing'
                preOid = cls === 'replacing' ? text : null
            }
        }
        out.push({ kind: 'asset', ref: item.ref, cls, preOid, targetOid: item.oid, size: item.size })
    }
    return out
}

/** What this PC's inlay stores say: whether an app-store meta key exists, and the ids the legacy store lists. */
export interface InlayPresence {
    has(metaKey: string): Promise<boolean>
    readonly legacyIds: ReadonlySet<string>
}

/** Every target inlay. A legacy-only id is replacing with no `preOid`: the boot copy-in skips an id the app store holds. */
export async function classifyInlays(run: LocalRun, targets: readonly TargetItem[], presence: InlayPresence): Promise<ClassifiedRef[]> {
    const out: ClassifiedRef[] = []
    for (const item of targets) {
        const meta = inlayMetaKey(item.ref)
        if (meta === null) {
            throw new RangeError('An inlay id has no meta key; the key-set check names it before the classes.')
        }
        let cls: RefClass
        let preOid: string | null = null
        if (await presence.has(meta)) {
            const local = await localOidOf(run, { kind: 'inlay', id: item.ref })
            const text = local.status === 'ok' ? id32ToText(local.oid) : null
            cls = text === item.oid ? 'equal' : 'replacing'
            preOid = cls === 'replacing' ? text : null
        } else if (presence.legacyIds.has(item.ref)) {
            cls = 'replacing'
        } else {
            cls = 'additive'
        }
        out.push({ kind: 'inlay', ref: item.ref, cls, preOid, targetOid: item.oid, size: item.size })
    }
    return out
}

/** The side as this PC's build holds it: the oid, or the sentinel of a side it could not read. */
export interface LocalSide {
    readonly id: string
    readonly oid: Uint8Array
    readonly unreadable: boolean
}

export interface SideClasses {
    readonly sides: readonly ClassifiedRef[]
    /** Target side ids outside the synced list: not classified, counted. */
    readonly ignored: number
}

/** The synced sides of the target against this PC's. A side is never additive: every synced id exists on this PC. */
export function classifySides(targets: readonly TargetItem[], local: readonly LocalSide[]): SideClasses {
    const mine = new Map(local.map(side => [side.id, side]))
    const synced: ReadonlySet<string> = new Set(SYNCED_SIDE_IDS)
    const sides: ClassifiedRef[] = []
    let ignored = 0
    for (const item of targets) {
        if (!synced.has(item.ref)) {
            ignored++
            continue
        }
        const side = mine.get(item.ref)
        if (side === undefined) {
            throw new RangeError('This PC built no side for a synced side id.')
        }
        const text = side.unreadable ? null : id32ToText(side.oid)
        const equal = text === item.oid
        sides.push({
            kind: 'side', ref: item.ref, cls: equal ? 'equal' : 'replacing', preOid: equal ? null : text, targetOid: item.oid, size: null,
        })
    }
    return { sides, ignored }
}

/** `pre.sides` of the record: every local side id with its oid text, or `unreadable`. */
export function preSidesOf(local: readonly LocalSide[]): Record<string, string> {
    return Object.fromEntries(local.map(side => [side.id, side.unreadable ? 'unreadable' : id32ToText(side.oid)]))
}

/** Every ref has exactly one class: the ref's own, never an oid's. False means a ref lacks its outcome, has two, or an outcome names no ref. */
export function oneClassEach(targets: readonly { readonly ref: string }[], classified: readonly { readonly ref: string }[]): boolean {
    const wanted = new Set(targets.map(item => item.ref))
    const got = new Set(classified.map(item => item.ref))
    return wanted.size === targets.length && got.size === classified.length && wanted.size === got.size
        && [...wanted].every(ref => got.has(ref))
}

// ---------------------------------------------------------------- this PC's values for what the target left out (A-1)

export interface OmittedPre {
    readonly omitted: readonly PullOmitted[]
    /** The size this PC held an omitted asset or inlay at when the pull decided, by `omittedSizeKey`; absent for a ref with no oid. */
    readonly sizes: ReadonlyMap<string, number>
    /** Omitted side refs outside the synced list: not recorded, counted. */
    readonly ignored: number
}

/** The key of `OmittedPre.sizes` for an omitted asset or inlay ref. */
export const omittedSizeKey = (kind: PullRefKind, ref: string): string => `${kind}\n${ref}`

/**
 * `pre.omitted`: this PC's value for every asset, inlay and side ref the target left out, from the full local listings, not
 * the referenced-filtered build (the omitted ref may be referenced here only after the pull brings its chats). A ref this PC
 * does not hold, or holds and cannot hash or read, is null. A synced side in neither the target's side map nor its omitted list
 * counts as omitted. Unit refs are not recorded.
 */
export async function preOmittedOf(
    run: LocalRun,
    input: {
        readonly omitted: readonly OmittedItem[]
        readonly listing: readonly SizedAssetKey[]
        readonly inlayIds: ReadonlySet<string>
        readonly sides: Readonly<Record<string, string>>
        readonly targetSideIds: ReadonlySet<string>
    },
): Promise<OmittedPre> {
    const sizes = new Map(input.listing.map(item => [item.key, item.size]))
    const synced: ReadonlySet<string> = new Set(SYNCED_SIDE_IDS)
    const seen = new Set<string>()
    const out: PullOmitted[] = []
    const held = new Map<string, number>()
    let ignored = 0
    const sideValue = (id: string): string | null => {
        const value = input.sides[id]
        return value === undefined || value === 'unreadable' ? null : value
    }
    for (const item of input.omitted) {
        if (item.kind === 'unit' || seen.has(`${item.kind}\n${item.ref}`)) {
            continue
        }
        seen.add(`${item.kind}\n${item.ref}`)
        if (item.kind === 'asset') {
            const size = sizes.get(item.ref)
            const local = size === undefined ? null : await localOidOf(run, { kind: 'asset', key: item.ref, size })
            out.push({ kind: 'asset', ref: item.ref, oid: local?.status === 'ok' ? id32ToText(local.oid) : null })
            if (local?.status === 'ok') {
                held.set(omittedSizeKey('asset', item.ref), local.size)
            }
        } else if (item.kind === 'inlay') {
            const local = input.inlayIds.has(item.ref) ? await localOidOf(run, { kind: 'inlay', id: item.ref }) : null
            out.push({ kind: 'inlay', ref: item.ref, oid: local?.status === 'ok' ? id32ToText(local.oid) : null })
            if (local?.status === 'ok') {
                held.set(omittedSizeKey('inlay', item.ref), local.size)
            }
        } else if (!synced.has(item.ref)) {
            ignored++
        } else {
            out.push({ kind: 'side', ref: item.ref, oid: sideValue(item.ref) })
        }
    }
    for (const id of SYNCED_SIDE_IDS) {
        if (!input.targetSideIds.has(id) && !seen.has(`side\n${id}`)) {
            out.push({ kind: 'side', ref: id, oid: sideValue(id) })
        }
    }
    return { omitted: out, sizes: held, ignored }
}
