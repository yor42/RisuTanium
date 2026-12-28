// @vitest-environment node
/**
 * The unlock step of a phone over the real `keyVaultStore`, its carriers and the real wrap after a load. The vault is a fake
 * over `src/ts/android/keyVault` with envelopes in the real v1 layout; a mocked vault is not evidence of native Keystore
 * behaviour. Made-up keys only.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
    installVaultHost, resetVaultStoreForTest, wrapPlainKeysAfterLoad, type VaultHost, type VaultPlatform,
} from 'src/ts/connections/keyVaultStore.svelte'
import { vaultCarriers } from 'src/ts/process/mcp/library/mcpServerRecord'
import { encodeUnit, UNIT_TYPE, type ContentBody } from 'src/ts/storage/store2/format'
import { id32ToText } from '../objectIds'
import { folderKeys } from '../folderKeys'
import { buildPortable, PortableError } from '../portable'
import { clearLandedPageForTests } from '../pullCommit'
import {
    carriersOf, commitConfigFrame, configOf, connectionOf, CONN_KEY, editConfig, MCP_KEY, pullOnB, serverWith, type ConfigFields,
} from './phoneWorld'
import {
    editPreset, NAMED_BYTES, NAMED_KEY, profileWith, publishedOf, pushWorld, rootOf, syncedWorld, tipsInFolder, type RunWorld,
} from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

const fake = vi.hoisted(() => {
    const s = { codes: new Map<string, string>(), thrown: null as string | null, n: 0 }
    const enc = (plain: string): string => {
        s.n += 1
        return Buffer.concat([
            Buffer.from([1]), Buffer.alloc(8, s.n), Buffer.alloc(12, 7), Buffer.from(plain, 'utf8'), Buffer.alloc(16, 9),
        ]).toString('base64')
    }
    const dec = (envelope: string): string => {
        const body = Buffer.from(envelope, 'base64')
        return body.subarray(21, body.length - 16).toString('utf8')
    }
    return {
        s, enc,
        wrapKey: async (plain: string) => ({ ok: true as const, value: enc(plain) }),
        unwrapKey: async (envelope: string) => {
            if (s.thrown !== null) {
                throw new Error(s.thrown)
            }
            const code = s.codes.get(envelope)
            return code ? { ok: false as const, code } : { ok: true as const, value: dec(envelope) }
        },
        watchdogFired: () => false,
    }
})

vi.mock('src/ts/android/keyVault', () => ({
    wrapKey: fake.wrapKey,
    unwrapKey: fake.unwrapKey,
    watchdogFired: fake.watchdogFired,
}))

let held: ConfigFields = {}

function install(platform: VaultPlatform): void {
    const carriers = () => vaultCarriers(held as Parameters<typeof vaultCarriers>[0])
    const host: VaultHost = {
        platform,
        findConnection: id => carriers().find(item => item.id === id),
        listConnections: carriers,
        requestSaveNow: () => { },
        markBootWrite: () => { },
        isReadOnlyPage: () => false,
        notify: { keepPlain: () => { }, wrapped: () => { }, reentry: () => { } },
        messages: { keyUnavailable: () => 'unavailable-text' },
    }
    installVaultHost(host)
}

beforeEach(() => {
    resetVaultStoreForTest()
    fake.s.codes.clear()
    fake.s.thrown = null
    fake.s.n = 0
    held = {}
    install('vault')
})

afterEach(() => {
    clearLandedPageForTests()
    vi.restoreAllMocks()
})

/** The wrap a load does, over the settings unit of `backend`. */
async function wrapStored(backend: RunWorld['a']['backend']): Promise<void> {
    held = structuredClone((await configOf(backend)).f)
    await wrapPlainKeysAfterLoad(() => false)
    await editConfig(backend, f => { Object.assign(f, held) })
}

const bodyOf = (fields: ConfigFields): ContentBody => ({ v: 1, f: fields as never })

async function unlockedOf(fields: ConfigFields): Promise<{ f: ConfigFields, lost: readonly { id: string, name: string }[] }> {
    const answer = await folderKeys.unlock(bodyOf(fields))
    if (answer.kind !== 'unlocked') {
        throw new Error(`The step answered ${answer.kind}.`)
    }
    return { f: answer.body.f as unknown as ConfigFields, lost: answer.lost }
}

describe('the unlock step', () => {
    test('writes the plain keys of connections and server slots, deletes every envelope and leaves its input alone', async () => {
        held = { connections: [connectionOf('conn-1', CONN_KEY)], utilityMcpServers: [serverWith(MCP_KEY)] }
        await wrapPlainKeysAfterLoad(() => false)
        expect(carriersOf(held).filter(carrier => carrier.keyWrapped !== undefined)).toHaveLength(2)
        const before = structuredClone(held)

        const { f, lost } = await unlockedOf(held)
        expect(lost).toEqual([])
        expect(carriersOf(f).map(carrier => carrier.key)).toEqual(expect.arrayContaining([CONN_KEY, MCP_KEY]))
        expect(carriersOf(f).filter(carrier => 'keyWrapped' in carrier)).toEqual([])
        expect(held).toEqual(before)
    })

    test('a carrier with its own plain key keeps it, and the envelope beside it is dropped', async () => {
        const { f, lost } = await unlockedOf({ connections: [connectionOf('conn-1', 'own-made-up', { keyWrapped: fake.enc(CONN_KEY) })] })
        expect(f.connections![0]).toEqual(connectionOf('conn-1', 'own-made-up'))
        expect(lost).toEqual([])
    })

    test('a shared or unreadable record and a connection behind a duplicate id stay as they are', async () => {
        const envelope = fake.enc(CONN_KEY)
        const shared = serverWith('') as { secrets: Array<Record<string, unknown>> }
        shared.secrets[0].keyWrapped = envelope
        const newer = { v: 2, id: 'newer', secrets: [{ id: 'mcp:newer:token', name: 'Newer', key: '', keyWrapped: envelope }] }
        const fields: ConfigFields = {
            connections: [connectionOf('conn-1', '', { keyWrapped: envelope }), connectionOf('conn-1', '', { keyWrapped: envelope })],
            utilityMcpServers: [shared, structuredClone(shared), newer],
        }
        const { f } = await unlockedOf(fields)
        expect(f.connections![0]).toEqual(connectionOf('conn-1', CONN_KEY))
        expect(f.connections![1].keyWrapped).toBe(envelope)
        expect(f.utilityMcpServers).toEqual(fields.utilityMcpServers)
    })

    test('settings without an envelope are unchanged', async () => {
        expect(await folderKeys.unlock(bodyOf({ connections: [connectionOf('conn-1', CONN_KEY)] }))).toEqual({ kind: 'unchanged' })
        expect(await folderKeys.unlock(bodyOf({ connections: [connectionOf('conn-1', '', { keyWrapped: '' })] }))).toEqual({ kind: 'unchanged' })
    })

    test('on an Android without a vault every envelope is lost, and goes up empty', async () => {
        const envelope = fake.enc(CONN_KEY)
        install('android-legacy')
        const { f, lost } = await unlockedOf({ connections: [connectionOf('conn-1', '', { keyWrapped: envelope })] })
        expect(f.connections![0]).toEqual(connectionOf('conn-1', ''))
        expect(lost).toEqual([{ id: 'conn-1', name: 'Name of conn-1' }])
    })

    test('an envelope that can never be read is lost, and one that gives no answer now locks the step', async () => {
        const dead = fake.enc(CONN_KEY)
        fake.s.codes.set(dead, 'invalidated')
        expect((await unlockedOf({ connections: [connectionOf('conn-1', '', { keyWrapped: dead })] })).lost)
            .toEqual([{ id: 'conn-1', name: 'Name of conn-1' }])

        const waiting = fake.enc(CONN_KEY)
        fake.s.codes.set(waiting, 'timeout')
        expect(await folderKeys.unlock(bodyOf({ connections: [connectionOf('conn-2', '', { keyWrapped: waiting })] }))).toEqual({ kind: 'locked' })
    })

    test('a vault that fails in another way puts no key, name or error text on the console or in an error', async () => {
        const secret = 'canary-made-up-key'
        fake.s.thrown = `boom ${secret} Name of conn-1`
        const spies = (['log', 'warn', 'error', 'debug', 'info'] as const).map(level => vi.spyOn(console, level))
        const answer = await folderKeys.unlock(bodyOf({ connections: [connectionOf('conn-1', '', { keyWrapped: fake.enc(secret) })] }))
        expect(answer).toEqual({ kind: 'locked' })
        expect(JSON.stringify(spies.map(spy => spy.mock.calls))).not.toMatch(/canary|Name of/)
    })

    test('a settings unit that does not parse stops the build, quoting nothing it holds', async () => {
        const profile = await profileWith([NAMED_KEY])
        const backend = await profile.open()
        const canary = 'canary-made-up-key Name of conn-1'
        await commitConfigFrame(backend, () => encodeUnit(UNIT_TYPE.configRoot, [canary]))
        const spies = (['log', 'warn', 'error'] as const).map(level => vi.spyOn(console, level))
        const failed = await buildPortable({ backend, kId: new Uint8Array(32), table: null, keys: folderKeys })
            .then(() => null, (error: unknown) => error)
        expect(failed).toBeInstanceOf(PortableError)
        expect(String(failed)).not.toMatch(/canary|Name of/)
        expect(JSON.stringify(spies.map(spy => spy.mock.calls))).not.toContain('canary')
    })
})

describe('the unlock step over the sync folder', () => {
    const phone = {
        keys: folderKeys,
        onLostKeys: async (): Promise<'continue'> => 'continue',
        onLeftOut: async (): Promise<'continue'> => 'continue',
    }

    test('a pulled and re-wrapped settings unit builds the folder\'s manifest id, the next Sync says nothing changed, and a PC takes the upload whole', async () => {
        const world = await syncedWorld()
        await world.pushOnB(async b => {
            await editConfig(b.backend, f => {
                f.connections = [connectionOf('conn-1', CONN_KEY)]
                f.utilityMcpServers = [serverWith(MCP_KEY)]
            })
        })
        const sync = async () => {
            const result = await world.sync(undefined, { phone })
            clearLandedPageForTests()
            return result.kind === 'done' ? result.did.action : result.kind
        }
        expect(await sync()).toBe('pulled')
        await wrapStored(world.a.backend)
        expect(carriersOf((await configOf(world.a.backend)).f).filter(carrier => carrier.keyWrapped !== undefined)).toHaveLength(2)

        const root = rootOf(world.a, tipsInFolder(world)[0])
        const built = await buildPortable({ backend: world.a.backend, kId: world.a.kId, table: null, keys: folderKeys })
        expect(id32ToText(built.manifestOid)).toBe(root.manifest.oid)
        expect(await sync()).toBe('unchanged')

        await editPreset(world.a.backend, 'from the phone')
        expect(await sync()).toBe('pushed')
        const uploaded = tipsInFolder(world)[0]
        await world.pushOnB(async b => {
            await pullOnB(world, uploaded)
            await editPreset(b.backend, 'from the PC')
        })
        const carriers = carriersOf((await configOf(world.b.backend)).f)
        expect(carriers.find(carrier => carrier.id === 'conn-1')).toMatchObject({ key: CONN_KEY })
        expect(carriers.find(carrier => String(carrier.id).endsWith(':token'))).toMatchObject({ key: MCP_KEY })
        expect(carriers.filter(carrier => carrier.keyWrapped !== undefined)).toEqual([])
    })

    test('an upload seals no envelope', async () => {
        const profile = await profileWith([NAMED_KEY])
        const world = await pushWorld(await profile.open(), { phone })
        world.native.assets.set(NAMED_KEY, NAMED_BYTES)
        await editConfig(world.backend, f => { f.connections = [connectionOf('conn-1', CONN_KEY)] })
        await wrapStored(world.backend)
        publishedOf(await world.run())
        const plains = [...world.native.objects.values()].flatMap(object => (object.plain === null ? [] : [new TextDecoder().decode(object.plain)]))
        expect(plains.filter(plain => plain.includes('keyWrapped'))).toEqual([])
        expect(plains.filter(plain => plain.includes(CONN_KEY))).toHaveLength(1)
    })
})
