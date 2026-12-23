// @vitest-environment jsdom

/**
 * The workspace step of the assistant delete (order 50) over the real delete contract: the confirmation names the server
 * folder and its file count, the confirmed delete acts on exactly what was shown, and a Node page takes back the assistant's
 * saved approvals and undo journal active or not. The server is the fetch seam; the grants and memory steps are stubs that
 * log their calls. The conversation engine and the writer are real; the model request, the tokenizer and `DBState` are
 * mocked, as in `assistantDelete.svelte.test.ts`. (NR) = new-rule regression.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    removeGrants: vi.fn(async (_scope: string) => true),
    removeUndo: vi.fn(async (_scope: string) => { }),
}))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../request/interceptorSuppression', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../request/interceptorSuppression')>()),
    suppressInterceptorsFor: vi.fn(),
}))
vi.mock('../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: vi.fn(() => undefined),
}))
vi.mock('../../../tokenizer', () => ({ tokenizeNum: async (text: string) => new Array<number>(text.length).fill(0) }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../../mcp/toolGrants', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../mcp/toolGrants')>()),
    removeWorkspaceToolGrants: h.removeGrants,
}))
vi.mock('../../mcp/folder/folderUndo', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../mcp/folder/folderUndo')>()),
    removeWorkspaceFolderUndo: h.removeUndo,
}))

import { language } from 'src/lang'
import { LLMFormat } from '../../../model/types'
import { resetPageStorageModeForTests, setPageStorageMode } from '../../../storage/pageStorageMode'
import { setNodeCapsSourceForTests } from '../../../storage/nodeStorage'
import { DBState } from '../../../stores.svelte'
import { createNodeFolderBackend, setNodeFolderSourceForTests } from '../../mcp/folder/folderBackendNode'
import { resetServerChatGrantsForTests } from '../../mcp/serverChatGrants.svelte'
import { ASSISTANT_DELETE_PREPARE_MS, deleteAssistant, registerAssistantDeleteStep, resetAssistantDeleteSteps, type AssistantDeleteInfo } from '../assistants/assistantLifecycle'
import { findAssistant } from '../assistants/assistantModel'
import { createAssistant } from '../assistants/assistantStore'
import { resetConversationWriter, setConversationHooks } from '../conversations/conversationStore'
import { registerNodeWorkspaceDeleteStep } from '../nodeWorkspace/nodeWorkspace'
import { newUtilityConversation, setUtilityPrompts, utilityConversation, utilitySelection } from '../utilityConversation.svelte'

const log: string[] = []
let lines: string[] = []
let list: (id: string) => Response | Promise<Response>
let del: (id: string) => Response | Promise<Response>
let caps: () => Response | Promise<Response>
let requests: string[] = []

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status })
}

const folderList = (files: number | null) => (id: string) => json({ root: true, maxBytes: 1, maxFiles: 1, folders: [{ id, on: true, files, bytes: files === null ? null : files * 3 }], unknown: [] })

// The assistant made last: the id the stub server answers for.
let current = ''

function make(): string {
    current = (createAssistant({ presetId: 'p1', name: 'Helper' }) as { id: string }).id
    return current
}

function stub(key: string, order: number): void {
    registerAssistantDeleteStep({
        key,
        order,
        describe: () => null,
        invalidate: () => { log.push(`invalidate:${key}`) },
        remove: () => { log.push(`remove:${key}`) },
    })
}

async function remove(id: string, answer = true): Promise<Awaited<ReturnType<typeof deleteAssistant>>> {
    return await deleteAssistant(id, async (info: AssistantDeleteInfo) => {
        lines = info.lines
        log.push('confirm')
        return answer
    })
}

beforeEach(async () => {
    log.length = 0
    lines = []
    requests = []
    h.removeGrants.mockReset()
    h.removeGrants.mockResolvedValue(true)
    h.removeUndo.mockReset()
    h.removeUndo.mockResolvedValue(undefined)
    list = folderList(3)
    del = () => { log.push('DELETE'); return json({ ok: true, folder: 'removed' }) }
    caps = () => json({ workspace: 1, now: Date.now() })
    resetAssistantDeleteSteps()
    utilityConversation.mode = 'utility'
    utilityConversation.runId = null
    utilityConversation.preparing = false
    h.request.mockReset()
    h.request.mockImplementation(async () => ({ type: 'success', result: 'reply' }))
    resetServerChatGrantsForTests()
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: vi.fn(), fetchLogRedactor: () => (_field, text) => text })
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        maxContext: 200_000,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'VOICE' }],
    }
    setPageStorageMode({ kind: 'store2' })
    Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
    setNodeFolderSourceForTests({
        origin: 'http://h',
        authHeader: async () => 't',
        fetch: async (url, init) => {
            requests.push(`${init.method} ${url.slice('http://h'.length)}`)
            const id = current
            if (init.method === 'GET') {
                return await list(id)
            }
            if (init.method === 'DELETE') {
                return await del(id)
            }
            return json({ ok: true })
        },
    })
    setNodeCapsSourceForTests({ fetch: async () => await caps(), authHeader: async () => 't' })
    setUtilityPrompts({ confirmDeleteOldest: vi.fn(async () => true), confirmCap: vi.fn(async () => false) })
    utilitySelection.presetId = 'p1'
    await newUtilityConversation(async () => true)
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    registerNodeWorkspaceDeleteStep()
    stub('grants', 100)
    stub('memory', 200)
})

afterEach(() => {
    vi.useRealTimers()
    resetAssistantDeleteSteps()
    setNodeFolderSourceForTests()
    setNodeCapsSourceForTests()
    Reflect.deleteProperty(globalThis, '__NODE__')
    resetPageStorageModeForTests()
    setUtilityPrompts(null)
    setConversationHooks(null)
    resetConversationWriter()
    vi.restoreAllMocks()
})

describe('T-DEL1 a Node page deletes the folder with the assistant', () => {
    test('(NR) the confirmation names the folder with its file count; the confirmed delete removes the folder, then the rows and the journal, then the later steps', async () => {
        const id = make()

        expect(await remove(id)).toEqual({ ok: true })

        expect(lines).toEqual([language.utility.assistantDeleteWorkspaceLine(3)])
        expect(requests).toEqual([`GET /api/workspace`, `DELETE /api/workspace/${id}`])
        expect(h.removeGrants).toHaveBeenCalledWith(`assistant:${id}`)
        expect(h.removeUndo).toHaveBeenCalledWith(`assistant:${id}`)
        expect(log.indexOf('DELETE')).toBeLessThan(log.indexOf('remove:grants'))
        expect(log.indexOf('remove:grants')).toBeLessThan(log.indexOf('remove:memory'))
        expect(findAssistant(id)).toBeUndefined()
    })

    test('(NR) a declined confirmation sends no DELETE and removes nothing', async () => {
        const id = make()

        expect(await remove(id, false)).toEqual({ ok: false, reason: 'declined' })

        expect(requests).toEqual([`GET /api/workspace`])
        expect(h.removeGrants).not.toHaveBeenCalled()
        expect(h.removeUndo).not.toHaveBeenCalled()
    })

    test('(NR) a failing DELETE keeps the assistant, the grants and the memory, and ends the hold', async () => {
        const id = make()
        del = () => { log.push('DELETE'); return json({ ok: false }, 500) }

        expect(await remove(id)).toEqual({ ok: false, reason: 'failed', failed: 'workspace' })

        expect(findAssistant(id)).toBeDefined()
        expect(log).not.toContain('remove:grants')
        expect(log).not.toContain('remove:memory')
        expect(h.removeGrants).not.toHaveBeenCalled()
        expect(h.removeUndo).not.toHaveBeenCalled()
        requests.length = 0
        expect(await createNodeFolderBackend().checkRoot(`node-workspace:${id}`)).toMatchObject({ ok: true })
    })

    test('(NR) a network failure of the DELETE keeps the assistant', async () => {
        const id = make()
        del = () => { throw new TypeError('down') }

        expect(await remove(id)).toEqual({ ok: false, reason: 'failed', failed: 'workspace' })
        expect(findAssistant(id)).toBeDefined()
    })

    test('(NR) a 409 of the DELETE keeps the assistant', async () => {
        const id = make()
        del = () => json({ ok: false, code: 'state-unreadable' }, 409)

        expect(await remove(id)).toEqual({ ok: false, reason: 'failed', failed: 'workspace' })
        expect(findAssistant(id)).toBeDefined()
    })

    test('(NR) a DELETE the server does not have (404) deletes the assistant', async () => {
        const id = make()
        del = () => json({}, 404)

        expect(await remove(id)).toEqual({ ok: true })
        expect(findAssistant(id)).toBeUndefined()
    })

    test('(NR) a refused root answers no folder: no line, the DELETE still drops the switch, `kept` deletes the assistant', async () => {
        const id = make()
        list = (assistant) => json({ root: false, folders: [{ id: assistant, on: true }] })
        del = () => json({ ok: true, folder: 'kept' })

        expect(await remove(id)).toEqual({ ok: true })

        expect(lines).toEqual([])
        expect(requests).toContain(`DELETE /api/workspace/${id}`)
    })

    test('(NR) an assistant the server holds no folder for gets no line; the DELETE still goes out', async () => {
        const id = make()
        list = () => json({ root: true, maxBytes: 1, maxFiles: 1, folders: [], unknown: [] })

        expect(await remove(id)).toEqual({ ok: true })

        expect(lines).toEqual([])
        expect(requests).toContain(`DELETE /api/workspace/${id}`)
    })

    test('(NR) an unreadable list says the folder and its files will be deleted without a count', async () => {
        const id = make()
        list = () => json({ ok: false }, 500)

        expect(await remove(id)).toEqual({ ok: true })

        expect(lines).toEqual([language.utility.assistantDeleteWorkspaceLine(null)])
        expect(requests).toContain(`DELETE /api/workspace/${id}`)
    })

    test('(NR) an empty folder and a folder of unknown size have their own lines', async () => {
        const first = make()
        list = folderList(0)
        await remove(first)
        expect(lines).toEqual([language.utility.assistantDeleteWorkspaceLine(0)])

        const second = make()
        list = folderList(null)
        await remove(second)
        expect(lines).toEqual([language.utility.assistantDeleteWorkspaceLine(null)])
    })

    test('(NR) a read that is still pending after the wait gives the unknown-count line, and its late answer changes nothing', async () => {
        const id = make()
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        let answer: () => void = () => { }
        list = (assistant) => new Promise<Response>((resolve) => { answer = () => resolve(folderList(0)(assistant)) })

        const pending = remove(id)
        await vi.advanceTimersByTimeAsync(ASSISTANT_DELETE_PREPARE_MS)
        expect(lines).toEqual([language.utility.assistantDeleteWorkspaceLine(null)])
        answer()

        expect(await pending).toEqual({ ok: true })
        expect(lines).toEqual([language.utility.assistantDeleteWorkspaceLine(null)])
        expect(requests).toContain(`DELETE /api/workspace/${id}`)
    })

    test('(NR) an availability check that is still pending after the wait names no folder, and sends no DELETE when it settles late', async () => {
        const id = make()
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        let answer: () => void = () => { }
        caps = () => new Promise<Response>((resolve) => { answer = () => resolve(json({ workspace: 1, now: Date.now() })) })

        const pending = remove(id)
        await vi.advanceTimersByTimeAsync(ASSISTANT_DELETE_PREPARE_MS)
        answer()

        expect(await pending).toEqual({ ok: true })
        expect(lines).toEqual([])
        expect(requests.filter((request) => request.startsWith('DELETE'))).toEqual([])
        expect(h.removeGrants).toHaveBeenCalledWith(`assistant:${id}`)
    })

    test('(NR) an availability check that settles while the confirmation is open changes nothing: no read, no line, and no DELETE after the confirm', async () => {
        const id = make()
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        let answer: () => void = () => { }
        caps = () => new Promise<Response>((resolve) => { answer = () => resolve(json({ workspace: 1, now: Date.now() })) })
        let confirmAnswer: (value: boolean) => void = () => { }
        const open = new Promise<boolean>((resolve) => { confirmAnswer = resolve })

        const pending = deleteAssistant(id, async (info: AssistantDeleteInfo) => {
            lines = info.lines
            log.push('confirm')
            return await open
        })
        await vi.advanceTimersByTimeAsync(ASSISTANT_DELETE_PREPARE_MS)
        expect(log).toContain('confirm')
        expect(lines).toEqual([])

        answer()
        await vi.advanceTimersByTimeAsync(50)
        expect(requests).toEqual([])
        confirmAnswer(true)

        expect(await pending).toEqual({ ok: true })
        expect(lines).toEqual([])
        expect(requests.filter((request) => request.startsWith('DELETE'))).toEqual([])
        expect(log).not.toContain('DELETE')
        expect(h.removeGrants).toHaveBeenCalledWith(`assistant:${id}`)
    })

    test('(NR) a folder read that settles while the confirmation is open leaves the sealed unknown-count line, and the DELETE still goes out once', async () => {
        const id = make()
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        let answer: () => void = () => { }
        list = (assistant) => new Promise<Response>((resolve) => { answer = () => resolve(folderList(0)(assistant)) })
        let confirmAnswer: (value: boolean) => void = () => { }
        const open = new Promise<boolean>((resolve) => { confirmAnswer = resolve })
        const sealed = [language.utility.assistantDeleteWorkspaceLine(null)]

        const pending = deleteAssistant(id, async (info: AssistantDeleteInfo) => {
            lines = info.lines
            log.push('confirm')
            return await open
        })
        await vi.advanceTimersByTimeAsync(ASSISTANT_DELETE_PREPARE_MS)
        expect(lines).toEqual(sealed)

        answer()
        await vi.advanceTimersByTimeAsync(50)
        expect(lines).toEqual(sealed)
        confirmAnswer(true)

        expect(await pending).toEqual({ ok: true })
        expect(lines).toEqual(sealed)
        expect(requests.filter((request) => request.startsWith('DELETE'))).toEqual([`DELETE /api/workspace/${id}`])
    })

    test('(NR) a Node page whose server has no workspace holds nothing: during the delete a folder op of the assistant still reaches the server', async () => {
        const id = make()
        caps = () => json({ now: 1 })
        let finish: (value: boolean) => void = () => { }
        h.removeGrants.mockImplementation(() => new Promise<boolean>((resolve) => { finish = resolve }))

        const pending = remove(id)
        await vi.waitFor(() => expect(h.removeGrants).toHaveBeenCalled())
        requests.length = 0
        expect(await createNodeFolderBackend().checkRoot(`node-workspace:${id}`)).toMatchObject({ ok: true })
        expect(requests).toEqual([`POST /api/workspace/fs/check`])
        finish(true)

        expect(await pending).toEqual({ ok: true })
    })

    test.each([
        ['caps without the workspace', () => json({ now: 1 })],
        ['a caps request that fails', () => { throw new TypeError('down') }],
    ] as [string, () => Response][])('(NR) %s: no line and no request, the assistant is deleted, and the Node-page removals still run', async (_label, answer) => {
        const id = make()
        caps = answer

        expect(await remove(id)).toEqual({ ok: true })

        expect(lines).toEqual([])
        expect(requests).toEqual([])
        expect(h.removeGrants).toHaveBeenCalledWith(`assistant:${id}`)
        expect(h.removeUndo).toHaveBeenCalledWith(`assistant:${id}`)
    })

    test('(NR) while the DELETE runs every folder op of the assistant answers not-consented without a request, and the hold ends with the delete', async () => {
        const id = make()
        let answer: () => void = () => { }
        del = () => new Promise<Response>((resolve) => { answer = () => resolve(json({ ok: true, folder: 'removed' })) })

        const pending = remove(id)
        await vi.waitFor(() => expect(requests.some((request) => request.startsWith('DELETE'))).toBe(true))
        requests.length = 0
        expect(await createNodeFolderBackend().checkRoot(`node-workspace:${id}`)).toEqual({ ok: false, code: 'not-consented' })
        expect(requests).toEqual([])
        answer()
        expect(await pending).toEqual({ ok: true })

        expect(await createNodeFolderBackend().checkRoot(`node-workspace:${id}`)).toMatchObject({ ok: true })
        expect(requests).toEqual([`POST /api/workspace/fs/check`])
    })

    test('(NR) a take-back of the grants that does not save is reported as a note and does not stop the delete', async () => {
        const id = make()
        h.removeGrants.mockResolvedValue(false)

        expect(await remove(id)).toEqual({ ok: true, notes: ['grants-not-saved'] })
        expect(h.removeUndo).toHaveBeenCalled()
    })
})

describe('T-DEL2 a page that is not a Node page', () => {
    test('(NR) no request, no removal, no line', async () => {
        Reflect.deleteProperty(globalThis, '__NODE__')
        const id = make()

        expect(await remove(id)).toEqual({ ok: true })

        expect(lines).toEqual([])
        expect(requests).toEqual([])
        expect(h.removeGrants).not.toHaveBeenCalled()
        expect(h.removeUndo).not.toHaveBeenCalled()
    })
})
