// @vitest-environment jsdom
// The bulk lorebook tools through the real owner history service (memory store, fake clock, two character owners): copy
// in one character and paste into another, the licence and archive rules of the importers, and find and replace with
// a preview. The regex worker and the cold-storage reader are doubles at their seams; mocked success does not prove
// the native paths.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { DBState, selIdState } from 'src/ts/stores.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from 'src/ts/studio/history/ownerHistory.svelte'
import { characterOwnerKey } from 'src/ts/studio/history/ownerPhase'
import { createFakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import { clone, makeCharacter, row, textEdit } from 'src/ts/studio/history/tests/objService.test-helpers'
import { alertError } from 'src/ts/alert'
import { readColdCharacterCopy, restoreColdCharacter } from 'src/ts/process/coldCharacterRestore'
import { LORE_FOLDER_PREFIX } from '../loreListModel'
import type { LoreIds } from '../loreListOps'
import { clearLoreClipboard, copyLoreRows, readLoreClipboard } from '../loreClipboard.svelte'
import { listLoreImportSources, loreImportPicked, lorePaste, loreReplaceApply, previewLoreRegex, readLoreImportSource } from '../loreBulk'
import { createLoreRegexHandler, type LoreRegexReply } from '../loreRegex.worker'
import type { LoreRegexPort } from '../loreRegexClient'
import type { LoreRegexSpec } from '../loreRegexCore'

const h = vi.hoisted(() => ({ marks: 0 }))

vi.mock('src/ts/globalApi.svelte', () => ({ getSaveMarkCount: () => h.marks }))
vi.mock('src/ts/alert', () => ({ alertError: vi.fn(), alertNormal: vi.fn() }))
vi.mock('src/ts/process/coldCharacterRestore', () => ({ readColdCharacterCopy: vi.fn(), restoreColdCharacter: vi.fn() }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: { characters: [] } },
        selIdState: { selId: 0 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
    }
})

type Row = Record<string, unknown>
interface Slot extends Record<string, unknown> {
    chaId: string
    globalLore: Row[]
}
const A = characterOwnerKey('A')
const B = characterOwnerKey('B')
const K = (name: string): string => `${LORE_FOLDER_PREFIX}${name}`
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
let service: OwnerHistoryService

const characters = (): Slot[] => DBState.db.characters as unknown as Slot[]
const loreOf = (chaId: string): Row[] => characters().find((c) => c.chaId === chaId)!.globalLore
const doneOf = (owner: typeof A) => service.view(owner).done
const folderRow = (key: string, comment: string): Row => ({ key, comment, content: '', mode: 'folder', insertorder: 100, alwaysActive: false, secondkey: '', selective: false, bookVersion: 2 })

async function start(lores: { A: Row[]; B: Row[] }, extra: Row[] = []): Promise<void> {
    const a = makeCharacter({ chaId: 'A', globalLore: lores.A }) as unknown as Row
    const b = makeCharacter({ chaId: 'B', globalLore: lores.B }) as unknown as Row
    DBState.db.characters = [a, b, ...extra] as unknown as typeof DBState.db.characters
    service = createOwnerHistoryService({
        store: createMemoryStudioStore({}),
        claim: createClaimDouble(),
        clock: createFakeClock(),
        pageSession: 'p1',
        getVisitId: () => 'v1',
        registerLeaveFlush: () => () => {},
    })
    await service.whenReady(A)
    await service.whenReady(B)
}

function ids(): LoreIds {
    let n = 0
    return { newId: () => `fresh-${++n}`, newFolderKey: () => `fk-${++n}` }
}

/** A port that answers through the real worker handler. */
function answeringPort(): LoreRegexPort & { terminated: number } {
    let onReply: ((reply: LoreRegexReply) => void) | null = null
    const handle = createLoreRegexHandler((reply) => onReply?.(reply))
    const port = {
        terminated: 0,
        post: (request: Parameters<LoreRegexPort['post']>[0]) => queueMicrotask(() => handle(request)),
        listen: (reply: (r: LoreRegexReply) => void) => {
            onReply = reply
        },
        terminate: () => {
            port.terminated++
        },
    }
    return port
}

const spec = (over: Partial<LoreRegexSpec> = {}): LoreRegexSpec => ({ pattern: 'body', flags: '', replacement: 'text', fields: ['content'], scope: 'all', ...over })

beforeEach(() => {
    h.marks = 0
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetStudioScreenForTests()
    // The open owner is B, the second character of the list.
    selIdState.selId = 1
    studioScreen.chaId = 'B'
    clearLoreClipboard()
    vi.mocked(alertError).mockClear()
    vi.mocked(readColdCharacterCopy).mockReset()
    vi.mocked(restoreColdCharacter).mockReset()
})

afterEach(() => {
    DBState.db = { characters: [] } as unknown as typeof DBState.db
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
})

describe('T7a-N1: copy in A, paste into B', () => {
    test('the paste is one objEdit on B only, lands without folder, and does not follow later edits of A', async () => {
        await start({ A: [folderRow(K('f'), 'F'), { ...row(1), id: 'a1', folder: K('f') }, { ...row(2), id: 'a2' }], B: [{ ...row(9), id: 'b9' }] })
        expect(copyLoreRows(loreOf('A'), [0, 2], { kind: 'character', chaId: 'A', label: 'A' })).toBe(2)
        // The source is edited after Copy.
        loreOf('A')[1].comment = 'edited in A'
        loreOf('A')[2].content = 'edited body'
        const op = lorePaste('character', readLoreClipboard()!, () => undefined, ids())
        const marks = h.marks
        expect(service.objEdit(B, op.build)).toEqual({ ok: true })
        expect(op.summary()).toEqual({ count: 2, skipped: 0, restricted: 0 })
        // Mutant killed: a paste that writes through another owner, or that is not one step on B.
        expect(doneOf(B)).toHaveLength(1)
        expect(doneOf(B)[0].label).toEqual({ kind: 'obj', list: 'lore', action: 'import', name: null, count: 2 })
        expect(doneOf(A)).toHaveLength(0)
        expect(h.marks).toBeGreaterThan(marks)
        const pasted = loreOf('B').slice(1)
        expect(pasted.map((r) => r.comment)).toEqual(['Row 1', 'Row 2'])
        expect(pasted.map((r) => r.content)).toEqual(['body 1', 'body 2'])
        // Mutant killed: keeping `folder` on the pasted rows.
        expect(pasted.some((r) => 'folder' in r)).toBe(false)
        expect(loreOf('A')).toHaveLength(3)
        expect(service.undo(B)).toEqual({ ok: true })
        expect(loreOf('B')).toHaveLength(1)
    })

    test('an id that B already holds is re-issued, and a second paste of the same clipboard is its own step', async () => {
        await start({ A: [{ ...row(1), id: 'same' }], B: [{ ...row(9), id: 'same' }] })
        copyLoreRows(loreOf('A'), [0], { kind: 'character', chaId: 'A', label: 'A' })
        expect(service.objEdit(B, lorePaste('character', readLoreClipboard()!, () => undefined, ids()).build)).toEqual({ ok: true })
        expect(service.objEdit(B, lorePaste('character', readLoreClipboard()!, () => undefined, ids()).build)).toEqual({ ok: true })
        const idList = loreOf('B').map((r) => r.id)
        expect(new Set(idList).size).toBe(3)
        expect(doneOf(B)).toHaveLength(2)
    })
})

describe('T7a-N4: private licence', () => {
    const stub = (chaId: string, coldstorage: string): Row => ({ chaId, name: `Stub ${chaId}`, coldstorage })

    test('the source list omits a private live character, a trashed one, a group and the open one', async () => {
        await start({ A: [], B: [] }, [
            { chaId: 'P', name: 'Private', license: 'private', type: 'character' },
            { chaId: 'O', name: 'Open', license: 'CC-BY', type: 'character' },
            { chaId: 'T', name: 'Trashed', trashTime: 5, type: 'character' },
            { chaId: 'G', name: 'Group', type: 'group' },
            stub('S', 'unit-s'),
        ])
        const list = listLoreImportSources('B', characters() as never)
        // Mutant killed: listing a private character, or the open owner's own character.
        expect(list.map((i) => i.chaId)).toEqual(['A', 'O', 'S'])
        expect(list.find((i) => i.chaId === 'S')?.archived).toBe(true)
        expect(listLoreImportSources(null, characters() as never).map((i) => i.chaId)).toEqual(['A', 'B', 'O', 'S'])
    })

    test('a clipboard taken from a character that is private by paste time pastes nothing and counts 1 restricted', async () => {
        await start({ A: [{ ...row(1), id: 'a1' }], B: [] })
        copyLoreRows(loreOf('A'), [0], { kind: 'character', chaId: 'A', label: 'A' })
        characters()[0].license = 'private'
        // The default licence reader resolves the character at paste time.
        const op = lorePaste('character', readLoreClipboard()!, undefined, ids())
        // Mutant killed: judging the licence at Copy time, or not at all.
        expect(service.objEdit(B, op.build)).toMatchObject({ ok: true, unchanged: true })
        expect(op.summary()).toEqual({ count: 0, skipped: 0, restricted: 1 })
        expect(loreOf('B')).toHaveLength(0)
        expect(doneOf(B)).toHaveLength(0)
    })

    test('a stub whose copy turns out private is skipped as restricted; a public one lists its entries without folder', async () => {
        const pub = { chaId: 'S', name: 'Pub', type: 'character', coldstorage: 'u', globalLore: [folderRow(K('f'), 'Shelf'), { ...row(3), id: 's3', folder: K('f') }] }
        const priv = { chaId: 'Z', name: 'Priv', type: 'character', license: 'private', globalLore: [{ ...row(4), id: 's4' }] }
        await start({ A: [], B: [] }, [stub('S', 'u'), stub('Z', 'u2')])
        const readCold = vi.fn(async (slot: { chaId: string }) => ({ status: 'ok' as const, character: (slot.chaId === 'S' ? pub : priv) as never }))
        expect(await readLoreImportSource('Z', { readCold })).toEqual({ status: 'restricted' })
        const read = await readLoreImportSource('S', { readCold })
        expect(read.status).toBe('ok')
        const candidates = read.status === 'ok' ? read.candidates : []
        expect(candidates.map((c) => [c.name, c.folderName])).toEqual([['Row 3', 'Shelf']])
        expect('folder' in candidates[0].entry).toBe(false)
        const op = loreImportPicked('character', candidates.map((c) => c.entry), ids())
        expect(service.objEdit(B, op.build)).toEqual({ ok: true })
        expect(op.summary()).toEqual({ count: 1, skipped: 0, restricted: 0 })
        expect(loreOf('B')[0].comment).toBe('Row 3')
        expect('folder' in loreOf('B')[0]).toBe(false)
    })

    test('a live private character is restricted when read directly', async () => {
        await start({ A: [], B: [] }, [{ chaId: 'P', name: 'Private', license: 'private', type: 'character', globalLore: [row(1)] }])
        expect(await readLoreImportSource('P')).toEqual({ status: 'restricted' })
    })
})

describe('T7a-N5: reading an archived character', () => {
    test('uses readColdCharacterCopy only: nothing installed, no alert, the stub stays in its slot', async () => {
        const stub = { chaId: 'S', name: 'Stub', type: 'character', coldstorage: 'unit-s' }
        await start({ A: [], B: [] }, [stub])
        const before = [...characters()]
        vi.mocked(readColdCharacterCopy).mockResolvedValue({ status: 'ok', character: { chaId: 'S', name: 'Stub', type: 'character', globalLore: [row(7)] } as never })
        const read = await readLoreImportSource('S')
        // Mutant killed: restoring (installing) the character in place of its stub, or alerting.
        expect(readColdCharacterCopy).toHaveBeenCalledTimes(1)
        expect(vi.mocked(readColdCharacterCopy).mock.calls[0][0]).toBe(stub)
        expect(restoreColdCharacter).not.toHaveBeenCalled()
        expect(alertError).not.toHaveBeenCalled()
        expect(characters()).toHaveLength(before.length)
        expect(characters().every((c, i) => c === before[i])).toBe(true)
        expect(characters()[2].coldstorage).toBe('unit-s')
        expect(characters()[2].globalLore).toBeUndefined()
        expect(read.status === 'ok' && read.candidates.map((c) => c.name)).toEqual(['Row 7'])
    })

    test.each([
        ['missing', { status: 'missing' }],
        ['unreadable', { status: 'unreadable', error: new Error('x') }],
        ['mismatch', { status: 'mismatch' }],
    ] as const)('a %s outcome returns that reason and shows nothing', async (reason, outcome) => {
        await start({ A: [], B: [] }, [{ chaId: 'S', name: 'Stub', type: 'character', coldstorage: 'u' }])
        vi.mocked(readColdCharacterCopy).mockResolvedValue(outcome as never)
        expect(await readLoreImportSource('S')).toEqual({ status: 'failed', reason })
        expect(alertError).not.toHaveBeenCalled()
        expect(restoreColdCharacter).not.toHaveBeenCalled()
    })
})

describe('T7a-N2: find and replace', () => {
    const texts = (): string[] => loreOf('B').map((r) => r.content as string)

    async function previewed(over: Partial<LoreRegexSpec> = {}) {
        const preview = await previewLoreRegex(loreOf('B'), spec(over), { spawn: () => answeringPort() })
        if (preview.status !== 'ok') throw new Error('preview failed')
        return preview
    }

    test('one step; the applied text equals the preview after; Undo restores every field', async () => {
        await start({ A: [], B: [{ ...row(1), id: 'b1' }, folderRow(K('f'), 'body folder'), { ...row(2), id: 'b2' }, { ...row(3), id: 'b3' }] })
        const original = clone(loreOf('B'))
        const preview = await previewed({ fields: ['content', 'comment'], pattern: '(body|Row) (\\d)', replacement: '$2:$1' })
        expect(preview.changedEntries).toBe(3)
        expect(preview.matchCount).toBe(6)
        const op = loreReplaceApply(preview.changes)
        expect(service.objEdit(B, op.build)).toEqual({ ok: true })
        // Mutant killed: one history step per field or per entry.
        expect(doneOf(B)).toHaveLength(1)
        expect(doneOf(B)[0].label).toEqual({ kind: 'obj', list: 'lore', action: 'edit', name: null, count: 3 })
        for (const change of preview.changes) {
            expect(loreOf('B')[change.index][change.field]).toBe(change.after)
        }
        expect(loreOf('B')[0].content).toBe('1:body')
        // The folder row is never edited, whatever its text says.
        expect(loreOf('B')[1]).toEqual(original[1])
        expect(service.undo(B)).toEqual({ ok: true })
        expect(loreOf('B')).toEqual(original)
    })

    test('a scope of picked indexes limits the change; a picked folder covers its entries', async () => {
        await start({ A: [], B: [{ ...row(1), id: 'b1' }, folderRow(K('f'), 'F'), { ...row(2), id: 'b2', folder: K('f') }, { ...row(3), id: 'b3' }] })
        const preview = await previewed({ scope: [1] })
        expect(preview.changes.map((c) => c.index)).toEqual([2])
        const none = await previewed({ pattern: 'zzz' })
        expect(none.changes).toEqual([])
        expect(service.objEdit(B, loreReplaceApply(none.changes).build)).toMatchObject({ ok: false, reason: 'precondition' })
    })

    test('a preview of text that changed since is refused and nothing is written', async () => {
        await start({ A: [], B: [{ ...row(1), id: 'b1' }, { ...row(2), id: 'b2' }] })
        const preview = await previewed()
        const snapshot = JSON.stringify(loreOf('B'))
        expect(service.objEdit(B, textEdit(1, 'content', 'body drifted', null))).toEqual({ ok: true })
        const afterDrift = JSON.stringify(loreOf('B'))
        // Mutant killed: applying the previewed `after` without comparing the live text to `before`.
        expect(service.objEdit(B, loreReplaceApply(preview.changes).build)).toMatchObject({ ok: false, reason: 'precondition' })
        expect(JSON.stringify(loreOf('B'))).toBe(afterDrift)
        expect(afterDrift).not.toBe(snapshot)
        expect(doneOf(B)).toHaveLength(1)
    })

    test('entries are found by identity: an insert before them between preview and apply does not misdirect the write', async () => {
        await start({ A: [], B: [{ ...row(1), id: 'b1' }, { ...row(2), id: 'b2' }] })
        const preview = await previewed()
        loreOf('B').unshift({ ...row(8), id: 'b8' })
        // Mutant killed: addressing the previewed index instead of the tracked entry.
        expect(service.objEdit(B, loreReplaceApply(preview.changes).build)).toEqual({ ok: true })
        expect(texts()).toEqual(['body 8', 'text 1', 'text 2'])
    })

    test('the shown list is capped while the totals count every change', async () => {
        const many = Array.from({ length: 205 }, (_, i) => ({ ...row(i), id: `m${i}` }))
        await start({ A: [], B: many })
        const preview = await previewed()
        expect(preview.changedFields).toBe(205)
        expect(preview.shown).toHaveLength(200)
    })
})

describe('T7a-N3: find and replace safety', () => {
    test('an invalid regex is refused with no worker; a stuck pattern is cancelled at the deadline and writes nothing', async () => {
        await start({ A: [], B: [{ ...row(1), id: 'b1', content: `${'a'.repeat(40)}!` }] })
        const before = JSON.stringify(loreOf('B'))
        const spawn = vi.fn(() => answeringPort())
        expect(await previewLoreRegex(loreOf('B'), spec({ pattern: '(' }), { spawn })).toMatchObject({ status: 'invalid' })
        expect(await previewLoreRegex(loreOf('B'), spec({ pattern: '' }), { spawn })).toEqual({ status: 'invalid', message: 'empty' })
        expect(spawn).not.toHaveBeenCalled()

        let terminated = 0
        let fire: (() => void) | null = null
        const stuck: LoreRegexPort = { post: () => {}, listen: () => {}, terminate: () => { terminated++ } }
        const running = previewLoreRegex(loreOf('B'), spec({ pattern: '(a+)+$' }), { spawn: () => stuck, schedule: (_ms, f) => { fire = f; return () => {} } })
        fire!()
        // Mutant killed: no terminate at the deadline, or a preview that falls back to running in the page.
        expect(await running).toEqual({ status: 'cancelled', reason: 'timeout' })
        expect(terminated).toBe(1)
        expect(JSON.stringify(loreOf('B'))).toBe(before)
        expect(doneOf(B)).toHaveLength(0)
    })
})
