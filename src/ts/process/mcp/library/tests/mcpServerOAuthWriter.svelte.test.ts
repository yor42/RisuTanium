import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../../storage/database.svelte'
import type { Obj } from '../../../../storage/tests/store2/codecFixtures'

vi.mock(import('../../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
    } as typeof import('../../../../stores.svelte')
})

// The restore module is the real one in this file: W6 opens a real restore run. Only the page mode and the skill registry are replaced.
const box = vi.hoisted(() => ({ readOnly: false }))
vi.mock('../../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: box.readOnly ? 'read-only' : 'store2' }) }))
vi.mock('../../../../skills/registry', () => ({ bundledFor: () => [] }))

const vault = vi.hoisted(() => ({
    hold: false,
    held: [] as Array<() => void>,
}))

// A fake vault with envelopes in a layout opaque to this code. A pass says nothing about the native Keystore.
vi.mock('src/ts/android/keyVault', () => {
    const answer = <T,>(value: T): Promise<T> => (vault.hold
        ? new Promise<T>((resolve) => { vault.held.push(() => resolve(value)) })
        : Promise.resolve(value))
    return {
        wrapKey: vi.fn((plain: string) => answer({ ok: true as const, value: Buffer.from('ENV:' + Buffer.from(plain).toString('hex')).toString('base64') })),
        unwrapKey: vi.fn((envelope: string) => answer({
            ok: true as const,
            value: Buffer.from(Buffer.from(envelope, 'base64').toString().slice(4), 'hex').toString(),
        })),
        watchdogFired: () => false,
    }
})

import { DBState } from '../../../../stores.svelte'
import { beginRestoreRun, resetRestoreInProgressForTests } from '../../../../drive/restoreInProgress'
import {
    connectionKey, installVaultHost, resetVaultStoreForTest, type KeyCarrier,
} from '../../../../connections/keyVaultStore.svelte'
import { newToolLoop } from '../../../request/toolLoop'
import type { LibraryTransport } from '../../libraryTransport'
import type { MCPClient } from '../../mcplib'
import {
    beginRunServerClients, createRunServerClient, endRunServerClients, getRunServerClient, readServerStamp, serverChangedInRun,
} from '../../runServerClients'
import {
    addServerRecord, oauthWriteRefusal, writeOAuthSlotValue, writeServerRecord, type OAuthBinding, type OAuthValues,
} from '../mcpServerModel.svelte'
import type { McpServerRecord } from '../mcpServerRecord'
import { URL_CANARY, WRITER_SHAPED_ID } from './mcpServerFixtures'

// W1 to W6: the OAuth branches of the record writer on the live database.

const NOW = 1700000000000
const REV_A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const HTTP_ID = '7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f'
const HTTP_URL = 'http://127.0.0.1:8123/mcp'
const STDIO_ID = '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d'
const TOKEN_URL = 'https://auth.invalid/token'
const BINDING: OAuthBinding = { url: URL_CANARY, clientId: 'client-1', tokenUrl: TOKEN_URL, at: 5 }
const VALUES: OAuthValues = { refresh: 'REFRESH-1', clientSecret: 'SECRET-1' }
const REFRESH_ID = `mcp:${WRITER_SHAPED_ID}:oauth-refresh`
const SECRET_ID = `mcp:${WRITER_SHAPED_ID}:oauth-client-secret`

function db(): Database {
    return DBState.db
}

function records(): McpServerRecord[] {
    return db().utilityMcpServers as unknown as McpServerRecord[]
}

function snapshot(): Obj[] {
    return $state.snapshot(db().utilityMcpServers) as unknown as Obj[]
}

function reason(result: { ok: boolean, reason?: string }): string {
    return result.ok ? 'ok' : (result.reason as string)
}

function slotById(id: string): KeyCarrier {
    const found = records().flatMap(record => record.secrets ?? []).find(slot => slot.id === id)
    if (found === undefined) {
        throw new Error(`slot ${id} is missing`)
    }
    return found
}

/** A record the writer builds: https server with one user bearer slot. */
function addHttp(): void {
    const result = addServerRecord({
        kind: 'http', name: 'Docs server', url: URL_CANARY, slots: [{ slot: 'token', use: 'bearer' }], secretValues: { token: 'USER-TOKEN' },
    }, { newId: () => WRITER_SHAPED_ID, newRev: () => REV_A, now: () => NOW })
    expect(reason(result)).toBe('ok')
}

function addPlainHttp(): void {
    expect(reason(addServerRecord({ kind: 'http', name: 'Local server', url: HTTP_URL }, { newId: () => HTTP_ID, newRev: () => REV_A, now: () => NOW }))).toBe('ok')
}

function signedIn(binding: OAuthBinding = BINDING, values: OAuthValues = VALUES): void {
    addHttp()
    expect(reason(writeServerRecord(WRITER_SHAPED_ID, { oauth: binding, values }, 'oauth-write', { now: () => NOW + 1 }))).toBe('ok')
}

async function release(): Promise<void> {
    vault.hold = false
    for (let round = 0; round < 3; round++) {
        for (const fn of vault.held.splice(0)) {
            fn()
        }
        await new Promise<void>(resolve => setTimeout(resolve, 0))
    }
}

beforeEach(() => {
    resetVaultStoreForTest()
    resetRestoreInProgressForTests()
    vault.hold = false
    vault.held.length = 0
    box.readOnly = false
    DBState.db = {} as unknown as Database
})

afterEach(() => {
    resetRestoreInProgressForTests()
    resetVaultStoreForTest()
})

describe('W1 oauth-write validates the binding against the record', () => {
    // regression reproducer: before the change the branch stored any binding
    test('a binding for another URL, an https server\'s http token address, userinfo, a fragment, an empty or oversized client id and a bad time are refused with the record unchanged', () => {
        addHttp()
        const before = JSON.stringify(snapshot())
        const bad: Array<[string, OAuthBinding]> = [
            ['another server URL', { ...BINDING, url: 'https://other.invalid/mcp' }],
            ['http token address on an https server', { ...BINDING, tokenUrl: 'http://auth.invalid/token' }],
            ['same-origin http token address on an https server', { ...BINDING, tokenUrl: 'http://canary-mcp.invalid/token' }],
            ['userinfo', { ...BINDING, tokenUrl: 'https://user:pw@auth.invalid/token' }],
            ['fragment', { ...BINDING, tokenUrl: 'https://auth.invalid/token#frag' }],
            ['unparsable token address', { ...BINDING, tokenUrl: 'not a url' }],
            ['non-http token address', { ...BINDING, tokenUrl: 'ftp://auth.invalid/token' }],
            ['empty client id', { ...BINDING, clientId: '' }],
            ['oversized client id', { ...BINDING, clientId: 'c'.repeat(1025) }],
            ['non-finite time', { ...BINDING, at: Number.NaN }],
        ]
        for (const [label, oauth] of bad) {
            expect(reason(writeServerRecord(WRITER_SHAPED_ID, { oauth, values: VALUES }, 'oauth-write')), label).toBe('oauth')
        }
        expect(JSON.stringify(snapshot())).toBe(before)
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { oauth: { ...BINDING, clientId: 'c'.repeat(1024) }, values: VALUES }, 'oauth-write'))).toBe('ok')
    })

    test('an http server accepts an http token address only on its own origin', () => {
        addPlainHttp()
        const own = { url: HTTP_URL, clientId: 'c', tokenUrl: 'http://127.0.0.1:8123/token', at: 1 }
        const otherPort = { ...own, tokenUrl: 'http://127.0.0.1:9999/token' }
        const otherHost = { ...own, tokenUrl: 'http://localhost:8123/token' }
        for (const oauth of [otherPort, otherHost]) {
            expect(reason(writeServerRecord(HTTP_ID, { oauth, values: VALUES }, 'oauth-write'))).toBe('oauth')
        }
        expect(reason(writeServerRecord(HTTP_ID, { oauth: own, values: VALUES }, 'oauth-write'))).toBe('ok')
        expect(reason(writeServerRecord(HTTP_ID, { oauth: { ...own, tokenUrl: TOKEN_URL }, values: VALUES }, 'oauth-write'))).toBe('ok')
    })

    test('a stdio record and an oversized value are refused', () => {
        expect(reason(addServerRecord({ kind: 'stdio', name: 'Local files', command: 'npx', args: [], env: [] }, { newId: () => STDIO_ID, newRev: () => REV_A, now: () => NOW }))).toBe('ok')
        expect(reason(writeServerRecord(STDIO_ID, { oauth: BINDING, values: VALUES }, 'oauth-write'))).toBe('other-kind')
        addHttp()
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { oauth: BINDING, values: { refresh: 'x'.repeat(8193), clientSecret: '' } }, 'oauth-write'))).toBe('slot-value')
    })
})

describe('W2 oauth-write creates exactly the two OAuth slots and writes both values', () => {
    // regression reproducer: before the change no OAuth slot existed and no value was written
    test('two fresh slots with fixed ids and uses, both values written, user slots unchanged, no rev, no invalidation', () => {
        addHttp()
        const userBefore = $state.snapshot(records()[0].secrets)![0]
        const epoch = readServerStamp(WRITER_SHAPED_ID, 'w').epoch
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { oauth: BINDING, values: VALUES }, 'oauth-write', { now: () => NOW + 7, newRev: () => 'f'.repeat(32) }))).toBe('ok')
        const record = snapshot()[0]
        const secrets = record.secrets as Obj[]
        expect(secrets).toHaveLength(3)
        expect(secrets[0]).toStrictEqual(userBefore)
        expect(secrets[1]).toStrictEqual({ id: REFRESH_ID, name: 'Docs server (oauth-refresh)', key: VALUES.refresh, slot: 'oauth-refresh', use: 'oauth-refresh' })
        expect(secrets[2]).toStrictEqual({ id: SECRET_ID, name: 'Docs server (oauth-client-secret)', key: VALUES.clientSecret, slot: 'oauth-client-secret', use: 'oauth-client-secret' })
        expect(record.oauth).toStrictEqual(BINDING)
        expect(record.rev).toBe(REV_A)
        expect(readServerStamp(WRITER_SHAPED_ID, 'w').epoch).toBe(epoch)
    })

    test('a second write replaces the earlier OAuth slots with fresh ones and writes empty values too', () => {
        signedIn()
        const oldRefresh = records()[0].secrets!.find(slot => slot.id === REFRESH_ID)
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { oauth: { ...BINDING, at: 9 }, values: { refresh: '', clientSecret: '' } }, 'oauth-write'))).toBe('ok')
        const secrets = snapshot()[0].secrets as Obj[]
        expect(secrets.map(slot => slot.id)).toEqual([`mcp:${WRITER_SHAPED_ID}:token`, REFRESH_ID, SECRET_ID])
        expect(secrets[1].key).toBe('')
        expect(secrets[2].key).toBe('')
        expect(slotById(REFRESH_ID)).not.toBe(oldRefresh)
        expect((snapshot()[0].oauth as Obj).at).toBe(9)
    })

    test('a stored connection holding an OAuth carrier id refuses the write before the commit', () => {
        addHttp()
        DBState.db = { ...DBState.db, connections: [{ id: SECRET_ID, name: 'Crafted', provider: 'openai', key: 'CONN-KEY' }] } as unknown as Database
        const before = JSON.stringify(snapshot())
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { oauth: BINDING, values: VALUES }, 'oauth-write'))).toBe('invalid')
        expect(JSON.stringify(snapshot())).toBe(before)
        expect(($state.snapshot(db().connections) as unknown as Obj[])[0].key).toBe('CONN-KEY')
    })
})

describe('W3 a user slot named like an OAuth slot is refused', () => {
    // regression reproducer: before the change the name was accepted and a later oauth-write made the record unreadable
    test('on add and on user edit', () => {
        for (const slot of ['oauth-refresh', 'oauth-client-secret']) {
            expect(reason(addServerRecord({ kind: 'http', name: 'Docs server', url: URL_CANARY, slots: [{ slot, use: 'bearer' }] }, { newId: () => WRITER_SHAPED_ID })), slot).toBe('slot-name')
            expect(db().utilityMcpServers).toBeUndefined()
        }
        addHttp()
        const before = JSON.stringify(snapshot())
        for (const slot of ['oauth-refresh', 'oauth-client-secret']) {
            expect(reason(writeServerRecord(WRITER_SHAPED_ID, { slots: [{ slot, use: 'header', header: 'X-Team' }] }, 'user-edit')), slot).toBe('slot-name')
        }
        expect(JSON.stringify(snapshot())).toBe(before)
    })

    test('a user edit of a signed-in record keeps working and keeps the OAuth slots', () => {
        signedIn()
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { slots: [{ slot: 'token', use: 'bearer' }, { slot: 'team', use: 'header', header: 'X-Team' }] }, 'user-edit'))).toBe('ok')
        expect((snapshot()[0].secrets as Obj[]).map(slot => slot.slot)).toEqual(['token', 'team', 'oauth-refresh', 'oauth-client-secret'])
    })
})

describe('W4 a sign-out ends the server for a running reply', () => {
    function fakeTransport(): LibraryTransport {
        const closed = new AbortController()
        return {
            send: async () => ({ status: 200, body: '' }) as unknown as Awaited<ReturnType<LibraryTransport['send']>>,
            closedSignal: closed.signal,
            get closed() { return closed.signal.aborted },
            lastFailure: () => null,
            close: () => closed.abort(),
        }
    }

    // regression reproducer: before the change a sign-out kept rev and invalidated nothing
    test('the run records the change, its client and transport close, and a rename does not', async () => {
        signedIn()
        const state = newToolLoop(null)
        beginRunServerClients(state, 'w1')
        const transport = fakeTransport()
        const created = await createRunServerClient(state, {
            url: 'wsmcp:docs',
            entryId: WRITER_SHAPED_ID,
            stamp: readServerStamp(WRITER_SHAPED_ID, 'w1'),
            build: () => ({ transport, client: {} as MCPClient }),
            connect: async () => 'connected',
            budget: new AbortController().signal,
        })
        expect(created !== null && 'ok' in created && created.ok).toBe(true)
        expect(getRunServerClient(state, 'wsmcp:docs')).not.toBeNull()

        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { name: 'Renamed' }, 'rename'))).toBe('ok')
        expect(serverChangedInRun(state, WRITER_SHAPED_ID)).toBe(false)
        expect(transport.closed).toBe(false)

        expect(reason(writeServerRecord(WRITER_SHAPED_ID, {}, 'sign-out'))).toBe('ok')
        expect(serverChangedInRun(state, WRITER_SHAPED_ID)).toBe(true)
        expect(transport.closed).toBe(true)
        expect(getRunServerClient(state, 'wsmcp:docs')).toBeNull()
        endRunServerClients(state)
    })

    test('the OAuth slots and the binding leave the record; the user slot keeps its value', () => {
        signedIn()
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, {}, 'sign-out'))).toBe('ok')
        expect((snapshot()[0].secrets as Obj[]).map(slot => slot.slot)).toEqual(['token'])
        expect(slotById(`mcp:${WRITER_SHAPED_ID}:token`).key).toBe('USER-TOKEN')
        expect(Object.hasOwn(snapshot()[0], 'oauth')).toBe(false)
    })
})

describe('W5 a pending wrap never survives a sign-out or an overwrite', () => {
    const OLD = 'OLD-REFRESH-VALUE'
    const OLD_SECRET = 'OLD-CLIENT-SECRET'

    function installHost(): void {
        installVaultHost({
            platform: 'vault',
            findConnection: id => records().flatMap(record => record.secrets ?? []).find(slot => slot.id === id),
            listConnections: () => records().flatMap(record => record.secrets ?? []),
            requestSaveNow: () => {},
            markBootWrite: () => {},
            isReadOnlyPage: () => false,
            notify: { keepPlain: () => {}, wrapped: () => {}, reentry: () => {} },
            messages: { keyUnavailable: () => 'unavailable' },
        })
    }

    /** What a carrier holds, wrapped or plain, as the fake vault encodes it. */
    function held(slot: KeyCarrier): string {
        if (slot.key !== '') {
            return slot.key
        }
        return slot.keyWrapped === undefined ? '' : Buffer.from(Buffer.from(slot.keyWrapped, 'base64').toString().slice(4), 'hex').toString()
    }

    function everyHeldValue(): string[] {
        return records().flatMap(record => record.secrets ?? []).map(held)
    }

    test('a sign-out drops the pending wrap of the removed slots, and a later sign-in holds only its own values', async () => {
        installHost()
        addHttp()
        await release()
        vault.hold = true
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { oauth: BINDING, values: { refresh: OLD, clientSecret: OLD_SECRET } }, 'oauth-write'))).toBe('ok')
        const oldRefresh = slotById(REFRESH_ID)
        expect(await connectionKey(oldRefresh)).toBe(OLD)

        expect(reason(writeServerRecord(WRITER_SHAPED_ID, {}, 'sign-out'))).toBe('ok')
        expect(await connectionKey(oldRefresh)).toBe('')
        expect(await connectionKey(slotById(`mcp:${WRITER_SHAPED_ID}:token`))).toBe('USER-TOKEN')

        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { oauth: BINDING, values: { refresh: 'NEW-REFRESH', clientSecret: '' } }, 'oauth-write'))).toBe('ok')
        await release()
        expect(held(slotById(REFRESH_ID))).toBe('NEW-REFRESH')
        expect(held(slotById(SECRET_ID))).toBe('')
        expect(everyHeldValue()).not.toContain(OLD)
        expect(everyHeldValue()).not.toContain(OLD_SECRET)
        expect(JSON.stringify(snapshot())).not.toContain(OLD)
    })

    test('a second oauth-write over a pending first one writes the empty value, so the old pending wrap cannot land on the new slot', async () => {
        installHost()
        addHttp()
        await release()
        vault.hold = true
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { oauth: BINDING, values: { refresh: OLD, clientSecret: OLD_SECRET } }, 'oauth-write'))).toBe('ok')
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { oauth: { ...BINDING, at: 6 }, values: { refresh: 'NEW-REFRESH', clientSecret: '' } }, 'oauth-write'))).toBe('ok')
        await release()
        expect(held(slotById(REFRESH_ID))).toBe('NEW-REFRESH')
        expect(held(slotById(SECRET_ID))).toBe('')
        expect(everyHeldValue()).not.toContain(OLD_SECRET)
        expect(everyHeldValue()).not.toContain(OLD)
    })
})

describe('W6 writeOAuthSlotValue and oauthWriteRefusal', () => {
    function unchanged(): void {
        expect(slotById(REFRESH_ID).key).toBe(VALUES.refresh)
        expect(slotById(SECRET_ID).key).toBe(VALUES.clientSecret)
    }

    test('it writes when every field matches, for both uses, and the answer is null', () => {
        signedIn()
        expect(oauthWriteRefusal(WRITER_SHAPED_ID, BINDING)).toBeNull()
        expect(writeOAuthSlotValue(WRITER_SHAPED_ID, BINDING, 'oauth-refresh', 'ROTATED')).toBeNull()
        expect(writeOAuthSlotValue(WRITER_SHAPED_ID, BINDING, 'oauth-client-secret', '')).toBeNull()
        expect(slotById(REFRESH_ID).key).toBe('ROTATED')
        expect(slotById(SECRET_ID).key).toBe('')
    })

    test('it refuses and writes nothing when only one binding field differs', () => {
        signedIn()
        for (const binding of [
            { ...BINDING, at: BINDING.at + 1 },
            { ...BINDING, clientId: 'other-client' },
            { ...BINDING, tokenUrl: 'https://auth.invalid/token2' },
            { ...BINDING, url: 'https://other.invalid/mcp' },
        ]) {
            expect(writeOAuthSlotValue(WRITER_SHAPED_ID, binding, 'oauth-refresh', 'X'), JSON.stringify(binding)).toBe('oauth')
            expect(oauthWriteRefusal(WRITER_SHAPED_ID, binding)).toBe('oauth')
        }
        unchanged()
    })

    test('an unknown id, a record without oauth, a signed-out record and a value that is too long write nothing', () => {
        addHttp()
        expect(writeOAuthSlotValue(WRITER_SHAPED_ID, BINDING, 'oauth-refresh', 'X')).toBe('oauth')
        expect(writeOAuthSlotValue('absent', BINDING, 'oauth-refresh', 'X')).toBe('not-found')
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { oauth: BINDING, values: VALUES }, 'oauth-write'))).toBe('ok')
        expect(writeOAuthSlotValue(WRITER_SHAPED_ID, BINDING, 'oauth-refresh', 'x'.repeat(8193))).toBe('slot-value')
        unchanged()
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, {}, 'sign-out'))).toBe('ok')
        expect(writeOAuthSlotValue(WRITER_SHAPED_ID, BINDING, 'oauth-refresh', 'X')).toBe('oauth')
    })

    test('a crafted oauth.url that is not the record URL refuses even for an equal binding', () => {
        signedIn()
        // Labelled hand edit: no writer produces a record whose oauth names another URL.
        const crafted = { ...BINDING, url: 'https://elsewhere.invalid/mcp' }
        ;(records()[0] as McpServerRecord).oauth = crafted
        expect(writeOAuthSlotValue(WRITER_SHAPED_ID, crafted, 'oauth-refresh', 'X')).toBe('oauth')
        expect(oauthWriteRefusal(WRITER_SHAPED_ID, crafted)).toBe('oauth')
        unchanged()
    })

    test('a rename keeps the binding valid and the write lands on the live slot found by id', () => {
        signedIn()
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { name: 'Renamed' }, 'rename'))).toBe('ok')
        expect(writeOAuthSlotValue(WRITER_SHAPED_ID, BINDING, 'oauth-refresh', 'AFTER-RENAME')).toBeNull()
        expect(slotById(REFRESH_ID).key).toBe('AFTER-RENAME')
    })

    test('a real restore run refuses in the asking phase and after a committed end; the slots keep their values', () => {
        signedIn()
        const run = beginRestoreRun()
        expect(oauthWriteRefusal(WRITER_SHAPED_ID, BINDING)).toBe('restoring')
        expect(writeOAuthSlotValue(WRITER_SHAPED_ID, BINDING, 'oauth-refresh', 'X')).toBe('restoring')
        unchanged()
        run.end('committed')
        expect(oauthWriteRefusal(WRITER_SHAPED_ID, BINDING)).toBe('restoring')
        expect(writeOAuthSlotValue(WRITER_SHAPED_ID, BINDING, 'oauth-client-secret', 'X')).toBe('restoring')
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { oauth: BINDING, values: VALUES }, 'oauth-write'))).toBe('restoring')
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, {}, 'sign-out'))).toBe('restoring')
        unchanged()
    })

    test('a cancelled restore run releases the guard', () => {
        signedIn()
        const run = beginRestoreRun()
        expect(writeOAuthSlotValue(WRITER_SHAPED_ID, BINDING, 'oauth-refresh', 'X')).toBe('restoring')
        run.end('canceled')
        expect(writeOAuthSlotValue(WRITER_SHAPED_ID, BINDING, 'oauth-refresh', 'AFTER')).toBeNull()
        expect(slotById(REFRESH_ID).key).toBe('AFTER')
    })

    test('a read-only page refuses', () => {
        signedIn()
        box.readOnly = true
        expect(oauthWriteRefusal(WRITER_SHAPED_ID, BINDING)).toBe('read-only')
        expect(writeOAuthSlotValue(WRITER_SHAPED_ID, BINDING, 'oauth-refresh', 'X')).toBe('read-only')
        box.readOnly = false
        unchanged()
    })

    test('a stored connection that holds the carrier id refuses (parity with the user value writer) and nothing is written', () => {
        signedIn()
        DBState.db = { ...DBState.db, connections: [{ id: REFRESH_ID, name: 'Crafted', provider: 'openai', key: 'CONN-KEY' }] } as unknown as Database
        expect(writeOAuthSlotValue(WRITER_SHAPED_ID, BINDING, 'oauth-refresh', 'X')).toBe('invalid')
        expect(($state.snapshot(db().connections) as unknown as Obj[])[0].key).toBe('CONN-KEY')
        expect(slotById(REFRESH_ID).key).toBe(VALUES.refresh)
        // The other carrier is not held by a connection and still takes its value.
        expect(writeOAuthSlotValue(WRITER_SHAPED_ID, BINDING, 'oauth-client-secret', 'OK')).toBeNull()
        expect(slotById(SECRET_ID).key).toBe('OK')
    })

    test('oauthWriteRefusal writes nothing and mints nothing', () => {
        signedIn()
        const before = JSON.stringify(snapshot())
        const list = db().utilityMcpServers
        expect(oauthWriteRefusal(WRITER_SHAPED_ID, BINDING)).toBeNull()
        expect(oauthWriteRefusal(WRITER_SHAPED_ID, { ...BINDING, at: 0 })).toBe('oauth')
        expect(JSON.stringify(snapshot())).toBe(before)
        expect(db().utilityMcpServers).toBe(list)
    })
})
