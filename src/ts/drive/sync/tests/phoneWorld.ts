/**
 * Helpers of the tests about a phone's build of the sync folder: a stand-in for the Keystore-backed unlock step, edits and
 * reads of the settings unit, and pulls of one root by one of the two devices of a `PullWorld`. Made-up keys only.
 */
import type { MemoryBackend } from 'src/ts/storage/store2/backend'
import { classifyCommitRead } from 'src/ts/storage/store2/commitKey'
import { encodeUnit, keyOfTail, readUnit, refOfFrame, UNIT_TYPE, type Manifest, type Ref } from 'src/ts/storage/store2/format'
import { committerOf, createClock } from 'src/ts/storage/tests/store2/commitFixtures'
import { cloned, WRITER_SHAPED } from 'src/ts/process/mcp/library/tests/mcpServerFixtures'
import type { FolderKeys } from '../portable'
import { clearLandedPageForTests } from '../pullCommit'
import type { OmittedItem } from '../snapshotRoot'
import type { SyncAnswer } from '../syncAsk'
import type { PullDeps, PullResult } from '../syncPull'
import type { PhoneUpload } from '../syncPush'
import type { SyncResult } from '../syncRun'
import { cheapKdf, PUSH_PASSWORD, type PullWorld, type RunWorld } from './syncNativeFake'

export const CONN_KEY = 'made-up-key-one'
export const MCP_KEY = 'made-up-mcp-key'

export interface ConfigFields {
    connections?: Array<Record<string, unknown>>
    utilityMcpServers?: unknown[]
    [field: string]: unknown
}

export const connectionOf = (id: string, key: string, extra: Record<string, unknown> = {}): Record<string, unknown> => (
    { id, name: `Name of ${id}`, provider: 'openai', key, ...extra }
)

/** A stored server record whose token slot holds `key`. */
export function serverWith(key: string): unknown {
    const record = cloned(WRITER_SHAPED)
    record.secrets![0].key = key
    return record
}

/** Every object that holds a key in the settings: the connections and the slots of the server records. */
export function carriersOf(f: ConfigFields): Array<Record<string, unknown>> {
    const slots = (f.utilityMcpServers ?? []).flatMap(entry => (entry as { secrets?: Array<Record<string, unknown>> }).secrets ?? [])
    return [...(f.connections ?? []), ...slots]
}

export interface FakePhone {
    /** Envelope to plain; an envelope that is not here can never be read. */
    readonly vault: Map<string, string>
    locked: boolean
    /** Every question and vault call, in order. */
    readonly calls: string[]
    /** What the two questions answer. */
    readonly answers: { keys: 'continue' | 'cancel', left: 'continue' | 'cancel' }
    /** The items each question about left-out items named. */
    readonly left: OmittedItem[][]
    readonly keys: FolderKeys
    readonly phone: PhoneUpload
}

export function fakePhone(): FakePhone {
    const vault = new Map<string, string>()
    const calls: string[] = []
    const answers: FakePhone['answers'] = { keys: 'continue', left: 'continue' }
    const left: OmittedItem[][] = []
    const keys: FolderKeys = {
        async unlock(body) {
            const copy = structuredClone(body)
            const carriers = carriersOf(copy.f as ConfigFields).filter(carrier => typeof carrier.keyWrapped === 'string' && carrier.keyWrapped !== '')
            if (carriers.length === 0) {
                return { kind: 'unchanged' }
            }
            if (world.locked) {
                return { kind: 'locked' }
            }
            const lost: Array<{ id: string, name: string }> = []
            for (const carrier of carriers) {
                const plain = (carrier.key as string) || vault.get(carrier.keyWrapped as string)
                if (plain === undefined) {
                    lost.push({ id: carrier.id as string, name: carrier.name as string })
                }
                carrier.key = plain ?? ''
                delete carrier.keyWrapped
            }
            return { kind: 'unlocked', body: copy, lost }
        },
    }
    const world: FakePhone = {
        vault, calls, answers, left, locked: false, keys,
        phone: {
            keys,
            onLostKeys: async names => { calls.push(`keys:${names.join()}`); return answers.keys },
            onLeftOut: async items => { calls.push(`left:${items.length}`); left.push([...items]); return answers.left },
        },
    }
    return world
}

let envelopeSeed = 0

/** What the wrap after a load does: every plain key of the settings becomes an envelope the phone's vault can open. */
export async function wrapAll(backend: MemoryBackend, phone: FakePhone): Promise<void> {
    await editConfig(backend, f => {
        for (const carrier of carriersOf(f)) {
            if (typeof carrier.key === 'string' && carrier.key !== '') {
                const envelope = `ENVELOPE-${++envelopeSeed}`
                phone.vault.set(envelope, carrier.key)
                carrier.keyWrapped = envelope
                carrier.key = ''
            }
        }
    })
}

let commitSeed = 50_000

async function currentManifest(backend: MemoryBackend): Promise<{ from: string, body: Manifest }> {
    const read = await committerOf(backend, createClock(), ++commitSeed).readCommit()
    const classified = classifyCommitRead(read)
    if (classified.status !== 'parsed' || classified.value.current === null) {
        throw new Error('The commit key names no current manifest.')
    }
    const from = classified.value.current.key
    const unit = readUnit((await backend.readUnits([from])).get(from) as Uint8Array, UNIT_TYPE.manifest)
    if (unit.status !== 'ok') {
        throw new Error('The current manifest does not parse.')
    }
    return { from, body: unit.value.body as Manifest }
}

/** The key of this phone's connection `id` can never be read again. */
export async function killKey(backend: MemoryBackend, phone: FakePhone, id: string): Promise<void> {
    const { f } = await configOf(backend)
    const carrier = f.connections!.find(found => found.id === id)
    if (!phone.vault.delete(carrier?.keyWrapped as string)) {
        throw new Error(`The connection ${id} holds no envelope of this vault.`)
    }
}

/** The settings unit: the Ref the current manifest names, the Ref of the stored frame, and its parsed fields. */
export async function configOf(backend: MemoryBackend): Promise<{ ref: Ref, stored: Ref, f: ConfigFields }> {
    const { body } = await currentManifest(backend)
    const key = keyOfTail(body.fixed.config[0])
    const bytes = (await backend.readUnits([key])).get(key) as Uint8Array
    const unit = readUnit(bytes, UNIT_TYPE.configRoot)
    if (unit.status !== 'ok') {
        throw new Error('The settings unit does not parse.')
    }
    return { ref: body.fixed.config, stored: refOfFrame(key, bytes), f: (unit.value.body as unknown as { f: ConfigFields }).f }
}

/** Commits `frame` as the settings unit, as an ordinary save does. */
export async function commitConfigFrame(backend: MemoryBackend, frameOf: (stored: Uint8Array) => Uint8Array): Promise<void> {
    const { from, body } = await currentManifest(backend)
    const committer = committerOf(backend, createClock(), ++commitSeed)
    const read = await committer.readCommit()
    const configKey = keyOfTail(body.fixed.config[0])
    const stored = (await backend.readUnits([configKey])).get(configKey) as Uint8Array
    const result = await committer.commit(read, {
        newUnits: 2, carry: { from, units: 0 },
        build: context => {
            const key = context.mint.unit()
            const bytes = frameOf(stored)
            return {
                units: [{ key, bytes }],
                manifest: { key: context.mint.manifest(), body: { ...body, fixed: { ...body.fixed, config: refOfFrame(key, bytes) }, seq: context.seq, createdAt: context.now } },
            }
        },
    })
    if (result.status !== 'committed') {
        throw new Error(`The settings edit ended ${result.status}.`)
    }
}

/** Commits the manifest of the store as `change` leaves it, as an ordinary save that deletes does. */
export async function editManifest(backend: MemoryBackend, change: (body: Manifest) => Manifest): Promise<void> {
    const { from, body } = await currentManifest(backend)
    const committer = committerOf(backend, createClock(), ++commitSeed)
    const result = await committer.commit(await committer.readCommit(), {
        newUnits: 1, carry: { from, units: 0 },
        build: context => ({ units: [], manifest: { key: context.mint.manifest(), body: { ...change(body), seq: context.seq, createdAt: context.now } } }),
    })
    if (result.status !== 'committed') {
        throw new Error(`The manifest edit ended ${result.status}.`)
    }
}

/** The store key of the first task preset the current manifest names. */
export async function firstPresetKey(backend: MemoryBackend): Promise<string> {
    const { body } = await currentManifest(backend)
    return keyOfTail((body.fixed.taskPresets ?? [])[0][0])
}

export async function editConfig(backend: MemoryBackend, change: (f: ConfigFields) => void): Promise<void> {
    await commitConfigFrame(backend, stored => {
        const unit = readUnit(stored, UNIT_TYPE.configRoot)
        if (unit.status !== 'ok') {
            throw new Error('The settings unit does not parse.')
        }
        const body = unit.value.body as unknown as { f: ConfigFields }
        change(body.f)
        return encodeUnit(UNIT_TYPE.configRoot, body)
    })
}

/** A pull of one root by this PC (`a`) of the world. */
export async function pullSnap(world: PullWorld, snapId: string, overrides: Partial<PullDeps> = {}): Promise<PullResult> {
    const { pullRun } = await import('../syncPull')
    return await pullRun({
        slots: world.native, session: world.native, password: PUSH_PASSWORD, snapId, slotOptions: { kdf: cheapKdf },
        deps: { ...world.deps, ...overrides },
    })
}

/**
 * B takes `snapId` through the real pull over its own store. Call it inside `pushOnB`, where the fake holds B's device
 * record, and before B edits and uploads.
 */
export async function pullOnB(world: PullWorld, snapId: string): Promise<void> {
    const result = await pullSnap(world, snapId, {
        ...world.b.deps, committer: committerOf(world.b.backend, createClock(), ++commitSeed),
    })
    clearLandedPageForTests()
    if (result.kind !== 'pulled') {
        throw new Error(`B's pull ended ${result.kind}.`)
    }
}

/** A Sync of the phone, with the landed page of an earlier pull forgotten as a reload would. */
export async function runPhone(world: RunWorld, phone: FakePhone, answer?: SyncAnswer): Promise<SyncResult> {
    const result = await world.sync(answer, { phone: phone.phone })
    clearLandedPageForTests()
    return result
}

export function summaryOf(result: SyncResult): string {
    return result.kind === 'done' ? `done:${result.did.action}`
        : result.kind === 'ask' ? `ask:${result.ask.case}`
            : result.kind === 'stopped' ? `stop:${result.stop.code}` : result.kind
}

export async function syncPhone(world: RunWorld, phone: FakePhone, answer?: SyncAnswer): Promise<string> {
    return summaryOf(await runPhone(world, phone, answer))
}

/** B pushes a connection and a server key in plain, and the phone takes it and wraps them. */
export async function phoneWithKeys(world: RunWorld, phone: FakePhone): Promise<void> {
    await world.pushOnB(async b => {
        await editConfig(b.backend, f => {
            f.connections = [connectionOf('conn-1', CONN_KEY)]
            f.utilityMcpServers = [serverWith(MCP_KEY)]
        })
    })
    const took = await syncPhone(world, phone)
    if (took !== 'done:pulled') {
        throw new Error(`The phone did not take the keys: ${took}.`)
    }
    await wrapAll(world.a.backend, phone)
}
