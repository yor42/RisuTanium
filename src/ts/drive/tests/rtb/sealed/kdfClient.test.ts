// @vitest-environment node
import * as fs from 'node:fs'
import * as path from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { openSealedRtb } from 'src/ts/drive/rtb/sealed/decryptingSource'
import { deriveKek, type Kdf, type KdfParams } from 'src/ts/drive/rtb/sealed/kdf'
import { createWorkerKdf, WORKER_M_MAX_KIB, type KdfWorkerPort } from 'src/ts/drive/rtb/sealed/kdfClient'
import { handleKdfMessage, wireKdfWorker, type KdfReply, type KdfRequest, type KdfWorkerScope } from 'src/ts/drive/rtb/sealed/kdfWorker'
import { prepareSeal } from 'src/ts/drive/rtb/sealed/sealWriter'
import { rangeSourceOfBytes } from '../sparseSource'
import { referenceKek, referenceOpen, referenceSeal, vectorRandom, VECTOR_INPUT } from './sealedReference'

// The module is the engine's own; a test overrides the derivation to hand out a larger backing buffer, and the spy
// counts the derivations that reach it from either path.
const kdfControl = vi.hoisted(() => ({
    params: [] as { m: number, t: number, p: number }[],
    override: null as null | (() => Promise<Uint8Array>),
}))
vi.mock('src/ts/drive/rtb/sealed/kdf', async (importOriginal) => {
    const original = await importOriginal<typeof import('src/ts/drive/rtb/sealed/kdf')>()
    return {
        ...original,
        deriveKek: async (...args: Parameters<typeof original.deriveKek>) => {
            kdfControl.params.push({ m: args[2].m, t: args[2].t, p: args[2].p })
            if (kdfControl.override !== null) {
                return await kdfControl.override()
            }
            return await original.deriveKek(...args)
        },
    }
})

const PASSWORD_TEXT = 'päss 한글'
const SALT = Buffer.alloc(16, 0x5a)
const SMALL: KdfParams = { m: 256, t: 2, p: 1 }
const GOLDEN = path.join(process.cwd(), 'src/ts/drive/tests/rtbGoldens/v1-sealed-small.rtb')
const GOLDEN_PASSWORD = 'rtb-golden-pw'

function passwordBytes(): Uint8Array {
    return new Uint8Array(Buffer.from(PASSWORD_TEXT.normalize('NFC'), 'utf8'))
}

function hex(bytes: Uint8Array): string {
    return Buffer.from(bytes).toString('hex')
}

function allZero(bytes: Uint8Array): boolean {
    return bytes.every((byte) => byte === 0)
}

function nextTask(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 0))
}

/** What the page's structured clone delivers to a worker, and what a reply's transfer delivers back. */
function cloneReply(reply: KdfReply): KdfReply {
    return 'kek' in reply ? structuredClone(reply, { transfer: [reply.kek.buffer as ArrayBuffer] }) : structuredClone(reply)
}

type Mode = 'ok' | 'error-reply' | 'wrong-id' | 'not-uint8' | 'short-kek' | 'onerror' | 'onmessageerror' | 'post-throws' | 'silent'

interface Log {
    events: string[]
    fallbackPassword: Uint8Array | null
}

interface FakePort extends KdfWorkerPort {
    posted: KdfRequest | null
    seen: { password: Uint8Array, salt: Uint8Array } | null
    /** The key array of the last wrong-id or short-kek reply, as the client received it. */
    rejected: Uint8Array | null
    deliver(data: unknown): void
}

/** A worker that clones each message, runs the real `handleKdfMessage` on a later task and replies by transfer. */
function fakePort(mode: Mode, log: Log, tag: number, respond: (request: KdfRequest) => Promise<KdfReply> = handleKdfMessage): FakePort {
    let onReply: ((data: unknown) => void) | null = null
    let onFailure: (() => void) | null = null
    function rejectedReply(reply: KdfReply): KdfReply {
        const cloned = cloneReply(reply)
        port.rejected = 'kek' in cloned ? cloned.kek : null
        return cloned
    }
    const port: FakePort = {
        posted: null,
        seen: null,
        rejected: null,
        deliver: (data) => onReply?.(data),
        post(message) {
            log.events.push(`post:${tag}`)
            port.posted = message
            if (mode === 'post-throws') {
                throw new Error('post failed')
            }
            const clone = structuredClone(message)
            port.seen = { password: clone.password.slice(), salt: clone.salt.slice() }
            void (async () => {
                await nextTask()
                switch (mode) {
                    case 'ok':
                        port.deliver(cloneReply(await respond(clone)))
                        break
                    case 'error-reply':
                        port.deliver({ id: clone.id, error: 'allocation failed' })
                        break
                    case 'wrong-id':
                        port.deliver(rejectedReply({ id: clone.id + 1, kek: new Uint8Array(32).fill(7) }))
                        break
                    case 'not-uint8':
                        port.deliver({ id: clone.id, kek: Array.from({ length: 32 }, () => 7) })
                        break
                    case 'short-kek':
                        port.deliver(rejectedReply({ id: clone.id, kek: new Uint8Array(31).fill(7) }))
                        break
                    case 'onerror':
                    case 'onmessageerror':
                        onFailure?.()
                        break
                    default:
                        break
                }
            })()
        },
        listen(reply, failure) {
            onReply = reply
            onFailure = failure
        },
        terminate() {
            log.events.push(`terminate:${tag}`)
        },
    }
    return port
}

function newLog(): Log {
    return { events: [], fallbackPassword: null }
}

function loggingFallback(log: Log): Kdf {
    return async (password, salt, params) => {
        log.events.push('fallback')
        log.fallbackPassword = password.slice()
        return await deriveKek(password, salt, params)
    }
}

function golden(): Buffer {
    return fs.readFileSync(GOLDEN)
}

function vectorHeader(): Buffer {
    const reference = referenceSeal({ ...VECTOR_INPUT, plaintext: Buffer.alloc(0) })
    return reference.file.subarray(0, reference.headerLen)
}

const VECTOR_PARAMS = { m: VECTOR_INPUT.m, t: VECTOR_INPUT.t, chunkSize: VECTOR_INPUT.C }

beforeEach(() => {
    kdfControl.params.length = 0
    kdfControl.override = null
})

afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('A6a: the worker handler gives the main-thread key', () => {
    test('over the grid, the reply key equals deriveKek and the independent reference, in an exact 32-byte buffer, and the worker password copy is zeroed', async () => {
        for (const [m, t, p] of [[8, 1, 1], [16, 2, 2], [256, 2, 1], [1024, 3, 1], [1000, 1, 1], [4096, 1, 4], [64, 5, 8]]) {
            const request: KdfRequest = { id: 9, password: passwordBytes(), salt: new Uint8Array(SALT), m, t, p }
            const reply = await handleKdfMessage(request)
            if (!('kek' in reply)) {
                throw new Error(`m=${m} t=${t} p=${p}: ${reply.error}`)
            }
            expect(reply.id).toBe(9)
            expect(reply.kek.buffer.byteLength, `m=${m} t=${t} p=${p} buffer`).toBe(32)
            expect(hex(reply.kek), `m=${m} t=${t} p=${p} main thread`).toBe(hex(await deriveKek(passwordBytes(), SALT, { m, t, p })))
            expect(hex(reply.kek), `m=${m} t=${t} p=${p} reference`).toBe(referenceKek(PASSWORD_TEXT, SALT, m, t, p).toString('hex'))
            expect(allZero(request.password), `m=${m} t=${t} p=${p} password`).toBe(true)
        }
    })

    test('a key that is a view into a larger buffer is copied into an exact buffer and the original is zeroed', async () => {
        const backing = new Uint8Array(64).fill(0xee)
        const view = backing.subarray(8, 40)
        view.fill(0x42)
        kdfControl.override = async () => view
        const reply = await handleKdfMessage({ id: 1, password: passwordBytes(), salt: new Uint8Array(SALT), ...SMALL })
        if (!('kek' in reply)) {
            throw new Error(reply.error)
        }
        expect(reply.kek.buffer.byteLength).toBe(32)
        expect(hex(reply.kek)).toBe('42'.repeat(32))
        expect(allZero(view)).toBe(true)
    })

    test('a request that is not one, or whose derivation throws, gets an error reply and never a rejection', async () => {
        const hostile = { get id(): number { throw new Error('getter') } }
        for (const data of [null, undefined, 5, 'text', {}, { id: 4 }, { id: 4, password: new Uint8Array(1), salt: new Uint8Array(1), m: 8, t: 1 }, hostile]) {
            const reply = await handleKdfMessage(data)
            expect('error' in reply).toBe(true)
        }
        expect(await handleKdfMessage({ id: 4 })).toMatchObject({ id: 4 })
        const failing: KdfRequest = { id: 5, password: passwordBytes(), salt: new Uint8Array(SALT), m: 1, t: 1, p: 1 }
        kdfControl.override = async () => {
            throw new Error('allocation failed')
        }
        const reply = await handleKdfMessage(failing)
        expect(reply).toEqual({ id: 5, error: 'allocation failed' })
        expect(allZero(failing.password)).toBe(true)
        const text = JSON.stringify(reply)
        expect(text).not.toContain(PASSWORD_TEXT)
    })
})

describe('A6b: the worker kdf opens and seals what the main-thread kdf does', () => {
    test('the golden opens to the plaintext of the independent reference, through one worker', async () => {
        const log = newLog()
        let spawned = 0
        const kdf = createWorkerKdf({ spawn: () => fakePort('ok', log, ++spawned) })
        const opened = await openSealedRtb(rangeSourceOfBytes(golden()), { askPassword: async () => GOLDEN_PASSWORD, kdf })
        if (opened.kind !== 'open') {
            throw new Error(`the sealed golden did not open: ${opened.detail}`)
        }
        const plain = referenceOpen(golden(), GOLDEN_PASSWORD)
        expect(Buffer.from(await opened.source.read(0, opened.source.size)).equals(plain)).toBe(true)
        expect(spawned).toBe(1)
        expect(log.events).toEqual(['post:1', 'terminate:1'])
    })

    test('prepareSeal with the vector randomness writes the header the independent reference writes', async () => {
        const log = newLog()
        const kdf = createWorkerKdf({ spawn: () => fakePort('ok', log, 1) })
        const seal = await prepareSeal(VECTOR_INPUT.password, VECTOR_PARAMS, { random: vectorRandom(), kdf })
        expect(Buffer.from(seal.header).equals(vectorHeader())).toBe(true)
        expect(log.events).toEqual(['post:1', 'terminate:1'])
    })
})

describe('A7a: every worker failure gives the main-thread key', () => {
    const modes: Mode[] = ['error-reply', 'wrong-id', 'not-uint8', 'short-kek', 'onerror', 'onmessageerror', 'post-throws']
    const cases: { name: string, spawn: (log: Log) => (() => KdfWorkerPort | null), spawned: boolean }[] = [
        { name: 'no Worker', spawn: () => () => null, spawned: false },
        { name: 'spawn throws', spawn: () => () => { throw new Error('no module workers') }, spawned: false },
        ...modes.map((mode) => ({ name: mode, spawn: (log: Log) => () => fakePort(mode, log, 1), spawned: true })),
    ]
    test.each(cases)('$name', async ({ name, spawn, spawned }) => {
        const log = newLog()
        const password = passwordBytes()
        const original = password.slice()
        const created: FakePort[] = []
        const make = spawn(log)
        const kdf = createWorkerKdf({
            spawn: () => {
                const port = make()
                if (port !== null) {
                    created.push(port as FakePort)
                }
                return port
            },
            fallback: loggingFallback(log),
        })
        const key = await kdf(password, new Uint8Array(SALT), SMALL)
        expect(hex(key)).toBe(hex(await deriveKek(original, SALT, SMALL)))
        expect(key.length).toBe(32)
        expect(log.fallbackPassword === null ? '' : hex(log.fallbackPassword)).toBe(hex(original))
        expect(hex(password)).toBe(hex(original))
        expect(log.events.filter((event) => event === 'fallback')).toHaveLength(1)
        if (spawned) {
            expect(log.events.filter((event) => event.startsWith('terminate'))).toHaveLength(1)
            expect(log.events.indexOf('terminate:1')).toBeLessThan(log.events.indexOf('fallback'))
            expect(allZero(created[0].posted?.password ?? new Uint8Array(1))).toBe(true)
            if (name === 'wrong-id' || name === 'short-kek') {
                expect(created[0].rejected).not.toBeNull()
                expect(allZero(created[0].rejected ?? new Uint8Array(1))).toBe(true)
            }
        } else {
            expect(log.events).toEqual(['fallback'])
        }
    })

    test('a worker that cannot reply to its transfer is answered by an error reply, and the client still gets the main-thread key', async () => {
        const posted: KdfReply[] = []
        const scope: KdfWorkerScope = {
            onmessage: null,
            postMessage(message, options) {
                if (options?.transfer !== undefined) {
                    throw new Error('DataCloneError')
                }
                posted.push(message)
            },
        }
        wireKdfWorker(scope)
        const log = newLog()
        const port = fakePort('silent', log, 1)
        const post = port.post
        port.post = (message) => {
            post(message)
            const clone = structuredClone(message)
            scope.onmessage?.(new MessageEvent('message', { data: clone }))
            void (async () => {
                for (let i = 0; i < 400 && posted.length === 0; i++) {
                    await nextTask()
                }
                const reply = posted[0]
                port.deliver(reply === undefined ? null : cloneReply(reply))
            })()
        }
        const kdf = createWorkerKdf({ spawn: () => port, fallback: loggingFallback(log) })
        const key = await kdf(passwordBytes(), new Uint8Array(SALT), SMALL)
        expect(hex(key)).toBe(hex(await deriveKek(passwordBytes(), SALT, SMALL)))
        expect(posted).toHaveLength(1)
        expect('error' in posted[0]).toBe(true)
        expect(log.events).toEqual(['post:1', 'terminate:1', 'fallback'])
    })

    test('a worker whose error reply also fails to send re-raises the failure as an uncaught error in a task', async () => {
        const tasks: (() => void)[] = []
        vi.stubGlobal('setTimeout', (callback: () => void) => {
            tasks.push(callback)
            return 0
        })
        const scope: KdfWorkerScope = {
            onmessage: null,
            postMessage() {
                throw new Error('boom')
            },
        }
        wireKdfWorker(scope)
        scope.onmessage?.(new MessageEvent('message', { data: { id: 3, password: passwordBytes(), salt: new Uint8Array(SALT), m: 8, t: 1, p: 1 } }))
        for (let i = 0; i < 400 && tasks.length === 0; i++) {
            await new Promise<void>((resolve) => setImmediate(resolve))
        }
        expect(tasks).toHaveLength(1)
        expect(() => tasks[0]()).toThrow('boom')
    })
})

describe('A7c: a Buffer password is never altered by the worker path', () => {
    test.each(['post-throws', 'error-reply'] as const)('%s: the fallback receives the original bytes and the caller Buffer is unchanged', async (mode) => {
        const log = newLog()
        const password = Buffer.from(PASSWORD_TEXT.normalize('NFC'), 'utf8')
        const original = Buffer.from(password)
        const salt = Buffer.from(SALT)
        const kdf = createWorkerKdf({ spawn: () => fakePort(mode, log, 1), fallback: loggingFallback(log) })
        const key = await kdf(password, salt, SMALL)
        expect(log.fallbackPassword === null ? '' : hex(log.fallbackPassword)).toBe(hex(original))
        expect(hex(password)).toBe(hex(original))
        expect(hex(salt)).toBe(hex(SALT))
        expect(hex(key)).toBe(hex(await deriveKek(original, SALT, SMALL)))
        expect(log.events.filter((event) => event === 'fallback')).toHaveLength(1)
    })
})

describe('K7: the module-level wiring of the worker', () => {
    afterEach(() => {
        vi.unstubAllGlobals()
        vi.resetModules()
    })

    test('inside a worker scope the module wires onmessage, replies with the main-thread key and transfers exactly the key buffer', async () => {
        const sent: { message: KdfReply, options?: StructuredSerializeOptions }[] = []
        const scope: KdfWorkerScope = {
            onmessage: null,
            postMessage(message, options) {
                sent.push({ message, options })
            },
        }
        vi.stubGlobal('document', undefined)
        vi.stubGlobal('self', scope)
        vi.resetModules()
        await import('src/ts/drive/rtb/sealed/kdfWorker')
        expect(typeof scope.onmessage).toBe('function')
        const request: KdfRequest = { id: 11, password: passwordBytes(), salt: new Uint8Array(SALT), ...SMALL }
        scope.onmessage?.(new MessageEvent('message', { data: request }))
        for (let i = 0; i < 400 && sent.length === 0; i++) {
            await nextTask()
        }
        expect(sent).toHaveLength(1)
        const reply = sent[0].message
        if (!('kek' in reply)) {
            throw new Error(reply.error)
        }
        expect(reply.id).toBe(11)
        expect(reply.kek.byteLength).toBe(32)
        expect(sent[0].options?.transfer).toEqual([reply.kek.buffer])
        expect(hex(reply.kek)).toBe(hex(await deriveKek(passwordBytes(), SALT, SMALL)))
        expect(allZero(request.password)).toBe(true)
    })

    test('a page-like global with a document is not wired', async () => {
        const scope: KdfWorkerScope = { onmessage: null, postMessage() {} }
        vi.stubGlobal('document', {})
        vi.stubGlobal('self', scope)
        vi.resetModules()
        await import('src/ts/drive/rtb/sealed/kdfWorker')
        expect(scope.onmessage).toBeNull()
    })
})

describe('A7b: a failed fallback is the failure of the call', () => {
    test('the rejection is the fallback error, with no second retry', async () => {
        for (const spawnBroken of [true, false]) {
            const log = newLog()
            const failure = new Error('main thread out of memory')
            const kdf = createWorkerKdf({
                spawn: () => spawnBroken ? null : fakePort('error-reply', log, 1),
                fallback: async () => {
                    log.events.push('fallback')
                    throw failure
                },
            })
            await expect(kdf(passwordBytes(), new Uint8Array(SALT), SMALL)).rejects.toBe(failure)
            expect(log.events.filter((event) => event === 'fallback')).toHaveLength(1)
        }
    })
})

describe('K1: one derivation at a time per instance', () => {
    test('the second worker starts only after the first is ended', async () => {
        const log = newLog()
        let spawned = 0
        const kdf = createWorkerKdf({ spawn: () => fakePort('ok', log, ++spawned) })
        const [a, b] = await Promise.all([
            kdf(passwordBytes(), new Uint8Array(SALT), SMALL),
            kdf(passwordBytes(), new Uint8Array(SALT), SMALL),
        ])
        expect(hex(a)).toBe(hex(b))
        expect(log.events).toEqual(['post:1', 'terminate:1', 'post:2', 'terminate:2'])
    })

    test('a first call that fails still lets the second one run', async () => {
        const log = newLog()
        const modes: Mode[] = ['error-reply', 'ok']
        let spawned = 0
        const failure = new Error('first fails')
        let first = true
        const kdf = createWorkerKdf({
            spawn: () => fakePort(modes[spawned], log, ++spawned),
            fallback: async (password, salt, params) => {
                log.events.push('fallback')
                if (first) {
                    first = false
                    throw failure
                }
                return await deriveKek(password, salt, params)
            },
        })
        const a = kdf(passwordBytes(), new Uint8Array(SALT), SMALL)
        const b = kdf(passwordBytes(), new Uint8Array(SALT), SMALL)
        await expect(a).rejects.toBe(failure)
        expect(hex(await b)).toBe(hex(await deriveKek(passwordBytes(), SALT, SMALL)))
        expect(log.events).toEqual(['post:1', 'terminate:1', 'fallback', 'post:2', 'terminate:2'])
    })
})

describe('K2: the worker is ended before the call settles', () => {
    test('terminate has run when the key arrives, and a late message from the ended worker changes nothing', async () => {
        const log = newLog()
        const port = fakePort('ok', log, 1)
        const kdf = createWorkerKdf({ spawn: () => port, fallback: loggingFallback(log) })
        const key = await kdf(passwordBytes(), new Uint8Array(SALT), SMALL)
        expect(log.events).toEqual(['post:1', 'terminate:1'])
        const kept = hex(key)
        port.deliver({ id: port.posted?.id, kek: new Uint8Array(32).fill(9) })
        expect(hex(key)).toBe(kept)
        expect(log.events).toEqual(['post:1', 'terminate:1'])
    })
})

describe('K3: no key material is kept and nothing is logged', () => {
    test('the posted password copy is zeroed after post while the worker saw the real bytes; the caller password is untouched', async () => {
        const log = newLog()
        const port = fakePort('ok', log, 1)
        const consoleCalls = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) => vi.spyOn(console, name))
        const kdf = createWorkerKdf({ spawn: () => port })
        const password = passwordBytes()
        const original = password.slice()
        await kdf(password, new Uint8Array(SALT), SMALL)
        expect(allZero(port.posted?.password ?? new Uint8Array(1))).toBe(true)
        expect(hex(port.seen?.password ?? new Uint8Array(0))).toBe(hex(original))
        expect(hex(password)).toBe(hex(original))
        for (const spy of consoleCalls) {
            expect(spy).not.toHaveBeenCalled()
        }
    })
})

describe('K4: memory above the worker ceiling stays on the main thread', () => {
    test('one KiB above the ceiling never spawns a worker; at the ceiling it does', async () => {
        const log = newLog()
        let spawned = 0
        const canned = async (request: KdfRequest): Promise<KdfReply> => ({ id: request.id, kek: new Uint8Array(32).fill(3) })
        const calls: KdfParams[] = []
        const kdf = createWorkerKdf({
            spawn: () => fakePort('ok', log, ++spawned, canned),
            fallback: async (_password, _salt, params) => {
                calls.push(params)
                return new Uint8Array(32).fill(5)
            },
        })
        const above = await kdf(passwordBytes(), new Uint8Array(SALT), { m: WORKER_M_MAX_KIB + 1, t: 1, p: 1 })
        expect(hex(above)).toBe('05'.repeat(32))
        expect(spawned).toBe(0)
        expect(calls).toEqual([{ m: WORKER_M_MAX_KIB + 1, t: 1, p: 1 }])
        const at = await kdf(passwordBytes(), new Uint8Array(SALT), { m: WORKER_M_MAX_KIB, t: 1, p: 1 })
        expect(hex(at)).toBe('03'.repeat(32))
        expect(spawned).toBe(1)
        expect(calls).toHaveLength(1)
    })
})

describe('K5: the call sites default to the worker kdf', () => {
    test('without a Worker and without deps.kdf, prepareSeal and openSealedRtb reach the main-thread deriveKek', async () => {
        const seal = await prepareSeal(VECTOR_INPUT.password, VECTOR_PARAMS, { random: vectorRandom() })
        expect(Buffer.from(seal.header).equals(vectorHeader())).toBe(true)
        expect(kdfControl.params).toEqual([{ m: VECTOR_INPUT.m, t: VECTOR_INPUT.t, p: VECTOR_INPUT.p }])
        kdfControl.params.length = 0
        const opened = await openSealedRtb(rangeSourceOfBytes(golden()), { askPassword: async () => GOLDEN_PASSWORD })
        expect(opened.kind).toBe('open')
        expect(kdfControl.params).toHaveLength(1)
    })
})

interface WorkerEventLike {
    preventDefault(): void
}

/** Stands in for the browser `Worker` class: records its construction, answers on a later task, and can fail. */
class FakeWorker {
    static constructed: FakeWorker[] = []
    static mode: 'ok' | 'onerror' | 'onmessageerror' = 'ok'
    static prevented = 0
    terminated = false
    onmessage: ((event: { data: unknown }) => void) | null = null
    onerror: ((event: WorkerEventLike) => void) | null = null
    onmessageerror: (() => void) | null = null
    readonly url: string
    readonly options: unknown

    constructor(url: URL | string, options?: { type?: string }) {
        this.url = String(url)
        this.options = options
        FakeWorker.constructed.push(this)
    }

    postMessage(message: KdfRequest): void {
        const clone = structuredClone(message)
        setTimeout(() => {
            void this.respond(clone)
        }, 0)
    }

    private async respond(request: KdfRequest): Promise<void> {
        if (FakeWorker.mode === 'onerror') {
            this.onerror?.({ preventDefault: () => { FakeWorker.prevented++ } })
        } else if (FakeWorker.mode === 'onmessageerror') {
            this.onmessageerror?.()
        } else {
            this.onmessage?.({ data: cloneReply(await handleKdfMessage(request)) })
        }
    }

    terminate(): void {
        this.terminated = true
    }
}

describe('K6: the call sites construct the module worker', () => {
    beforeEach(() => {
        FakeWorker.constructed = []
        FakeWorker.mode = 'ok'
        FakeWorker.prevented = 0
        vi.stubGlobal('Worker', FakeWorker)
    })

    function expectOneModuleWorker(): void {
        expect(FakeWorker.constructed).toHaveLength(1)
        expect(FakeWorker.constructed[0].url.endsWith('kdfWorker.ts')).toBe(true)
        expect(FakeWorker.constructed[0].options).toEqual({ type: 'module' })
        expect(FakeWorker.constructed[0].terminated).toBe(true)
        expect(FakeWorker.constructed[0].onmessage).toBeNull()
        expect(FakeWorker.constructed[0].onerror).toBeNull()
        expect(FakeWorker.constructed[0].onmessageerror).toBeNull()
    }

    test('prepareSeal without deps.kdf constructs one worker and still writes the reference header', async () => {
        const seal = await prepareSeal(VECTOR_INPUT.password, VECTOR_PARAMS, { random: vectorRandom() })
        expect(Buffer.from(seal.header).equals(vectorHeader())).toBe(true)
        expectOneModuleWorker()
    })

    test('openSealedRtb without deps.kdf constructs one worker and still opens the golden', async () => {
        const opened = await openSealedRtb(rangeSourceOfBytes(golden()), { askPassword: async () => GOLDEN_PASSWORD })
        if (opened.kind !== 'open') {
            throw new Error(`the sealed golden did not open: ${opened.detail}`)
        }
        expect(Buffer.from(await opened.source.read(0, opened.source.size)).equals(referenceOpen(golden(), GOLDEN_PASSWORD))).toBe(true)
        expectOneModuleWorker()
    })

    test.each(['onerror', 'onmessageerror'] as const)('a worker %s ends the worker, falls back to the main thread and keeps the fault from the window', async (mode) => {
        FakeWorker.mode = mode
        const seal = await prepareSeal(VECTOR_INPUT.password, VECTOR_PARAMS, { random: vectorRandom() })
        expect(Buffer.from(seal.header).equals(vectorHeader())).toBe(true)
        expectOneModuleWorker()
        expect(FakeWorker.prevented).toBe(mode === 'onerror' ? 1 : 0)
        expect(kdfControl.params).toHaveLength(1)
    })
})
