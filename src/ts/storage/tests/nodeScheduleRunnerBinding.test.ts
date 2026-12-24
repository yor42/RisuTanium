// @vitest-environment node
/**
 * The runner pairing module (`server/node/scheduleRunnerBinding.cjs`) over the
 * real lease, state file and known-keys writer: mint, enrol in keys-first
 * order, the binding file, the heartbeat decision, unpair and the fail-closed
 * binding reads. Keys and codes come from the real mint and enrol, and the
 * binding from a real enrol. Every row is a new rule proven by its mutant: the
 * base has no pairing, so there is no pre-fix reproducer.
 */
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import {
    change,
    cleanupTempDirs,
    createRandom,
    createStateRig,
    foreignLockText,
    listDir,
    makeTempDir,
    type Answer,
    type StateRig,
    writeLockText,
} from './scheduleTestHarness'

interface KeysApi {
    load(): void
    includes(hash: string): boolean
    list(): string[]
    replace(next: string[]): void
}

interface BindingApi {
    start(): void
    stop(): void
    pollOnce(): void
    enrol(request: Record<string, unknown>): Answer
    scheduleRunnerPaired(): boolean
    isRunnerKey(hash: unknown): boolean
    heartbeatRefusal(hash: string): Answer | null
    beat(hash: string, zone: unknown): Answer
    status(hash: string): { paired: boolean, holder: boolean, isMe: boolean, heartbeatAgeMs: number | null, zone: string | null }
    unpair(): Answer
    heldSnapshot(): { hash: string, expiresAt: number } | null
}

interface BindingModule {
    BINDING_NAME: string
    CODE_NAME: string
    REQUEST_NAME: string
    BindingIoError: new (code: string, message?: string) => Error
    isLoopbackSocket(address: unknown): boolean
    createRunnerBinding(options: Record<string, unknown>): BindingApi
}

const requireModule = createRequire(import.meta.url)
const nodeDir = process.env.RISU_SCHEDULE_MODULE_DIR !== undefined && process.env.RISU_SCHEDULE_MODULE_DIR !== ''
    ? process.env.RISU_SCHEDULE_MODULE_DIR
    : resolve(import.meta.dirname, '../../../../server/node')
const bindingModule = requireModule(join(nodeDir, 'scheduleRunnerBinding.cjs')) as BindingModule
const knownKeysModule = requireModule(join(nodeDir, 'knownKeys.cjs')) as { createKnownKeys(options: Record<string, unknown>): KeysApi }

afterEach(() => {
    cleanupTempDirs()
})

interface Rig extends StateRig {
    keys: KeysApi
    binding: BindingApi
    bindingFile: string
    codeFile: string
    requestFile: string
    keysFile: string
}

function sha(text: string): string {
    return createHash('sha256').update(text).digest('hex')
}

function publicKeyOf(tag: string): Record<string, unknown> {
    return { kty: 'EC', crv: 'P-256', x: tag, y: `${tag}-y` }
}

function hashOf(tag: string): string {
    return sha(JSON.stringify(publicKeyOf(tag)))
}

function rigOf(options: { dir?: string, seed?: number, holder?: boolean } = {}): Rig {
    const rig = createStateRig({ dir: options.dir, seed: options.seed ?? 1 })
    const keys = knownKeysModule.createKnownKeys({
        fs: rig.rec.fs,
        saveDir: rig.dir,
        randomBytes: createRandom((options.seed ?? 1) + 300),
        log: (message: string) => rig.logs.push(message),
    })
    keys.load()
    const binding = bindingModule.createRunnerBinding({
        fs: rig.rec.fs,
        saveDir: rig.dir,
        lease: rig.lease,
        state: rig.state,
        knownKeys: keys,
        monoNow: rig.clock.now,
        wallNow: () => 1_700_000_000_000 + rig.clock.now(),
        randomBytes: createRandom((options.seed ?? 1) + 400),
        timers: rig.timers.api,
        pollMs: 10000,
        log: (message: string) => rig.logs.push(message),
    })
    if (options.holder !== false) {
        expect(rig.state.put(change(0, { a: 1 })).status).toBe(200)
    }
    return {
        ...rig,
        keys,
        binding,
        bindingFile: join(rig.dir, bindingModule.BINDING_NAME),
        codeFile: join(rig.dir, bindingModule.CODE_NAME),
        requestFile: join(rig.dir, bindingModule.REQUEST_NAME),
        keysFile: join(rig.dir, '__known_public_key_hashes.json'),
    }
}

// The supervisor's request, then the holder's mint on its next poll; the code
// is read from the file the supervisor would read.
function mintCode(rig: Rig): string {
    writeFileSync(rig.requestFile, '')
    rig.binding.pollOnce()
    return readFileSync(rig.codeFile, 'utf8')
}

function enrolWith(rig: Rig, code: string, tag: string, overrides: Record<string, unknown> = {}): Answer {
    return rig.binding.enrol({ remoteAddress: '127.0.0.1', code, publicKey: publicKeyOf(tag), keyHash: hashOf(tag), ...overrides })
}

function pair(rig: Rig, tag: string): string {
    const answer = enrolWith(rig, mintCode(rig), tag)
    expect(answer.status).toBe(200)
    return hashOf(tag)
}

function boundHash(rig: Rig): string {
    return (JSON.parse(readFileSync(rig.bindingFile, 'utf8')) as { keyHash: string }).keyHash
}

function bytesOf(file: string): string {
    return readFileSync(file).toString('hex')
}

const REFUSED = { status: 400, body: { error: 'Pairing refused', code: 'schedule-enrol-refused' } }

describe('T3-1u mint and enrol', () => {
    test('a request makes a hex code file and no request; only the hash and expiry are kept', () => {
        const rig = rigOf()
        const code = mintCode(rig)
        expect(code).toMatch(/^[0-9a-f]{64}$/)
        expect(existsSync(rig.requestFile)).toBe(false)
        const held = rig.binding.heldSnapshot()
        expect(Object.keys(held ?? {}).sort()).toEqual(['expiresAt', 'hash'])
        expect(held?.hash).toBe(createHash('sha256').update(Buffer.from(code, 'hex')).digest('hex'))
        expect(held?.hash).not.toBe(code)
        expect(held?.expiresAt).toBe(rig.clock.now() + 600000)
        const open = rig.rec.log.find((entry) => entry.op === 'openSync' && entry.label === 'code-tmp')
        expect(open).toMatchObject({ flags: 'wx', mode: 0o600 })
        expect(rig.rec.ops()).toContain('renameSync code-tmp>code')
    })

    test('the held code is cleared before a new request is served and only set after the code rename', () => {
        const rig = rigOf()
        mintCode(rig)
        rig.rec.fail('renameSync', 'code-tmp>code', { code: 'EIO' }, true)
        writeFileSync(rig.requestFile, '')
        rig.binding.pollOnce()
        expect(rig.binding.heldSnapshot()).toBeNull()
        expect(existsSync(rig.requestFile)).toBe(false)
        expect(listDir(rig.dir).filter((name) => name.includes('.tmp-') && name.startsWith('__schedule-runner'))).toEqual([])
    })

    test('a request does nothing on a contender: nothing is minted and the request stays', () => {
        const holder = rigOf()
        const contender = rigOf({ dir: holder.dir, seed: 2, holder: false })
        writeFileSync(contender.requestFile, '')
        contender.binding.pollOnce()
        expect(contender.lease.state()).toBe('contender')
        expect(contender.binding.heldSnapshot()).toBeNull()
        expect(existsSync(contender.requestFile)).toBe(true)
        expect(existsSync(contender.codeFile)).toBe(false)
    })

    test('the poll timer is unref-able, re-arms itself and stops', () => {
        const rig = rigOf()
        rig.binding.start()
        expect(rig.timers.pending().map((timer) => timer.delay)).toEqual([10000])
        writeFileSync(rig.requestFile, '')
        rig.timers.fire()
        expect(existsSync(rig.codeFile)).toBe(true)
        expect(rig.timers.pending().map((timer) => timer.delay)).toEqual([10000])
        rig.binding.stop()
        expect(rig.timers.pending()).toEqual([])
    })

    test('an idle poll with no request touches nothing and does not take the lock', () => {
        const rig = rigOf({ holder: false })
        rig.rec.clearLog()
        rig.binding.pollOnce()
        expect(rig.lease.state()).toBe('idle')
        expect(rig.rec.ops()).toEqual(['existsSync code-request'])
    })

    test('wrong, expired, reused, non-loopback, absent-key and non-object-key attempts all get the same 400', () => {
        const rig = rigOf()
        const code = mintCode(rig)
        const wrong = `${code.slice(0, 63)}${code.endsWith('0') ? '1' : '0'}`
        const answers = [
            enrolWith(rig, wrong, 'k1'),
            enrolWith(rig, 'zz', 'k1'),
            enrolWith(rig, code, 'k1', { remoteAddress: '10.0.0.5', ip: '127.0.0.1' }),
            enrolWith(rig, code, 'k1', { remoteAddress: undefined }),
            enrolWith(rig, code, 'k1', { publicKey: 'text' }),
            enrolWith(rig, code, 'k1', { publicKey: undefined }),
            enrolWith(rig, code, 'k1', { publicKey: [] }),
        ]
        for (const answer of answers) {
            expect(answer).toEqual(REFUSED)
        }
        // None of those consumed the held code.
        expect(rig.binding.heldSnapshot()).not.toBeNull()
        expect(existsSync(rig.codeFile)).toBe(true)
        expect(enrolWith(rig, code, 'k1').status).toBe(200)
        expect(enrolWith(rig, code, 'k2')).toEqual(REFUSED)
    })

    // The lease is refreshed every 60 s across the clock run, so it stays
    // confirmed and only the code's own expiry can refuse the enrol.
    function runClockTo(rig: Rig, target: number): void {
        while (target - rig.clock.now() > 60000) {
            rig.clock.advance(60000)
            rig.lease.tick()
        }
        rig.clock.set(target)
        rig.lease.tick()
    }

    test('a code is accepted one tick before its ten minutes end and refused at expiry, with the lease held', () => {
        const rig = rigOf()
        const code = mintCode(rig)
        const expiresAt = rig.binding.heldSnapshot()?.expiresAt ?? 0
        expect(expiresAt).toBeGreaterThan(rig.clock.now())
        runClockTo(rig, expiresAt - 1)
        expect(rig.lease.state()).toBe('holder')
        expect(enrolWith(rig, code, 'k1').status).toBe(200)

        const second = mintCode(rig)
        const secondExpiry = rig.binding.heldSnapshot()?.expiresAt ?? 0
        runClockTo(rig, secondExpiry)
        expect(rig.clock.now()).toBe(secondExpiry)
        expect(rig.lease.state()).toBe('holder')
        expect(enrolWith(rig, second, 'k2')).toEqual(REFUSED)
    })

    test('a contender holds no code, so even the holder\'s code is refused with the same 400', () => {
        const holder = rigOf()
        const code = mintCode(holder)
        const contender = rigOf({ dir: holder.dir, seed: 2, holder: false })
        contender.lease.ensure()
        expect(contender.lease.state()).toBe('contender')
        expect(enrolWith(contender, code, 'k1')).toEqual(REFUSED)
        expect(existsSync(contender.bindingFile)).toBe(false)
    })

    test('a holder with a live code whose lock is no longer its own refuses with the same 400, binds nothing and writes no keys', () => {
        const rig = rigOf()
        const code = mintCode(rig)
        expect(rig.binding.heldSnapshot()).not.toBeNull()
        expect(rig.lease.writeCheck()).toBe('own')
        const keysBefore = existsSync(rig.keysFile) ? bytesOf(rig.keysFile) : null
        writeLockText(rig.dir, foreignLockText())
        expect(rig.lease.writeCheck()).not.toBe('own')
        rig.rec.clearLog()
        expect(enrolWith(rig, code, 'k1')).toEqual(REFUSED)
        expect(existsSync(rig.bindingFile)).toBe(false)
        expect(existsSync(rig.keysFile) ? bytesOf(rig.keysFile) : null).toBe(keysBefore)
        expect(rig.rec.ops().filter((op) => op.startsWith('renameSync'))).toEqual([])
        expect(existsSync(rig.codeFile)).toBe(false)
    })

    test('a fault after the code is consumed leaves it unusable and the file gone', () => {
        const rig = rigOf()
        const code = mintCode(rig)
        rig.rec.fail('renameSync', 'binding-tmp>binding', { code: 'EIO' }, true)
        expect(enrolWith(rig, code, 'k1')).toEqual(REFUSED)
        expect(rig.binding.heldSnapshot()).toBeNull()
        expect(existsSync(rig.codeFile)).toBe(false)
        expect(enrolWith(rig, code, 'k1')).toEqual(REFUSED)
    })

    test('order: code unlink, keys rename, binding rename; a different key removes every occurrence of the old one', () => {
        const rig = rigOf()
        const old = pair(rig, 'old')
        rig.keys.replace([old, hashOf('other'), old])
        const code = mintCode(rig)
        rig.rec.clearLog()
        expect(enrolWith(rig, code, 'new').status).toBe(200)
        const ops = rig.rec.ops()
        const unlinkCode = ops.indexOf('unlinkSync code')
        const keysRename = ops.indexOf('renameSync keys-tmp>keys')
        const bindingRename = ops.indexOf('renameSync binding-tmp>binding')
        expect(unlinkCode).toBeGreaterThanOrEqual(0)
        expect(keysRename).toBeGreaterThan(unlinkCode)
        expect(bindingRename).toBeGreaterThan(keysRename)
        expect(ops.slice(bindingRename + 1)).toEqual(['openSync dir', 'fsyncSync dir', 'closeSync dir'])
        expect(rig.keys.list()).toEqual([hashOf('other'), hashOf('new')])
        expect(JSON.parse(readFileSync(rig.keysFile, 'utf-8'))).toEqual([hashOf('other'), hashOf('new')])
        expect(boundHash(rig)).toBe(hashOf('new'))
        expect(JSON.parse(readFileSync(rig.bindingFile, 'utf8'))).toEqual({ v: 1, keyHash: hashOf('new'), pairedAt: 1_700_000_000_000 + rig.clock.now() })
    })

    test('the same key re-enrolled is kept and no keys file is written', () => {
        const rig = rigOf()
        const same = pair(rig, 'same')
        rig.keys.replace([same, hashOf('other')])
        const code = mintCode(rig)
        rig.rec.clearLog()
        expect(enrolWith(rig, code, 'same').status).toBe(200)
        expect(rig.keys.list()).toEqual([same, hashOf('other')])
        expect(rig.rec.ops()).not.toContain('renameSync keys-tmp>keys')
        expect(boundHash(rig)).toBe(same)
    })

    test('a restart refuses the old code and removes its file', () => {
        const first = rigOf()
        const code = mintCode(first)
        first.lease.releaseSync()
        const second = rigOf({ dir: first.dir, seed: 3, holder: false })
        second.lease.ensure()
        expect(second.lease.isHolder()).toBe(true)
        second.binding.pollOnce()
        expect(existsSync(second.codeFile)).toBe(false)
        expect(enrolWith(second, code, 'k1')).toEqual(REFUSED)
        expect(existsSync(second.bindingFile)).toBe(false)
    })

    test('the first poll after an acquisition removes pairing temps and leaves the known-keys temp alone', () => {
        const rig = rigOf()
        writeFileSync(join(rig.dir, `__schedule-runner.json.tmp-${'a'.repeat(16)}`), 'x')
        writeFileSync(join(rig.dir, `__schedule-runner-code.tmp-${'b'.repeat(16)}`), 'x')
        writeFileSync(join(rig.dir, `__known_public_key_hashes.json.tmp-${'c'.repeat(16)}`), 'x')
        rig.binding.pollOnce()
        expect(listDir(rig.dir).filter((name) => name.includes('.tmp-') && name.startsWith('__schedule-runner'))).toEqual([])
        expect(listDir(rig.dir)).toContain(`__known_public_key_hashes.json.tmp-${'c'.repeat(16)}`)
    })
})

describe('T3-1c enrol converges after a fault or a crash', () => {
    function expectConverged(rig: Rig, newTag: string, oldTag: string): void {
        expect(boundHash(rig)).toBe(hashOf(newTag))
        expect(rig.keys.list()).toEqual([hashOf(newTag)])
        expect(JSON.parse(readFileSync(rig.keysFile, 'utf-8'))).toEqual([hashOf(newTag)])
        expect(rig.keys.includes(hashOf(oldTag))).toBe(false)
    }

    test('a fault on the binding rename after the keys write: the retry converges', () => {
        const rig = rigOf()
        pair(rig, 'old')
        const code = mintCode(rig)
        rig.rec.fail('renameSync', 'binding-tmp>binding', { code: 'EIO' }, true)
        expect(enrolWith(rig, code, 'new')).toEqual(REFUSED)
        expect(rig.keys.list()).toEqual([hashOf('new')])
        expect(boundHash(rig)).toBe(hashOf('old'))
        expect(enrolWith(rig, mintCode(rig), 'new').status).toBe(200)
        expectConverged(rig, 'new', 'old')
    })

    test('a fault on the keys rename changes nothing, and the retry converges', () => {
        const rig = rigOf()
        pair(rig, 'old')
        const code = mintCode(rig)
        const keysBefore = bytesOf(rig.keysFile)
        const bindingBefore = bytesOf(rig.bindingFile)
        rig.rec.fail('renameSync', 'keys-tmp>keys', { code: 'EIO' }, true)
        expect(enrolWith(rig, code, 'new')).toEqual(REFUSED)
        expect(bytesOf(rig.keysFile)).toBe(keysBefore)
        expect(bytesOf(rig.bindingFile)).toBe(bindingBefore)
        expect(rig.keys.list()).toEqual([hashOf('old')])
        expect(enrolWith(rig, mintCode(rig), 'new').status).toBe(200)
        expectConverged(rig, 'new', 'old')
    })

    test('a crash between the two writes: a new instance on the same directory converges', () => {
        const first = rigOf()
        pair(first, 'old')
        const code = mintCode(first)
        first.rec.fail('renameSync', 'binding-tmp>binding', { code: 'EIO' }, true)
        expect(enrolWith(first, code, 'new')).toEqual(REFUSED)
        first.lease.releaseSync()
        const second = rigOf({ dir: first.dir, seed: 4, holder: false })
        second.lease.ensure()
        expect(second.keys.list()).toEqual([hashOf('new')])
        expect(boundHash(second)).toBe(hashOf('old'))
        expect(enrolWith(second, mintCode(second), 'new').status).toBe(200)
        expectConverged(second, 'new', 'old')
    })
})

describe('T3-2 status and role', () => {
    test('isMe only for the paired key; no binding is paired:false', () => {
        const rig = rigOf()
        expect(rig.binding.status(hashOf('a'))).toEqual({ paired: false, isMe: false, heartbeatAgeMs: null, zone: null, holder: false })
        const runner = pair(rig, 'runner')
        expect(rig.binding.status(runner)).toEqual({ paired: true, isMe: true, heartbeatAgeMs: null, zone: null, holder: true })
        expect(rig.binding.status(hashOf('viewer'))).toMatchObject({ paired: true, isMe: false })
        expect(rig.binding.isRunnerKey(runner)).toBe(true)
        expect(rig.binding.isRunnerKey(hashOf('viewer'))).toBe(false)
        expect(rig.binding.isRunnerKey(undefined)).toBe(false)
        expect(rig.binding.scheduleRunnerPaired()).toBe(true)
    })

    test('T4-12 holder is true on the process that holds the lock and false on a contender and when unpaired', () => {
        const holder = rigOf()
        expect(holder.binding.status(hashOf('viewer')).holder).toBe(false)
        pair(holder, 'runner')
        expect(holder.lease.state()).toBe('holder')
        expect(holder.binding.status(hashOf('viewer'))).toMatchObject({ paired: true, holder: true })
        const contender = rigOf({ dir: holder.dir, seed: 2, holder: false })
        expect(contender.lease.state()).not.toBe('holder')
        expect(contender.binding.status(hashOf('viewer'))).toMatchObject({ paired: true, holder: false })
    })

    test('isLoopbackSocket takes loopback socket forms only', () => {
        const { isLoopbackSocket } = bindingModule
        for (const yes of ['127.0.0.1', '127.9.9.9', '::1', '::ffff:127.0.0.1', '::FFFF:127.1.2.3']) {
            expect(isLoopbackSocket(yes)).toBe(true)
        }
        for (const no of ['10.0.0.1', '128.0.0.1', '127.0.0.256', '127.0.0', '::2', '::ffff:10.0.0.1', '', undefined, null, 127]) {
            expect(isLoopbackSocket(no)).toBe(false)
        }
    })
})

describe('T3-7 heartbeat decision', () => {
    test('the bound and known key gets 204 and its zone and age show in the status', () => {
        const rig = rigOf()
        const runner = pair(rig, 'runner')
        expect(rig.binding.beat(runner, 'Europe/Berlin')).toEqual({ status: 204, body: null })
        rig.clock.advance(1500)
        expect(rig.binding.status(hashOf('viewer'))).toEqual({ paired: true, isMe: false, heartbeatAgeMs: 1500, zone: 'Europe/Berlin', holder: true })
    })

    test('an unbound known key and a never-known key get the same 403 bytes', () => {
        const rig = rigOf()
        pair(rig, 'runner')
        rig.keys.replace([...rig.keys.list(), hashOf('viewer')])
        const known = rig.binding.beat(hashOf('viewer'), 'UTC')
        const never = rig.binding.beat(hashOf('stranger'), 'UTC')
        expect(known).toEqual({ status: 403, body: { error: 'Runner replaced', code: 'replaced' } })
        expect(JSON.stringify(known)).toBe(JSON.stringify(never))
        expect(rig.binding.heartbeatRefusal(hashOf('viewer'))).toEqual(known)
        expect(rig.binding.heartbeatRefusal(hashOf('runner'))).toBeNull()
    })

    test('a bound key that is no longer known gets 403', () => {
        const rig = rigOf()
        const runner = pair(rig, 'runner')
        rig.keys.replace([])
        expect(rig.binding.beat(runner, 'UTC').status).toBe(403)
    })

    test('a contender answers the heartbeat from memory and disk, writing nothing', () => {
        const holder = rigOf()
        const runner = pair(holder, 'runner')
        const contender = rigOf({ dir: holder.dir, seed: 2, holder: false })
        contender.lease.ensure()
        contender.rec.clearLog()
        expect(contender.binding.beat(runner, 'UTC').status).toBe(204)
        expect(contender.rec.ops().filter((op) => op.startsWith('openSync') || op.startsWith('renameSync'))).toEqual([])
    })

    test('a malformed zone from the runner key gets 400 and records nothing', () => {
        const rig = rigOf()
        const runner = pair(rig, 'runner')
        for (const zone of [undefined, '', 'x'.repeat(65), 'Bad Zone', 'a;b', 5]) {
            expect(rig.binding.beat(runner, zone).status).toBe(400)
        }
        expect(rig.binding.status(runner).zone).toBeNull()
        expect(rig.binding.beat(runner, 'Etc/GMT+5').status).toBe(204)
    })

    test('a new enrol resets the heartbeat', () => {
        const rig = rigOf()
        const runner = pair(rig, 'runner')
        rig.binding.beat(runner, 'UTC')
        pair(rig, 'next')
        expect(rig.binding.status(hashOf('next'))).toMatchObject({ isMe: true, heartbeatAgeMs: null, zone: null })
    })
})

describe('T3-13 unpair', () => {
    test('the keys lose every occurrence of the bound hash before the binding is unlinked', () => {
        const rig = rigOf()
        const runner = pair(rig, 'runner')
        rig.keys.replace([runner, hashOf('viewer'), runner])
        rig.binding.beat(runner, 'UTC')
        rig.rec.clearLog()
        expect(rig.binding.unpair()).toEqual({ status: 200, body: { result: 'removed' } })
        const ops = rig.rec.ops()
        expect(ops.indexOf('renameSync keys-tmp>keys')).toBeGreaterThanOrEqual(0)
        expect(ops.indexOf('unlinkSync binding')).toBeGreaterThan(ops.indexOf('renameSync keys-tmp>keys'))
        expect(ops.slice(ops.indexOf('unlinkSync binding') + 1)).toEqual(['openSync dir', 'fsyncSync dir', 'closeSync dir'])
        expect(rig.keys.list()).toEqual([hashOf('viewer')])
        expect(JSON.parse(readFileSync(rig.keysFile, 'utf-8'))).toEqual([hashOf('viewer')])
        expect(existsSync(rig.bindingFile)).toBe(false)
        expect(rig.binding.scheduleRunnerPaired()).toBe(false)
        expect(rig.binding.beat(runner, 'UTC').status).toBe(403)
        expect(rig.binding.status(hashOf('viewer'))).toEqual({ paired: false, isMe: false, heartbeatAgeMs: null, zone: null, holder: false })
    })

    test('an absent binding answers absent and writes nothing', () => {
        const rig = rigOf()
        rig.rec.clearLog()
        expect(rig.binding.unpair()).toEqual({ status: 200, body: { result: 'absent' } })
        expect(rig.rec.ops().filter((op) => op.startsWith('renameSync') || op.startsWith('unlinkSync'))).toEqual([])
    })

    test('a contender is refused with 423 and the binding stays', () => {
        const holder = rigOf()
        pair(holder, 'runner')
        const contender = rigOf({ dir: holder.dir, seed: 2, holder: false })
        contender.lease.ensure()
        expect(contender.binding.unpair().status).toBe(423)
        expect(existsSync(holder.bindingFile)).toBe(true)
    })

    test('a crash between the keys write and the unlink leaves no access, and the retry converges', () => {
        const rig = rigOf()
        const runner = pair(rig, 'runner')
        rig.rec.fail('unlinkSync', 'binding', { code: 'EIO' }, true)
        const failed = rig.binding.unpair()
        expect(failed.status).toBe(500)
        expect(existsSync(rig.bindingFile)).toBe(true)
        expect(rig.keys.list()).toEqual([])
        expect(rig.binding.beat(runner, 'UTC').status).toBe(403)
        expect(rig.binding.unpair()).toEqual({ status: 200, body: { result: 'removed' } })
        expect(existsSync(rig.bindingFile)).toBe(false)
    })

    test('a fault on the keys write changes nothing and a retry converges', () => {
        const rig = rigOf()
        const runner = pair(rig, 'runner')
        rig.rec.fail('renameSync', 'keys-tmp>keys', { code: 'EIO' }, true)
        expect(rig.binding.unpair().status).toBe(500)
        expect(existsSync(rig.bindingFile)).toBe(true)
        expect(rig.keys.list()).toEqual([runner])
        expect(rig.binding.unpair().status).toBe(200)
        expect(rig.keys.list()).toEqual([])
    })
})

describe('T3-B2 unreadable and unreadable-by-I/O bindings', () => {
    const garbage: Array<[string, string]> = [
        ['unparseable', '{not json'],
        ['a newer version', JSON.stringify({ v: 2, keyHash: 'a'.repeat(64), pairedAt: 1 })],
        ['a bad key hash', JSON.stringify({ v: 1, keyHash: 'XYZ', pairedAt: 1 })],
    ]

    for (const [name, text] of garbage) {
        test(`${name}: paired is false for everyone, the bytes are kept and a mint tick leaves them alone`, () => {
            const rig = rigOf()
            writeFileSync(rig.bindingFile, text)
            const before = bytesOf(rig.bindingFile)
            expect(rig.binding.scheduleRunnerPaired()).toBe(false)
            expect(rig.binding.status(hashOf('a'))).toEqual({ paired: false, isMe: false, heartbeatAgeMs: null, zone: null, holder: false })
            expect(rig.binding.isRunnerKey('a'.repeat(64))).toBe(false)
            expect(rig.binding.beat('a'.repeat(64), 'UTC').status).toBe(403)
            mintCode(rig)
            expect(bytesOf(rig.bindingFile)).toBe(before)
            expect(rig.logs.filter((line) => line.includes('unreadable') && line.includes('binding')).length).toBe(1)
        })
    }

    test('enrol replaces an unreadable binding, and unpair removes one', () => {
        const rig = rigOf()
        writeFileSync(rig.bindingFile, '{not json')
        expect(enrolWith(rig, mintCode(rig), 'runner').status).toBe(200)
        expect(boundHash(rig)).toBe(hashOf('runner'))
        writeFileSync(rig.bindingFile, '{not json')
        expect(rig.binding.unpair()).toEqual({ status: 200, body: { result: 'removed' } })
        expect(existsSync(rig.bindingFile)).toBe(false)
        expect(rig.keys.list()).toEqual([hashOf('runner')])
    })

    test('a directory in place of the binding: caps never throw, every role check throws BindingIoError', () => {
        const rig = rigOf()
        mkdirSync(rig.bindingFile)
        expect(rig.binding.scheduleRunnerPaired()).toBe(false)
        const { BindingIoError } = bindingModule
        expect(() => rig.binding.isRunnerKey('a'.repeat(64))).toThrow(BindingIoError)
        expect(() => rig.binding.status('a'.repeat(64))).toThrow(BindingIoError)
        expect(() => rig.binding.heartbeatRefusal('a'.repeat(64))).toThrow(BindingIoError)
        expect(() => rig.binding.beat('a'.repeat(64), 'UTC')).toThrow(BindingIoError)
        expect(() => rig.binding.unpair()).toThrow(BindingIoError)
        expect(enrolWith(rig, mintCode(rig), 'runner')).toEqual(REFUSED)
        expect(rig.logs.filter((line) => line.includes('Could not read the runner binding')).length).toBe(1)
    })

    test('a stat or read error other than ENOENT is an I/O error, ENOENT is absent', () => {
        const rig = rigOf()
        pair(rig, 'runner')
        rig.rec.fail('statSync', 'binding', { code: 'EACCES' }, true)
        expect(() => rig.binding.isRunnerKey('a'.repeat(64))).toThrow(bindingModule.BindingIoError)
        rig.rec.fail('readFileSync', 'binding', { code: 'EIO' }, true)
        expect(() => rig.binding.isRunnerKey('a'.repeat(64))).toThrow(bindingModule.BindingIoError)
        rig.rec.fail('statSync', 'binding', { code: 'ENOENT' }, true)
        expect(rig.binding.isRunnerKey(hashOf('runner'))).toBe(false)
    })
})
