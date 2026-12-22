/**
 * The rig of the folder undo suites: the real consent, backend and undo code over an in-memory byte store (with held and
 * failing writes and an operation log) and the stateful write fake at the invoke wire, plus the one-shot interceptors the
 * rows need. Synthetic data only. The test-local answers of `folder_list` and `folder_check_root` are emulations of the
 * native shapes and are not fixture-tied; `folder_read_many` is the write fake's byte-exact answer.
 */
import { createHash } from 'node:crypto'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { WireOs } from '../../../../storage/tests/tauriWireFake'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'
import { FOLDER_WRITE_ARGS_HEADER } from '../folderBackend'
import { bindFolder, resetFolderConsentForTests } from '../folderConsent'
import { journaledWrite, precheckFolderUndo, resetFolderUndoForTests, type FolderUndoPrecheck, type FolderUndoResult } from '../folderUndo'
import { decodeIndex, encodeIndex, FOLDER_UNDO_BLOB_PREFIX, FOLDER_UNDO_INDEX_KEY, type FolderUndoEntry, type FolderUndoIndex, type FolderUndoOwner } from '../folderUndoPlan'
import { FolderWriteFake, type WriteFakeOptions } from './folderWriteFake'
import { installFolderWire, RejectWith, type FolderWire } from './folderWire'

export type StoreHolder = { store: ByteStore | null }

export type JournalStore = MemoryByteStore & {
    /** Every write and delete that completed, in order, as `write <key>` or `delete <key>`. */
    log: string[]
    /** Defers the next write of `key` until `release(key)`. */
    hold(key: string): void
    release(key: string): void
    /** Reports every write as `flushed: false`. */
    unflushed: boolean
}

export function sha(text: string | Uint8Array): string {
    return createHash('sha256').update(text).digest('hex')
}

export function createJournalStore(): JournalStore {
    const base = createMemoryByteStore()
    const holds = new Map<string, { gate: Promise<void>, open: () => void }>()
    const store = base as JournalStore
    store.log = []
    store.unflushed = false
    store.hold = (key) => {
        let open = () => { }
        const gate = new Promise<void>((resolve) => { open = resolve })
        holds.set(key, { gate, open })
    }
    store.release = (key) => {
        holds.get(key)?.open()
        holds.delete(key)
    }
    const write = base.write.bind(base)
    base.write = async (key, bytes, condition) => {
        const held = holds.get(key)
        if (held) {
            await held.gate
        }
        const result = await write(key, bytes, condition)
        store.log.push(`write ${key}`)
        return store.unflushed ? { ...result, flushed: false } : result
    }
    const remove = base.delete.bind(base)
    base.delete = async (key, condition) => {
        await remove(key, condition)
        store.log.push(`delete ${key}`)
    }
    return store
}

/** The journal keys of a store, as text for a byte comparison. */
export function journalSnapshot(store: MemoryByteStore): Record<string, string> {
    const out: Record<string, string> = {}
    for (const [key, bytes] of store.files) {
        if (key.startsWith('consent/folder-undo/')) {
            out[key] = new TextDecoder().decode(bytes)
        }
    }
    return out
}

export function readIndexOf(store: MemoryByteStore): FolderUndoIndex {
    const bytes = store.files.get(FOLDER_UNDO_INDEX_KEY)
    if (!bytes) {
        return { v: 1, entries: [] }
    }
    const decoded = decodeIndex(bytes)
    if (decoded.kind !== 'ok') {
        throw new Error('the index in the store is not readable')
    }
    return decoded.index
}

export function putIndex(store: MemoryByteStore, entries: FolderUndoEntry[]): void {
    store.files.set(FOLDER_UNDO_INDEX_KEY, encodeIndex(entries))
}

let counter = 0

/** A workspace entry of `ws1` with defaults, or a grant entry (`ws` null) when `owner` is given; override what a row needs. */
export function entryOf(over: Partial<Omit<FolderUndoEntry, 'ws' | 'owner'>> & { ws?: string, owner?: FolderUndoOwner } & Pick<FolderUndoEntry, 'op' | 'rel'>): FolderUndoEntry {
    counter++
    const id = over.id ?? `${(1_700_000_000_000 + counter).toString(36)}-${counter.toString(16).padStart(16, '0')}`
    const { ws, owner, ...rest } = over
    return {
        id, at: 1_700_000_000_000 + counter, state: 'done', run: 'r1', conv: 'c1', ...(owner === undefined ? { ws: ws ?? 'ws1' } : { ws: null, owner }),
        rootKey: 'rk', preKey: null,
        preHash: over.op === 'create' ? 'absent' : sha('old'), postHash: over.op === 'delete' ? 'absent' : sha('new'),
        mode: null, tmp: null, size: 0, ...rest,
    }
}

export type SentCall = { cmd: string, fields: Record<string, unknown> }

export type Rig = {
    h: StoreHolder
    /** Every `folder_*` command sent, in order, with its arguments (a write's from its header). */
    sent: SentCall[]
    store: JournalStore
    fw: FolderWire
    fake: FolderWriteFake
    canon: string
    ws: string
    /** Binds the workspace to the rig's canon through the real consent store. */
    bind(ws?: string, canon?: string): Promise<void>
    /** One-shot: the next call of `cmd` rejects with `value` (a code string is definite, an `Error` leaves the outcome unknown). */
    failNext(cmd: string, value: unknown): void
    /** One-shot: the next `folder_write` stages its temp in the fake, then its IPC is lost. */
    lostAfterStage(cmd: 'folder_write'): void
    /** One-shot: the next call of `cmd` waits until the returned `release()`. */
    holdWire(cmd: string): { release(): void }
    /** While on, `folder_check_root` answers `root-missing`. */
    rootMissing(on: boolean): void
    /** One-shot: the next `folder_write` lands in the fake and its reply carries `verified: false`, as an Android write whose read-back failed. */
    unverifiedNext(): void
    /** What `folder_writes_outstanding` answers: a count (the default is 0) or a rejection with this value. */
    setOutstanding(value: number | RejectWith): void
    /** Fresh module state, as a new launch. */
    newLaunch(): void
    dispose(): void
}

function dirOf(rel: string): string {
    const at = rel.lastIndexOf('/')
    return at < 0 ? '' : rel.slice(0, at)
}

function argsOf(options: unknown): Record<string, unknown> {
    const headers = (options as { headers?: Record<string, string> } | undefined)?.headers
    const text = headers?.[FOLDER_WRITE_ARGS_HEADER]
    return text === undefined ? {} : JSON.parse(decodeURIComponent(text)) as Record<string, unknown>
}

export function createRig(h: StoreHolder, options: { os?: WireOs, fake?: WriteFakeOptions, canon?: string } = {}): Rig {
    const os = options.os ?? 'windows'
    const canon = options.canon ?? (os === 'windows' ? 'C:\\work\\proj' : '/work/proj')
    const store = createJournalStore()
    h.store = store
    resetFolderConsentForTests()
    resetFolderUndoForTests()
    const fw = installFolderWire(os)
    const fake = new FolderWriteFake(canon, options.fake)
    fake.attach(fw)
    const inner = fw.reply
    const once = new Map<string, (args: unknown, options: unknown) => unknown>()
    let missing = false
    let outstanding: number | RejectWith = 0
    const sent: SentCall[] = []
    fw.reply = (cmd, args, wireOptions) => {
        if (cmd === 'folder_writes_outstanding') {
            // Not recorded in `sent`: it is a query of the page's resolution, not a folder operation the rows count.
            return outstanding instanceof RejectWith ? outstanding : { outstanding }
        }
        sent.push({ cmd, fields: cmd === 'folder_write' ? argsOf(wireOptions) : (args ?? {}) as Record<string, unknown> })
        const hook = once.get(cmd)
        if (hook) {
            once.delete(cmd)
            return hook(args, wireOptions)
        }
        const addressed = (args ?? {}) as Record<string, unknown>
        if (addressed.handle !== undefined && (cmd === 'folder_check_root' || cmd === 'folder_list' || cmd === 'folder_walk')) {
            // A handle-addressed call is judged and answered by the fake's grant table, not by the root emulations below.
            return inner(cmd, args, wireOptions)
        }
        switch (cmd) {
            case 'folder_check_root':
                return missing ? new RejectWith('root-missing') : { ok: true }
            case 'folder_list': {
                const dir = (args as { dir: string }).dir
                if (fake.dump().dirs.includes(dir)) {
                    return { entries: [], truncated: false }
                }
                const probe = fake.reply('folder_hash', { root: canon, rel: dir })
                return new RejectWith(probe instanceof RejectWith && probe.value === 'link' ? 'link' : 'not-found')
            }
            default:
                return inner(cmd, args, wireOptions)
        }
    }
    const rig: Rig = {
        h, sent, store, fw, fake, canon, ws: 'ws1',
        async bind(ws = 'ws1', to = canon) {
            const result = await bindFolder(ws, to)
            if (result.ok === false) {
                throw new Error(`the bind was refused: ${result.reason}`)
            }
        },
        failNext(cmd, value) {
            once.set(cmd, () => new RejectWith(value))
        },
        lostAfterStage(cmd) {
            once.set(cmd, (_args, wireOptions) => {
                const fields = argsOf(wireOptions)
                const dir = dirOf(String(fields.rel))
                fake.file(dir === '' ? String(fields.tmp) : `${dir}/${String(fields.tmp)}`, new Uint8Array(0))
                return new RejectWith(new Error('the reply was lost'))
            })
        },
        holdWire(cmd) {
            let open = () => { }
            const gate = new Promise<void>((resolve) => { open = resolve })
            once.set(cmd, async (args, wireOptions) => {
                await gate
                const answer = inner(cmd, args, wireOptions)
                return answer
            })
            return { release: open }
        },
        rootMissing(on) {
            missing = on
        },
        unverifiedNext() {
            once.set('folder_write', (args, wireOptions) => {
                const answer = inner('folder_write', args, wireOptions)
                return answer instanceof RejectWith ? answer : { ...(answer as Record<string, unknown>), verified: false }
            })
        },
        setOutstanding(value) {
            outstanding = value
        },
        newLaunch() {
            resetFolderUndoForTests()
        },
        dispose() {
            fw.uninstall()
            h.store = null
        },
    }
    return rig
}

/**
 * True when the first copy this store wrote was deleted only after the last write of the index: an entry leaves the index
 * before its copy, so a crash between the two leaves an entry naming a missing copy at worst, never a copy nothing names.
 */
export function indexDroppedBeforeBlob(log: readonly string[]): boolean {
    const written = log.find((line) => line.startsWith(`write ${FOLDER_UNDO_BLOB_PREFIX}`))
    if (written === undefined) {
        return false
    }
    const gone = log.indexOf(`delete ${written.slice('write '.length)}`)
    return gone >= 0 && log.lastIndexOf(`write ${FOLDER_UNDO_INDEX_KEY}`) < gone
}

/** The `rel` of every command of one name that was sent. */
export function sentRels(rig: Rig, cmd: string): string[] {
    return rig.sent.filter((call) => call.cmd === cmd).map((call) => String(call.fields.rel ?? ''))
}

/**
 * A second (or third) folder root on the rig's wire, with its own write fake: calls naming `canon` go to the returned fake,
 * every other call keeps the rig's answers. Used where two roots must hold separate locks.
 */
export function addRoot(rig: Rig, canon: string): FolderWriteFake {
    const extra = new FolderWriteFake(canon)
    const prior = rig.fw.reply
    rig.fw.reply = (cmd, args, wireOptions) => {
        const fields = cmd === 'folder_write' ? argsOf(wireOptions) : (args ?? {}) as Record<string, unknown>
        if (fields.root !== canon) {
            return prior(cmd, args, wireOptions)
        }
        rig.sent.push({ cmd, fields })
        if (cmd === 'folder_check_root') {
            return { ok: true }
        }
        if (cmd === 'folder_list') {
            const dir = String(fields.dir)
            if (extra.dump().dirs.includes(dir)) {
                return { entries: [], truncated: false }
            }
            return new RejectWith('not-found')
        }
        return extra.reply(cmd, args, wireOptions)
    }
    return extra
}

const encode = (text: string) => new TextEncoder().encode(text)

/** The model-write and undo shorthands of the engine rows, over the current rig of a suite. */
export function journalOps(get: () => Rig) {
    const base = (rig: Rig) => ({ ws: 'ws1', conv: 'c1', canon: rig.canon, undo: 'keep' as const, signal: new AbortController().signal })
    const must = async (what: string, pending: ReturnType<typeof journaledWrite>): Promise<string> => {
        const result = await pending
        if (!result.ok || result.entryId === null) {
            throw new Error(`setup ${what} failed: ${JSON.stringify(result)}`)
        }
        return result.entryId
    }
    return {
        edit: (rel: string, from: string, to: string, run = 'r1') => must('edit', journaledWrite({
            ...base(get()), run, op: { op: 'replace', rel, bytes: encode(to), preHash: sha(from), preImage: encode(from) },
        })),
        create: (rel: string, text: string, run = 'r1') => must('create', journaledWrite({
            ...base(get()), run, op: { op: 'create', rel, bytes: encode(text) },
        })),
        remove: (rel: string, text: string, run = 'r1') => must('delete', journaledWrite({
            ...base(get()), run, op: { op: 'delete', rel, preHash: sha(text), preImage: encode(text) },
        })),
        move: (rel: string, to: string, text: string, run = 'r1') => must('move', journaledWrite({
            ...base(get()), run, op: { op: 'move', rel, to, preHash: sha(text), preImage: encode(text) },
        })),
        reply: (run = 'r1') => precheckFolderUndo('ws1', get().canon, { kind: 'reply', run }),
        stepOf: (id: string) => precheckFolderUndo('ws1', get().canon, { kind: 'step', id }),
        text: (rel: string) => get().fake.dump().files[rel]?.text,
        done(pre: FolderUndoPrecheck): FolderUndoResult {
            if (pre.kind !== 'done') {
                throw new Error(`expected done, got ${JSON.stringify(pre)}`)
            }
            return pre.result
        },
        writes: () => get().sent.filter((call) => call.cmd === 'folder_write'),
    }
}
