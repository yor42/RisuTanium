// @vitest-environment node

/**
 * The answer flow of a waiting call. REAL: the flow, the runner and the gate that store the question, a real `server.cjs` with
 * its waiting-call routes, the grants file on that server, the folder switch and its epoch, and the setting's own write.
 * FAKE: the model (the request seam plays the provider's tool round), the folder behind the wire, the assistant folder's
 * resolution, and the window, which records each view and plays one press.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { ToolApprovalView } from 'src/ts/alert'
import { rig as runRig } from './scheduledRunRig'

const h = vi.hoisted(() => ({ store: null as ByteStore | null, grants: null as ByteStore | null }))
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

/** The schedule state lives in the run harness's store, the grants file on the server, the rest in the folder rig's. */
vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    const pick = (key: unknown): ByteStore => {
        if (key === 'consent/schedule-state.json') {
            return runRig.store
        }
        return (key === 'consent/workspace-tool-grants.json' ? h.grants : h.store) as ByteStore
    }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => new Proxy({} as ByteStore, {
            get: (_target, name) => {
                if (name === 'then') {
                    return undefined
                }
                if (name === 'capabilities') {
                    return (h.grants as ByteStore).capabilities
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
const folders = vi.hoisted(() => ({ canon: '' }))
vi.mock('../../runScope', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../runScope')>()),
    resolveRunScopeFolders: async (input: { files: boolean }) => ({
        folder: null, folderState: null,
        assistantFolder: input.files ? { workspaceId: 'ws1', canon: folders.canon, policyWorkspaceId: null } : null,
        assistantState: null, missing: false,
    }),
}))

import { language } from 'src/lang'
import { createNodeHttpStore } from '../../../../storage/store/nodeHttpStore'
import { setNodeFolderSourceForTests } from '../../../mcp/folder/folderBackendNode'
import { FOLDER_UNDO_INDEX_KEY } from '../../../mcp/folder/folderUndoPlan'
import { readFolderChangeLimit } from '../../../mcp/folder/folderTier'
import { clearAssistantDeleting, markAssistantDeleting } from '../../assistants/assistantModel'
import { readFileChangesGrant, setFileChangesGrant } from '../../nodeWorkspace/nodeWorkspace'
import { setNodeRunnerTransportForTests } from '../nodeRunnerTransport'
import { answerQuestion, defaultPauseAnswerDeps, type PauseAnswerDeps } from '../pauseAnswer'
import { readQuestion } from '../pausedCall'
import { noticeName } from '../runCopy'
import { ITEM_ID } from './scheduledRunHarness'
import { ASSISTANT, createPauseRig, write, type Entry, type Round } from './nodeRunnerPauseRig'

const rig = createPauseRig(h, folders)

type Choice = 'once' | 'always' | 'deny' | 'later'
/** One window: what happens while it is open, then the press. */
type Press = Choice | { press: Choice, meanwhile: () => Promise<void> }

let views: ToolApprovalView[] = []
let said: string[] = []
let posts: Array<Record<string, unknown>> = []
/** What reached the server and the setting, in order. */
let order: string[] = []
/** Replaces the server's reply to an answer after it has had its effect, or not at all when null. */
let lostReply: (() => Promise<Response>) | null = null

beforeAll(async () => {
    await rig.beforeAll()
    h.grants = createNodeHttpStore({ baseUrl: rig.server.baseUrl, authHeader: () => rig.server.authHeader() })
}, 120_000)
afterAll(rig.afterAll, 60_000)
beforeEach(async () => {
    runRig.parked = false
    await rig.beforeEach()
    await writeGrants()
    views = []
    said = []
    posts = []
    order = []
    lostReply = null
}, 60_000)
afterEach(async () => {
    clearAssistantDeleting(ASSISTANT)
    setNodeFolderSourceForTests()
    await rig.afterEach()
}, 60_000)

/** From here on the calls are those of the signed-in page a person answers on. */
function asViewer(): void {
    setNodeFolderSourceForTests({ origin: rig.server.baseUrl, authHeader: () => rig.server.authHeader() })
    setNodeRunnerTransportForTests({
        fetch: async (url, init) => {
            const isAnswer = url.endsWith('/answer')
            if (isAnswer) {
                posts.push(JSON.parse(String(init.body)) as Record<string, unknown>)
                order.push('answer')
            }
            const response = await fetch(`${rig.server.baseUrl}${url}`, { ...init, signal: undefined })
            if (isAnswer && lostReply !== null) {
                return await lostReply()
            }
            return response
        },
        authHeader: () => rig.server.authHeader(),
        sleep: async () => { },
    })
}

async function question(round?: Round, prepare: () => void = () => { }): Promise<string> {
    await rig.start(round === undefined ? {} : { round })
    prepare()
    const key = await rig.pause()
    asViewer()
    return key
}

/** The flow with the page's own reads, posts and setting writes, and a window that plays `presses`. */
async function answer(key: string, presses: Press[], extra: Partial<PauseAnswerDeps> = {}): Promise<void> {
    const queue = [...presses]
    await answerQuestion(key, {
        ...defaultPauseAnswerDeps,
        setGrant: async (assistant, pause) => {
            const set = await defaultPauseAnswerDeps.setGrant(assistant, pause)
            order.push('grant')
            return set
        },
        ask: async (view) => {
            views.push(view)
            const next = queue.shift()
            expect(next, 'a window was opened that the row does not expect').toBeDefined()
            if (typeof next === 'string') {
                return next
            }
            await next!.meanwhile()
            return next!.press
        },
        say: (text) => { said.push(text) },
        ...extra,
    })
    expect(queue).toEqual([])
}

const GRANTS_HEX = Buffer.from('consent/workspace-tool-grants.json', 'utf-8').toString('hex')

/**
 * A write of an empty grants file that the page can read, which raises its revision. The page keeps an unreadable file and
 * holds a new grant in memory only, so the setting's own write would never reach the server.
 */
async function writeGrants(): Promise<void> {
    const headers: Record<string, string> = { 'risu-auth': await rig.server.authHeader(), 'file-path': GRANTS_HEX, 'content-type': 'application/octet-stream' }
    expect((await fetch(`${rig.server.baseUrl}/api/write`, { method: 'POST', headers, body: '{"v":2,"grants":{}}' })).status).toBe(200)
}

const full = (key: string): Promise<Entry & { answer?: { d: string } }> => rig.full(key)
const switchFolder = async (on: boolean) => {
    expect((await rig.viewer('PUT', `/api/workspace/${ASSISTANT}/switch`, { on })).status).toBe(200)
}
const PLAIN_RUNNABLE: Round = async (loop) => { await write(loop, { path: 'run.sh', text: 'echo\n' }) }

describe('a press is what answers', () => {
    test('once sends the question and permissions of the shown read', async () => {
        const key = await question()
        const shown = await full(key)

        await answer(key, ['once'])

        expect(posts).toEqual([{ question: shown.question, d: 'once', auth: shown.auth }])
        expect(await full(key)).toMatchObject({ state: 'answered', answer: { d: 'once' } })
        expect(said).toEqual([])
    })

    test('deny sends no permissions, and Decide later sends nothing', async () => {
        const key = await question()

        await answer(key, ['later'])

        expect(posts).toEqual([])
        expect((await full(key)).state).toBe('waiting')

        await answer(key, ['deny'])

        expect(posts).toEqual([{ question: 1, d: 'deny' }])
        expect(await full(key)).toMatchObject({ state: 'answered', answer: { d: 'deny' } })
    })

    test('permissions that changed while the window was open: the answer is refused and the question is shown again', async () => {
        const key = await question()

        await answer(key, [{ press: 'once', meanwhile: writeGrants }, 'later'])

        expect(posts).toHaveLength(1)
        expect(views).toHaveLength(2)
        expect(views[0].notes).toEqual([])
        expect(views[1].notes).toEqual([language.scheduledRuns.pauseAskAgain])
        expect((await full(key)).state).toBe('waiting')
    })

    test('the window shows the change with the name of the schedule and of the assistant', async () => {
        const key = await question()
        const shown = await full(key)

        await answer(key, ['later'])

        const view = views[0]
        expect(view.run).toEqual([noticeName(String(shown.pause.blob.text)), 'Fixer'])
        expect(view.folder?.action).toEqual({ kind: 'replace', path: 'a.txt' })
        expect(view.summary).not.toBe('')
        expect(view.server).not.toBe('')
        expect(view.laterLabel).toBe(language.scheduledRuns.pauseLater)
    })
})

describe('"always" turns the setting on before it answers', () => {
    test('the setting is written first and the answer carries the permissions it produced', async () => {
        const key = await question()
        const shown = await full(key)
        expect((shown.pause as unknown as { ask: { view: { runClass?: string } } }).ask.view.runClass).toBe('folder-write')

        await answer(key, ['always'])

        expect(views[0].offerAlways).toBe(true)
        expect(views[0].changeLimit).toBe(await readFolderChangeLimit())
        expect(order).toEqual(['grant', 'answer'])
        expect(posts).toEqual([{ question: 1, d: 'once', auth: { epoch: shown.auth.epoch, grants: shown.auth.grants + 1 } }])
        expect(await full(key)).toMatchObject({ state: 'answered', answer: { d: 'once' } })
        expect(await readFileChangesGrant(ASSISTANT)).toBe(true)
    })

    test('a setting that is not saved posts nothing and the window says the answer was not sent', async () => {
        const key = await question()

        await answer(key, [{ press: 'always', meanwhile: async () => { markAssistantDeleting(ASSISTANT) } }, 'later'])

        expect(posts).toEqual([])
        expect(views[1].notes).toEqual([language.scheduledRuns.pauseSendFailed])
        expect((await full(key)).state).toBe('waiting')
    })

    test('a second write of the grants file between: nothing is posted and the question is shown again', async () => {
        const key = await question()
        const shown = await full(key)

        await answer(key, ['always', 'later'], {
            setGrant: async (assistant) => {
                const set = await setFileChangesGrant(assistant, true)
                await writeGrants()
                return set
            },
        })

        expect((await full(key)).auth).toEqual({ epoch: shown.auth.epoch, grants: shown.auth.grants + 2 })
        expect(posts).toEqual([])
        expect(views[1].notes).toEqual([language.scheduledRuns.pauseAskAgain])
    })

    test('another folder epoch between: nothing is posted and the question is shown again', async () => {
        const key = await question()
        const shown = await full(key)

        await answer(key, ['always', 'later'], {
            setGrant: async (assistant) => {
                const set = await setFileChangesGrant(assistant, true)
                await switchFolder(false)
                await switchFolder(true)
                return set
            },
        })

        const after = await full(key)
        expect(after.auth.grants).toBe(shown.auth.grants + 1)
        expect(after.auth.epoch).not.toBe(shown.auth.epoch)
        expect(posts).toEqual([])
        expect(views[1].notes).toEqual([language.scheduledRuns.pauseAskAgain])
    })
})

describe('after a refusal or no reply the question is read again', () => {
    test('a 409 for a question denied elsewhere says it was denied', async () => {
        const key = await question()

        await answer(key, [{ press: 'once', meanwhile: async () => { await rig.answer(key, 'deny'); asViewer() } }])

        expect(posts).toHaveLength(1)
        expect(said).toEqual([language.scheduledRuns.pauseDenied])
        expect(await full(key)).toMatchObject({ answer: { d: 'deny' } })
    })

    test('a reply lost after the server stored the answer says it was allowed and posts nothing more', async () => {
        const key = await question()
        lostReply = async () => { throw new Error('connection lost') }

        await answer(key, ['once'])

        expect(posts).toHaveLength(1)
        expect(said).toEqual([language.scheduledRuns.pauseAllowed])
    })

    test('a failed send of a question that still waits is said in the window', async () => {
        const key = await question()

        await answer(key, ['once', 'later'], { post: async () => ({ status: 423, body: null }) })

        expect(views[1].notes).toEqual([language.scheduledRuns.pauseSendFailed])
        expect(said).toEqual([])
    })

    test('a question that is gone, expired or unreadable opens no window', async () => {
        const key = await question()

        await answer(key, [], { read: async () => ({ status: 500, body: null }) })
        await rig.expire(key)
        await answer(key, [])
        await answer('no-such-key', [], { read: async () => ({ status: 404, body: null }) })

        expect(said).toEqual([language.scheduledRuns.pauseReadFailed, language.scheduledRuns.pauseExpired, language.scheduledRuns.pauseOver])
        expect(posts).toEqual([])
    })
})

describe('a folder that is off', () => {
    test('the window says to turn it on, offers neither Allow once nor always, and still denies', async () => {
        const key = await question()
        await switchFolder(false)
        expect((await full(key)).auth.epoch).toBeNull()

        await answer(key, ['once'])

        expect(views[0].onceBlocked).toBe(true)
        expect(views[0].offerAlways).toBe(false)
        expect(views[0].notes).toEqual([language.scheduledRuns.pauseFolderOff('Fixer')])
        expect(posts).toEqual([])

        await answer(key, ['deny'])

        expect(posts).toEqual([{ question: 1, d: 'deny' }])
        expect(await full(key)).toMatchObject({ state: 'answered', answer: { d: 'deny' } })
    })
})

describe('a stored offer is never a button', () => {
    const offers = {
        offerAlways: true, offerRun: true, offerServer: true, changeLimit: 7, capReached: 3, autoReason: 'exists', autoLimit: 2,
        grantFolder: 'other', grantSession: true,
    }
    const storedView = (edit: (view: Record<string, unknown>) => void) => (entry: Record<string, unknown>) => {
        edit((entry.pause as { ask: { view: Record<string, unknown> } }).ask.view)
    }
    const shownOffers = (view: ToolApprovalView) => ({
        offerRun: view.offerRun, offerServer: view.offerServer, capReached: view.capReached, autoReason: view.autoReason,
        autoLimit: view.autoLimit, grantFolder: view.grantFolder, grantSession: view.grantSession,
    })

    test('the offers of a stored view do not show, and "always" is offered only while the setting is off', async () => {
        const key = await question()
        await rig.editEntry(key, storedView((view) => { Object.assign(view, offers) }))

        await answer(key, ['later'])

        expect(shownOffers(views[0])).toEqual({})
        expect(views[0].offerAlways).toBe(true)
        expect(views[0].changeLimit).toBe(await readFolderChangeLimit())

        expect((await setFileChangesGrant(ASSISTANT, true)).ok).toBe(true)
        await answer(key, ['always'])

        expect(views[1].offerAlways).toBe(false)
        expect(views[1].changeLimit).toBeUndefined()
        expect(posts).toEqual([])
    })

    test.each([
        ['a runnable file', PLAIN_RUNNABLE, () => { }],
        ['a change without an Undo copy', undefined, () => { rig.folder.store.files.set(FOLDER_UNDO_INDEX_KEY, new TextEncoder().encode('{"v":99}')) }],
    ] as const)('%s offers no "always"', async (_name, round, prepare) => {
        const key = await question(round, prepare)
        await rig.editEntry(key, storedView((view) => { Object.assign(view, offers) }))

        await answer(key, ['later'])

        expect(views[0].offerAlways).toBe(false)
        expect(views[0].changeLimit).toBeUndefined()
    })

    test('a question that was asked again says so', async () => {
        const key = await question()
        await rig.editEntry(key, (entry) => { entry.question = 2 })

        await answer(key, ['later'])

        expect(views[0].notes).toEqual([language.scheduledRuns.pauseAskAgain])
    })
})

/** A name as the window shows it, in its own isolate. */
const iso = (name: string) => `\u2068${name}\u2069`

/** Stores what a run that went on would have stored of its earlier work, with the number the question was first asked with. */
const storeRun = (key: string, rows: unknown[], question = 2, firstQuestion = question) => rig.editEntry(key, (entry) => {
    Object.assign(entry, { question, firstQuestion })
    Object.assign(entry.pause as Record<string, unknown>, { run: { asked: 2, rounds: 1, covers: 1, rows } })
})

describe('the window of a run that already did something', () => {
    const fileRow = (path: string, extra: Record<string, unknown> = {}) => ({ tool: 'folder_write', path, outcome: 'ran', ...extra })

    test('lists each change and each server once, in the order of the rows', async () => {
        const key = await question()
        await storeRun(key, [
            fileRow('new.md', { made: true }),
            { tool: 'search', server: 'Notes', outcome: 'called', count: 2 },
            fileRow('a.txt'),
            fileRow('old.txt', { tool: 'folder_move', to: 'kept/old.txt' }),
            fileRow('secret.txt', { outcome: 'denied' }),
            { tool: 'post', server: 'Notes', outcome: 'called' },
            { tool: 'list', server: 'Other', outcome: 'called' },
        ])

        await answer(key, ['later'])

        const text = language.scheduledRuns
        expect(views[0].notes).toEqual([text.pauseBefore([
            text.pauseBeforeNew(iso('new.md')), text.pauseBeforeCalled(iso('Notes'), 3), text.pauseBeforeChanged(iso('a.txt')),
            text.pauseBeforeMoved(iso('old.txt -> kept/old.txt')), text.pauseBeforeDenied(iso('secret.txt')), text.pauseBeforeCalled(iso('Other'), 1),
        ].join(', '))])
        expect(text.pauseBeforeCalled('Notes', 1)).toBe('Notes (1 call)')
    })

    test('names ten and counts the rest', async () => {
        const key = await question()
        await storeRun(key, Array.from({ length: 12 }, (_, n) => fileRow(`f${n}.txt`)))

        await answer(key, ['later'])

        const text = language.scheduledRuns
        expect(views[0].notes).toEqual([text.pauseBefore([
            ...Array.from({ length: 10 }, (_, n) => text.pauseBeforeChanged(iso(`f${n}.txt`))), text.pauseBeforeMore(2),
        ].join(', '))])
    })

    test('a list with only denied rows is shown', async () => {
        const key = await question()
        await storeRun(key, [fileRow('x.txt', { outcome: 'denied' })])

        await answer(key, ['later'])

        expect(views[0].notes).toEqual([language.scheduledRuns.pauseBefore(language.scheduledRuns.pauseBeforeDenied(iso('x.txt')))])
    })

    test('a path the model made up is one clipped line without bidi or control characters', async () => {
        const key = await question()
        await storeRun(key, [fileRow(`a\nb\u202Ec\u2069d/${'x'.repeat(300)}`)])

        await answer(key, ['later'])

        const shown = `a b c d/${'x'.repeat(300)}`.slice(0, 160)
        expect(views[0].notes).toEqual([language.scheduledRuns.pauseBefore(language.scheduledRuns.pauseBeforeChanged(iso(`${shown}…`)))])
    })

    test('the run’s next question is not one asked again; a re-ask of it is', async () => {
        const key = await question()
        await storeRun(key, [], 2, 2)

        await answer(key, ['later'])

        expect(views[0].notes).toEqual([])

        await storeRun(key, [], 3, 2)
        await answer(key, ['later'])

        expect(views[1].notes).toEqual([language.scheduledRuns.pauseAskAgain])
    })
})

describe('a schedule that has run again since', () => {
    /** Puts the ledger entry of the question's schedule as a later pass would leave it. */
    function ledger(slotOffset: number | null, state = 'done', reason?: string): void {
        const file = rig.harness.file() as { ledger: Record<string, Record<string, unknown>> }
        const { [ITEM_ID]: own, ...rest } = file.ledger
        const next = slotOffset === null ? {} : {
            [ITEM_ID]: { ...own, slotAt: (own.slotAt as number) + slotOffset, state, ...(reason === undefined ? {} : { reason }) },
        }
        rig.harness.put({ ...file, ledger: { ...rest, ...next } })
    }

    test.each([
        ['claimed', undefined], ['done', undefined], ['failed', undefined], ['failed', 'paused'],
    ])('a later slot that is %s (%s) is said', async (state, reason) => {
        const key = await question()
        ledger(60_000, state, reason)

        await answer(key, ['later'])

        expect(views[0].notes).toEqual([language.scheduledRuns.pauseRanAgain])
    })

    test.each([
        ['an equal slot', 0, 'done'], ['an older slot', -60_000, 'done'], ['a skipped later slot', 60_000, 'skipped'],
        ['a missed later slot', 60_000, 'missed'], ['no entry', null, 'done'],
    ] as const)('%s is not said', async (_name, offset, state) => {
        const key = await question()
        ledger(offset, state)

        await answer(key, ['later'])

        expect(views[0].notes).toEqual([])
    })

    test.each([
        ['refuses', async () => ({ ok: false as const, reason: 'failed' as const })],
        ['throws', async () => { throw new Error('connection lost') }],
    ])('a read that %s says nothing and the window still opens', async (_name, snapshot) => {
        vi.spyOn(console, 'error').mockImplementation(() => { })
        const key = await question()
        ledger(60_000)

        await answer(key, ['later'], { snapshot })

        expect(views[0].notes).toEqual([])
    })
})

describe('"always" in the window of a scheduled question', () => {
    test('has its own words, with the limit, and only where "always" is offered', async () => {
        const key = await question()

        await answer(key, ['later'])

        expect(views[0].changesNote).toBe(language.scheduledRuns.pauseAlwaysNote(await readFolderChangeLimit()))

        expect((await setFileChangesGrant(ASSISTANT, true)).ok).toBe(true)
        await answer(key, ['later'])

        expect(views[1].offerAlways).toBe(false)
        expect(views[1].changesNote).toBeUndefined()
    })

    test('a question number that moved while the window was open sends nothing and shows the window again', async () => {
        const key = await question()

        await answer(key, [{ press: 'always', meanwhile: async () => { await rig.editEntry(key, (entry) => { entry.question = 2 }) } }, 'later'])

        expect(posts).toEqual([])
        expect(views).toHaveLength(2)
        expect(views[1].notes).toEqual([language.scheduledRuns.pauseAskAgain])
    })
})

describe('a dropped entry', () => {
    test('reads as gone', () => {
        expect(readQuestion({ status: 200, body: { class: 'dropped' } })).toEqual({ kind: 'gone' })
    })
})
