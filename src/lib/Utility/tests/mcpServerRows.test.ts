import { writable } from 'svelte/store'
import { describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

// The row helper reaches the OAuth store for its one shape predicate; that store's graph needs the reactive state module,
// which is replaced here as in the page suites (the helper itself reads no state).
vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { db: {} as unknown as Database },
    selectedCharID: writable(-1),
    selIdState: { selId: -1 },
}) as unknown as typeof import('src/ts/stores.svelte'))
import { language } from 'src/lang'
import type { ModelRefusalReason } from 'src/ts/process/mcp/library/mcpServerModel.svelte'
import type { McpServerRecord, Slot } from 'src/ts/process/mcp/library/mcpServerRecord'
import {
    cloned, WRITER_SHAPED, WRITER_SHAPED_ID, WRITER_SHAPED_STDIO,
} from 'src/ts/process/mcp/library/tests/mcpServerFixtures'
import { editChange, REFUSAL_TEXT_KEY, refusalText, rowRunState, type DraftSlot, type ServerDraft } from '../mcpServerRows'

// U2 to U5: the pure seam of the server pages.

function draftOf(record: McpServerRecord, over: Partial<ServerDraft> = {}): ServerDraft {
    const slots: DraftSlot[] = (record.secrets ?? []).map((slot) => ({
        slot: slot.slot, use: slot.use as DraftSlot['use'], ...(slot.header === undefined ? {} : { header: slot.header }),
    }))
    return {
        name: record.name,
        ...(record.kind === 'http' ? { url: record.http?.url } : { command: record.stdio?.command, args: [...(record.stdio?.args ?? [])], env: (record.stdio?.env ?? []).map(([k, v]): [string, string] => [k, v]) }),
        slots,
        ...over,
    }
}

describe('U2 declinedOnPage', () => {
    test('names the Ask again remedy, not a restart', () => {
        const text = language.utility.servers.declinedOnPage('First')
        expect(text).toContain('First')
        expect(text).toContain('Ask again')
        expect(text).not.toMatch(/restart/i)
    })
})

describe('U3 editChange', () => {
    test('no change is null', () => {
        expect(editChange(WRITER_SHAPED, draftOf(WRITER_SHAPED))).toBeNull()
        expect(editChange(WRITER_SHAPED_STDIO, draftOf(WRITER_SHAPED_STDIO))).toBeNull()
    })

    test('a name alone is a rename', () => {
        expect(editChange(WRITER_SHAPED, draftOf(WRITER_SHAPED, { name: 'Renamed' }))).toEqual({ reason: 'rename', change: { name: 'Renamed' } })
    })

    test('changed fields only: an http url edit carries the url and nothing else', () => {
        const result = editChange(WRITER_SHAPED, draftOf(WRITER_SHAPED, { url: 'https://other.invalid/mcp' }))
        expect(result).toEqual({ reason: 'user-edit', change: { url: 'https://other.invalid/mcp' } })
    })

    test('a name with another change is a user-edit carrying both', () => {
        const result = editChange(WRITER_SHAPED, draftOf(WRITER_SHAPED, { name: 'Renamed', url: 'https://other.invalid/mcp' }))
        expect(result).toEqual({ reason: 'user-edit', change: { name: 'Renamed', url: 'https://other.invalid/mcp' } })
    })

    test('stdio fields are compared one by one', () => {
        const base = draftOf(WRITER_SHAPED_STDIO)
        expect(editChange(WRITER_SHAPED_STDIO, { ...base, args: ['-y', 'other-server'] })).toEqual({ reason: 'user-edit', change: { args: ['-y', 'other-server'] } })
        expect(editChange(WRITER_SHAPED_STDIO, { ...base, command: 'node' })).toEqual({ reason: 'user-edit', change: { command: 'node' } })
        expect(editChange(WRITER_SHAPED_STDIO, { ...base, env: [['LOG_LEVEL', 'debug']] })).toEqual({ reason: 'user-edit', change: { env: [['LOG_LEVEL', 'debug']] } })
    })

    test('an untouched secret is absent, a typed value and Clear are present', () => {
        const base = draftOf(WRITER_SHAPED)
        expect(editChange(WRITER_SHAPED, base)).toBeNull()
        const typed = editChange(WRITER_SHAPED, { ...base, slots: base.slots.map((slot) => slot.slot === 'token' ? { ...slot, value: 'new-secret' } : slot) })
        expect(typed).toEqual({ reason: 'user-edit', change: { secretValues: { token: 'new-secret' } } })
        const cleared = editChange(WRITER_SHAPED, { ...base, slots: base.slots.map((slot) => slot.slot === 'token' ? { ...slot, value: '' } : slot) })
        expect(cleared).toEqual({ reason: 'user-edit', change: { secretValues: { token: '' } } })
    })

    test('a changed slot list is sent, an unchanged one is not, and oauth slots are ignored', () => {
        const withOauth = cloned(WRITER_SHAPED)
        withOauth.secrets = [
            ...(withOauth.secrets ?? []),
            { id: `mcp:${WRITER_SHAPED_ID}:oauth-refresh`, name: 'Docs server (oauth-refresh)', key: '', slot: 'oauth-refresh', use: 'oauth-refresh' },
        ]
        const base = draftOf(withOauth)
        expect(base.slots.map((slot) => slot.slot)).toEqual(['token', 'team', 'oauth-refresh'])
        const userOnly = { ...base, slots: base.slots.filter((slot) => slot.slot !== 'oauth-refresh') }
        expect(editChange(withOauth, userOnly)).toBeNull()
        const added: DraftSlot[] = [...userOnly.slots, { slot: 'extra', use: 'bearer' }]
        expect(editChange(withOauth, { ...userOnly, slots: added })).toEqual({
            reason: 'user-edit',
            change: { slots: [{ slot: 'token', use: 'bearer' }, { slot: 'team', use: 'header', header: 'X-Team' }, { slot: 'extra', use: 'bearer' }] },
        })
    })
})

describe('U4 rowRunState', () => {
    const slotOf = (record: McpServerRecord, name: string): Slot => (record.secrets ?? []).find((slot) => slot.slot === name)!
    const ctx = (over: Partial<Parameters<typeof rowRunState>[1]> = {}) => ({ desktop: true, lanAllowed: false, hasKey: () => true, ...over })

    test('a program server off the desktop is desktopOnly, on it ok', () => {
        expect(rowRunState(WRITER_SHAPED_STDIO, ctx({ desktop: false }))).toBe('desktopOnly')
        expect(rowRunState(WRITER_SHAPED_STDIO, ctx())).toBe('ok')
    })

    test('a slot with no key is needsSecret; a key held (even temporarily unavailable) is not flagged', () => {
        expect(rowRunState(WRITER_SHAPED, ctx({ hasKey: (slot: Slot) => slot.slot !== 'team' }))).toBe('needsSecret')
        expect(rowRunState(WRITER_SHAPED, ctx({ hasKey: () => true }))).toBe('ok')
        expect(rowRunState(WRITER_SHAPED_STDIO, ctx({ hasKey: () => false }))).toBe('needsSecret')
    })

    test('a private-address http URL needs LAN until allowed; https and loopback never do', () => {
        const lan = cloned(WRITER_SHAPED)
        lan.http = { url: 'http://192.168.1.2/mcp' }
        expect(rowRunState(lan, ctx())).toBe('needsLan')
        expect(rowRunState(lan, ctx({ lanAllowed: true }))).toBe('ok')
        const loop = cloned(WRITER_SHAPED)
        loop.http = { url: 'http://localhost:8080/mcp' }
        expect(rowRunState(loop, ctx())).toBe('ok')
        expect(rowRunState(WRITER_SHAPED, ctx())).toBe('ok')
    })

    test('sign-in state follows the refresh slot only when an oauth binding exists', () => {
        const signed = cloned(WRITER_SHAPED)
        signed.oauth = { url: 'https://as.invalid', clientId: 'c', tokenUrl: 'https://as.invalid/token', at: 1 }
        signed.secrets = [...(signed.secrets ?? []), { id: `mcp:${WRITER_SHAPED_ID}:oauth-refresh`, name: 'x', key: '', slot: 'oauth-refresh', use: 'oauth-refresh' }]
        const refreshKeyed = (held: boolean) => (slot: Slot) => slot.use === 'oauth-refresh' ? held : true
        expect(rowRunState(signed, ctx({ hasKey: refreshKeyed(false) }))).toBe('needsSignIn')
        expect(rowRunState(signed, ctx({ hasKey: refreshKeyed(true) }))).toBe('signedIn')
        const noRefreshSlot = cloned(signed)
        noRefreshSlot.secrets = (noRefreshSlot.secrets ?? []).filter((slot) => slot.use !== 'oauth-refresh')
        expect(rowRunState(noRefreshSlot, ctx())).toBe('needsSignIn')
        const noOauth = cloned(signed)
        delete noOauth.oauth
        expect(rowRunState(noOauth, ctx({ hasKey: refreshKeyed(false) }))).toBe('ok')
        expect(slotOf(signed, 'token').use).toBe('bearer')
    })
})

describe('U5 refusal text', () => {
    const reasons: ModelRefusalReason[] = [
        'restoring', 'read-only', 'list-unreadable', 'not-found', 'unreadable-entry', 'too-many', 'unpinned', 'unknown-slot', 'invalid',
        'changed', 'declined', 'reference-only', 'oauth', 'kind', 'name', 'url', 'not-admitted', 'command', 'args', 'env', 'slots',
        'slot-use', 'slot-name', 'slot-value', 'header', 'code-env', 'other-kind',
    ]

    test('the map covers exactly the model refusal reasons', () => {
        expect(Object.keys(REFUSAL_TEXT_KEY).sort()).toEqual([...reasons].sort())
    })

    test('declined shows nothing and every other reason has text', () => {
        expect(refusalText('declined')).toBeNull()
        for (const reason of reasons.filter((candidate) => candidate !== 'declined')) {
            const text = refusalText(reason)
            expect(typeof text, reason).toBe('string')
            expect(text, reason).not.toBe('')
        }
    })

    test('reference-only names the plain ${NAME} form and an unmapped reason falls back to the editor failure line', () => {
        expect(refusalText('reference-only')).toContain('${NAME}')
        expect(refusalText('oauth')).toBe(language.utility.servers.editor.failed)
        expect(refusalText('too-many')).toBe(language.utility.servers.refusal['too-many'])
    })
})

describe('M2-T8r oauthUsable (NM)', () => {
    const ctx = (over: Partial<Parameters<typeof rowRunState>[1]> = {}) => ({ desktop: true, lanAllowed: true, hasKey: () => true, ...over })
    const BOUND_URL = 'https://as.invalid/mcp'
    /** The shape a finished sign-in leaves: an oauth binding on the record's own address, the refresh slot, and no user key. */
    function bound(): McpServerRecord {
        const record = cloned(WRITER_SHAPED)
        record.http = { url: BOUND_URL }
        record.oauth = { url: BOUND_URL, clientId: 'c', tokenUrl: 'https://as.invalid/token', at: 1 }
        record.secrets = [{ id: `mcp:${WRITER_SHAPED_ID}:oauth-refresh`, name: 'x', key: '', slot: 'oauth-refresh', use: 'oauth-refresh' }]
        return record
    }

    test('an OAuth-bound server needs sign-in whatever its refresh slot holds, once OAuth is unusable', () => {
        expect(rowRunState(bound(), ctx())).toBe('signedIn')
        expect(rowRunState(bound(), ctx({ oauthUsable: false }))).toBe('needsSignIn')
        expect(rowRunState(bound(), ctx({ oauthUsable: true }))).toBe('signedIn')
    })

    test('a server that carries its own key is not OAuth-bound: it keeps its ordinary state', () => {
        const own = bound()
        own.secrets = [...(own.secrets ?? []), { id: `mcp:${WRITER_SHAPED_ID}:team`, name: 'x', key: '', slot: 'team', use: 'header', header: 'X-Team' }]
        expect(rowRunState(own, ctx({ oauthUsable: false }))).toBe('signedIn')
        const without = cloned(own)
        delete without.oauth
        expect(rowRunState(without, ctx({ oauthUsable: false }))).toBe('ok')
    })

    test('a binding on another address is not the bound shape', () => {
        const moved = bound()
        moved.http = { url: 'https://elsewhere.invalid/mcp' }
        expect(rowRunState(moved, ctx({ oauthUsable: false }))).toBe('signedIn')
    })

    test('guard: the default context is unchanged for a record with no binding', () => {
        expect(rowRunState(WRITER_SHAPED, ctx({ oauthUsable: false }))).toBe('ok')
    })
})
