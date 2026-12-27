import { isHiddenSystemCharacter } from '../../hiddenCharacters'
import { decodeFrame, keyOfTail, type Manifest, type ShardEntry } from '../../storage/store2/format'
import { canonicalJson } from '../../storage/store2/format/canonicalJson'
import { bucketOids, buildBuckets } from './buckets'
import { id32FromText, id32ToText } from './objectIds'
import type { RootBody } from './snapshotRoot'
import type { ChatDiff, CharacterDiff, DiffChange, SyncAsk, SyncCount, SyncDiff, TipChoice } from './syncAsk'
import { PULL_OID_BATCH } from './syncNative'
import type { LocalRun, PushBuild } from './syncPush'

/**
 * What the syncs of an ask differ in from this PC (#410 S5), and the characters and chats they hold. Both sides are portable
 * trees, so a unit ref names content by its object id and equal content has equal refs. This PC's tree comes from the build
 * of the run; a sync's and the base's are read from the folder. The diff is shown only: it enters no fingerprint and a side
 * that cannot be read never keeps a question from being asked. `readFolder` and `localFrames` also serve the judge of
 * `openedOnly.ts`, whose answer lets a pull run without a question, so an object they cannot vouch for must stay null.
 */

const CHARACTER_LIMIT = 500
const CHAT_LIMIT = 50

/**
 * The members of a shard entry that are not part of what a character differs in: the two ids, the view state (which chat is
 * open and when the character was last used), the asset and inlay lists, which are derived from the other content, and the
 * chats, which have signatures of their own. Every other member counts, one a later build adds included: a character moved to
 * the trash or given another greeting differs here although its core does not.
 */
const ENTRY_NOT_COMPARED: ReadonlySet<string> = new Set(['u', 'chaId', 'chatPage', 'lastInteraction', 'al', 'il', 'chats'])

const DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

/** The frames of objects by oid text; null for one that cannot be read. */
type Frames = (oids: readonly string[]) => Promise<(Uint8Array | null)[]>

interface Chat {
    /** Equal for equal content. */
    readonly sig: string
    /** The oid of its core unit, which holds its name. */
    readonly core: string
}

interface Character {
    readonly name: string
    readonly sig: string
    readonly chats: ReadonlyMap<string, Chat>
}

interface Tree {
    readonly fixed: Manifest['fixed']
    readonly characters: ReadonlyMap<string, Character>
}

interface Side extends Tree {
    readonly assets: readonly string[]
    readonly inlays: readonly string[]
    readonly sides: Readonly<Record<string, string>>
    readonly frames: Frames
}

const byText = ([a]: readonly [string, unknown], [b]: readonly [string, unknown]): number => a < b ? -1 : a > b ? 1 : 0

/** The parts of a manifest outside the characters, by the name an ask gives them. */
const PARTS: Readonly<Record<string, (fixed: Manifest['fixed']) => unknown>> = {
    settings: f => [f.config, f.configAl, f.statics, f.order, f.loadouts, f.il, f.chatDrafts ?? null],
    modules: f => [f.moduleIndex, f.moduleBuckets ?? []],
    presets: f => [f.presets, f.taskPresets ?? []],
    plugins: f => f.plugins,
    pluginData: f => f.pluginStorage,
    workspaces: f => f.workspaces ?? [],
    conversations: f => f.utilityConversations ?? [],
}

export function localFrames(run: LocalRun, build: PushBuild): Frames {
    return async oids => {
        const keys = oids.flatMap(oid => {
            const source = build.portable.sources.get(oid)
            return source?.kind === 'leaf' ? [keyOfTail(source.tail)] : []
        })
        const stored = keys.length === 0 ? new Map<string, Uint8Array>() : await run.deps.backend.readUnits(keys)
        return oids.map(oid => {
            const source = build.portable.sources.get(oid)
            if (source === undefined) {
                return null
            }
            return source.kind === 'parent' ? source.frame : stored.get(keyOfTail(source.tail)) ?? null
        })
    }
}

/** Reads objects of the folder by oid text, in requests of bounded size; null for one that cannot be read. */
export async function readFolder(run: LocalRun, wanted: readonly string[]): Promise<Map<string, Uint8Array | null>> {
    const got = new Map<string, Uint8Array | null>()
    let queue = [...new Set(wanted)]
    while (queue.length > 0) {
        const batch = queue.slice(0, PULL_OID_BATCH)
        queue = queue.slice(PULL_OID_BATCH)
        const ids = batch.map(oid => id32FromText(oid))
        if (ids.some(id => id === null)) {
            batch.forEach(oid => got.set(oid, null))
            continue
        }
        const reads = await run.native.readObjects(run.token, ids as Uint8Array[])
        const deferred: string[] = []
        batch.forEach((oid, i) => {
            const read = reads[i]
            if (read?.status === 'deferred') {
                deferred.push(oid)
            } else {
                got.set(oid, read?.status === 'ok' && id32ToText(read.oid) === oid ? read.plain : null)
            }
        })
        if (deferred.length === batch.length) {
            deferred.forEach(oid => got.set(oid, null))
        } else {
            queue = [...deferred, ...queue]
        }
    }
    return got
}

/** Objects of the folder, each read once and kept: for the trees. */
function folderFrames(run: LocalRun): Frames {
    const held = new Map<string, Uint8Array | null>()
    return async wanted => {
        const read = await readFolder(run, wanted.filter(oid => !held.has(oid)))
        read.forEach((frame, oid) => held.set(oid, frame))
        return wanted.map(oid => held.get(oid) ?? null)
    }
}

/** The body of a unit frame; null when the frame cannot be used. Throws on a payload that is not JSON. */
function bodyOf(frame: Uint8Array | null): object | null {
    if (frame === null) {
        return null
    }
    const decoded = decodeFrame(frame)
    if (decoded.status !== 'ok') {
        return null
    }
    const body: unknown = JSON.parse(DECODER.decode(decoded.payload))
    return body !== null && typeof body === 'object' ? body : null
}

function characterOf(entry: ShardEntry): Character {
    const chats = new Map(entry.chats.map(chat => [
        chat.cid, { sig: canonicalJson([chat.core, chat.chunks, chat.alt ?? []]), core: chat.core[0] },
    ]))
    const sig = canonicalJson([
        Object.fromEntries(Object.entries(entry).filter(([member]) => !ENTRY_NOT_COMPARED.has(member))),
        [...chats].sort(byText).map(([cid, chat]) => [cid, chat.sig]),
    ])
    return { name: entry.name, sig, chats }
}

/** The fixed part and the characters of one tree; null when its manifest or a shard cannot be read. */
async function treeOf(frames: Frames, manifestOid: string): Promise<Tree | null> {
    const [frame] = await frames([manifestOid])
    const manifest = bodyOf(frame) as Partial<Pick<Manifest, 'shards' | 'fixed'>> | null
    if (manifest === null || !Array.isArray(manifest.shards) || manifest.fixed === undefined) {
        return null
    }
    const characters = new Map<string, Character>()
    for (const held of await frames(manifest.shards.map(ref => ref[0]))) {
        const shard = bodyOf(held) as { entries?: ShardEntry[] } | null
        if (shard === null || !Array.isArray(shard.entries)) {
            return null
        }
        for (const entry of shard.entries) {
            characters.set(entry.chaId, characterOf(entry))
        }
    }
    return { fixed: manifest.fixed, characters }
}

async function localSide(run: LocalRun, build: PushBuild): Promise<Side | null> {
    const frames = localFrames(run, build)
    const tree = await treeOf(frames, id32ToText(build.portable.manifestOid))
    if (tree === null) {
        return null
    }
    return {
        ...tree, frames,
        assets: bucketOids(buildBuckets(run.kId, 'assets', build.assets)).map(id32ToText),
        inlays: bucketOids(buildBuckets(run.kId, 'inlays', build.inlays)).map(id32ToText),
        sides: Object.fromEntries(build.sides.filter(side => !side.unreadable).map(side => [side.id, id32ToText(side.oid)])),
    }
}

async function folderSide(frames: Frames, root: RootBody): Promise<Side | null> {
    const tree = await treeOf(frames, root.manifest.oid)
    return tree === null ? null : { ...tree, frames, assets: root.assets, inlays: root.inlays, sides: root.side }
}

/** How one item differs, or null when both sides hold the same. Without a base tree a difference has no direction. */
function changeOf(here: string | undefined, there: string | undefined, base: string | undefined, threeWay: boolean): DiffChange | null {
    if (here === there) {
        return null
    }
    if (here === undefined) {
        return 'onlyThere'
    }
    if (there === undefined) {
        return 'onlyHere'
    }
    if (!threeWay) {
        return 'differs'
    }
    return base === here ? 'there' : base === there ? 'here' : 'both'
}

/**
 * The names of chats by the oid of their core unit; one whose core cannot be read has no entry. A core can hold a chat's
 * saved memory data, so only the names of one batch of cores are read at a time and no frame is kept.
 */
async function chatNames(frames: Frames, cores: ReadonlySet<string>): Promise<Map<string, string>> {
    const names = new Map<string, string>()
    const wanted = [...cores]
    for (let at = 0; at < wanted.length; at += PULL_OID_BATCH) {
        const batch = wanted.slice(at, at + PULL_OID_BATCH)
        let read: (Uint8Array | null)[]
        try {
            read = await frames(batch)
        } catch {
            // Names that cannot be read leave those chats unnamed.
            continue
        }
        batch.forEach((core, i) => {
            try {
                const body = bodyOf(read[i]) as { f?: { name?: unknown } } | null
                const name = body?.f?.name
                if (typeof name === 'string') {
                    names.set(core, name)
                }
            } catch {
                // This chat stays unnamed.
            }
        })
    }
    return names
}

/** A chat that differs, before its name is read: from this PC's core when it has the chat, else from the folder's. */
interface ChatFound {
    readonly cid: string
    readonly change: DiffChange
    readonly here: string | undefined
    readonly there: string | undefined
}

interface CharacterFound extends Omit<CharacterDiff, 'chats'> {
    readonly chats: readonly ChatFound[]
}

interface Found {
    readonly characters: readonly CharacterFound[]
    readonly total: number
    readonly other: string[]
}

function chatsOf(
    here: Character | undefined, there: Character | undefined, base: Character | undefined, threeWay: boolean,
): { chats: ChatFound[], total: number } {
    const found: ChatFound[] = []
    for (const cid of new Set([...here?.chats.keys() ?? [], ...there?.chats.keys() ?? []])) {
        const change = changeOf(here?.chats.get(cid)?.sig, there?.chats.get(cid)?.sig, base?.chats.get(cid)?.sig, threeWay)
        if (change !== null) {
            found.push({ cid, change, here: here?.chats.get(cid)?.core, there: there?.chats.get(cid)?.core })
        }
    }
    return { total: found.length, chats: found.slice(0, CHAT_LIMIT) }
}

/** What `tip` differs in from this PC, three ways when the base's tree was read. */
function diffOf(local: Side, tip: Side, base: Side | null): Found {
    const threeWay = base !== null
    const characters: CharacterFound[] = []
    let total = 0
    for (const chaId of new Set([...local.characters.keys(), ...tip.characters.keys()])) {
        const here = local.characters.get(chaId)
        const there = tip.characters.get(chaId)
        const before = base?.characters.get(chaId)
        const change = changeOf(here?.sig, there?.sig, before?.sig, threeWay)
        if (change === null) {
            continue
        }
        total++
        if (characters.length < CHARACTER_LIMIT) {
            const { chats, total: totalChats } = chatsOf(here, there, before, threeWay)
            characters.push({ chaId, name: here?.name ?? there?.name ?? '', change, chats, totalChats })
        }
    }
    const other = Object.entries(PARTS)
        .filter(([, part]) => canonicalJson(part(local.fixed)) !== canonicalJson(part(tip.fixed)))
        .map(([name]) => name)
    for (const set of ['assets', 'inlays'] as const) {
        if (local[set].join() !== tip[set].join()) {
            other.push(set)
        }
    }
    for (const id of [...new Set([...Object.keys(local.sides), ...Object.keys(tip.sides)])].sort()) {
        if (local.sides[id] !== tip.sides[id]) {
            other.push(id)
        }
    }
    return { characters, total, other }
}

/** The lists with their chats named, the cores of all of them read together. */
async function named(run: LocalRun, local: Side, found: ReadonlyMap<string, Found>): Promise<Map<string, SyncDiff>> {
    const mine = new Set<string>()
    const theirs = new Set<string>()
    for (const { characters } of found.values()) {
        for (const chat of characters.flatMap(character => character.chats)) {
            if (chat.here !== undefined) {
                mine.add(chat.here)
            } else if (chat.there !== undefined) {
                theirs.add(chat.there)
            }
        }
    }
    const mineNames = await chatNames(local.frames, mine)
    const theirNames = await chatNames(async oids => {
        const read = await readFolder(run, oids)
        return oids.map(oid => read.get(oid) ?? null)
    }, theirs)
    const nameOf = (chat: ChatFound): string =>
        (chat.here !== undefined ? mineNames.get(chat.here) : theirNames.get(chat.there ?? '')) ?? ''
    return new Map([...found].map(([snapId, { characters, total, other }]) => [snapId, {
        unlisted: false, total, other,
        characters: characters.map(character => ({
            ...character, chats: character.chats.map((chat): ChatDiff => ({ cid: chat.cid, change: chat.change, name: nameOf(chat) })),
        })),
    }]))
}

/** A sync of this view an ask is about; `body` is null unless its root reads ok. */
interface KeptRoot {
    readonly snapId: string
    readonly body: RootBody | null
}

/** The syncs an ask lists: those that may be used, and the interrupted one where it may be finished. */
function listedIds(asked: SyncAsk): string[] {
    // The items of these two are named, so nothing of a whole sync is replaced by using them.
    if (asked.case === 'mixed' || asked.case === 'worn') {
        return []
    }
    const target = (asked.case === 'restored-pull' || asked.case === 'neutral') && asked.target !== null ? [asked.target.snapId] : []
    return [...new Set([...asked.options.use.map(tip => tip.snapId), ...target])]
}

/** The lists of an ask by snapId; null when it lists no sync. */
export async function diffsOf(
    run: LocalRun, build: PushBuild, kept: readonly KeptRoot[], base: string | null, asked: SyncAsk,
): Promise<SyncAsk['diff']> {
    const ids = listedIds(asked)
    if (ids.length === 0) {
        return null
    }
    const bodyOfRoot = (snapId: string | null): RootBody | null => kept.find(root => root.snapId === snapId)?.body ?? null
    const frames = folderFrames(run)
    const sideOf = async (snapId: string | null): Promise<Side | null> => {
        const root = bodyOfRoot(snapId)
        try {
            return root === null ? null : await folderSide(frames, root)
        } catch {
            return null
        }
    }
    let local: Side | null = null
    try {
        local = await localSide(run, build)
    } catch {
        // Without this PC's own tree nothing can be listed.
    }
    const before = await sideOf(base)
    const found = new Map<string, Found>()
    for (const snapId of ids) {
        const tip = await sideOf(snapId)
        try {
            if (local !== null && tip !== null) {
                found.set(snapId, diffOf(local, tip, before))
            }
        } catch {
            // This sync has no list.
        }
    }
    const listed = local === null ? new Map<string, SyncDiff>() : await named(run, local, found)
    return Object.fromEntries(ids.map(snapId => [snapId, listed.get(snapId) ?? { unlisted: true }]))
}

/** The characters of a tree that are the user's own: the hidden system ones are never shown as characters. */
function ownCharacters(tree: Tree): Character[] {
    return [...tree.characters].filter(([chaId]) => !isHiddenSystemCharacter({ chaId })).map(([, character]) => character)
}

/** Whether this PC holds no character of the user's, and so no chat of one. */
export async function holdsNothing(run: LocalRun, build: PushBuild): Promise<boolean> {
    let tree: Tree | null = null
    try {
        tree = await treeOf(localFrames(run, build), id32ToText(build.portable.manifestOid))
    } catch {
        // Judged below like any tree that cannot be read.
    }
    // A tree that cannot be judged is taken for empty: the only effect is one more question.
    return tree === null || ownCharacters(tree).length === 0
}

/** The characters and chats of the user's own that each of `tips` holds. */
export async function countsOf(run: LocalRun, kept: readonly KeptRoot[], tips: readonly TipChoice[]): Promise<SyncCount[]> {
    const frames = folderFrames(run)
    const counts: SyncCount[] = []
    for (const { snapId } of tips) {
        const root = kept.find(held => held.snapId === snapId)?.body ?? null
        let tree: Tree | null = null
        try {
            tree = root === null ? null : await treeOf(frames, root.manifest.oid)
        } catch {
            // A sync that cannot be read has no count.
        }
        const own = tree === null ? null : ownCharacters(tree)
        counts.push({
            snapId,
            characters: own === null ? null : own.length,
            chats: own === null ? null : own.reduce((sum, character) => sum + character.chats.size, 0),
        })
    }
    return counts
}
