// @vitest-environment jsdom

/**
 * The assistant's change list over the real engine, where older changes of a reply or run are gone (#2888). (RR) = fails on the
 * base; (CG) = guard.
 *
 * REAL: the component, the grouping module, the run store and undo panel, the undo engine, the folder change log over the rig's
 * in-memory store (settled writes come from the real `journaledWrite`). FAKE: the platform probe, the workspace consent (a Node
 * workspace is bound by the server's switches; here the assistant's scope is bound to the rig's folder).
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { ByteStore } from 'src/ts/storage/store/contract'

const h = vi.hoisted(() => ({ store: null as ByteStore | null, boundWs: '', boundCanon: '' }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: true }))
vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true), alertSelect: vi.fn(async () => '0'), alertToast: vi.fn() }))
vi.mock('src/ts/globalApi.svelte', () => ({ downloadFile: vi.fn(), saveAsset: vi.fn(), loadAsset: vi.fn(), getFileSrc: vi.fn(), readImage: vi.fn() }))
vi.mock('src/ts/util', () => ({ selectMultipleFileObjects: vi.fn(), selectSingleFileObject: vi.fn() }))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: vi.fn() }))
vi.mock('src/ts/process/mcp/folder/folderConsent', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/mcp/folder/folderConsent')>()),
    getFolderConsent: async (ws: string) => ws === h.boundWs ? h.boundCanon : null,
}))
vi.mock('src/ts/process/mcp/folder/folderUndo', async (importOriginal) => {
    const real = await importOriginal<typeof import('src/ts/process/mcp/folder/folderUndo')>()
    return { ...real, cancelFolderUndo: vi.fn(real.cancelFolderUndo) }
})

import { cancelFolderUndo, journaledWrite } from 'src/ts/process/mcp/folder/folderUndo'
import { createRig, putIndex, readIndexOf, sha, type Rig } from 'src/ts/process/mcp/folder/tests/folderUndoRig'
import { schedRunId } from 'src/ts/process/utility/schedules/schedTools'
import { utilityConversation } from 'src/ts/process/utility/utilityConversation.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import ManagerAssistantWorkspaceUndo from '../ManagerAssistantWorkspaceUndo.svelte'

const ASSISTANT = '11111111-1111-4111-8111-111111111111'
const WS = `assistant:${ASSISTANT}`
const CANON = `node-workspace:${ASSISTANT}`
const SCHEDULED = schedRunId('a', '2026-12-22T08:00', 1_766_390_400_000)
// A copy in the page's own realm: the write fake checks `instanceof Uint8Array`, which a TextEncoder result fails under jsdom.
const enc = (value: string) => new Uint8Array(new TextEncoder().encode(value))
const mounted: Array<{ instance: object, target: HTMLElement }> = []
let rig: Rig

beforeAll(async () => {
    await import('src/ts/process/utility/utilityConversation.svelte')
}, 60000)

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    setPageStorageMode({ kind: 'store2' })
    rig = createRig(h, { canon: CANON })
    h.boundWs = WS
    h.boundCanon = rig.canon
    utilityConversation.runId = null
    utilityConversation.assistantId = null
    vi.mocked(cancelFolderUndo).mockClear()
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => { })
        target.remove()
    }
    utilityConversation.runId = null
    utilityConversation.assistantId = null
    rig.dispose()
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

async function edit(rel: string, run: string): Promise<void> {
    rig.fake.file(rel, enc('v0'))
    const result = await journaledWrite({
        ws: WS, conv: 'c1', canon: rig.canon, undo: 'keep', signal: new AbortController().signal, run,
        op: { op: 'replace', rel, bytes: enc('v1'), preHash: sha('v0'), preImage: enc('v0') },
    })
    if (!result.ok) {
        throw new Error(`setup edit failed: ${JSON.stringify(result)}`)
    }
}

/** Two changes of `run`, the first of which then leaves the history. */
async function trimmed(run: string, prefix: string): Promise<void> {
    await edit(`${prefix}-old.md`, run)
    await edit(`${prefix}-kept.md`, run)
    putIndex(rig.store, readIndexOf(rig.store).entries.filter((entry) => entry.rel !== `${prefix}-old.md`))
}

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(ManagerAssistantWorkspaceUndo, { target, props: { id: ASSISTANT } }), target })
    flushSync()
    return target
}

const all = (root: HTMLElement, id: string) => [...root.querySelectorAll<HTMLButtonElement>(`[data-testid="${id}"]`)]
const one = (root: HTMLElement, id: string) => root.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)
const fileText = (rel: string) => rig.fake.dump().files[rel]?.text

async function until(check: () => void): Promise<void> {
    await vi.waitFor(() => {
        flushSync()
        check()
    }, { timeout: 5000 })
}

describe('one change left of a reply or run whose older changes are gone', () => {
    test.each([
        ['reply', 'r1', 'Undo this reply', 'Older changes of this reply are no longer kept, so they can\'t be undone. Some files may not return to how they were before the reply.'],
        ['run', SCHEDULED, 'Undo this run', 'Older changes of this run are no longer kept, so they can\'t be undone. Some files may not return to how they were before the run.'],
    ])('(RR) L3 a %s shows both buttons, and the group button asks first', async (_word, run, label, sentence) => {
        await trimmed(run, 'a')
        const root = open()
        await until(() => expect(all(root, 'manager-node-undo-reply')).toHaveLength(1))
        expect(all(root, 'manager-node-undo-button')).toHaveLength(1)
        expect(one(root, 'manager-node-undo-reply')?.textContent?.trim()).toBe(label)

        one(root, 'manager-node-undo-reply')!.click()
        await until(() => expect(one(root, 'folder-undo-rest')).not.toBeNull())
        expect(one(root, 'folder-undo-older-gone')?.textContent).toBe(sentence)
        expect(fileText('a-kept.md')).toBe('v1')

        one(root, 'folder-undo-rest')!.click()
        await until(() => expect(fileText('a-kept.md')).toBe('v0'))
        await until(() => expect(one(root, 'folder-undo-status')?.textContent).toContain(sentence))
    })

    test('(CG) a single change of a complete reply stays one row', async () => {
        await edit('solo.md', 'r1')
        const root = open()
        await until(() => expect(all(root, 'manager-node-undo-button')).toHaveLength(1))

        expect(all(root, 'manager-node-undo-reply')).toHaveLength(0)
    })

    test('(RR) T65 a scheduled run that lost older changes and a copy: both panels say Undo the rest, and the notice says run (MC-16639, MC-16313)', async () => {
        await edit('kept.md', SCHEDULED)
        await trimmed(SCHEDULED, 'a')
        rig.store.files.delete(readIndexOf(rig.store).entries.find((entry) => entry.rel === 'kept.md')!.preKey as string)
        const root = open()
        await until(() => expect(all(root, 'manager-node-undo-reply')).toHaveLength(1))
        one(root, 'manager-node-undo-reply')!.click()
        await until(() => expect(one(root, 'folder-undo-rest')?.disabled).toBe(false))
        one(root, 'folder-undo-rest')!.click()
        await until(() => expect(one(root, 'folder-undo-panel')?.textContent).toContain('Some files can\'t be restored'))
        await until(() => expect(one(root, 'folder-undo-rest')?.disabled).toBe(false))
        const sentence = 'Older changes of this run are no longer kept, so they can\'t be undone. Some files may not return to how they were before the run.'
        expect(one(root, 'folder-undo-older-gone')?.textContent).toBe(sentence)
        one(root, 'folder-undo-rest')!.click()
        await until(() => expect(fileText('a-kept.md')).toBe('v0'))
        await until(() => expect(one(root, 'folder-undo-status')?.textContent).toContain(sentence))
        expect(fileText('kept.md')).toBe('v1')
    })

    test('(CG) U4c a new reply leaves a conflict panel open with its buttons off, and Cancel releases it once', async () => {
        await edit('a.md', 'r1')
        await edit('b.md', 'r1')
        rig.fake.file('a.md', enc('edited'))
        const root = open()
        await until(() => expect(all(root, 'manager-node-undo-reply')).toHaveLength(1))
        one(root, 'manager-node-undo-reply')!.click()
        await until(() => expect(one(root, 'folder-undo-skip')).not.toBeNull())

        utilityConversation.runId = 'run-x'
        utilityConversation.assistantId = ASSISTANT
        flushSync()
        expect(one(root, 'folder-undo-skip')!.disabled).toBe(true)
        expect(one(root, 'folder-undo-restore-anyway')!.disabled).toBe(true)

        one(root, 'folder-undo-cancel')!.click()
        flushSync()
        expect(one(root, 'folder-undo-panel')).toBeNull()
        expect(vi.mocked(cancelFolderUndo)).toHaveBeenCalledTimes(1)
    })
})
