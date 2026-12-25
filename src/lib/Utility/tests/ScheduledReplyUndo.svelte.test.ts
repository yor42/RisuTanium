// @vitest-environment jsdom

/**
 * T3b-38 the control of an imported scheduled reply (MC-15720): Undo while the folder change log holds the run's copies, the line
 * "Undo is no longer available for this reply." while a log still records the run's changes, and nothing otherwise.
 *
 * REAL: the component, the run store and undo panel, the undo engine, the folder change log over the rig's in-memory store (settled
 * writes come from the real `journaledWrite`), the approval log (`appendAuditAwaited` on loops bound with `bindAuditRunId`), the
 * turn-id derivation. FAKE: the platform probe (a Node page), the saved-conversation lookup and the workspace consent (a Node
 * workspace is bound by the server's switches; here the assistant's scope is bound to the rig's folder).
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { ByteStore } from 'src/ts/storage/store/contract'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    node: true,
    boundWs: '',
    boundCanon: '',
    turns: [] as unknown[],
    otherTurns: [] as unknown[],
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, get isNodeServer() { return h.node } }))
vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true), alertSelect: vi.fn(async () => '0'), alertToast: vi.fn() }))
vi.mock('src/ts/globalApi.svelte', () => ({ downloadFile: vi.fn(), saveAsset: vi.fn(), loadAsset: vi.fn(), getFileSrc: vi.fn(), readImage: vi.fn() }))
vi.mock('src/ts/util', () => ({ selectMultipleFileObjects: vi.fn(), selectSingleFileObject: vi.fn() }))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: vi.fn() }))
vi.mock('src/ts/process/utility/conversations/conversationStore', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/utility/conversations/conversationStore')>()),
    getSavedConversation: (id: string) => id === 'c1' ? { id, record: {}, turns: h.turns } : id === 'c2' ? { id, record: {}, turns: h.otherTurns } : undefined,
}))
vi.mock('src/ts/process/mcp/folder/folderConsent', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/mcp/folder/folderConsent')>()),
    getFolderConsent: async (ws: string) => ws === h.boundWs ? h.boundCanon : null,
}))

vi.mock('src/ts/process/mcp/folder/folderUndo', async (importOriginal) => {
    const real = await importOriginal<typeof import('src/ts/process/mcp/folder/folderUndo')>()
    return { ...real, cancelFolderUndo: vi.fn(real.cancelFolderUndo) }
})

import { language } from 'src/lang'
import { newToolLoop } from 'src/ts/process/request/toolLoop'
import { appendAuditAwaited, bindAuditRunId, resetToolAuditForTests } from 'src/ts/process/mcp/toolAudit'
import { cancelFolderUndo, journaledWrite } from 'src/ts/process/mcp/folder/folderUndo'
import { utilityConversation } from 'src/ts/process/utility/utilityConversation.svelte'
import { createRig, readIndexOf, sha, type Rig } from 'src/ts/process/mcp/folder/tests/folderUndoRig'
import { FOLDER_UNDO_BLOB_PREFIX } from 'src/ts/process/mcp/folder/folderUndoPlan'
import type { Turn } from 'src/ts/process/utility/conversations/conversationModel'
import { schedRecordKey } from 'src/ts/process/utility/schedules/scheduleRecordKey'
import { schedRunId } from 'src/ts/process/utility/schedules/schedTools'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import ScheduledReplyUndo from '../ScheduledReplyUndo.svelte'

const ASSISTANT = '11111111-1111-4111-8111-111111111111'
const WS = `assistant:${ASSISTANT}`
const CANON = `node-workspace:${ASSISTANT}`
const SLOT = '2026-12-22T08:00'
const SLOT_AT = 1_766_390_400_000
const RUN = schedRunId('r1', SLOT, SLOT_AT)
const OTHER_RUN = schedRunId('r1', SLOT, SLOT_AT + 60_000)
// A copy in the page's own realm: the write fake checks `instanceof Uint8Array`, which a TextEncoder result fails under jsdom.
const enc = (value: string) => new Uint8Array(new TextEncoder().encode(value))
const mounted: Array<{ instance: object, target: HTMLElement }> = []
let rig: Rig

function importedTurns(attempt = 1, slotAt = SLOT_AT): Turn[] {
    const key = schedRecordKey('r1', SLOT, slotAt, attempt)
    return [
        { id: `${key}/u`, role: 'user', content: 'water the plants', at: slotAt, sched: { id: 'r1', slot: SLOT } },
        { id: `${key}/a`, role: 'assistant', content: 'done', at: slotAt + 5_000, state: 'done' },
    ]
}

beforeAll(async () => {
    // The undo run store stays closed until the Utility conversation module has loaded.
    await import('src/ts/process/utility/utilityConversation.svelte')
}, 60000)

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    setPageStorageMode({ kind: 'store2' })
    rig = createRig(h, { canon: CANON })
    resetToolAuditForTests()
    h.node = true
    h.boundWs = WS
    h.boundCanon = rig.canon
    h.turns = importedTurns()
    h.otherTurns = importedTurns(1, SLOT_AT + 60_000)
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
    resetToolAuditForTests()
    rig.dispose()
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

/** A settled replace of `rel` journaled under `run`, written by the real engine. */
async function edit(rel: string, run = RUN): Promise<void> {
    rig.fake.file(rel, enc('v0'))
    const result = await journaledWrite({
        ws: WS, conv: 'c1', canon: rig.canon, undo: 'keep', signal: new AbortController().signal, run,
        op: { op: 'replace', rel, bytes: enc('v1'), preHash: sha('v0'), preImage: enc('v0') },
    })
    if (!result.ok) {
        throw new Error(`setup edit failed: ${JSON.stringify(result)}`)
    }
}

/** Removes every undo copy the journal holds, as the change log's cleanup does once copies expire. */
function dropCopies(): void {
    for (const key of [...rig.store.files.keys()]) {
        if (key.startsWith(FOLDER_UNDO_BLOB_PREFIX)) {
            rig.store.files.delete(key)
        }
    }
}

async function audit(run: string | null, dec: 'covered' | 'refused'): Promise<void> {
    const loop = newToolLoop(new AbortController().signal)
    if (run !== null) {
        bindAuditRunId(loop, run)
    }
    expect(await appendAuditAwaited({ dec, src: dec === 'covered' ? 'slot' : null, cap: 'folder-write', tool: 'folder_write', ws: WS, toolLoop: loop, ...(dec === 'refused' ? { why: 'floor' } : {}) })).toBe(true)
}

function open(turnId = h.turns.length > 0 ? (h.turns[h.turns.length - 1] as Turn).id : '', assistantId: string | null = ASSISTANT): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(ScheduledReplyUndo, { target, props: { conversationId: 'c1', turnId, assistantId } })
    mounted.push({ instance, target })
    flushSync()
    return target
}

const byId = (root: HTMLElement, id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`)

async function settled(root: HTMLElement, check: () => void): Promise<void> {
    await vi.waitFor(() => {
        flushSync()
        check()
    }, { timeout: 5000 })
}

async function stays(root: HTMLElement, check: () => void): Promise<void> {
    await new Promise<void>((resolve) => setTimeout(resolve, 150))
    flushSync()
    check()
}

describe('T3b-38 the imported scheduled reply control', () => {
    test('an imported reply whose copies remain shows Undo, with the existing reply-undo label', async () => {
        await edit('a.md')
        const root = open()
        await settled(root, () => expect(byId(root, 'scheduled-reply-undo-button')).not.toBeNull())
        expect(byId(root, 'scheduled-reply-undo-button')?.textContent?.trim()).toBe(language.utility.workspaces.folderUndoThisReply)
        expect(byId(root, 'scheduled-reply-undo-gone')).toBeNull()
    })

    test('(i) the copies removed: the line that Undo is gone, no button', async () => {
        await edit('a.md')
        dropCopies()
        const root = open()
        await settled(root, () => expect(byId(root, 'scheduled-reply-undo-gone')).not.toBeNull())
        expect(byId(root, 'scheduled-reply-undo-gone')?.textContent?.trim()).toBe('Undo is no longer available for this reply.')
        expect(byId(root, 'scheduled-reply-undo-button')).toBeNull()
    })

    test('(ii) the index lacks the run but the approval log holds a covered folder write of it: the line, no button', async () => {
        await audit(RUN, 'covered')
        const root = open()
        await settled(root, () => expect(byId(root, 'scheduled-reply-undo-gone')).not.toBeNull())
        expect(byId(root, 'scheduled-reply-undo-button')).toBeNull()
    })

    test('(ii-neg) a refused entry of the run, or a covered entry of another run, shows nothing', async () => {
        await audit(RUN, 'refused')
        await audit(OTHER_RUN, 'covered')
        await audit(null, 'covered')
        const root = open()
        await stays(root, () => {
            expect(byId(root, 'scheduled-reply-undo-button')).toBeNull()
            expect(byId(root, 'scheduled-reply-undo-gone')).toBeNull()
        })
    })

    test('neither log holds the run: nothing', async () => {
        const root = open()
        await stays(root, () => {
            expect(byId(root, 'scheduled-reply-undo-button')).toBeNull()
            expect(byId(root, 'scheduled-reply-undo-gone')).toBeNull()
        })
    })

    test('a journal entry of another run is not this reply\'s', async () => {
        await edit('a.md', OTHER_RUN)
        const root = open()
        await stays(root, () => {
            expect(byId(root, 'scheduled-reply-undo-button')).toBeNull()
            expect(byId(root, 'scheduled-reply-undo-gone')).toBeNull()
        })
    })

    test('R3-1 a reply undone through the panel, then mounted again: no claim that changes remain', async () => {
        await edit('a.md')
        const first = open()
        await settled(first, () => expect(byId(first, 'scheduled-reply-undo-button')).not.toBeNull())
        byId(first, 'scheduled-reply-undo-button')!.click()
        await settled(first, () => expect(byId(first, 'scheduled-reply-undo-button')).toBeNull())
        expect(byId(first, 'scheduled-reply-undo-gone')).toBeNull()
        expect(rig.fake.dump().files['a.md']?.text).toBe('v0')
        const again = open()
        await stays(again, () => {
            expect(byId(again, 'scheduled-reply-undo-button')).toBeNull()
            expect(byId(again, 'scheduled-reply-undo-gone')).toBeNull()
        })
    })

    test('a regenerated assistant turn (not the intake\'s key) shows nothing, whatever the logs hold', async () => {
        await edit('a.md')
        h.turns = [...importedTurns(), { id: 'regenerated-1', role: 'assistant', content: 'again', at: SLOT_AT + 9_000, state: 'done' } as Turn]
        const root = open('regenerated-1')
        await stays(root, () => {
            expect(byId(root, 'scheduled-reply-undo')).toBeNull()
        })
    })

    test('an attended reply (no sched on the user turn) shows nothing', async () => {
        await edit('a.md')
        const pair = importedTurns()
        h.turns = [{ ...pair[0], sched: undefined } as Turn, pair[1]]
        const root = open()
        await stays(root, () => expect(byId(root, 'scheduled-reply-undo')).toBeNull())
    })

    test('a conversation bound to no assistant shows nothing', async () => {
        await edit('a.md')
        const root = open(undefined, null)
        await stays(root, () => expect(byId(root, 'scheduled-reply-undo')).toBeNull())
    })

    test('off a Node page nothing shows', async () => {
        await edit('a.md')
        h.node = false
        const root = open()
        await stays(root, () => expect(byId(root, 'scheduled-reply-undo')).toBeNull())
    })
})

describe('older changes gone, and the row of another run (#2888)', () => {
    const OLDER_GONE = 'Older changes of this reply are no longer kept, so they can\'t be undone. Some files may not return to how they were before the reply.'
    const fileText = (rel: string) => rig.fake.dump().files[rel]?.text

    test('(NR) U4 the open notice costs later changes nothing, is off while a reply runs, and then restores the rest', async () => {
        for (let index = 0; index < 51; index++) {
            await edit(`f${index}.md`)
        }
        const root = open()
        await settled(root, () => expect(byId(root, 'scheduled-reply-undo-button')).not.toBeNull())
        byId(root, 'scheduled-reply-undo-button')!.click()
        await settled(root, () => expect(byId(root, 'folder-undo-rest')).not.toBeNull())
        expect(byId(root, 'folder-undo-older-gone')?.textContent).toBe(OLDER_GONE)
        expect(fileText('f50.md')).toBe('v1')

        utilityConversation.runId = 'run-x'
        utilityConversation.assistantId = ASSISTANT
        flushSync()
        expect((byId(root, 'folder-undo-rest') as HTMLButtonElement).disabled).toBe(true)
        expect((byId(root, 'folder-undo-cancel') as HTMLButtonElement).disabled).toBe(false)
        for (let index = 0; index < 5; index++) {
            await edit(`n${index}.md`, OTHER_RUN)
        }
        expect(readIndexOf(rig.store).entries.filter((entry) => entry.run === OTHER_RUN && entry.state === 'done')).toHaveLength(5)

        utilityConversation.runId = null
        utilityConversation.assistantId = null
        flushSync()
        byId(root, 'folder-undo-rest')!.click()
        await settled(root, () => expect(byId(root, 'folder-undo-status')?.textContent).toContain('Restored 45 of 45 files.'))
        expect(byId(root, 'folder-undo-status')?.textContent).toContain(OLDER_GONE)
    })

    test('(RR) G9 another reply\'s props drop the panel of the old run and release its ticket', async () => {
        await edit('a.md')
        await edit('b.md', OTHER_RUN)
        rig.fake.file('a.md', enc('edited'))
        const target = document.createElement('div')
        document.body.appendChild(target)
        const props = $state({ conversationId: 'c1', turnId: (h.turns[1] as Turn).id, assistantId: ASSISTANT as string | null })
        const instance = mount(ScheduledReplyUndo, { target, props })
        mounted.push({ instance, target })
        flushSync()
        await settled(target, () => expect(byId(target, 'scheduled-reply-undo-button')).not.toBeNull())
        byId(target, 'scheduled-reply-undo-button')!.click()
        await settled(target, () => expect(byId(target, 'folder-undo-panel')).not.toBeNull())

        props.conversationId = 'c2'
        props.turnId = (h.otherTurns[1] as Turn).id
        flushSync()

        expect(byId(target, 'folder-undo-panel')).toBeNull()
        expect(vi.mocked(cancelFolderUndo)).toHaveBeenCalledTimes(1)
    })
})
