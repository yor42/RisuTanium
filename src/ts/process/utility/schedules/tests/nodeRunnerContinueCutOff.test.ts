// @vitest-environment node

/**
 * What a stop at any point of an answered question leaves, and what the next pass does with it. Each row puts the state on
 * the server, or cuts a real run there, and then asks a runner that remembers nothing. REAL and FAKE as in nodeRunnerContinue.
 */
import { readFileSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { ToolLoopState } from '../../../request/toolLoop'
import { rig as runRig } from './scheduledRunRig'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))
// The real server fixture needs the node environment, where the page modules and the folder wire still need a DOM.
await vi.hoisted(async () => {
    const { Window } = await import('happy-dom')
    const page = new Window({ url: 'http://localhost/' })
    Object.defineProperty(globalThis, 'navigator', { value: page.navigator, configurable: true })
    Object.assign(globalThis, {
        window: globalThis, addEventListener: page.addEventListener.bind(page), removeEventListener: page.removeEventListener.bind(page),
        location: page.location, requestAnimationFrame: page.requestAnimationFrame.bind(page), document: page.document, localStorage: page.localStorage, matchMedia: page.matchMedia.bind(page),
        CustomEvent: page.CustomEvent, HTMLElement: page.HTMLElement, Node: page.Node,
    })
})

/** The schedule state lives in the run harness's store, everything else (consent, journal, approval log) in the folder rig's. */
vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    const pick = (key: unknown): ByteStore => (key === 'consent/schedule-state.json' ? runRig.store : h.store) as ByteStore
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => new Proxy({} as ByteStore, {
            get: (_target, name) => {
                if (name === 'then') {
                    return undefined
                }
                return (...args: unknown[]) => {
                    const store = pick(args[0]) as unknown as Record<string, (...rest: unknown[]) => unknown>
                    return store[name as string](...args)
                }
            },
        }),
        getAppStoreKind: async () => runRig.kind,
    }
})
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../request/request', () => ({ requestChatDataMain: runRig.request, requestChatData: runRig.outer }))
vi.mock('../../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../../stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} }, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: -1 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    }
})
vi.mock('../../../../globalApi.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../globalApi.svelte')>()),
    afterNextSaveCommit: vi.fn(),
    getCommittedSaveMarkCount: vi.fn(() => 0),
    getSaveMarkCount: vi.fn(() => 0),
    isSavingStopped: vi.fn(() => false),
    onSavingStopped: vi.fn(() => () => {}),
    requestSaveNow: vi.fn(),
}))
vi.mock('../../../../storage/store2/saveLoop', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../storage/store2/saveLoop')>()),
    isSaveLoopStopped: () => runRig.stopped,
    isSaveLoopParked: () => runRig.parked,
}))
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))
vi.mock('../../../../network/untrustedFetch', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../network/untrustedFetch')>()),
    libraryNativeFetch: (await import('./runServicesRig')).fetchSeam,
    nodeLibraryCaps: async () => ({ ok: true, workspace: true, libraryProxy: true, privateProxy: false, serverClockOffset: 0 }),
    nodeLibraryAvailable: async () => true,
}))
/**
 * What the assistant's folder resolves to: the rig's folder, or nothing for a folder that cannot be had. With `actual` set the
 * page's own resolution runs.
 */
const folders = vi.hoisted(() => ({ canon: '', missing: false, missingFor: new Set<string>(), actual: false }))
vi.mock('../../runScope', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../runScope')>()
    return {
        ...actual,
        resolveRunScopeFolders: async (input: Parameters<typeof actual.resolveRunScopeFolders>[0]) => {
            if (folders.actual) {
                return await actual.resolveRunScopeFolders(input)
            }
            const missing = folders.missing || folders.missingFor.has(input.assistantId ?? '')
            return {
                folder: null, folderState: null,
                assistantFolder: input.files && !missing ? { workspaceId: 'ws1', canon: folders.canon, policyWorkspaceId: null } : null,
                assistantState: missing ? 'missing' : null, missing,
            }
        },
    }
})
vi.mock('../../../../alert', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../../alert')>()), alertToast: vi.fn() }))

import { createPauseRig, isFinish, keyOf, reply, write } from './nodeRunnerPauseRig'

const rig = createPauseRig(h, folders)

beforeAll(rig.beforeAll, 120_000)
afterAll(rig.afterAll, 60_000)
beforeEach(async () => {
    folders.missing = false
    folders.missingFor.clear()
    folders.actual = false
    runRig.parked = false
    await rig.beforeEach()
}, 60_000)
afterEach(async () => {
    await rig.afterEach()
}, 60_000)

type Header = {
    needs?: string[]
    at: number
    bodyBytes: number
    blob: { call: Record<string, unknown> & { outcome: string, reason?: string, noReply?: string }, tools?: { ran: number } }
}
const onlyRecord = async (): Promise<Header> => {
    const records = await rig.records()
    expect(records).toHaveLength(1)
    return records[0].header as unknown as Header
}
const thenNext = async (loop: ToolLoopState): Promise<void> => {
    if (rig.providerRequests() === 1) {
        await write(loop)
    }
}
async function answered(d: 'once' | 'deny'): Promise<string> {
    const key = await rig.pause()
    await rig.answer(key, d)
    return key
}
/** The entry as a runner that is gone left it after a claim. */
const claimedBy = (key: string, state: 'resuming' | 'continuing', expired = false) => rig.editEntry(key, (entry) => {
    entry.state = state
    entry.claim = { id: 'a-runner-that-is-gone', at: 1 }
    if (expired) {
        entry.expires = 1
    }
})
const ALLOWED = { name: 'folder_write', summary: 'a.txt', outcome: 'ran', noReply: 'interrupted' }
const DENIED = { name: 'folder_write', summary: 'a.txt', outcome: 'denied', reason: 'user', noReply: 'interrupted' }

describe('T10: what the next pass does with what a stop left', () => {
    test('rows 2 and 3: an answer that nothing claimed is taken up by a new runner', async () => {
        for (const d of ['once', 'deny'] as const) {
            await rig.start({ goesOn: true, round: thenNext })
            await answered(d)
            const requests = rig.providerRequests()

            await rig.newRunner().trigger()

            expect(rig.writes()).toHaveLength(d === 'once' ? 1 : 0)
            expect(rig.providerRequests()).toBe(requests + 1)
            expect((await onlyRecord()).bodyBytes).toBeGreaterThan(0)
            await rig.afterEach()
            await rig.beforeEach()
        }
    })

    test('row 4: a claimed change of unknown fate is reported as cut off and never run again', async () => {
        await rig.start({ goesOn: true, round: thenNext })
        const key = await answered('once')
        await claimedBy(key, 'resuming', true)

        await rig.newRunner().trigger()

        expect(rig.writes()).toEqual([])
        expect(rig.providerRequests()).toBe(1)
        expect((await onlyRecord()).blob.call).toMatchObject({ outcome: 'error', reason: 'interrupted' })
    })

    test.each<[string, 'once' | 'deny', boolean, Record<string, unknown>]>([
        ['an allowed change', 'once', false, ALLOWED],
        ['an allowed change past the deadline', 'once', true, ALLOWED],
        ['a Deny', 'deny', false, DENIED],
        ['a Deny past the deadline', 'deny', true, DENIED],
    ])('row 6, %s: lands as cut off with no request, change or claim', async (_label, d, expired, call) => {
        await rig.start({ goesOn: true, round: thenNext })
        const key = await answered(d)
        await claimedBy(key, 'continuing', expired)

        await rig.newRunner().trigger()

        expect(rig.writes()).toEqual([])
        expect(rig.providerRequests()).toBe(1)
        expect(rig.claims()).toBe(0)
        expect(rig.posts('continue')).toBe(0)
        expect(await rig.listed()).toEqual([])
        const header = await onlyRecord()
        expect(header.blob.call).toEqual(call)
        expect(header.needs).toContain('paused-run')
        expect(header.bodyBytes).toBe(0)
        expect(header.blob.tools?.ran ?? 0).toBe(d === 'once' ? 1 : 0)
    })

    test('rows 7 and 9: a page that dies with its reply leaves the change to be landed once, with no second request', async () => {
        await rig.start({ goesOn: true, round: thenNext })
        await answered('once')
        rig.setHook(async (url, _init, forward) => {
            if (isFinish(url)) {
                throw new TypeError('lost')
            }
            return forward()
        })
        await rig.runner!.trigger()
        expect(rig.providerRequests()).toBe(2)
        rig.setHook(async (_url, _init, forward) => forward())

        await rig.newRunner().trigger()
        await rig.newRunner().trigger()

        expect(rig.providerRequests()).toBe(2)
        expect(rig.writes()).toHaveLength(1)
        expect((await onlyRecord()).blob.call).toEqual(ALLOWED)
    })

    test('a run whose record this page still holds is not cut off, and lands with its reply', async () => {
        await rig.start({ goesOn: true, round: thenNext })
        const key = await answered('once')
        let lost = true
        rig.setHook(async (url, _init, forward) => {
            if (lost && isFinish(url)) {
                return reply(409, { code: 'schedule-outbox-full' })
            }
            return forward()
        })
        await rig.runner!.trigger()
        await rig.runner!.trigger()
        expect(await rig.records()).toEqual([])
        expect(await rig.listed()).toEqual([key])

        lost = false
        await rig.runner!.trigger()

        const header = await onlyRecord()
        expect(header.bodyBytes).toBeGreaterThan(0)
        expect(header.blob.call.noReply).toBeUndefined()
    })

    test('a kept reply that the server refuses on a later pass lands once as cut off', async () => {
        await rig.start({ goesOn: true, round: thenNext })
        await answered('once')
        let full = true
        rig.setHook(async (url, init, forward) => {
            if (!isFinish(url) || !String(init.body).includes('body64')) {
                return forward()
            }
            return full ? reply(409, { code: 'schedule-outbox-full' }) : reply(413, { code: 'schedule-outbox-too-large' })
        })
        await rig.runner!.trigger()

        full = false
        await rig.runner!.trigger()
        await rig.runner!.trigger()

        expect(await rig.listed()).toEqual([])
        expect(rig.providerRequests()).toBe(2)
        expect((await onlyRecord()).blob.call).toEqual(ALLOWED)
    })
})

describe('T11: a record and its entry both on the server', () => {
    test.each<[string, boolean, 'once' | 'deny']>([
        ['today\'s form', false, 'once'],
        ['a reply after an allowed change', true, 'once'],
        ['a reply after a Deny', true, 'deny'],
    ])('%s: the entry is removed, nothing is run again and the record is imported once', async (_label, goesOn, d) => {
        await rig.start({ goesOn, round: thenNext })
        const key = await answered(d)
        const path = join(rig.server.saveDir, '__schedule-pauses', `${key}.json`)
        let entry = ''
        rig.setHook(async (url, _init, forward) => {
            if (isFinish(url)) {
                entry = await readFile(path, 'utf8')
            }
            return forward()
        })
        await rig.runner!.trigger()
        const requests = rig.providerRequests()
        const writes = rig.writes().length
        await writeFile(path, entry)

        await rig.newRunner().trigger()

        expect(await rig.listed()).toEqual([])
        expect(rig.providerRequests()).toBe(requests)
        expect(rig.writes()).toHaveLength(writes)
        expect(await rig.records()).toHaveLength(1)

        // Row 12: the conversation is saved and the record is still in the outbox.
        const before = rig.turns().length
        await rig.importRecords((_url, init) => init.method === 'DELETE')
        expect(rig.turns()).toHaveLength(before + 2)
        expect(await rig.records()).toHaveLength(1)
        await rig.importRecords()
        expect(rig.turns()).toHaveLength(before + 2)
        expect(await rig.records()).toEqual([])
    })
})

describe('T20: an entry written before runs could go on', () => {
    // Both files were written by the server, runner and page of commit ccac28944: the entry as answered `once`, the header
    // line as that runner landed it.
    const fixture = (name: string): string => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf-8').trim()

    test('is run by this runner as before: one change, no request, and the record of that build', async () => {
        const record = fixture('pause016Record.json')
        const expected = JSON.parse(record) as { key: string, at: number }
        expect(expected.key).toBe(keyOf())
        await rig.start({ goesOn: true, round: thenNext })
        const key = await rig.pause()
        const path = join(rig.server.saveDir, '__schedule-pauses', `${key}.json`)
        const { epoch } = JSON.parse(await readFile(path, 'utf8')) as { epoch: string }
        const old = JSON.parse(fixture('pause016Entry.json')) as { answer: Record<string, unknown> }
        const write016 = (answer: unknown) => writeFile(path, JSON.stringify({ ...old, epoch, expires: Date.now() + 3_600_000, answer }))
        await write016(old.answer)
        const { auth } = await rig.full(key)
        await write016({ ...old.answer, auth })

        await rig.runner!.trigger()

        expect(rig.writes()).toHaveLength(1)
        expect(rig.providerRequests()).toBe(1)
        expect(rig.posts('continue')).toBe(0)
        const header = await onlyRecord()
        expect(JSON.stringify({ ...header, at: expected.at })).toBe(record)
        await rig.importRecords()
        expect(rig.turns().at(-1)).toMatchObject({ role: 'assistant', content: '', steps: [{ name: 'folder_write', summary: 'a.txt', outcome: 'ran' }] })
    })
})
