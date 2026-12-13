/**
 * A fake of the `rtb_native_*` commands for the page glue: one job, in memory, framed with the page's own ZIP64 builders
 * and sealed with the page's own `EncryptingSink`. It proves only what the page sends and checks; the Rust side is pinned
 * by its own tests and by the shared fixture (`rtbGoldens/native-rtb/vectors.json`). Faults are injected through `before`
 * (answers a command itself, or throws) and `tweak` (edits the answer a command would give).
 */
import type { ExportByteWriter } from 'src/ts/exportWriters'
import { ExportCancelToken } from 'src/ts/exportCancel'
import { CRC32_INIT, crc32Final, crc32Update } from 'src/ts/drive/rtb/crc32Running'
import { webCryptoAead } from 'src/ts/drive/rtb/sealed/aead'
import { EncryptingSink } from 'src/ts/drive/rtb/sealed/encryptingSink'
import { buildDescriptor, buildLocalHeader, type DosStamp } from 'src/ts/drive/rtb/zip64Format'
import type { RtbNativeInvoke, RtbNativePlatform, RtbNativeTarget } from 'src/ts/drive/rtbNative'

type Json = Record<string, unknown>

export interface RtbNativeFakeOptions {
    platform: RtbNativePlatform
    /** What the native side can read, by store key (`assets/...`); a key absent here answers `missing`. */
    files?: Readonly<Record<string, Uint8Array>>
    /** Answers a command itself (or throws) instead of the fake; `undefined` lets the fake answer. */
    before?: (command: string, args: unknown, fake: RtbNativeFake) => unknown
    /** Edits the answer the fake would give. */
    tweak?: (command: string, reply: Json, fake: RtbNativeFake) => Json
}

export interface RtbNativeCall {
    command: string
    args: unknown
    headers?: Record<string, string>
}

interface FakeJob {
    token: string
    sealer: EncryptingSink | null
    plain: number
    written: number
    opened: boolean
}

function bytesOf(value: unknown): Uint8Array {
    if (value instanceof Uint8Array) {
        return value
    }
    if (typeof value === 'string') {
        return new Uint8Array(Buffer.from(value, 'base64'))
    }
    throw new Error('the fake expected bytes')
}

export class RtbNativeFake {
    readonly calls: RtbNativeCall[] = []
    /** What the key hand-over carried, as hex; the fake never logs it elsewhere. */
    begun: { keyHex: string, headerHex: string, chunkSize: number } | null = null
    /** Every byte the job wrote to its output, in order. */
    private readonly out: Uint8Array[] = []
    private job: FakeJob | null = null
    private tokens = 0
    finished = false
    aborted: string[] = []
    boots = 0
    /** How many `assets` calls and entries they carried. */
    assetBatches: string[][] = []

    constructor(readonly options: RtbNativeFakeOptions) {}

    readonly invoke: RtbNativeInvoke = async (command, args, options) => {
        this.calls.push({ command, args, headers: options?.headers })
        const forced = this.options.before?.(command, args, this)
        if (forced !== undefined) {
            return forced
        }
        const reply = await this.answer(command, args, options?.headers)
        return this.options.tweak?.(command, reply, this) ?? reply
    }

    /** The bytes the job wrote, whole. */
    output(): Uint8Array {
        const all = new Uint8Array(this.out.reduce((sum, part) => sum + part.length, 0))
        let at = 0
        for (const part of this.out) {
            all.set(part, at)
            at += part.length
        }
        return all
    }

    count(command: string): number {
        return this.calls.filter((call) => call.command === command).length
    }

    get plain(): number {
        return this.job?.plain ?? 0
    }

    private nextToken(): string {
        this.tokens += 1
        return this.tokens.toString(16).padStart(16, '0')
    }

    private async emit(job: FakeJob, bytes: Uint8Array): Promise<void> {
        if (job.sealer !== null) {
            await job.sealer.write(bytes)
        } else {
            this.out.push(bytes.slice())
            job.written += bytes.length
        }
    }

    private async answer(command: string, args: unknown, headers: Record<string, string> | undefined): Promise<Json> {
        const a = (args ?? {}) as Json
        switch (command) {
            case 'rtb_native_begin': {
                const key = bytesOf(a.key)
                const header = bytesOf(a.header)
                const chunkSize = a.chunkSize as number
                this.begun = { keyHex: Buffer.from(key).toString('hex'), headerHex: Buffer.from(header).toString('hex'), chunkSize }
                const aead = webCryptoAead()
                const payloadKey = await aead.importKey(new Uint8Array(key))
                const job: FakeJob = { token: this.nextToken(), sealer: null, plain: 0, written: 0, opened: false }
                job.sealer = new EncryptingSink({ header, chunkSize, aead, payloadKey }, (chunk) => {
                    this.out.push(chunk.slice())
                    job.written += chunk.length
                })
                this.job = job
                return { ok: true, job: job.token }
            }
            case 'rtb_native_open_uri':
            case 'rtb_native_open_path': {
                const named = a.job
                if (typeof named === 'string') {
                    if (this.job === null || this.job.token !== named) {
                        return { refused: 'pending', touched: 'none' }
                    }
                } else {
                    this.job = { token: this.nextToken(), sealer: null, plain: 0, written: 0, opened: false }
                }
                this.job.opened = true
                return { ok: true, job: this.job.token }
            }
            case 'rtb_native_put_b64':
            case 'rtb_native_put_raw': {
                const job = this.take(command === 'rtb_native_put_raw' ? headers?.['x-risu-job'] : a.job)
                if (job === null) {
                    return { error: 'noJob' }
                }
                const bytes = command === 'rtb_native_put_raw' ? bytesOf(args) : bytesOf(a.data)
                await this.emit(job, bytes)
                job.plain += bytes.length
                return { ok: true, plain: job.plain }
            }
            case 'rtb_native_assets':
                return await this.assets(a)
            case 'rtb_native_finish': {
                const job = this.take(a.job)
                if (job === null) {
                    return { error: 'noJob' }
                }
                if (job.sealer !== null) {
                    await job.sealer.finish()
                }
                this.finished = true
                this.job = null
                return this.options.platform === 'android'
                    ? { ok: true, length: job.written, synced: true, reopenSize: job.written }
                    : { ok: true, length: job.written, synced: true }
            }
            case 'rtb_native_abort':
                this.aborted.push(String(a.job))
                this.job = null
                return { ok: true, file: 'kept' }
            case 'rtb_native_boot':
                this.boots += 1
                this.job = null
                return { disposed: true }
            default:
                throw new Error(`the fake has no ${command}`)
        }
    }

    private take(token: unknown): FakeJob | null {
        return this.job !== null && this.job.token === token ? this.job : null
    }

    private async assets(a: Json): Promise<Json> {
        const job = this.take(a.job)
        if (job === null) {
            return { error: 'noJob' }
        }
        if (a.plainStart !== job.plain) {
            return { error: 'offset' }
        }
        const dos = a.dos as DosStamp
        const limit = a.bufferLimit as number
        const entries = a.entries as { key: string, name: string }[]
        this.assetBatches.push(entries.map((entry) => entry.key))
        const answers: Json[] = []
        const encoder = new TextEncoder()
        for (const entry of entries) {
            const body = this.options.files?.[entry.key]
            if (body === undefined) {
                answers.push({ missing: true })
                continue
            }
            const nameBytes = encoder.encode(entry.name)
            const crc = crc32Final(crc32Update(CRC32_INIT, body))
            const local = body.length <= limit
            const record = { nameBytes, method: 0 as const, form: local ? 'local' as const : 'descriptor' as const, offset: job.plain, dos, crc: local ? crc : 0, compressedSize: local ? body.length : 0, uncompressedSize: local ? body.length : 0 }
            const header = buildLocalHeader(record, false)
            await this.emit(job, header)
            job.plain += header.length
            await this.emit(job, body)
            job.plain += body.length
            if (!local) {
                const descriptor = buildDescriptor(crc, body.length, body.length)
                await this.emit(job, descriptor)
                job.plain += descriptor.length
            }
            answers.push({ form: local ? 'local' : 'descriptor', crc, size: body.length })
        }
        return { ok: true, plainEnd: job.plain, entries: answers }
    }
}

/**
 * The `LocalWriter` of a test: bytes go to whatever writer it currently holds, as the real one's do, so replacing `writer`
 * (the native open does) redirects every later write. The first writer is an in-memory collector, the page route's output.
 */
export class DelegatingLocalWriter {
    private readonly chunks: Uint8Array[] = []
    writes = 0
    closes = 0
    aborts = 0
    cancel: ExportCancelToken | undefined
    writer: ExportByteWriter

    constructor() {
        this.writer = {
            write: async (chunk) => {
                this.writes += 1
                this.chunks.push(chunk.slice())
            },
            close: async () => {
                this.closes += 1
            },
            abort: async () => {
                this.aborts += 1
            },
        }
    }

    async write(chunk: Uint8Array): Promise<void> {
        this.cancel?.throwIfCancelled()
        await this.writer.write(chunk)
    }

    async close(): Promise<void> {
        this.cancel?.throwIfCancelled()
        await this.writer.close()
    }

    abort(reason: unknown): void {
        void this.writer.abort?.(reason)
    }

    /** What the page route wrote. */
    bytes(): Uint8Array {
        const all = new Uint8Array(this.chunks.reduce((sum, part) => sum + part.length, 0))
        let at = 0
        for (const part of this.chunks) {
            all.set(part, at)
            at += part.length
        }
        return all
    }
}

/** A picked output for the native route: a `content://` document on Android, a path on desktop. */
export function fakeTarget(platform: RtbNativePlatform): RtbNativeTarget & { touched: boolean } {
    const target = {
        path: platform === 'android' ? 'content://com.example.documents/document/primary%3Atest.rtb' : '/tmp/test.rtb',
        documentExists: platform === 'android',
        touched: false,
        claimTouched() {
            target.touched = true
        },
    }
    return target
}
