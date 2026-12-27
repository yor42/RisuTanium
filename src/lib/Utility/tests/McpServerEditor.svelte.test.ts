// @vitest-environment jsdom

/**
 * The MCP server editor: secrets, rename, LAN consent before sign-in, the stored-record rule, the LAN toggle and sign out.
 * (NM) = new-behaviour test on new code; (CG) = compatibility guard.
 *
 * REAL: the editor, the record model and its writers (records are writer output; a "newer" record is writer output plus a
 * labelled hand edit), the row helper, the LAN consent store and the private-network setting over an in-memory byte store,
 * `signOutServer`. MOCKED: `DBState` (a `$state` object), the dialogs, `signInServer` (its own tests cover the flow),
 * `stdioSpawnRefusal`, the restore and storage-mode guards, and the re-entry state of the key vault (`keyAccess`).
 */
import { writable } from 'svelte/store'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { KeyCarrier } from 'src/ts/connections/keyVaultStore.svelte'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'

const h = vi.hoisted(() => ({
    confirm: vi.fn(async (_message: string) => true),
    signIn: vi.fn(async (_id: string) => ({ ok: true as const })),
    refusal: null as string | null,
    reentry: new Set<string>(),
    store: null as unknown as MemoryByteStore,
    order: [] as string[],
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selectedCharID: writable(-1), selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/alert', () => ({ alertConfirm: h.confirm, alertNormal: vi.fn(), alertInput: vi.fn(), alertSelect: vi.fn() }))
vi.mock('src/ts/process/mcp/library/mcpOAuthSignIn', () => ({ signInServer: h.signIn }))
vi.mock('src/ts/process/mcp/stdioSpawn', () => ({ stdioSpawnRefusal: () => h.refusal }))
vi.mock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('src/ts/storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('src/ts/skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('src/ts/connections/keyAccess', async (importOriginal) => {
    const original = await importOriginal<typeof import('src/ts/connections/keyAccess')>()
    return { ...original, connectionNeedsReentry: (carrier: KeyCarrier) => h.reentry.has(carrier.id) || original.connectionNeedsReentry(carrier) }
})

import { language } from 'src/lang'
import { injectAppStore } from 'src/ts/storage/store/appStore'
import { grantServerLanConsent, hasServerLanConsent, MCP_SERVER_NETWORK_KEY } from 'src/ts/network/mcpServerNetworkConsent'
import { NATIVE_PRIVATE_NETWORK_KEY } from 'src/ts/network/privateNetworkConsent'
import { addServerRecord, writeServerRecord, type ModelSeams } from 'src/ts/process/mcp/library/mcpServerModel.svelte'
import { DBState } from 'src/ts/stores.svelte'
import { cloned, SLOT_KEY_CANARY, WRITER_SHAPED_STDIO } from 'src/ts/process/mcp/library/tests/mcpServerFixtures'
import McpServerEditor from '../McpServerEditor.svelte'
import editorSource from '../McpServerEditor.svelte?raw'

const text = language.utility.servers.editor
const refusal = language.utility.servers.refusal
const REV = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const NEW_REV = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
const ID = '0b9c1d2e-3f40-4a51-8b62-73c84d95e6f7'
const LAN_URL = 'http://192.168.1.2:8080/mcp'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(entryId: string | null, onclose: () => void = () => {}): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(McpServerEditor, { target, props: { entryId, onclose } })
    mounted.push({ instance, target })
    flushSync()
    return target
}

function maybe(root: HTMLElement, testId: string): HTMLElement | null {
    return root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
}

function buttonIn(root: Element, label: string): HTMLButtonElement {
    const found = Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === label)
    if (!found) {
        throw new Error(`no button "${label}"`)
    }
    return found
}

function hasButton(root: Element, label: string): boolean {
    return Array.from(root.querySelectorAll('button')).some((button) => button.textContent?.trim() === label)
}

/** The input a visible or screen-reader name points at, searched inside `scope`. */
function inputNamed(scope: Element, name: string): HTMLInputElement {
    for (const input of Array.from(scope.querySelectorAll('input'))) {
        const first = input.getAttribute('aria-labelledby')?.split(' ')[0]
        if (first !== undefined && document.getElementById(first)?.textContent?.trim() === name) {
            return input
        }
    }
    throw new Error(`no input named "${name}"`)
}

function type(input: HTMLInputElement, value: string): void {
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
}

function seams(id: string, over: ModelSeams = {}): ModelSeams {
    return { newId: () => id, newRev: () => REV, now: () => 1700000000000, ...over }
}

function liveRecord(index = 0): Record<string, unknown> {
    return ($state.snapshot(DBState.db.utilityMcpServers) as unknown as Array<Record<string, unknown>>)[index]
}

function seedHttp(url: string, extra: Partial<Parameters<typeof addServerRecord>[0]> = {}): void {
    expect(addServerRecord({ kind: 'http', name: 'Docs', url, ...extra }, seams(ID)).ok).toBe(true)
}

function consentFile(): string | null {
    const bytes = h.store.files.get(MCP_SERVER_NETWORK_KEY)
    return bytes === undefined ? null : new TextDecoder().decode(bytes)
}

function pending<T>(): { promise: Promise<T>, resolve: (value: T) => void } {
    let resolve!: (value: T) => void
    const promise = new Promise<T>((done) => { resolve = done })
    return { promise, resolve }
}

/** Waits until no sign-in or toggle started by the test is still running, so no async step outlives its test. */
async function quiet(root: HTMLElement): Promise<void> {
    await vi.waitFor(() => {
        flushSync()
        if (root.querySelector('[data-testid="server-editor-save-first"]') !== null) {
            return
        }
        const lan = root.querySelector<HTMLInputElement>('[data-testid="server-editor-lan"]')
        const signIn = Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === text.signIn)
        expect(lan?.disabled ?? false).toBe(false)
        expect(signIn?.disabled ?? false).toBe(false)
    })
}

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    h.signIn.mockReset()
    h.signIn.mockResolvedValue({ ok: true })
    h.refusal = null
    h.reentry.clear()
    h.order.length = 0
    h.store = createMemoryByteStore()
    injectAppStore(h.store)
    DBState.db = {} as unknown as Database
})

afterEach(async () => {
    while (mounted.length > 0) {
        const entry = mounted.pop()!
        await quiet(entry.target)
        unmount(entry.instance)
        entry.target.remove()
    }
    injectAppStore(null)
})

describe('an http host name', () => {
    const NAS = 'http://nas.local:3000/mcp'
    const WARNING = language.utility.servers.plainHttpWarning('http://nas.local:3000')
    const settle = async () => { for (let i = 0; i < 20; i++) { await Promise.resolve(); await new Promise((done) => setTimeout(done, 0)) } flushSync() }

    test('(NM) saving asks once with the approved warning; a no saves nothing and keeps the editor open', async () => {
        const closed = vi.fn()
        const root = open(null, closed)
        type(inputNamed(root, text.name), 'NAS')
        type(inputNamed(root, text.url), NAS)
        h.confirm.mockResolvedValueOnce(false)
        buttonIn(root, text.save).click()
        await settle()

        expect(h.confirm.mock.calls).toEqual([[WARNING]])
        expect(DBState.db.utilityMcpServers ?? []).toEqual([])
        expect(closed).not.toHaveBeenCalled()
        expect(await hasServerLanConsent('any', NAS)).toBe(false)
    })

    test('(NM) a yes saves the server and allows exactly this server at exactly this origin', async () => {
        const root = open(null)
        type(inputNamed(root, text.name), 'NAS')
        type(inputNamed(root, text.url), NAS)
        buttonIn(root, text.save).click()
        await settle()

        const id = liveRecord().id as string
        expect((liveRecord().http as { url: string }).url).toBe(NAS)
        expect(await hasServerLanConsent(id, NAS)).toBe(true)
        expect(await hasServerLanConsent(id, 'http://nas.local:3001/mcp')).toBe(false)
        expect(await hasServerLanConsent(id, 'https://nas.local:3000/mcp')).toBe(false)
        expect(await hasServerLanConsent('another', NAS)).toBe(false)
    })

    test('(NM) a server that arrived in a restored backup has no permission; its switch asks with the same warning', async () => {
        expect(addServerRecord({ kind: 'http', name: 'NAS', url: NAS, slots: [] }, seams(ID)).ok).toBe(true)
        const root = open(ID)
        await settle()
        const box = maybe(root, 'server-editor-lan') as HTMLInputElement
        expect(box.checked).toBe(false)
        expect(root.textContent).toContain(text.plainHttp)

        box.click()
        await settle()
        expect(h.confirm.mock.calls).toEqual([[WARNING]])
        expect(await hasServerLanConsent(ID, NAS)).toBe(true)
    })
})

describe('U9 secrets (NM)', () => {
    function seedWithSecret(): void {
        seedHttp('https://docs.invalid/mcp', {
            slots: [{ slot: 'token', use: 'bearer' }, { slot: 'team', use: 'header', header: 'X-Team' }],
            secretValues: { token: SLOT_KEY_CANARY },
        })
    }

    test('a saved secret shows an empty masked input with a Saved placeholder, and its value is nowhere in the page', () => {
        seedWithSecret()
        const root = open(ID)
        const row = root.querySelectorAll<HTMLElement>('[data-testid="server-editor-secret"]')[0]
        const input = inputNamed(row, `${text.secretValue} 1`)
        expect(input.type).toBe('password')
        expect(input.value).toBe('')
        expect(input.placeholder).toBe(text.secretSaved)
        const other = inputNamed(root.querySelectorAll<HTMLElement>('[data-testid="server-editor-secret"]')[1], `${text.secretValue} 2`)
        expect(other.placeholder).toBe(text.secretNotSet)
        expect(root.innerHTML).not.toContain(SLOT_KEY_CANARY)
        expect(Array.from(root.querySelectorAll('input')).every((field) => !field.value.includes(SLOT_KEY_CANARY))).toBe(true)
    })

    test('a key the page can never read shows the enter-again placeholder', () => {
        seedWithSecret()
        h.reentry.add(`mcp:${ID}:token`)
        const root = open(ID)
        const row = root.querySelectorAll<HTMLElement>('[data-testid="server-editor-secret"]')[0]
        expect(inputNamed(row, `${text.secretValue} 1`).placeholder).toBe(text.secretReenter)
    })

    test('a name-only save is a rename: the revision, the secret and the other fields stay', () => {
        seedWithSecret()
        const before = liveRecord()
        const root = open(ID)
        type(inputNamed(root, text.name), 'Renamed')
        buttonIn(root, text.save).click()
        flushSync()
        const after = liveRecord()
        expect(after.name).toBe('Renamed')
        expect(after.rev).toBe(before.rev)
        expect((after.http as { url: string }).url).toBe('https://docs.invalid/mcp')
        expect((after.secrets as Array<{ key: string }>)[0].key).toBe(SLOT_KEY_CANARY)
        expect(maybe(root, 'server-editor-notice')?.textContent).toBe(text.saved)
        expect(root.innerHTML).not.toContain(SLOT_KEY_CANARY)
    })

    test('a typed secret mints a revision, is stored, and the input is empty again after the save', () => {
        seedWithSecret()
        const before = liveRecord()
        const root = open(ID)
        const row = root.querySelectorAll<HTMLElement>('[data-testid="server-editor-secret"]')[0]
        type(inputNamed(row, `${text.secretValue} 1`), 'typed-secret-9')
        buttonIn(root, text.save).click()
        flushSync()
        const after = liveRecord()
        expect(after.rev).not.toBe(before.rev)
        expect((after.secrets as Array<{ key: string }>)[0].key).toBe('typed-secret-9')
        expect(inputNamed(row, `${text.secretValue} 1`).value).toBe('')
        expect(root.querySelector('[data-testid="server-editor-notice"]')?.textContent).not.toContain('typed-secret-9')
    })

    test('a typed or cleared secret shows the Changed label, an untouched one does not, and the label goes after the save', () => {
        seedWithSecret()
        const root = open(ID)
        const row = root.querySelectorAll<HTMLElement>('[data-testid="server-editor-secret"]')[0]
        expect(maybe(row, 'server-editor-secret-changed')).toBeNull()
        type(inputNamed(row, `${text.secretValue} 1`), 'typed-secret-9')
        expect(maybe(row, 'server-editor-secret-changed')?.textContent).toBe(text.secretChanged)
        buttonIn(root, text.save).click()
        flushSync()
        expect(maybe(row, 'server-editor-secret-changed')).toBeNull()
        buttonIn(row, text.clearSecret).click()
        flushSync()
        expect(maybe(row, 'server-editor-secret-changed')?.textContent).toBe(text.secretChanged)
    })

    test('Clear removes the stored key and mints a revision; an untouched secret is left as it is', () => {
        seedWithSecret()
        const before = liveRecord()
        const root = open(ID)
        const row = root.querySelectorAll<HTMLElement>('[data-testid="server-editor-secret"]')[0]
        buttonIn(row, text.clearSecret).click()
        flushSync()
        expect(inputNamed(row, `${text.secretValue} 1`).placeholder).toBe(text.secretNotSet)
        buttonIn(root, text.save).click()
        flushSync()
        const after = liveRecord()
        expect(after.rev).not.toBe(before.rev)
        expect((after.secrets as Array<{ key: string }>)[0].key).toBe('')
    })

    test('a ${NAME} reference is refused with its own line and nothing is stored', () => {
        seedWithSecret()
        const before = liveRecord()
        const root = open(ID)
        const row = root.querySelectorAll<HTMLElement>('[data-testid="server-editor-secret"]')[0]
        type(inputNamed(row, `${text.secretValue} 1`), '${TOKEN}')
        buttonIn(root, text.save).click()
        flushSync()
        expect(maybe(root, 'server-editor-notice')?.textContent).toBe(refusal['reference-only'])
        expect(liveRecord()).toEqual(before)
    })

    test('a new server with a typed secret is stored and the editor closes', () => {
        const closed = vi.fn()
        const root = open(null, closed)
        type(inputNamed(root, text.name), 'Fresh')
        type(inputNamed(root, text.url), 'https://fresh.invalid/mcp')
        buttonIn(root, text.addSecret).click()
        flushSync()
        const row = root.querySelectorAll<HTMLElement>('[data-testid="server-editor-secret"]')[0]
        type(inputNamed(row, `${text.secretName} 1`), 'token')
        type(inputNamed(row, `${text.secretValue} 1`), 'brand-new-secret')
        buttonIn(root, text.save).click()
        flushSync()
        expect(closed).toHaveBeenCalledTimes(1)
        const saved = liveRecord()
        expect(saved.name).toBe('Fresh')
        expect((saved.secrets as Array<{ slot: string, use: string, key: string }>)).toMatchObject([{ slot: 'token', use: 'bearer', key: 'brand-new-secret' }])
    })

    test('inline checks stop a duplicate secret name, a code-selecting variable and a refused header before any write', () => {
        const root = open(null)
        type(inputNamed(root, text.name), 'Fresh')
        type(inputNamed(root, text.url), 'https://fresh.invalid/mcp')
        buttonIn(root, text.addSecret).click()
        buttonIn(root, text.addSecret).click()
        flushSync()
        const rows = root.querySelectorAll<HTMLElement>('[data-testid="server-editor-secret"]')
        type(inputNamed(rows[0], `${text.secretName} 1`), 'same')
        type(inputNamed(rows[1], `${text.secretName} 2`), 'same')
        expect(maybe(root, 'server-editor-inline')?.textContent).toBe(text.duplicateSecret)
        expect(buttonIn(root, text.save).disabled).toBe(true)
        type(inputNamed(rows[1], `${text.secretName} 2`), 'other')
        const select = rows[0].querySelector('select')!
        select.value = 'header'
        select.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()
        type(inputNamed(rows[0], `${text.headerName} 1`), 'Authorization')
        expect(maybe(root, 'server-editor-inline')?.textContent).toBe(refusal.header)
        expect(DBState.db.utilityMcpServers).toBeUndefined()

        const stdio = open(null)
        const kind = stdio.querySelector<HTMLSelectElement>('[data-testid="server-editor-kind"]')!
        kind.value = 'stdio'
        kind.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()
        buttonIn(stdio, text.addSecret).click()
        flushSync()
        type(inputNamed(stdio.querySelector<HTMLElement>('[data-testid="server-editor-secret"]')!, `${text.secretName} 1`), 'PATH')
        expect(maybe(stdio, 'server-editor-inline')?.textContent).toBe(refusal['code-env'])
    })
})

describe('the program rights note (#2174)', () => {
    test('a program server says it runs with the user\'s rights outside folder access; a URL server does not', () => {
        const root = open(null)
        expect(maybe(root, 'server-editor-program-rights')).toBeNull()
        const kind = root.querySelector<HTMLSelectElement>('[data-testid="server-editor-kind"]')!
        kind.value = 'stdio'
        kind.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()
        expect(text.programRightsNote).toContain('not limited to the folders')
        expect(maybe(root, 'server-editor-program-rights')?.textContent).toBe(text.programRightsNote)
    })
})

describe('U10 rename of a record over today\'s limits (NM)', () => {
    test('a stdio record with more arguments than the writer allows is renamed', () => {
        // A newer build's larger limit: writer output plus a hand-extended argument list.
        const record = cloned(WRITER_SHAPED_STDIO)
        record.stdio = { command: 'npx', args: Array.from({ length: 70 }, (_, index) => `arg-${index}`), env: [] }
        record.secrets = []
        DBState.db.utilityMcpServers = [record] as unknown as Database['utilityMcpServers']
        const root = open(record.id)
        type(inputNamed(root, text.name), 'Renamed')
        buttonIn(root, text.save).click()
        flushSync()
        expect(liveRecord().name).toBe('Renamed')
        expect(liveRecord().rev).toBe(record.rev)
        expect(((liveRecord().stdio as { args: string[] }).args)).toHaveLength(70)
    })
})

describe('U11 LAN consent before sign-in (NM)', () => {
    function recordOrder(): void {
        h.confirm.mockImplementation(async () => { h.order.push('confirm'); return true })
        h.signIn.mockImplementation(async () => { h.order.push(consentFile() === null ? 'signIn-without-grant' : 'signIn'); return { ok: true as const } })
    }

    test('accept: the prompt names the server and host, the grant is stored, then sign-in runs', async () => {
        seedHttp(LAN_URL)
        recordOrder()
        const root = open(ID)
        buttonIn(root, text.signIn).click()
        await vi.waitFor(() => expect(h.signIn).toHaveBeenCalledWith(ID))
        expect(h.order).toEqual(['confirm', 'signIn'])
        expect(h.confirm.mock.calls[0][0]).toBe(language.utility.servers.lanWarning('Docs', '192.168.1.2:8080'))
    })

    test('decline: no sign-in and no grant', async () => {
        seedHttp(LAN_URL)
        h.confirm.mockResolvedValue(false)
        const root = open(ID)
        buttonIn(root, text.signIn).click()
        await vi.waitFor(() => expect(h.confirm).toHaveBeenCalled())
        await vi.waitFor(() => expect(buttonIn(root, text.signIn).disabled).toBe(false))
        expect(h.signIn).not.toHaveBeenCalled()
        expect(consentFile()).toBeNull()
        expect(maybe(root, 'server-editor-notice')).toBeNull()
    })

    test('no prompt when the global setting is on, for https, for loopback, or when the server is already consented', async () => {
        h.store.files.set(NATIVE_PRIVATE_NETWORK_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, allowPrivate: true })))
        seedHttp(LAN_URL)
        buttonIn(open(ID), text.signIn).click()
        await vi.waitFor(() => expect(h.signIn).toHaveBeenCalledTimes(1))
        h.store.files.delete(NATIVE_PRIVATE_NETWORK_KEY)

        let calls = 1
        for (const url of ['https://docs.invalid/mcp', 'http://localhost:8080/mcp']) {
            DBState.db = {} as unknown as Database
            seedHttp(url)
            buttonIn(open(ID), text.signIn).click()
            calls += 1
            await vi.waitFor(() => expect(h.signIn).toHaveBeenCalledTimes(calls))
        }
        expect(h.confirm).not.toHaveBeenCalled()
    })

    test('Sign in is hidden for a program server and for a server with its own header or bearer secret', () => {
        DBState.db.utilityMcpServers = [cloned(WRITER_SHAPED_STDIO)] as unknown as Database['utilityMcpServers']
        expect(hasButton(open(WRITER_SHAPED_STDIO.id), text.signIn)).toBe(false)
        DBState.db = {} as unknown as Database
        seedHttp('https://docs.invalid/mcp', { slots: [{ slot: 'token', use: 'bearer' }] })
        expect(hasButton(open(ID), text.signIn)).toBe(false)
        DBState.db = {} as unknown as Database
        seedHttp('https://docs.invalid/mcp', { slots: [{ slot: 'team', use: 'header', header: 'X-Team' }] })
        expect(hasButton(open(ID), text.signIn)).toBe(false)
    })
})

describe('U11b the stored record rule (NM)', () => {
    test('while the draft URL differs, Sign in and the toggle are disabled and nothing is checked or granted', async () => {
        seedHttp(LAN_URL)
        const root = open(ID)
        type(inputNamed(root, text.url), 'http://192.168.1.3:8080/mcp')
        expect(buttonIn(root, text.signIn).disabled).toBe(true)
        expect(maybe(root, 'server-editor-lan')?.hasAttribute('disabled')).toBe(true)
        expect(maybe(root, 'server-editor-save-first')?.textContent).toBe(text.saveFirst)
        buttonIn(root, text.signIn).click()
        maybe(root, 'server-editor-lan')!.click()
        await Promise.resolve()
        expect(h.confirm).not.toHaveBeenCalled()
        expect(h.signIn).not.toHaveBeenCalled()
        expect(consentFile()).toBeNull()
    })

    test('after Save the stored URL is the one a sign-in consents to', async () => {
        seedHttp(LAN_URL)
        const root = open(ID)
        type(inputNamed(root, text.url), 'http://192.168.1.3:8080/mcp')
        buttonIn(root, text.save).click()
        flushSync()
        expect(buttonIn(root, text.signIn).disabled).toBe(false)
        buttonIn(root, text.signIn).click()
        await vi.waitFor(() => expect(h.signIn).toHaveBeenCalledWith(ID))
        expect(h.confirm.mock.calls[0][0]).toBe(language.utility.servers.lanWarning('Docs', '192.168.1.3:8080'))
    })
})

describe('U11c the stored record changes while the prompt is open (NM)', () => {
    test('accepting then answers changed and never signs in', async () => {
        seedHttp(LAN_URL)
        const answer = pending<boolean>()
        h.confirm.mockImplementation(() => answer.promise)
        const root = open(ID)
        buttonIn(root, text.signIn).click()
        await vi.waitFor(() => expect(h.confirm).toHaveBeenCalled())
        expect(writeServerRecord(ID, { url: 'http://192.168.1.9:8080/mcp' }, 'user-edit', seams(ID, { newRev: () => NEW_REV })).ok).toBe(true)
        answer.resolve(true)
        await vi.waitFor(() => {
            flushSync()
            expect(maybe(root, 'server-editor-notice')?.textContent).toBe(refusal.changed)
        })
        expect(h.signIn).not.toHaveBeenCalled()
    })

    test('a record removed while the prompt is open also stops the sign-in', async () => {
        seedHttp(LAN_URL)
        const answer = pending<boolean>()
        h.confirm.mockImplementation(() => answer.promise)
        const root = open(ID)
        buttonIn(root, text.signIn).click()
        await vi.waitFor(() => expect(h.confirm).toHaveBeenCalled())
        DBState.db.utilityMcpServers = [] as unknown as Database['utilityMcpServers']
        answer.resolve(true)
        await vi.waitFor(() => {
            flushSync()
            expect(maybe(root, 'server-editor-notice')?.textContent).toBe(refusal.changed)
        })
        expect(h.signIn).not.toHaveBeenCalled()
    })
})

describe('U11c-b the stored record changes during the consent check (NM)', () => {
    test('a URL rewritten while the settings are read stops the sign-in with no prompt', async () => {
        seedHttp(LAN_URL)
        await grantServerLanConsent(ID, 'Docs', LAN_URL, async () => true)
        let rewritten = false
        // The private-network setting is read right before the consent check; the record changes during that read.
        h.store.failRead = (key) => {
            if (key === NATIVE_PRIVATE_NETWORK_KEY && !rewritten) {
                rewritten = true
                writeServerRecord(ID, { url: 'http://192.168.1.9:8080/mcp' }, 'user-edit', seams(ID, { newRev: () => NEW_REV }))
            }
            return null
        }
        const root = open(ID)
        buttonIn(root, text.signIn).click()
        await vi.waitFor(() => {
            flushSync()
            expect(maybe(root, 'server-editor-notice')?.textContent).toBe(refusal.changed)
        })
        expect(rewritten).toBe(true)
        expect(h.signIn).not.toHaveBeenCalled()
        expect(h.confirm).not.toHaveBeenCalled()
    })
})

describe('U12 sign out and the sign-in buttons (NM)', () => {
    const binding = { url: 'https://docs.invalid/mcp', clientId: 'client', tokenUrl: 'https://as.invalid/token', at: 1 }

    test('Sign out calls the owner, drops the binding and says so; Sign out shows only while signed in', () => {
        seedHttp('https://docs.invalid/mcp')
        expect(hasButton(open(ID), text.signOut)).toBe(false)
        expect(writeServerRecord(ID, { oauth: binding, values: { refresh: 'refresh-value', clientSecret: '' } }, 'oauth-write', seams(ID)).ok).toBe(true)
        const root = open(ID)
        expect(maybe(root, 'server-editor-signs-out')?.textContent).toBe(text.urlSignsOut)
        buttonIn(root, text.signOut).click()
        flushSync()
        expect(liveRecord().oauth).toBeUndefined()
        expect(maybe(root, 'server-editor-notice')?.textContent).toBe(text.signedOut('Docs'))
        expect(hasButton(root, text.signOut)).toBe(false)
    })
})

describe('U13 LAN toggle (NM)', () => {
    function box(root: HTMLElement): HTMLInputElement {
        return maybe(root, 'server-editor-lan') as HTMLInputElement
    }

    function flip(root: HTMLElement, on: boolean): void {
        const input = box(root)
        input.checked = on
        input.dispatchEvent(new Event('change', { bubbles: true }))
    }

    test('it is offered for private-address http URLs only', () => {
        seedHttp(LAN_URL)
        expect(box(open(ID))).not.toBeNull()
        for (const url of ['https://docs.invalid/mcp', 'http://localhost:8080/mcp']) {
            DBState.db = {} as unknown as Database
            seedHttp(url)
            expect(box(open(ID))).toBeNull()
        }
    })

    test('grant then revoke: the stored consent and the state follow', async () => {
        seedHttp(LAN_URL)
        const root = open(ID)
        flip(root, true)
        await vi.waitFor(() => {
            flushSync()
            expect(box(root).checked).toBe(true)
            expect(consentFile()).not.toBeNull()
        })
        expect(h.confirm.mock.calls[0][0]).toBe(language.utility.servers.lanWarning('Docs', '192.168.1.2:8080'))
        expect(maybe(root, 'server-editor-notice')).toBeNull()
        flip(root, false)
        await vi.waitFor(() => {
            flushSync()
            expect(box(root).checked).toBe(false)
            expect(consentFile()).not.toContain('"at"')
        })
        expect(maybe(root, 'server-editor-notice')).toBeNull()
    })

    test('a declined prompt leaves the toggle off and says nothing', async () => {
        seedHttp(LAN_URL)
        h.confirm.mockResolvedValue(false)
        const root = open(ID)
        flip(root, true)
        await vi.waitFor(() => expect(h.confirm).toHaveBeenCalled())
        await quiet(root)
        expect(box(root).checked).toBe(false)
        expect(consentFile()).toBeNull()
        expect(maybe(root, 'server-editor-notice')).toBeNull()
    })

    test('a grant whose write throws is shown as failed, not as allowed until restart', async () => {
        seedHttp(LAN_URL)
        vi.spyOn(console, 'error').mockImplementation(() => {})
        h.store.failWrite = () => new Error('disk full')
        const root = open(ID)
        flip(root, true)
        await vi.waitFor(() => expect(maybe(root, 'server-editor-notice')?.textContent).toBe(text.failed))
        expect(box(root).checked).toBe(false)
    })

    test('a revoke whose write throws is shown as failed while the consent still holds', async () => {
        seedHttp(LAN_URL)
        vi.spyOn(console, 'error').mockImplementation(() => {})
        const root = open(ID)
        flip(root, true)
        await vi.waitFor(() => expect(consentFile()).not.toBeNull())
        await vi.waitFor(() => expect(box(root).disabled).toBe(false))
        h.store.failWrite = () => new Error('disk full')
        flip(root, false)
        await vi.waitFor(() => expect(maybe(root, 'server-editor-notice')?.textContent).toBe(text.failed))
        expect(box(root).checked).toBe(true)
    })

    // Last in the file: an unreadable store is remembered by the consent module for the rest of the page.
    test('an unreadable store keeps the consent in memory and says it is not saved', async () => {
        seedHttp(LAN_URL)
        vi.spyOn(console, 'error').mockImplementation(() => {})
        h.store.failRead = () => new Error('unreadable')
        const root = open(ID)
        flip(root, true)
        await vi.waitFor(() => expect(maybe(root, 'server-editor-notice')?.textContent).toBe(text.lanNotSaved))
        expect(box(root).checked).toBe(true)
        expect(consentFile()).toBeNull()
    })
})

describe('U17 editor source rules (CG, source-style guard; the device check is the real one)', () => {
    test('buttons have min-h-11, rows wrap, text breaks, every input is named, and no stored key is read', () => {
        const buttons = (editorSource.match(/<Button\b/g) ?? []).length
        expect(buttons).toBeGreaterThan(0)
        expect((editorSource.match(/className="min-h-11"/g) ?? []).length).toBe(buttons)
        expect(editorSource).toContain('flex flex-wrap')
        expect(editorSource).toContain('min-w-0')
        expect(editorSource).toContain('break-words')
        for (const tag of editorSource.match(/<TextInput\b[\s\S]*?\/>/g) ?? []) {
            expect(tag).toMatch(/\blabel=|\blabelId=/)
        }
        expect(editorSource).toContain('hideText')
        expect(editorSource).not.toContain('connectionKeyForUi')
        expect(editorSource).not.toMatch(/\bconnectionKey\b/)
    })
})
