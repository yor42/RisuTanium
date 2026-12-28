// @vitest-environment node

/**
 * A run that goes on after a Deny. REAL and FAKE as in nodeRunnerContinue.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { ToolLoopState, ToolStep } from '../../../request/toolLoop'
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

import { DBState } from '../../../../stores.svelte'
import { addFolderTierGrant } from '../../../mcp/toolGrants'
import { folderRootKey } from '../../../mcp/folder/folderUndo'
import { callMCPTool } from '../../../mcp/mcp'
import { appendUserTurn } from '../../conversations/conversationStore'
import { flushAudit, listAudit } from '../../../mcp/toolAudit'
import { schedRunId } from '../schedTools'
import { CONVERSATION_ID, ITEM_ID, NOW, SLOT, SLOT_AT } from './scheduledRunHarness'
import { FOLDER, createPauseRig, isClaim, isFinish, pass, write } from './nodeRunnerPauseRig'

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

const SCHEDULE_TEXT = 'good morning'
const note = (...lines: string[]) => `[Earlier in this same task, a change waited for approval and was not allowed. Do not try it again:\n${lines.join('\n')}\nContinue with what is left of the task.]`
const DENIED = { name: 'folder_write', summary: 'a.txt', outcome: 'denied', reason: 'user' }

async function denied(): Promise<string> {
    const key = await rig.pause()
    await rig.answer(key, 'deny')
    return key
}
/** The first request asks for `first`; a later one only plays `next`. */
const thenNext = (next?: (loop: ToolLoopState) => Promise<void>, first: (loop: ToolLoopState) => Promise<unknown> = write) => async (loop: ToolLoopState): Promise<void> => {
    if (rig.providerRequests() === 1) {
        await first(loop)
    } else {
        await next?.(loop)
    }
}
type Header = {
    needs?: string[]
    bodyBytes: number
    blob: { call: Record<string, unknown> & { outcome: string, noReply?: string }, earlier?: unknown, tools?: { ran: number, exceptions: Array<{ tool: string }> } }
}
const onlyRecord = async (): Promise<Header> => {
    const records = await rig.records()
    expect(records).toHaveLength(1)
    return records[0].header as unknown as Header
}

describe('T2: a denied change is not made, the run goes on and replies', () => {
    test('one more request with the tested denied note, no write, one record with the reply and the denied step', async () => {
        await rig.start({ goesOn: true, round: thenNext() })
        const key = await denied()

        await rig.runner!.trigger()

        expect(rig.writes()).toEqual([])
        expect(rig.fileText('a.txt')).toBe('old\n')
        expect(rig.providerRequests()).toBe(2)
        expect(rig.userTurn(2)).toBe(`${SCHEDULE_TEXT}\n\n${note('- folder_write a.txt: not allowed')}`)
        expect(rig.claims()).toBe(1)
        expect(rig.posts('continue')).toBe(0)
        expect(await rig.listed()).toEqual([])
        const header = await onlyRecord()
        expect((header as unknown as { key: string }).key).toBe(key)
        expect(header.needs).toEqual(['paused-call', 'paused-run'])
        expect(header.blob.call).toEqual(DENIED)
        expect(header.bodyBytes).toBe('Good morning!'.length)

        await rig.importRecords()
        expect(rig.turns().at(-1)).toMatchObject({ role: 'assistant', content: 'Good morning!', steps: [{ name: 'folder_write', summary: 'a.txt', outcome: 'denied' }] })
    })

    test.each<[string, () => Promise<void>]>([
        ['an untested format', async () => { await rig.start({ round: thenNext() }) }],
        ['a server that cannot go on', async () => {
            await rig.start({ goesOn: true, round: thenNext() })
            rig.setHook(async (url, _init, forward) => (url.endsWith('/api/caps')
                ? new Response(JSON.stringify({ scheduleOutbox: 1, schedulePause: 1 }), { status: 200, headers: { 'content-type': 'application/json' } })
                : forward()))
        }],
    ])('%s: the Deny lands as before, with no claim and no request', async (_label, start) => {
        await start()
        await denied()

        await rig.runner!.trigger()

        expect(rig.claims()).toBe(0)
        expect(rig.providerRequests()).toBe(1)
        const header = await onlyRecord()
        expect(header.needs).toEqual(['paused-call'])
        expect(header.blob.call).toEqual(DENIED)
    })

    test('a Deny whose run cannot go on because saving is parked is left, and lands once the deadline passed', async () => {
        await rig.start({ goesOn: true, round: thenNext() })
        const key = await denied()
        runRig.parked = true

        await rig.runner!.trigger()

        expect(rig.claims()).toBe(0)
        expect(await rig.listed()).toEqual([key])
        await rig.expire(key)
        await rig.runner!.trigger()
        expect(rig.claims()).toBe(0)
        expect((await onlyRecord()).blob.call).toEqual(DENIED)
    })

    test('the schedule saved again while the question waited: the Deny as before, with no request', async () => {
        await rig.start({ goesOn: true, round: thenNext() })
        await denied()
        await rig.arm('r1', NOW - 3_600_000)

        await rig.runner!.trigger()

        expect(rig.claims()).toBe(0)
        expect(rig.providerRequests()).toBe(1)
        expect((await onlyRecord()).blob.call).toEqual(DENIED)
    })
})

describe('T3: a denied path stays denied for every change and every name of it', () => {
    const edit = (loop: ToolLoopState, path: string) => callMCPTool('folder_edit', { path, old_text: 'old', new_text: 'new' }, { mcpURL: FOLDER, toolLoop: loop })
    const move = (loop: ToolLoopState, from: string, to: string) => callMCPTool('folder_move', { from, to }, { mcpURL: FOLDER, toolLoop: loop })
    const grant = async (): Promise<void> => { expect(await addFolderTierGrant('ws1', await folderRootKey(folders.canon))).toBe(true) }

    test('write, edit, move and another case of a denied file are refused without a question; another file runs', async () => {
        const steps: ToolStep[] = []
        await rig.start({
            goesOn: true,
            round: thenNext(async (loop) => {
                loop.onStep = (step) => { steps.push(step) }
                await write(loop)
                await edit(loop, 'a.txt')
                await move(loop, 'a.txt', 'c.txt')
                await write(loop, { path: 'A.TXT', text: 'x\n' })
                await write(loop, { path: 'b.txt', text: 'b\n' })
            }),
        })
        await denied()
        await grant()

        await rig.runner!.trigger()

        expect(steps.map((step) => step.outcome)).toEqual(['refused', 'refused', 'refused', 'refused', 'ran'])
        expect(rig.fileText('a.txt')).toBe('old\n')
        expect(rig.fileText('b.txt')).toBe('b\n')
        expect(rig.writes()).toHaveLength(1)
        const header = await onlyRecord()
        expect(header.blob.tools?.exceptions ?? []).toEqual([])
        expect(header.blob.tools?.ran).toBe(1)
    })

    test('a denied move covers both of its names', async () => {
        const steps: ToolStep[] = []
        await rig.start({
            goesOn: true,
            round: thenNext(async (loop) => {
                loop.onStep = (step) => { steps.push(step) }
                await write(loop, { path: 'a.txt', text: 'x\n' })
                await write(loop, { path: 'c.txt', text: 'y\n' })
            }, async (loop) => move(loop, 'a.txt', 'c.txt')),
        })
        await denied()
        await grant()

        await rig.runner!.trigger()

        expect(steps.map((step) => step.outcome)).toEqual(['refused', 'refused'])
        expect(rig.writes()).toEqual([])
        expect(rig.userTurn(2)).toContain('- folder_move a.txt: not allowed')
    })
})

describe('T14: the answer to the claim of a Deny is lost', () => {
    const lost = (stored: boolean) => {
        let first = true
        rig.setHook(async (url, _init, forward) => {
            if (!isClaim(url) || !first) {
                return forward()
            }
            first = false
            if (stored) {
                await forward()
            }
            throw new TypeError('lost')
        })
    }

    test('stored: the next pass lands it as cut off and sends no request', async () => {
        await rig.start({ goesOn: true, round: thenNext() })
        await denied()
        lost(true)
        await rig.runner!.trigger()

        await rig.runner!.trigger()

        expect(rig.providerRequests()).toBe(1)
        expect(rig.claims()).toBe(1)
        expect(await rig.listed()).toEqual([])
        expect((await onlyRecord()).blob.call).toEqual({ ...DENIED, noReply: 'interrupted' })
    })

    test('not stored: the next pass claims again and sends one request', async () => {
        await rig.start({ goesOn: true, round: thenNext() })
        await denied()
        lost(false)
        await rig.runner!.trigger()

        await rig.runner!.trigger()

        expect(rig.claims()).toBe(2)
        expect(rig.providerRequests()).toBe(2)
        expect((await onlyRecord()).bodyBytes).toBeGreaterThan(0)
    })
})

describe('T16: a Deny whose run cannot send its request says why', () => {
    const day = () => rig.harness.file().day as { runs: number, tokens: number }
    test.each<[string, string, () => void]>([
        ['the day is used up', 'cap-tokens', () => { rig.harness.put({ ...rig.harness.file(), day: { ...day(), tokens: 1_000_000_000 } }) }],
        ['the conversation is full', 'conversation-full', () => {
            ;(DBState.db as unknown as { utilityHistoryLimits: unknown }).utilityHistoryLimits = { conversationBytes: 64 * 1024 }
            appendUserTurn(CONVERSATION_ID, { id: 'big', role: 'user', content: 'x'.repeat(70 * 1024), at: NOW - 1000 }, null)
        }],
    ])('%s: claimed, no request, the Deny lands with the reason', async (_label, noReply, arrange) => {
        await rig.start({ goesOn: true, round: thenNext() })
        await denied()
        arrange()

        await rig.runner!.trigger()

        expect(rig.claims()).toBe(1)
        expect(rig.providerRequests()).toBe(1)
        const header = await onlyRecord()
        expect(header.blob.call).toEqual({ ...DENIED, noReply })
        expect(header.needs).toContain('paused-run')
        await rig.importRecords()
        expect(rig.turns().at(-1)).toMatchObject({ role: 'assistant', content: '', steps: [{ outcome: 'denied', noReply }] })
    })
})

describe('the approval log of a Deny and of a question that ran out', () => {
    const answers = async () => {
        await flushAudit()
        return (await listAudit()).filter((entry) => entry.dec === 'deny' || entry.dec === 'unanswered')
    }
    const DENY = {
        dec: 'deny', src: 'dialog', cap: 'folder-write', tool: 'folder_write', srv: FOLDER, tgt: 'a.txt', mode: 'utility',
        conv: `utility:${CONVERSATION_ID}`, run: schedRunId(ITEM_ID, SLOT, SLOT_AT),
    }
    const untested = () => rig.start({ round: thenNext() })
    const goesOn = () => rig.start({ goesOn: true, round: thenNext() })
    /** The first request of this kind fails; `taken` says whether the server got it. */
    const fails = (match: (url: string) => boolean, taken: boolean) => {
        let first = true
        rig.setHook(async (url, _init, forward) => {
            if (!match(url) || !first) {
                return forward()
            }
            first = false
            if (taken) {
                await forward()
            }
            throw new TypeError('lost')
        })
    }

    test.each<[string, () => Promise<unknown>]>([['going on', goesOn], ['ending at once', untested]])('%s: one entry, however many passes follow', async (_label, start) => {
        await start()
        await denied()
        expect(await answers()).toEqual([])

        await rig.runner!.trigger()
        await rig.runner!.trigger()

        expect(await answers()).toEqual([expect.objectContaining(DENY)])
    })

    test('a question that ran out is logged unanswered, without a source', async () => {
        await goesOn()
        const key = await rig.pause()
        await rig.expire(key)

        await rig.runner!.trigger()
        await rig.runner!.trigger()

        expect(await answers()).toEqual([expect.objectContaining({ ...DENY, dec: 'unanswered', src: null })])
    })

    test('an allowed change logs neither', async () => {
        await goesOn()
        const key = await rig.pause()
        await rig.answer(key)

        await rig.runner!.trigger()

        expect(await answers()).toEqual([])
    })

    test('a call refused because the schedule changed logs neither', async () => {
        await goesOn()
        const key = await rig.pause()
        await rig.answer(key)
        await rig.arm('r1', NOW - 3_600_000)

        await rig.runner!.trigger()

        expect((await onlyRecord()).blob.call).toMatchObject({ outcome: 'refused' })
        expect(await answers()).toEqual([])
    })

    test('a finish the server did not take logs nothing, and the pass that succeeds logs once', async () => {
        await untested()
        await denied()
        fails(isFinish, false)

        await rig.runner!.trigger()
        expect(await answers()).toEqual([])
        await rig.runner!.trigger()

        expect(await answers()).toEqual([expect.objectContaining(DENY)])
    })

    test.each<[string, boolean]>([['taken', true], ['not taken', false]])('the claim\'s answer is lost, the claim %s: one entry', async (_label, taken) => {
        await goesOn()
        await denied()
        fails(isClaim, taken)

        await rig.runner!.trigger()
        expect(await answers()).toEqual([])
        await rig.runner!.trigger()
        await rig.runner!.trigger()

        expect(await answers()).toEqual([expect.objectContaining(DENY)])
    })

    test('a run cut off after its claim was logged is not logged again by the runner that lands it', async () => {
        await goesOn()
        await denied()
        rig.setHook(async (url, _init, forward) => {
            if (isFinish(url)) {
                throw new TypeError('lost')
            }
            return forward()
        })
        await rig.runner!.trigger()
        rig.runner!.stop()
        rig.setHook(pass)

        await rig.newRunner().trigger()

        expect((await onlyRecord()).blob.call).toEqual({ ...DENIED, noReply: 'interrupted' })
        expect(await answers()).toEqual([expect.objectContaining(DENY)])
    })

    test('a log that throws leaves the run as it is', async () => {
        const audit = await import('../../../mcp/toolAudit')
        const append = audit.appendAudit
        const spy = vi.spyOn(audit, 'appendAudit').mockImplementation((input) => {
            if (input.dec === 'deny') {
                throw new Error('log')
            }
            append(input)
        })
        await goesOn()
        await denied()

        await rig.runner!.trigger()

        expect((await onlyRecord()).bodyBytes).toBeGreaterThan(0)
        spy.mockRestore()
    })
})
