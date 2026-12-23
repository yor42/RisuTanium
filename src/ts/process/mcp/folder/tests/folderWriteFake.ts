/**
 * A stateful in-memory fake of the native write commands (`folder_write`, `folder_move`, `folder_delete`,
 * `folder_remove_temp`), `folder_hash` and a byte-exact `folder_read_many` (an emulation of the native read order and limits,
 * not fixture-tied), for suites that run the real backend over the invoke wire. The write side follows the
 * native order: token grammar, write record, consent, argument checks, floor, budget, existing-target precheck, then
 * the command's steps. Synthetic data only. The in-flight wait of the native record is not modelled: the fake is
 * synchronous, so two calls never overlap.
 */
import { createHash } from 'node:crypto'
import { FOLDER_WRITE_ARGS_HEADER, FOLDER_WRITE_BODY_FIELD, type FolderCode } from '../folderBackend'
import { readFloor, writeFloor } from '../folderFloor'
import { RUNNABLE_EXTENSIONS } from '../folderTier'
import type { FolderRight } from '../folderRights'
import { RejectWith, defaultFolderReply, readManyFrame, type FolderAnswer, type FolderWire, type FrameFile } from './folderWire'

const WRITE_MAX = 5 * 1024 * 1024
const UMASK = 0o022
const TMP_NAME = /^\.rt-([0-9a-f]{16})\.tmp$/
const TOKEN = /^[0-9a-f]{16}$/
const HASH = /^[0-9a-f]{64}$/
const HANDLE = /^[0-9a-f]{32}$/

type Node =
    | { kind: 'file', bytes: Uint8Array, perm: number, readOnly: boolean }
    | { kind: 'dir' }
    | { kind: 'link', target: string }

type Outcome = { code: FolderCode } | { reply: Record<string, boolean> }

class Refusal extends Error {
    constructor(readonly code: FolderCode) {
        super(code)
    }
}

export type WriteFakeOptions = {
    /** The volume spells names case-insensitively: another spelling of an existing name is `not-exact`. */
    insensitive?: boolean
    /** The volume can open a file with delete access and a write-denying share, so a held file is `in-use` at the probe. */
    probe?: boolean
    /** No no-replace rename: a create falls back to a link, a move is `unsupported-fs`. */
    noReplace?: boolean
    /** No hard link either. */
    noLink?: boolean
    /** The volume has no permission bits (a Windows host): `folder_hash` answers `mode: null`, as the native side does. */
    nullMode?: boolean
}

/** A grant the fake answers handle-addressed calls for: the folder it resolves to, its rights, and whether one change spends it. */
export type HandleGrantOptions = { rights: readonly FolderRight[], root?: string, once?: boolean, auto?: number }

/** `auto` is the handle's remaining automatic creates, or null when it is unarmed. */
type HandleGrant = { root: string, rights: Set<FolderRight>, once: boolean, expired: boolean, auto: number | null }

export type WriteFakeDump = { files: Record<string, { text: string, perm: number }>, dirs: string[] }

function sha256(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex')
}

function validSegment(segment: string): boolean {
    return segment !== '' && segment !== '.' && segment !== '..' && !/[\u0000-\u001f\u007f\\<>:"|?*]/.test(segment)
        && !segment.endsWith('.') && !segment.endsWith(' ')
}

function parts(rel: string, allowEmpty: boolean): string[] {
    if (rel === '') {
        if (allowEmpty) {
            return []
        }
        throw new Refusal('invalid')
    }
    const segments = rel.split('/')
    if (!segments.every(validSegment)) {
        throw new Refusal('invalid')
    }
    return segments
}

function asRecord(value: unknown): Record<string, unknown> | null {
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null
}

/**
 * The body of a `folder_write` call as the native side reads it: the raw bytes, or on an Android wire the object
 * `{ bodyBase64 }` holding canonical standard padded base64 (decoded, re-encoded and compared, so a non-canonical spelling is
 * refused as the native decoder does). Null for anything else, an extra key included.
 */
function bodyBytes(args: unknown): Uint8Array | null {
    if (args instanceof Uint8Array) {
        return args
    }
    const object = asRecord(args)
    const keys = object === null ? [] : Object.keys(object)
    const text = object?.[FOLDER_WRITE_BODY_FIELD]
    if (keys.length !== 1 || typeof text !== 'string') {
        return null
    }
    const decoded = Buffer.from(text, 'base64')
    return decoded.toString('base64') === text ? new Uint8Array(decoded) : null
}

export class FolderWriteFake {
    private readonly nodes = new Map<string, Node>()
    private readonly held = new Map<string, 'read' | 'all'>()
    private readonly record = new Map<string, { fp: string, outcome: Outcome }>()
    private readonly consented: Set<string>
    private appearing: { path: string, bytes: Uint8Array } | null = null
    private rejectAfterCommit: { value: unknown } | null = null
    private replay = false
    private readonly insensitive: boolean
    private readonly probe: boolean
    private noReplace: boolean
    private noLink: boolean
    private readonly nullMode: boolean
    private readonly handles = new Map<string, HandleGrant>()

    constructor(readonly root: string, options: WriteFakeOptions = {}) {
        this.consented = new Set([root])
        this.insensitive = options.insensitive === true
        this.probe = options.probe !== false
        this.noReplace = options.noReplace === true
        this.noLink = options.noLink === true
        this.nullMode = options.nullMode === true
    }

    // Setup -----------------------------------------------------------------------------------------------------------

    dir(rel: string): this {
        const segments = parts(rel, false)
        for (let i = 1; i <= segments.length; i++) {
            const path = segments.slice(0, i).join('/')
            if (!this.nodes.has(path)) {
                this.nodes.set(path, { kind: 'dir' })
            }
        }
        return this
    }

    file(rel: string, content: string | Uint8Array, init: { perm?: number, readOnly?: boolean } = {}): this {
        const segments = parts(rel, false)
        if (segments.length > 1) {
            this.dir(segments.slice(0, -1).join('/'))
        }
        const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
        this.nodes.set(rel, { kind: 'file', bytes, perm: init.perm ?? (0o666 & ~UMASK), readOnly: init.readOnly === true })
        return this
    }

    link(rel: string, target: string): this {
        this.nodes.set(rel, { kind: 'link', target })
        return this
    }

    hold(rel: string, how: 'read' | 'all'): this {
        this.held.set(rel, how)
        return this
    }

    /** A file that appears at `rel` just before the next commit rename. */
    appear(rel: string, text: string): this {
        this.appearing = { path: rel, bytes: new TextEncoder().encode(text) }
        return this
    }

    /** Makes handle (32 lower hex) a known grant of this fake's root, or of options.root. */
    grant(handle: string, options: HandleGrantOptions): this {
        this.handles.set(handle, { root: options.root ?? this.root, rights: new Set(options.rights), once: options.once === true, expired: false, auto: options.auto ?? null })
        return this
    }

    /** The native per-handle allowance of automatic creates is now `remaining` (the lowering of a live handle's count). */
    setAutoRemaining(handle: string, remaining: number): this {
        const grant = this.handles.get(handle)
        if (grant) {
            grant.auto = remaining
        }
        return this
    }

    /** The automatic creates the handle has left, or null when it is unarmed. */
    autoRemaining(handle: string): number | null {
        return this.handles.get(handle)?.auto ?? null
    }

    /** The grant ended natively (revoked, or its run closed): its handle answers grant-expired from now on. */
    expire(handle: string): this {
        const grant = this.handles.get(handle)
        if (grant) {
            grant.expired = true
        }
        return this
    }

    forget(root: string): void {
        this.consented.delete(root)
    }

    /** One-shot: the next write-side call commits, then rejects with `value` (an outcome the page cannot see). */
    commitThenReject(value: unknown): void {
        this.rejectAfterCommit = { value }
    }

    /**
     * One-shot, the Tauri re-send: the next write-side call runs through the whole chain (claiming its token), its reply
     * is discarded, the identical call runs again and answers the first reply from the record.
     */
    replayNext(): void {
        this.replay = true
    }

    dump(): WriteFakeDump {
        const out: WriteFakeDump = { files: {}, dirs: [] }
        for (const [path, node] of this.nodes) {
            if (node.kind === 'file') {
                out.files[path] = { text: new TextDecoder().decode(node.bytes), perm: node.perm }
            } else if (node.kind === 'dir') {
                out.dirs.push(path)
            }
        }
        out.dirs.sort()
        return out
    }

    /** Installs this fake as the wire's folder replies; every other folder command keeps its default reply. */
    attach(wire: FolderWire): this {
        wire.reply = (cmd, args, options) => this.reply(cmd, args, options)
        return this
    }

    reply(cmd: string, args: unknown, options?: unknown): FolderAnswer {
        switch (cmd) {
            case 'folder_write':
            case 'folder_move':
            case 'folder_delete':
            case 'folder_remove_temp':
                return this.writeSide(cmd, args, options)
            case 'folder_hash':
                return this.hashReply(args)
            case 'folder_read_many':
                return this.readManyReply(args)
            case 'folder_check_root':
            case 'folder_list':
            case 'folder_walk':
                return this.gateOnly(cmd, args)
            default:
                return defaultFolderReply(cmd)
        }
    }

    /**
     * The native steps 1 to 4 of an addressed call (D1-DESIGN section 2), up to the root the body runs on: exactly one of `root` and `handle`
     * (never both, never neither), a known handle, a grant that has not ended, the right the command needs. A root-addressed call is answered
     * by the root's own steps and is returned as is.
     */
    private addressRoot(cmd: string, fields: Record<string, unknown>): string {
        const hasRoot = fields.root !== undefined
        const hasHandle = fields.handle !== undefined
        if (hasRoot === hasHandle) {
            throw new Refusal('invalid')
        }
        if (!hasHandle) {
            return typeof fields.root === 'string' ? fields.root : ''
        }
        if (typeof fields.handle !== 'string' || !HANDLE.test(fields.handle)) {
            throw new Refusal('bad-handle')
        }
        const grant = this.handles.get(fields.handle)
        if (!grant) {
            throw new Refusal('bad-handle')
        }
        if (grant.expired) {
            throw new Refusal('grant-expired')
        }
        const need = NEEDS[cmd]
        const right = typeof need === 'function' ? need(fields) : need
        if (right !== null && !grant.rights.has(right)) {
            throw new Refusal('no-right')
        }
        return grant.root
    }

    /** A Once grant's budget is spent by its first settled write-side call. */
    private spend(fields: Record<string, unknown>): void {
        const grant = typeof fields.handle === 'string' ? this.handles.get(fields.handle) : undefined
        if (grant?.once) {
            grant.expired = true
        }
    }

    /** folder_check_root, folder_list and folder_walk: a handle-addressed call is judged here, anything else keeps its default reply. */
    private gateOnly(cmd: string, args: unknown): FolderAnswer {
        const fields = asRecord(args)
        if (!fields || fields.handle === undefined) {
            return defaultFolderReply(cmd)
        }
        try {
            this.addressRoot(cmd, fields)
        } catch (error) {
            if (error instanceof Refusal) {
                return new RejectWith(error.code)
            }
            throw error
        }
        if (cmd === 'folder_list') {
            return this.listReply(typeof fields.dir === 'string' ? fields.dir : '')
        }
        if (cmd === 'folder_walk') {
            return this.walkReply(typeof fields.prefix === 'string' ? fields.prefix : '')
        }
        return defaultFolderReply(cmd)
    }

    /** The plain files and directories directly under dir, as the native list shapes them. */
    private listReply(dir: string): FolderAnswer {
        const base = dir === '' ? '' : dir + '/'
        // A path that is neither a node nor a parent of one is `not-found`, as the native list answers.
        if (dir !== '' && !this.nodes.has(dir) && ![...this.nodes.keys()].some((path) => path.startsWith(base))) {
            return new RejectWith('not-found')
        }
        const entries: { name: string, kind: 'file' | 'dir', size: number }[] = []
        for (const [path, node] of this.nodes) {
            if (!path.startsWith(base) || path.slice(base.length).includes('/') || path === dir) {
                continue
            }
            if (node.kind === 'file') {
                entries.push({ name: path.slice(base.length), kind: 'file', size: node.bytes.byteLength })
            } else if (node.kind === 'dir') {
                entries.push({ name: path.slice(base.length), kind: 'dir', size: 0 })
            }
        }
        return { entries, truncated: false }
    }

    /** Every plain file at or under prefix, as the native walk shapes them. */
    private walkReply(prefix: string): FolderAnswer {
        const base = prefix === '' ? '' : prefix + '/'
        const files: { rel: string, size: number }[] = []
        for (const [path, node] of this.nodes) {
            if (node.kind === 'file' && path.startsWith(base)) {
                files.push({ rel: path, size: node.bytes.byteLength })
            }
        }
        return { files, truncated: false }
    }

    // The record and the chain ------------------------------------------------------------------------------------------

    private writeSide(cmd: string, args: unknown, options: unknown): FolderAnswer {
        const replay = this.replay
        this.replay = false
        const first = this.settle(cmd, args, options)
        const answer = replay ? this.settle(cmd, args, options) : first
        const pending = this.rejectAfterCommit
        if (pending) {
            this.rejectAfterCommit = null
            return new RejectWith(pending.value)
        }
        return answer
    }

    private settle(cmd: string, args: unknown, options: unknown): FolderAnswer {
        const outcome = this.decide(cmd, args, options)
        return 'code' in outcome ? new RejectWith(outcome.code) : outcome.reply
    }

    private decide(cmd: string, args: unknown, options: unknown): Outcome {
        const fields = cmd === 'folder_write' ? this.writeArgs(options) : asRecord(args)
        if (!fields) {
            return { code: 'invalid' }
        }
        const body = cmd === 'folder_write' ? bodyBytes(args) : null
        if (cmd === 'folder_write' && (body === null || fields.size !== body.byteLength)) {
            return { code: 'invalid' }
        }
        const bytes = body ?? new Uint8Array(0)
        if ((fields.root === undefined) === (fields.handle === undefined)) {
            return { code: 'invalid' }
        }
        const token = this.tokenOf(cmd, fields)
        if (token === null) {
            return { code: 'invalid' }
        }
        const fp = JSON.stringify([cmd, FIELD_ORDER[cmd].map((name) => fields[name] ?? null), sha256(bytes)])
        const seen = this.record.get(token)
        if (seen) {
            return seen.fp === fp ? seen.outcome : { code: 'invalid' }
        }
        let outcome: Outcome
        try {
            outcome = { reply: this.run(cmd, fields, bytes) }
            if (cmd !== 'folder_remove_temp') {
                this.spend(fields)
            }
        } catch (error) {
            if (!(error instanceof Refusal)) {
                throw error
            }
            outcome = { code: error.code }
        }
        this.record.set(token, { fp, outcome })
        return outcome
    }

    private writeArgs(options: unknown): Record<string, unknown> | null {
        const headers = asRecord(asRecord(options)?.headers)
        const text = headers?.[FOLDER_WRITE_ARGS_HEADER]
        if (typeof text !== 'string') {
            return null
        }
        try {
            return asRecord(JSON.parse(decodeURIComponent(text)))
        } catch {
            return null
        }
    }

    private tokenOf(cmd: string, fields: Record<string, unknown>): string | null {
        if (cmd === 'folder_write') {
            const match = typeof fields.tmp === 'string' ? TMP_NAME.exec(fields.tmp) : null
            return match ? match[1] : null
        }
        return typeof fields.token === 'string' && TOKEN.test(fields.token) ? fields.token : null
    }

    private run(cmd: string, fields: Record<string, unknown>, body: Uint8Array): Record<string, boolean> {
        const root = this.addressRoot(cmd, fields)
        if (!this.consented.has(root)) {
            throw new Refusal('not-consented')
        }
        const text = (name: string): string => {
            const value = fields[name]
            if (typeof value !== 'string') {
                throw new Refusal('invalid')
            }
            return value
        }
        switch (cmd) {
            case 'folder_write': {
                const mode = fields.mode
                if (mode !== undefined && (typeof mode !== 'number' || !Number.isInteger(mode))) {
                    throw new Refusal('invalid')
                }
                if (fields.auto !== undefined) {
                    this.takeAuto(fields, text('rel'), text('expectPreHash'), mode)
                }
                return this.write(text('rel'), text('expectPreHash'), text('tmp'), mode, body)
            }
            case 'folder_move':
                return this.move(text('from'), text('to'), text('expectPreHash'))
            case 'folder_delete':
                return this.delete(text('rel'), text('expectPreHash'))
            default:
                return this.removeTemp(text('dir'), text('tmp'))
        }
    }

    /**
     * An automatic create as the native side judges it: by handle of an armed, non-Once grant with a count left, a create of an
     * absent file with no mode and no runnable leaf. Anything else is `invalid`. The count goes down before any I/O and is never
     * given back.
     */
    private takeAuto(fields: Record<string, unknown>, rel: string, expect: string, mode: unknown): void {
        const grant = typeof fields.handle === 'string' ? this.handles.get(fields.handle) : undefined
        if (fields.auto !== true || grant === undefined || grant.once || grant.auto === null || grant.auto <= 0 || expect !== 'absent' || mode !== undefined) {
            throw new Refusal('invalid')
        }
        const leaf = rel.slice(rel.lastIndexOf('/') + 1).toLowerCase().replace(/[. ]+$/, '')
        const dot = leaf.lastIndexOf('.')
        if (leaf.includes(':') || (dot >= 0 && RUNNABLE_EXTENSIONS.has(leaf.slice(dot)))) {
            throw new Refusal('invalid')
        }
        grant.auto -= 1
    }

    // Resolution --------------------------------------------------------------------------------------------------------

    private at(path: string): Node | undefined {
        const exact = this.nodes.get(path)
        if (exact || !this.insensitive) {
            return exact
        }
        const lower = path.toLowerCase()
        for (const key of this.nodes.keys()) {
            if (key.toLowerCase() === lower) {
                throw new Refusal('not-exact')
            }
        }
        return undefined
    }

    /** Every directory on the way must exist as a plain directory; a miss is `changed`. */
    private mustDirs(segments: string[]): void {
        for (let i = 1; i <= segments.length; i++) {
            const node = this.at(segments.slice(0, i).join('/'))
            if (!node || node.kind === 'file') {
                throw new Refusal('changed')
            }
            if (node.kind === 'link') {
                throw new Refusal('link')
            }
        }
    }

    /** How many leading segments exist; a file in the middle is `invalid`, a link is `link`. */
    private ancestor(segments: string[]): number {
        for (let i = 0; i < segments.length; i++) {
            const node = this.at(segments.slice(0, i + 1).join('/'))
            if (!node) {
                return i
            }
            if (node.kind === 'link') {
                throw new Refusal('link')
            }
            if (node.kind === 'file' && i + 1 < segments.length) {
                throw new Refusal('invalid')
            }
        }
        return segments.length
    }

    private makeLevels(segments: string[], resolved: number): void {
        for (let i = resolved; i < segments.length - 1; i++) {
            this.nodes.set(segments.slice(0, i + 1).join('/'), { kind: 'dir' })
        }
    }

    /** The existing target of a replace, delete or move source. */
    private pre(path: string, checkReadOnly: boolean): Extract<Node, { kind: 'file' }> {
        const node = this.at(path)
        if (!node || node.kind === 'dir') {
            throw new Refusal('changed')
        }
        if (node.kind === 'link') {
            throw new Refusal('link')
        }
        if (this.probe && this.held.has(path)) {
            throw new Refusal('in-use')
        }
        if (checkReadOnly && (node.readOnly || (node.perm & 0o200) === 0)) {
            throw new Refusal('read-only')
        }
        return node
    }

    private freshHash(path: string, expect: string): void {
        const node = this.at(path)
        if (!node || node.kind !== 'file' || sha256(node.bytes) !== expect) {
            throw new Refusal('changed')
        }
    }

    private commitBlocked(path: string): void {
        if (this.held.has(path)) {
            throw new Refusal('in-use')
        }
    }

    private fireAppear(): void {
        if (this.appearing) {
            const { path, bytes } = this.appearing
            this.appearing = null
            this.nodes.set(path, { kind: 'file', bytes, perm: 0o666 & ~UMASK, readOnly: false })
        }
    }

    private checkLeaf(segments: string[]): void {
        if (TMP_NAME.test(segments[segments.length - 1])) {
            throw new Refusal('invalid')
        }
    }

    // Commands --------------------------------------------------------------------------------------------------------

    private write(rel: string, expect: string, tmp: string, mode: unknown, body: Uint8Array): Record<string, boolean> {
        const create = expect === 'absent'
        if (!create && !HASH.test(expect)) {
            throw new Refusal('invalid')
        }
        let bits: number | null = null
        if (mode !== undefined) {
            if (!create || typeof mode !== 'number' || mode < 0 || mode > 0o777) {
                throw new Refusal('invalid')
            }
            bits = mode
        }
        const segments = parts(rel, false)
        this.checkLeaf(segments)
        if (writeFloor(segments)) {
            throw new Refusal('floor')
        }
        if (body.byteLength > WRITE_MAX) {
            throw new Refusal('too-large')
        }
        const tmpPath = [...segments.slice(0, -1), tmp].join('/')
        if (create) {
            const resolved = this.ancestor(segments)
            if (resolved === segments.length) {
                throw new Refusal('changed')
            }
            this.makeLevels(segments, resolved)
            this.stage(tmpPath, body, bits ?? 0o666 & ~UMASK)
            try {
                if (this.at(rel)) {
                    throw new Refusal('changed')
                }
                this.fireAppear()
                if (this.at(rel)) {
                    throw new Refusal('changed')
                }
                if (this.noReplace && this.noLink) {
                    throw new Refusal('unsupported-fs')
                }
                this.commitBlocked(tmpPath)
            } catch (error) {
                this.nodes.delete(tmpPath)
                throw error
            }
            const staged = this.nodes.get(tmpPath)
            this.nodes.delete(tmpPath)
            if (staged) {
                this.nodes.set(rel, staged)
            }
            return { flushed: true }
        }
        this.mustDirs(segments.slice(0, -1))
        const found = this.pre(rel, true)
        this.stage(tmpPath, body, found.perm & 0o777)
        try {
            this.freshHash(rel, expect)
            this.commitBlocked(rel)
        } catch (error) {
            this.nodes.delete(tmpPath)
            throw error
        }
        const staged = this.nodes.get(tmpPath)
        this.nodes.delete(tmpPath)
        if (staged) {
            this.nodes.set(rel, staged)
        }
        return { flushed: true }
    }

    private stage(tmpPath: string, body: Uint8Array, perm: number): void {
        if (this.nodes.has(tmpPath)) {
            throw new Refusal('io')
        }
        this.nodes.set(tmpPath, { kind: 'file', bytes: body.slice(), perm, readOnly: false })
    }

    private move(from: string, to: string, expect: string): Record<string, boolean> {
        if (!HASH.test(expect)) {
            throw new Refusal('invalid')
        }
        const source = parts(from, false)
        const target = parts(to, false)
        this.checkLeaf(source)
        this.checkLeaf(target)
        if (from === to) {
            throw new Refusal('invalid')
        }
        if (writeFloor(source) || writeFloor(target)) {
            throw new Refusal('floor')
        }
        this.mustDirs(source.slice(0, -1))
        const found = this.pre(from, false)
        const resolved = this.ancestor(target)
        if (resolved === target.length) {
            throw new Refusal('changed')
        }
        this.makeLevels(target, resolved)
        this.freshHash(from, expect)
        this.fireAppear()
        if (this.at(to)) {
            throw new Refusal('changed')
        }
        if (this.noReplace) {
            throw new Refusal('unsupported-fs')
        }
        this.commitBlocked(from)
        this.nodes.delete(from)
        this.nodes.set(to, found)
        return { flushed: true }
    }

    private delete(rel: string, expect: string): Record<string, boolean> {
        if (!HASH.test(expect)) {
            throw new Refusal('invalid')
        }
        const segments = parts(rel, false)
        this.checkLeaf(segments)
        if (writeFloor(segments)) {
            throw new Refusal('floor')
        }
        this.mustDirs(segments.slice(0, -1))
        this.pre(rel, true)
        this.freshHash(rel, expect)
        this.commitBlocked(rel)
        this.nodes.delete(rel)
        return { flushed: true }
    }

    private removeTemp(dir: string, tmp: string): Record<string, boolean> {
        if (!TMP_NAME.test(tmp)) {
            throw new Refusal('invalid')
        }
        const segments = parts(dir, true)
        if (writeFloor([...segments, tmp])) {
            throw new Refusal('floor')
        }
        const gone = { removed: false, flushed: true }
        for (let i = 1; i <= segments.length; i++) {
            const node = this.at(segments.slice(0, i).join('/'))
            if (!node || node.kind === 'file') {
                return gone
            }
            if (node.kind === 'link') {
                throw new Refusal('link')
            }
        }
        const path = [...segments, tmp].join('/')
        const node = this.at(path)
        if (!node) {
            return gone
        }
        if (node.kind === 'link') {
            throw new Refusal('link')
        }
        if (node.kind === 'dir') {
            throw new Refusal('invalid')
        }
        this.nodes.delete(path)
        return { removed: true, flushed: true }
    }

    /**
     * The existing file a read or hash names: the grammar, the read floor, then the walk. The native walk answers a missing or
     * non-directory parent as a missing leaf, and a link anywhere as `link`.
     */
    private readable(rel: string): Extract<Node, { kind: 'file' }> {
        const segments = parts(rel, false)
        if (readFloor(segments)) {
            throw new Refusal('floor')
        }
        for (let i = 1; i < segments.length; i++) {
            const parent = this.at(segments.slice(0, i).join('/'))
            if (!parent || parent.kind === 'file') {
                throw new Refusal('not-found')
            }
            if (parent.kind === 'link') {
                throw new Refusal('link')
            }
        }
        const node = this.at(rel)
        if (!node || node.kind === 'dir') {
            throw new Refusal('not-found')
        }
        if (node.kind === 'link') {
            throw new Refusal('link')
        }
        return node
    }

    private hashReply(args: unknown): FolderAnswer {
        const fields = asRecord(args)
        if (!fields) {
            return new RejectWith('not-consented')
        }
        try {
            const root = this.addressRoot('folder_hash', fields)
            if (typeof fields.rel !== 'string' || !this.consented.has(root)) {
                return new RejectWith('not-consented')
            }
            const node = this.readable(fields.rel)
            return { hash: sha256(node.bytes), size: node.bytes.byteLength, mode: this.nullMode ? null : node.perm & 0o777 }
        } catch (error) {
            if (error instanceof Refusal) {
                return new RejectWith(error.code)
            }
            throw error
        }
    }

    /**
     * `folder_read_many` in the native order (walk.rs `read_many`): a request over the limits is `invalid` as a whole; each
     * rel is judged in turn, a file over `perFile` is `too-large`, a file over what remains of `total` is `too-large` and ends
     * the reads, and every later rel is `too-large` too. The bytes are the node's own, never a text round trip.
     */
    private readManyReply(args: unknown): FolderAnswer {
        const fields = asRecord(args)
        const limits = asRecord(fields?.options)
        if (!fields) {
            return new RejectWith('not-consented')
        }
        try {
            if (!this.consented.has(this.addressRoot('folder_read_many', fields))) {
                return new RejectWith('not-consented')
            }
        } catch (error) {
            if (error instanceof Refusal) {
                return new RejectWith(error.code)
            }
            throw error
        }
        if (!Array.isArray(fields.rels) || !fields.rels.every((rel) => typeof rel === 'string') || !limits
            || typeof limits.perFile !== 'number' || typeof limits.total !== 'number') {
            return new RejectWith('invalid')
        }
        const rels = fields.rels as string[]
        if (rels.length > READ_MANY_RELS || limits.perFile > READ_MANY_PER_FILE || limits.total > READ_MANY_TOTAL) {
            return new RejectWith('invalid')
        }
        const files: FrameFile[] = []
        let truncated = false
        let used = 0
        for (const rel of rels) {
            if (truncated) {
                files.push({ rel, code: 'too-large' })
                continue
            }
            try {
                const node = this.readable(rel)
                if (node.bytes.byteLength > limits.perFile) {
                    files.push({ rel, code: 'too-large' })
                } else if (node.bytes.byteLength > limits.total - used) {
                    truncated = true
                    files.push({ rel, code: 'too-large' })
                } else {
                    used += node.bytes.byteLength
                    files.push({ rel, bytes: node.bytes.slice() })
                }
            } catch (error) {
                if (!(error instanceof Refusal)) {
                    throw error
                }
                files.push({ rel, code: error.code })
            }
        }
        return readManyFrame(files, truncated)
    }
}

const READ_MANY_RELS = 256
const READ_MANY_PER_FILE = 5 * 1024 * 1024
const READ_MANY_TOTAL = 32 * 1024 * 1024

/** The argument order of the fingerprint, as the native structs serialize them. */
const FIELD_ORDER: Record<string, string[]> = {
    folder_write: ['root', 'handle', 'rel', 'expectPreHash', 'tmp', 'size', 'mode', 'auto'],
    folder_move: ['root', 'handle', 'from', 'to', 'expectPreHash', 'token'],
    folder_delete: ['root', 'handle', 'rel', 'expectPreHash', 'token'],
    folder_remove_temp: ['root', 'handle', 'dir', 'tmp', 'token'],
}

/** The right each command needs of a handle (native address calls); a function reads it from the arguments, null needs any. */
const NEEDS: Record<string, FolderRight | null | ((fields: Record<string, unknown>) => FolderRight)> = {
    folder_check_root: null,
    folder_list: 'discover',
    folder_walk: 'discover',
    folder_read_many: 'read',
    folder_hash: 'read',
    folder_write: (fields) => fields.expectPreHash === 'absent' ? 'create' : 'modify',
    folder_move: 'move',
    folder_delete: 'delete',
    folder_remove_temp: null,
}
