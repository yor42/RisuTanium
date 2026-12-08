import { writable } from 'svelte/store'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../../storage/database.svelte'
import type { Obj } from '../../../../storage/tests/store2/codecFixtures'

vi.mock(import('../../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
    } as typeof import('../../../../stores.svelte')
})

const box = vi.hoisted(() => ({ restoring: false, readOnly: false }))
vi.mock('../../../../drive/restoreInProgress', () => ({ restoreInProgress: () => box.restoring }))
vi.mock('../../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: box.readOnly ? 'read-only' : 'store2' }) }))
vi.mock('../../../../skills/registry', () => ({ bundledFor: () => [] }))

import { DBState } from '../../../../stores.svelte'
import {
    addServerRecord, copyStarter, removeServerRecord, workspacesReferencing, writeServerRecord,
    type ModelResult, type ModelSeams,
} from '../mcpServerModel.svelte'
import type { McpServerRecord } from '../mcpServerRecord'
import { readServerStamp } from '../../runServerClients'
import {
    cloned, SLOT_KEY_CANARY, URL_CANARY, WRITER_SHAPED, WRITER_SHAPED_ID, WRITER_SHAPED_STDIO, WRITER_SHAPED_STDIO_ID,
} from './mcpServerFixtures'

// T1w, T46, T46g, T47 and T-ST: the record writers on the live database.

const REV_A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const REV_B = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
const NOW = 1700000000000

function seams(over: ModelSeams = {}): ModelSeams {
    return { newId: () => WRITER_SHAPED_ID, newRev: () => REV_B, now: () => NOW + 5, ...over }
}

function db(): Database {
    return DBState.db
}

function reset(): void {
    DBState.db = {} as unknown as Database
    box.restoring = false
    box.readOnly = false
}

function seed(...records: unknown[]): void {
    DBState.db = { utilityMcpServers: records } as unknown as Database
}

function list(): Obj[] {
    return $state.snapshot(db().utilityMcpServers) as unknown as Obj[]
}

function stored(index = 0): Obj {
    return list()[index]
}

function liveList(): unknown[] {
    return db().utilityMcpServers as unknown as unknown[]
}

function reason(result: ModelResult | { ok: boolean, reason?: string }): string {
    return result.ok ? 'ok' : (result as { reason: string }).reason
}

function slots(index = 0): Obj[] {
    return stored(index).secrets as Obj[]
}

beforeEach(() => reset())

describe('T1w the writer output is the fixture the other tests use', () => {
    test('an http record built by the writer deep-equals WRITER_SHAPED', () => {
        const result = addServerRecord({
            kind: 'http', name: 'Docs server', url: URL_CANARY,
            slots: [{ slot: 'token', use: 'bearer' }, { slot: 'team', use: 'header', header: 'X-Team' }],
            secretValues: { token: SLOT_KEY_CANARY },
        }, { newId: () => WRITER_SHAPED_ID, newRev: () => WRITER_SHAPED.rev, now: () => NOW })
        expect(reason(result)).toBe('ok')
        expect(list()).toStrictEqual([WRITER_SHAPED])
    })

    test('a stdio record built by the writer deep-equals WRITER_SHAPED_STDIO apart from the starter and the update time', () => {
        const result = addServerRecord({
            kind: 'stdio', name: 'Local files', command: 'npx', args: ['-y', 'some-server'], env: [['LOG_LEVEL', 'info']],
            slots: [{ slot: 'API_TOKEN', use: 'env' }],
        }, { newId: () => WRITER_SHAPED_STDIO_ID, newRev: () => WRITER_SHAPED_STDIO.rev, now: () => NOW })
        expect(reason(result)).toBe('ok')
        // The starter id comes from copying a starter, and the fixture's later update time is a hand-added difference.
        const expected: Record<string, unknown> = { ...cloned(WRITER_SHAPED_STDIO), updatedAt: NOW }
        delete expected.starter
        expect(list()).toStrictEqual([expected])
    })
})

describe('T46 the rev matrix and the write order', () => {
    function seedHttp(extra: Record<string, unknown> = {}): void {
        seed({ ...cloned(WRITER_SHAPED), rev: REV_A, ...extra })
    }

    test('a user edit of each definition field mints rev', () => {
        seedHttp()
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { url: 'https://other.invalid/mcp' }, 'user-edit', seams()))).toBe('ok')
        expect(stored().rev).toBe(REV_B)
        expect((stored().http as Obj).url).toBe('https://other.invalid/mcp')
        for (const edit of [
            { slots: [{ slot: 'token', use: 'bearer' as const }] },
            { slots: [{ slot: 'token', use: 'bearer' as const }, { slot: 'team', use: 'header' as const, header: 'X-Other' }] },
            { slots: [{ slot: 'token', use: 'bearer' as const }, { slot: 'team', use: 'header' as const, header: 'X-Team' }, { slot: 'extra', use: 'header' as const, header: 'X-Extra' }] },
        ]) {
            seedHttp()
            expect(reason(writeServerRecord(WRITER_SHAPED_ID, edit, 'user-edit', seams())), JSON.stringify(edit)).toBe('ok')
            expect(stored().rev, JSON.stringify(edit)).toBe(REV_B)
        }
        seed({ ...cloned(WRITER_SHAPED_STDIO), rev: REV_A })
        for (const edit of [{ command: 'node' }, { args: ['-y', 'other'] }, { env: [['LOG_LEVEL', 'debug']] as [string, string][] }]) {
            seed({ ...cloned(WRITER_SHAPED_STDIO), rev: REV_A })
            expect(reason(writeServerRecord(WRITER_SHAPED_STDIO_ID, edit, 'user-edit', seams())), JSON.stringify(edit)).toBe('ok')
            expect(stored().rev, JSON.stringify(edit)).toBe(REV_B)
        }
    })

    test('entering, re-entering or clearing a secret value mints rev', () => {
        for (const value of ['new-value', SLOT_KEY_CANARY, '']) {
            seedHttp()
            expect(reason(writeServerRecord(WRITER_SHAPED_ID, { secretValues: { token: value } }, 'user-edit', seams()))).toBe('ok')
            expect(stored().rev, value).toBe(REV_B)
            expect(slots()[0].key).toBe(value)
        }
    })

    test('a same-value definition edit and a name-only edit do not mint rev', () => {
        seedHttp()
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { url: URL_CANARY }, 'user-edit', seams()))).toBe('ok')
        expect(stored().rev).toBe(REV_A)
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { name: 'Renamed' }, 'user-edit', seams()))).toBe('ok')
        expect(stored().rev).toBe(REV_A)
        expect(stored().name).toBe('Renamed')
        expect(slots().map(slot => slot.name)).toEqual(['Renamed (token)', 'Renamed (team)'])
        expect(stored().updatedAt).toBe(NOW + 5)
    })

    test('rename, oauth-write, sign-out and the key-material reasons never mint rev', () => {
        seedHttp()
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { name: 'Other name' }, 'rename', seams()))).toBe('ok')
        expect(stored().rev).toBe(REV_A)
        expect(slots().map(slot => slot.name)).toEqual(['Other name (token)', 'Other name (team)'])
        const oauth = { url: URL_CANARY, clientId: 'c', tokenUrl: 'https://auth.invalid/t', at: 7 }
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { oauth, values: { refresh: 'r1', clientSecret: '' } }, 'oauth-write', seams()))).toBe('ok')
        expect(stored().rev).toBe(REV_A)
        expect(stored().oauth).toEqual(oauth)
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, {}, 'sign-out', seams()))).toBe('ok')
        expect(stored().rev).toBe(REV_A)
        expect(Object.hasOwn(stored(), 'oauth')).toBe(false)
        const carrierId = `mcp:${WRITER_SHAPED_ID}:token`
        for (const reasonName of ['wrap-swap', 'restore-apply', 'boot-wrap'] as const) {
            expect(reason(writeServerRecord(WRITER_SHAPED_ID, { carrierId, key: `k-${reasonName}`, keyWrapped: `w-${reasonName}` }, reasonName, seams()))).toBe('ok')
            expect(stored().rev).toBe(REV_A)
            expect(slots()[0]).toMatchObject({ key: `k-${reasonName}`, keyWrapped: `w-${reasonName}` })
        }
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { carrierId, key: 'plain' }, 'boot-wrap', seams()))).toBe('ok')
        expect(Object.hasOwn(slots()[0], 'keyWrapped')).toBe(false)
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { carrierId: 'mcp:x:y', key: 'k' }, 'wrap-swap', seams()))).toBe('unknown-slot')
        // An in-place write on a slot (the later vault path) is not a record write at all.
        ;(db().utilityMcpServers as unknown as McpServerRecord[])[0].secrets![0].key = 'in-place'
        expect(stored().rev).toBe(REV_A)
    })

    test('a URL edit clears oauth and the OAuth slots; any other edit keeps them', () => {
        // The reserved oauth object and the OAuth-use slots are added by hand: no S1 writer produces them.
        const handOauth = { url: 'https://auth.invalid/', clientId: 'c', tokenUrl: 'https://auth.invalid/t', at: 3 }
        const handSlots = [
            { id: `mcp:${WRITER_SHAPED_ID}:rt`, name: 'Docs server (rt)', key: 'r', slot: 'rt', use: 'oauth-refresh' },
            { id: `mcp:${WRITER_SHAPED_ID}:cs`, name: 'Docs server (cs)', key: 'c', slot: 'cs', use: 'oauth-client-secret' },
        ]
        const seeded = (): void => seed({ ...cloned(WRITER_SHAPED), oauth: handOauth, secrets: [...cloned(WRITER_SHAPED.secrets!), ...handSlots] })
        seeded()
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { name: 'N2' }, 'user-edit', seams()))).toBe('ok')
        expect(stored().oauth).toEqual(handOauth)
        expect(slots().map(slot => slot.slot)).toEqual(['token', 'team', 'rt', 'cs'])
        seeded()
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { slots: [{ slot: 'token', use: 'bearer' }] }, 'user-edit', seams()))).toBe('ok')
        expect(stored().oauth).toEqual(handOauth)
        expect(slots().map(slot => slot.slot)).toEqual(['token', 'rt', 'cs'])
        seeded()
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { url: URL_CANARY }, 'user-edit', seams()))).toBe('ok')
        expect(stored().oauth).toEqual(handOauth)
        seeded()
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { url: 'https://moved.invalid/mcp' }, 'user-edit', seams()))).toBe('ok')
        expect(Object.hasOwn(stored(), 'oauth')).toBe(false)
        expect(slots().map(slot => slot.slot)).toEqual(['token', 'team'])
        seeded()
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, {}, 'sign-out', seams()))).toBe('ok')
        expect(slots().map(slot => slot.slot)).toEqual(['token', 'team'])
    })

    test('write order: a secretValues-only edit commits a new array and a new record, then writes onto the live new slot', () => {
        seedHttp()
        const oldArray = liveList()
        const oldRecord = oldArray[0] as McpServerRecord
        const oldSlot = oldRecord.secrets![0]
        const oldKey = oldSlot.key
        expect(oldKey).toBe(SLOT_KEY_CANARY)
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { secretValues: { token: 'fresh-key' } }, 'user-edit', seams()))).toBe('ok')
        expect(liveList()).not.toBe(oldArray)
        expect(liveList()[0]).not.toBe(oldRecord)
        expect(oldSlot.key).toBe(oldKey)
        expect(oldRecord.secrets![0].key).toBe(SLOT_KEY_CANARY)
        expect(oldRecord.rev).toBe(REV_A)
        expect(slots()[0].key).toBe('fresh-key')
        expect(stored().rev).toBe(REV_B)
        expect(Object.hasOwn(slots()[0], 'keyWrapped')).toBe(false)
    })

    test('a secret value for an unknown slot, an OAuth slot or an oversized value is refused with the list unchanged', () => {
        seedHttp()
        const before = JSON.stringify(list())
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { secretValues: { nope: 'x' } }, 'user-edit', seams()))).toBe('unknown-slot')
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { secretValues: { token: 'x'.repeat(8193) } }, 'user-edit', seams()))).toBe('slot-value')
        expect(JSON.stringify(list())).toBe(before)
    })
})

describe('T46g writer refusals, forward keys and remove by identity', () => {
    const REFUSALS = ['restoring', 'read-only'] as const

    test('restoring and read-only refuse add, copy, write and remove with the list unchanged', async () => {
        seed(cloned(WRITER_SHAPED))
        const before = JSON.stringify(list())
        for (const flag of REFUSALS) {
            box.restoring = false
            box.readOnly = false
            box[flag === 'restoring' ? 'restoring' : 'readOnly'] = true
            const expected = flag
            expect(reason(addServerRecord({ kind: 'http', name: 'X', url: URL_CANARY }, seams())), 'add').toBe(expected)
            expect(reason(copyStarter('deepwiki', seams())), 'copy').toBe(expected)
            expect(reason(writeServerRecord(WRITER_SHAPED_ID, { name: 'Y' }, 'rename', seams())), 'write').toBe(expected)
            const confirm = vi.fn(async () => true)
            expect(reason(await removeServerRecord(liveList()[0], confirm)), 'remove').toBe(expected)
            expect(confirm).not.toHaveBeenCalled()
        }
        expect(JSON.stringify(list())).toBe(before)
    })

    test('a restore that starts during the remove confirm refuses the write', async () => {
        seed(cloned(WRITER_SHAPED))
        const before = JSON.stringify(list())
        const result = await removeServerRecord(liveList()[0], async () => {
            box.restoring = true
            return true
        })
        expect(reason(result)).toBe('restoring')
        expect(JSON.stringify(list())).toBe(before)
    })

    test('a non-array container is refused by every writer and never replaced', async () => {
        for (const container of [{ v: 9 }, 'x', null, 5]) {
            DBState.db = { utilityMcpServers: container } as unknown as Database
            const confirm = vi.fn(async () => true)
            expect(reason(addServerRecord({ kind: 'http', name: 'X', url: URL_CANARY }, seams()))).toBe('list-unreadable')
            expect(reason(copyStarter('deepwiki', seams()))).toBe('list-unreadable')
            expect(reason(writeServerRecord(WRITER_SHAPED_ID, { name: 'Y' }, 'rename', seams()))).toBe('list-unreadable')
            expect(reason(await removeServerRecord({}, confirm))).toBe('list-unreadable')
            expect(confirm).not.toHaveBeenCalled()
            expect($state.snapshot(db().utilityMcpServers)).toEqual(container)
        }
    })

    test('not-found, an unreadable record, an unknown nested key and a duplicated id refuse and change nothing', () => {
        seed(cloned(WRITER_SHAPED))
        expect(reason(writeServerRecord('absent', { name: 'Y' }, 'rename', seams()))).toBe('not-found')
        // The v 2 record and the nested unknown key are hand-added: no S1 writer produces either.
        const cases: [string, unknown[]][] = [
            ['v 2', [{ ...cloned(WRITER_SHAPED), v: 2 }]],
            ['nested unknown key', [{ ...cloned(WRITER_SHAPED), http: { url: URL_CANARY, extra: 1 } }]],
            ['two readable holders', [cloned(WRITER_SHAPED), cloned(WRITER_SHAPED)]],
            ['readable and v 2 sharing an id', [cloned(WRITER_SHAPED), { ...cloned(WRITER_SHAPED), v: 2 }]],
            ['v 2 first, readable second', [{ ...cloned(WRITER_SHAPED), v: 2 }, cloned(WRITER_SHAPED)]],
        ]
        for (const [label, records] of cases) {
            seed(...records)
            const before = JSON.stringify(list())
            for (const [name, outcome] of [
                ['rename', writeServerRecord(WRITER_SHAPED_ID, { name: 'Y' }, 'rename', seams())],
                ['user-edit', writeServerRecord(WRITER_SHAPED_ID, { name: 'Y' }, 'user-edit', seams())],
                ['sign-out', writeServerRecord(WRITER_SHAPED_ID, {}, 'sign-out', seams())],
            ] as const) {
                expect(reason(outcome), `${label} ${name}`).toBe('unreadable-entry')
            }
            expect(JSON.stringify(list()), label).toBe(before)
        }
    })

    test('a user edit carrying the other kind\'s fields is refused and the list is unchanged', () => {
        seed(cloned(WRITER_SHAPED), cloned(WRITER_SHAPED_STDIO))
        const before = JSON.stringify(list())
        expect(reason(writeServerRecord(WRITER_SHAPED_STDIO_ID, { url: 'https://x.invalid/mcp' }, 'user-edit', seams()))).toBe('other-kind')
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { command: 'node' }, 'user-edit', seams()))).toBe('other-kind')
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { args: [] }, 'user-edit', seams()))).toBe('other-kind')
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { env: [] }, 'user-edit', seams()))).toBe('other-kind')
        expect(JSON.stringify(list())).toBe(before)
    })

    test('unknown top-level keys, starter, createdAt and oauth survive a name-only edit, a rename and a non-URL edit; a kept slot keeps its key', () => {
        // The newer-build key and the reserved oauth object are hand-added: no S1 writer produces them.
        const future = { n: [1, { deep: true }] }
        const oauth = { url: 'https://auth.invalid/', clientId: 'c', tokenUrl: 'https://auth.invalid/t', at: 3 }
        const seeded = (): void => seed({ ...cloned(WRITER_SHAPED), futureKey: future, starter: 'deepwiki', oauth, createdAt: 111 })
        const survive = (): void => {
            expect(stored().futureKey).toEqual(future)
            expect(stored().starter).toBe('deepwiki')
            expect(stored().createdAt).toBe(111)
            expect(stored().oauth).toEqual(oauth)
            expect(slots()[0].key).toBe(SLOT_KEY_CANARY)
        }
        seeded()
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { name: 'Renamed' }, 'user-edit', seams()))).toBe('ok')
        survive()
        seeded()
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { name: 'Renamed' }, 'rename', seams()))).toBe('ok')
        survive()
        seeded()
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { slots: [{ slot: 'token', use: 'bearer' }, { slot: 'team', use: 'header', header: 'X-Team' }, { slot: 'more', use: 'header', header: 'X-More' }] }, 'user-edit', seams()))).toBe('ok')
        survive()
        expect(slots()).toHaveLength(3)
        seeded()
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, {}, 'sign-out', seams()))).toBe('ok')
        expect(stored().futureKey).toEqual(future)
    })

    test('a URL edit whose slot list reuses an OAuth slot name does not carry the OAuth secret into a user slot', () => {
        // The OAuth-use slot is hand-added: no S1 writer produces it.
        const oauthSecret = 'REFRESH-TOKEN-SECRET'
        const oauthSlot = { id: `mcp:${WRITER_SHAPED_ID}:refresh`, name: 'Docs server (refresh)', key: oauthSecret, slot: 'refresh', use: 'oauth-refresh' }
        seed({ ...cloned(WRITER_SHAPED), secrets: [...cloned(WRITER_SHAPED.secrets!), oauthSlot] })
        const outcome = writeServerRecord(WRITER_SHAPED_ID, {
            url: 'https://other-host.invalid/mcp',
            slots: [{ slot: 'refresh', use: 'header', header: 'X-Leak' }],
        }, 'user-edit', seams())
        expect(reason(outcome)).toBe('ok')
        expect(JSON.stringify(list())).not.toContain(oauthSecret)
        expect(slots()).toEqual([{ id: `mcp:${WRITER_SHAPED_ID}:refresh`, name: 'Docs server (refresh)', key: '', slot: 'refresh', use: 'header', header: 'X-Leak' }])
    })

    test('a typed secret value lands only on the committed record, never on an unreadable neighbour holding the same slot id', () => {
        // The v 2 neighbour and its colliding slot id are hand-added: no S1 writer produces either.
        const neighbour = {
            v: 2, id: 'other', kind: 'http', name: 'Newer', http: { url: 'https://newer.invalid/mcp' },
            secrets: [{ id: `mcp:${WRITER_SHAPED_ID}:token`, name: 'Newer (token)', key: 'NEIGHBOUR-KEY', keyWrapped: 'NEIGHBOUR-WRAPPED', slot: 'token', use: 'bearer' }],
            rev: REV_A, createdAt: 1, updatedAt: 1,
        }
        seed(neighbour, cloned(WRITER_SHAPED))
        const before = cloned(list()[0])
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { secretValues: { token: 'NEW-VALUE' } }, 'user-edit', seams()))).toBe('ok')
        expect(list()[0]).toStrictEqual(before)
        expect(list()[0]).toStrictEqual(neighbour)
        expect(slots(1)[0].key).toBe('NEW-VALUE')
        expect(stored(1).rev).toBe(REV_B)
    })

    test('a new record\'s typed value lands on the appended record, not on an unreadable neighbour holding the same slot id', () => {
        const neighbour = {
            v: 2, id: 'other', kind: 'http', name: 'Newer', http: { url: 'https://newer.invalid/mcp' },
            secrets: [{ id: `mcp:${WRITER_SHAPED_ID}:token`, name: 'Newer (token)', key: 'NEIGHBOUR-KEY', slot: 'token', use: 'bearer' }],
            rev: REV_A, createdAt: 1, updatedAt: 1,
        }
        seed(neighbour)
        const result = addServerRecord({
            kind: 'http', name: 'Docs server', url: URL_CANARY, slots: [{ slot: 'token', use: 'bearer' }], secretValues: { token: 'NEW-VALUE' },
        }, seams())
        expect(reason(result)).toBe('ok')
        expect(list()[0]).toStrictEqual(neighbour)
        expect(slots(1)[0].key).toBe('NEW-VALUE')
    })

    test('add and copy keep an unreadable neighbour as the same object', () => {
        seed({ ...cloned(WRITER_SHAPED), v: 2 })
        const neighbour = liveList()[0]
        expect(reason(addServerRecord({ kind: 'http', name: 'X', url: URL_CANARY }, seams({ newId: () => 'new-one' })))).toBe('ok')
        expect(liveList()).toHaveLength(2)
        expect(liveList()[0]).toBe(neighbour)
        expect(reason(copyStarter('deepwiki', seams({ newId: () => 'new-two' })))).toBe('ok')
        expect(liveList()).toHaveLength(3)
        expect(liveList()[0]).toBe(neighbour)
    })

    test('the validation set refuses a code-env secret, an OAuth use, an unadmitted URL and a malformed slot list on add', () => {
        expect(reason(addServerRecord({ kind: 'stdio', name: 'X', command: 'npx', slots: [{ slot: 'PATH', use: 'env' }] }, seams()))).toBe('code-env')
        expect(reason(addServerRecord({ kind: 'http', name: 'X', url: URL_CANARY, slots: [{ slot: 'rt', use: 'oauth-refresh' }] }, seams()))).toBe('slot-use')
        expect(reason(addServerRecord({ kind: 'http', name: 'X', url: 'http://public.example/mcp' }, seams()))).toBe('not-admitted')
        expect(reason(addServerRecord({ kind: 'http', name: 'X', url: 'https://u:p@x.invalid/' }, seams()))).toBe('not-admitted')
        expect(reason(addServerRecord({ kind: 'http', name: 'X', url: URL_CANARY, command: 'x' }, seams()))).toBe('other-kind')
        expect(reason(addServerRecord({ kind: 'http', name: '', url: URL_CANARY }, seams()))).toBe('name')
        // The result must read back: a duplicated header name is rejected by the reader, so the writer never commits it.
        expect(reason(addServerRecord({ kind: 'http', name: 'X', url: URL_CANARY, slots: [{ slot: 'a', use: 'header', header: 'X-A' }, { slot: 'b', use: 'header', header: 'x-a' }] }, seams()))).toBe('invalid')
        expect(db().utilityMcpServers).toBeUndefined()
    })

    test('an id that already exists and the 65th record are refused', () => {
        seed(cloned(WRITER_SHAPED))
        expect(reason(addServerRecord({ kind: 'http', name: 'X', url: URL_CANARY }, seams()))).toBe('invalid')
        seed(...Array.from({ length: 64 }, (_, i) => ({ ...cloned(WRITER_SHAPED), id: `s${i}`, secrets: [] })))
        expect(reason(addServerRecord({ kind: 'http', name: 'X', url: URL_CANARY }, seams({ newId: () => 'extra' })))).toBe('too-many')
    })

    test('remove deletes an unreadable record, an idless entry and one of two duplicates, each by identity, others untouched', async () => {
        const yes = async (): Promise<boolean> => true
        const other = { ...cloned(WRITER_SHAPED), id: 'other-id', secrets: [] }
        // A v 2 record and an entry with no id are hand-added: no S1 writer produces either.
        seed({ ...cloned(WRITER_SHAPED), v: 2 }, other, { junk: true })
        const [v2, keep, idless] = liveList()
        expect(reason(await removeServerRecord(v2, yes))).toBe('ok')
        expect(liveList()).toHaveLength(2)
        expect(liveList()[0]).toBe(keep)
        expect(reason(await removeServerRecord(idless, yes))).toBe('ok')
        expect(liveList()).toHaveLength(1)
        expect(liveList()[0]).toBe(keep)
        seed(cloned(WRITER_SHAPED), cloned(WRITER_SHAPED))
        const [first, second] = liveList()
        expect(reason(await removeServerRecord(second, yes))).toBe('ok')
        expect(liveList()).toHaveLength(1)
        expect(liveList()[0]).toBe(first)
    })

    test('a copy of the entry answers changed and a declined confirm writes nothing', async () => {
        seed(cloned(WRITER_SHAPED))
        const before = JSON.stringify(list())
        expect(reason(await removeServerRecord(cloned(list()[0]), async () => true))).toBe('changed')
        expect(reason(await removeServerRecord(liveList()[0], async () => false))).toBe('declined')
        expect(JSON.stringify(list())).toBe(before)
    })

    test('T10m a user edit that moves rev, a typed re-entry and a removal bump the server\'s stamp; a rename, an oauth-write and a refused write do not; a sign-out does', async () => {
        seed(cloned(WRITER_SHAPED))
        const epoch = () => readServerStamp(WRITER_SHAPED_ID, 'w').epoch

        const start = epoch()
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { name: 'Other name' }, 'rename', seams()))).toBe('ok')
        const oauth = { url: URL_CANARY, clientId: 'c', tokenUrl: 'https://auth.invalid/t', at: 7 }
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { oauth, values: { refresh: 'r', clientSecret: 's' } }, 'oauth-write', seams({ newRev: () => REV_A })))).toBe('ok')
        expect(epoch()).toBe(start)
        expect(reason(writeServerRecord('absent', { name: 'Y' }, 'rename', seams()))).toBe('not-found')
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { url: 'ftp://nope.invalid/' }, 'user-edit', seams()))).not.toBe('ok')
        expect(epoch()).toBe(start)

        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { url: 'https://moved.invalid/mcp' }, 'user-edit', seams({ newRev: () => REV_B })))).toBe('ok')
        expect(epoch()).toBe(start + 1)

        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { secretValues: { token: 'typed-again' } }, 'user-edit', seams({ newRev: () => REV_A })))).toBe('ok')
        expect(epoch()).toBe(start + 2)

        expect(reason(await removeServerRecord(liveList()[0], async () => true))).toBe('ok')
        expect(epoch()).toBe(start + 3)

        seed(cloned(WRITER_SHAPED))
        expect(reason(await removeServerRecord(liveList()[0], async () => false))).toBe('declined')
        expect(epoch()).toBe(start + 3)

        // A sign-out keeps rev and still ends the server for a running reply.
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, {}, 'sign-out', seams({ newRev: () => REV_A })))).toBe('ok')
        expect(epoch()).toBe(start + 4)
    })

    test('the list that changed during the confirm deletes the right record or none', async () => {
        seed(cloned(WRITER_SHAPED), { ...cloned(WRITER_SHAPED), id: 'two', secrets: [] })
        const target = liveList()[1]
        const result = await removeServerRecord(target, async () => {
            DBState.db.utilityMcpServers = [liveList()[1] as McpServerRecord, liveList()[0] as McpServerRecord]
            return true
        })
        expect(reason(result)).toBe('ok')
        expect(list().map(record => record.id)).toEqual([WRITER_SHAPED_ID])
        const gone = await removeServerRecord(target, async () => {
            DBState.db.utilityMcpServers = []
            return true
        })
        expect(reason(gone)).toBe('changed')
    })

    test('the confirm names the workspaces that hold a reference; nothing cascades', async () => {
        seed(cloned(WRITER_SHAPED))
        const ref = { id: WRITER_SHAPED_ID, hash: 'a'.repeat(64), at: 1 }
        DBState.db.utilityWorkspaces = [
            { id: 'w1', name: 'One', createdAt: 1, files: [], config: { v: 1, enabledMcp: [ref] } },
            { id: 'w2', name: 'Two', createdAt: 1, files: [], config: { v: 1, enabledMcp: [] } },
            { id: 'w3', name: 'Three', createdAt: 1, files: [], config: { v: 1, enabledMcp: 'x' } },
            { id: 'w4', name: 'Four', createdAt: 1, files: [] },
        ] as unknown as Database['utilityWorkspaces']
        expect(workspacesReferencing(WRITER_SHAPED_ID)).toEqual([{ id: 'w1', name: 'One' }])
        let seen: unknown
        expect(reason(await removeServerRecord(liveList()[0], async info => {
            seen = info.referencing
            return true
        }))).toBe('ok')
        expect(seen).toEqual([{ id: 'w1', name: 'One' }])
        expect(($state.snapshot(db().utilityWorkspaces) as unknown as Obj[])[0].config).toEqual({ v: 1, enabledMcp: [ref] })
    })
})

describe('T47 code-selecting environment names as secrets', () => {
    function addEnv(name: string): string {
        reset()
        return reason(addServerRecord({ kind: 'stdio', name: 'X', command: 'npx', slots: [{ slot: name, use: 'env' }] }, seams()))
    }

    test('the model refuses them in any case and keeps the list untouched', () => {
        for (const name of ['PATH', 'Path', 'ld_preload', 'LD_LIBRARY_PATH', 'npm_config_registry', 'SystemRoot', 'Deno_Dir', 'NODE_OPTIONS', 'PYTHONPATH']) {
            expect(addEnv(name), name).toBe('code-env')
            expect(db().utilityMcpServers, name).toBeUndefined()
        }
    })

    test('it accepts real credentials that only look similar, and the same names as plain env', () => {
        for (const name of ['NODE_AUTH_TOKEN', 'DENO_AUTH_TOKENS', 'GOOGLE_API_KEY', 'API_TOKEN']) {
            expect(addEnv(name), name).toBe('ok')
        }
        reset()
        expect(reason(addServerRecord({ kind: 'stdio', name: 'X', command: 'npx', env: [['PATH', '/x'], ['NODE_OPTIONS', '--y']] }, seams()))).toBe('ok')
    })

    test('a user edit refuses them too', () => {
        seed(cloned(WRITER_SHAPED_STDIO))
        expect(reason(writeServerRecord(WRITER_SHAPED_STDIO_ID, { slots: [{ slot: 'Path', use: 'env' }] }, 'user-edit', seams()))).toBe('code-env')
        expect(slots().map(slot => slot.slot)).toEqual(['API_TOKEN'])
    })
})

describe('T-ST starters', () => {
    test('DeepWiki copies into an ordinary record with its starter id and a fresh rev', () => {
        const result = copyStarter('deepwiki', seams({ newId: () => 'dw', newRev: () => REV_A }))
        expect(reason(result)).toBe('ok')
        expect(list()).toStrictEqual([{
            v: 1, id: 'dw', kind: 'http', name: 'DeepWiki', http: { url: 'https://mcp.deepwiki.com/mcp' },
            rev: REV_A, starter: 'deepwiki', createdAt: NOW + 5, updatedAt: NOW + 5,
        }])
    })

    test('the filesystem starter copies with the pinned version and the folder, and an unknown starter is not found', () => {
        expect(reason(copyStarter('nope', seams()))).toBe('not-found')
        expect(db().utilityMcpServers).toBeUndefined()
        expect(reason(copyStarter('filesystem', { ...seams(), folder: '/srv/data' }))).toBe('ok')
        const stdio = stored().stdio as { command: string, args: string[] }
        expect(stdio.command).toBe('npx')
        expect(stdio.args).toEqual(['-y', '@modelcontextprotocol/server-filesystem@2.4.2', '/srv/data'])
        expect(stored().starter).toBe('filesystem')
    })
})

describe('T-R a value that is only ${NAME} references is refused before the commit', () => {
    // regression reproducer: before S2a the writer stored a reference-only value in the slot
    test('a reference-only value gives reference-only with the list and rev unchanged; a mixed value is accepted', () => {
        seed({ ...cloned(WRITER_SHAPED), rev: REV_A })
        const before = JSON.stringify(list())
        const listBefore = liveList()
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { secretValues: { token: '${MY_KEY}' } }, 'user-edit', seams()))).toBe('reference-only')
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { secretValues: { token: '${A}\n${B}' } }, 'user-edit', seams()))).toBe('reference-only')
        expect(JSON.stringify(list())).toBe(before)
        expect(liveList()).toBe(listBefore)
        expect(stored().rev).toBe(REV_A)
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { secretValues: { token: 'Bearer ${MY_KEY}' } }, 'user-edit', seams()))).toBe('ok')
        expect(slots()[0].key).toBe('Bearer ${MY_KEY}')
        expect(stored().rev).toBe(REV_B)
    })

    test('an add with a reference-only value commits nothing', () => {
        expect(reason(addServerRecord({
            kind: 'http', name: 'Docs server', url: URL_CANARY, slots: [{ slot: 'token', use: 'bearer' }], secretValues: { token: '${MY_KEY}' },
        }, seams()))).toBe('reference-only')
        expect(db().utilityMcpServers).toBeUndefined()
    })

    // compatibility guard: a clear is never a reference, so it still passes
    test('a clear is still accepted', () => {
        seed({ ...cloned(WRITER_SHAPED), rev: REV_A })
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { secretValues: { token: '' } }, 'user-edit', seams()))).toBe('ok')
        expect(slots()[0].key).toBe('')
    })
})

describe('T-C a carrier id a connection holds is refused before the commit', () => {
    // A connection with a crafted `mcp:` id is hand-added: every connection writer mints `conn-<n>`.
    const CRAFTED_ID = `mcp:${WRITER_SHAPED_ID}:token`
    const crafted = { id: CRAFTED_ID, name: 'Crafted', provider: 'openai', key: 'CONN-KEY' }

    function seedWithConnection(): void {
        DBState.db = { utilityMcpServers: [{ ...cloned(WRITER_SHAPED), rev: REV_A }], connections: [{ ...crafted }] } as unknown as Database
    }

    function connection(): Obj {
        return $state.snapshot((db() as unknown as { connections: Obj[] }).connections)[0]
    }

    test('a typed value and a clear give invalid, and the connection and the record are unchanged', () => {
        seedWithConnection()
        const before = JSON.stringify(list())
        const listBefore = liveList()
        for (const value of ['typed', '']) {
            expect(reason(writeServerRecord(WRITER_SHAPED_ID, { secretValues: { token: value } }, 'user-edit', seams())), JSON.stringify(value)).toBe('invalid')
        }
        expect(connection()).toStrictEqual(crafted)
        expect(JSON.stringify(list())).toBe(before)
        expect(liveList()).toBe(listBefore)
        expect(stored().rev).toBe(REV_A)
    })

    test('an add whose slot id a connection holds commits nothing', () => {
        DBState.db = { connections: [{ ...crafted }] } as unknown as Database
        expect(reason(addServerRecord({
            kind: 'http', name: 'Docs server', url: URL_CANARY, slots: [{ slot: 'token', use: 'bearer' }], secretValues: { token: 'typed' },
        }, seams()))).toBe('invalid')
        expect(db().utilityMcpServers).toBeUndefined()
        expect(connection()).toStrictEqual(crafted)
    })

    test('a typed value for a slot no connection holds is still written', () => {
        seedWithConnection()
        expect(reason(writeServerRecord(WRITER_SHAPED_ID, { secretValues: { team: 'typed' } }, 'user-edit', seams()))).toBe('ok')
        expect(slots()[1].key).toBe('typed')
        expect(connection()).toStrictEqual(crafted)
    })
})
