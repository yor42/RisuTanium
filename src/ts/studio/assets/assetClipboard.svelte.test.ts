// @vitest-environment jsdom
// The asset clipboard (T6d): Copy, Cut, Paste and the committed Finish of a Move between a character and a module.
// Real history service over the memory doubles, the real clipboard and the production Finish dependencies over a
// controllable save loop (marks, commits and their callbacks as `globalApi.svelte` reports them). Rows are the stored
// `[name, path, ext]` tuples with content-addressed paths; folders are the stored folder document.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const loop = vi.hoisted(() => ({
    marks: 0,
    committed: 0,
    stopped: false,
    // A save request that raises no mark: a read-only page or a loop that is not live.
    requestRaisesMark: true,
    verdict: 'saved' as 'saved' | 'blocked' | 'unsavable',
    unsavable: new Set<string>(),
    callbacks: new Set<() => void>(),
    requests: 0,
}))

vi.mock('src/ts/globalApi.svelte', () => ({
    getSaveMarkCount: () => loop.marks,
    getCommittedSaveMarkCount: () => loop.committed,
    afterNextSaveCommit: (callback: () => void) => { loop.callbacks.add(callback) },
    requestSaveNow: () => {
        loop.requests += 1
        if (loop.requestRaisesMark) loop.marks += 1
    },
    isSavingStopped: () => loop.stopped,
    onSavingStopped: () => () => {},
    isCharacterUnsavable: (chaId: string) => loop.unsavable.has(chaId),
    moduleCommitVerdict: () => loop.verdict,
}))
// The character-restore graph behind these two reaches the whole app; the stand-ins keep their contracts: the indexes
// of every character holding the id, and the Studio ack's ceiling.
vi.mock('src/ts/studio/edit/saveAck.svelte', () => ({ ACK_CEILING_MS: 120_000 }))
vi.mock('src/ts/process/coldRetained', () => ({
    findChaIdHolders: (chaId: string): number[] => {
        const found: number[] = []
        ;(DBState.db.characters as unknown as { chaId: string }[]).forEach((character, index) => {
            if (character?.chaId === chaId) found.push(index)
        })
        return found
    },
}))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: { characters: [], modules: [] } },
        selIdState: { selId: 0 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        frozenSaveKeysStore: writable([] as { chaId: string, names: string[] }[]),
        clearCharEmotionCache: () => {},
    }
})

import { DBState, frozenSaveKeysStore, selIdState } from 'src/ts/stores.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { ASSET_FOLDER_KEY } from 'src/ts/studio/assets/assetOwnerKeys'
import { readFolderDoc, folderOf } from 'src/ts/studio/assets/folderCodec'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { stubModule } from 'src/ts/studio/studioFixtures.test-helpers'
import { createOwnerHistoryService, type OwnerHistoryService } from '../history/ownerHistory.svelte'
import { characterOwnerKey, moduleOwnerKey, type OwnerKey } from '../history/ownerPhase'
import { createFakeClock, drainMicrotasks, type FakeClock } from '../history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from '../history/tests/studioStoreDoubles'
import { assetRow, hashPath } from './assetFixtures.test-helpers'
import {
    clearAssetClipboard,
    copyToClipboard,
    finishMove,
    getAssetClipboard,
    getPendingMove,
    pasteClipboard,
    productionFinishDeps,
    resetAssetClipboardForTests,
    type FinishDeps,
    type FinishOutcome,
    type LoopDeps,
    type PasteArgs,
    type PendingMove,
} from './assetClipboard.svelte'
import type { ClashChoice } from './assetZip'

type Row = string[]

interface LiveCharacter {
    chaId: string
    type: string
    license?: string
    coldstorage?: boolean
    additionalAssets: Row[]
    extentions: Record<string, unknown>
    chats: { id: string, note: string }[]
    chatPage: number
    alternateGreetings: string[]
    emotionImages: Row[]
    desc: string
}

interface LiveModule {
    id: string
    name: string
    assets: Row[]
    [ASSET_FOLDER_KEY]?: unknown
}

const A = characterOwnerKey('A')
const B = characterOwnerKey('B')
const M1 = moduleOwnerKey('M1')
const P = characterOwnerKey('P')

const SMILE = assetRow('smile', hashPath('a', 'png'))
const GRIN = assetRow('grin', hashPath('b', 'png'))
const WAVE = assetRow('wave', hashPath('c', 'png'))
const HAT = assetRow('hat', hashPath('d', 'png'))
const CAPE = assetRow('cape', hashPath('e', 'png'))
const OLD = assetRow('old', hashPath('f', 'png'))

function folderDoc(order: string[], of: [string, string][]): unknown {
    return { v: 1, additional: { order, of } }
}

function makeCharacter(chaId: string, over: Partial<LiveCharacter> = {}): LiveCharacter {
    return {
        chaId,
        type: 'character',
        desc: 'd0',
        chats: [{ id: 'c1', note: '' }],
        chatPage: 0,
        alternateGreetings: [],
        emotionImages: [],
        additionalAssets: [[...SMILE], [...GRIN], [...WAVE], [...HAT], [...CAPE]],
        extentions: { [ASSET_FOLDER_KEY]: folderDoc(['Faces', 'Hats'], [['smile', 'Faces'], ['grin', 'Faces'], ['hat', 'Hats']]) },
        ...over,
    }
}

function makeModule(id: string, over: Partial<LiveModule> = {}): LiveModule {
    return { id, name: id, assets: [[...OLD]], ...over }
}

const characters = (): LiveCharacter[] => DBState.db.characters as unknown as LiveCharacter[]
const modules = (): LiveModule[] => DBState.db.modules as unknown as LiveModule[]
const liveA = (): LiveCharacter => characters().find((c) => c.chaId === 'A') as LiveCharacter
const liveM = (): LiveModule => modules().find((m) => m.id === 'M1') as LiveModule
const namesOf = (rows: readonly Row[]): string[] => rows.map((row) => row[0])

let clock: FakeClock
let service: OwnerHistoryService
let openModule: string | null
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }

beforeEach(async () => {
    loop.marks = 0
    loop.committed = 0
    loop.stopped = false
    loop.requestRaisesMark = true
    loop.verdict = 'saved'
    loop.unsavable.clear()
    loop.callbacks.clear()
    loop.requests = 0
    tracker.character.length = 0
    tracker.modules = false
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { loop.marks += 1 } })
    resetStudioScreenForTests()
    resetAssetClipboardForTests()
    frozenSaveKeysStore.set([])
    DBState.db.characters = [makeCharacter('A')] as unknown as typeof DBState.db.characters
    DBState.db.modules = [makeModule('M1')] as unknown as typeof DBState.db.modules
    selIdState.selId = 0
    studioScreen.chaId = 'A'
    openModule = null
    clock = createFakeClock()
    service = createOwnerHistoryService({
        store: createMemoryStudioStore(),
        claim: createClaimDouble(),
        clock,
        pageSession: 'p1',
        getVisitId: () => 'v1',
        registerLeaveFlush: () => () => {},
        openModuleId: () => openModule,
    })
    await service.whenReady(A)
    await service.whenReady(M1)
})

afterEach(() => {
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
    resetAssetClipboardForTests()
})

// The save loop commits what is marked: `committed` is the snapshot and the callbacks run after it is set. `lateMark`
// raises one mark after the snapshot and before the callbacks, the way a change in the same task does.
function commit(lateMark = false): void {
    loop.committed = loop.marks
    if (lateMark) loop.marks += 1
    for (const callback of [...loop.callbacks]) {
        loop.callbacks.delete(callback)
        callback()
    }
}

const rowsOf = (owner: OwnerKey): Row[] => (owner === M1 ? liveM().assets : liveOf(owner).additionalAssets)
const liveOf = (owner: OwnerKey): LiveCharacter => characters().find((c) => characterOwnerKey(c.chaId) === owner) as LiveCharacter
const folderRead = (owner: OwnerKey) => readFolderDoc(owner === M1 ? liveM()[ASSET_FOLDER_KEY] : liveOf(owner).extentions[ASSET_FOLDER_KEY])

// The rows of `names` as the list hands them to Copy: the live tuples and the folder each name is in.
function picked(owner: OwnerKey, names: string[]): { tuple: Row, folder: string | null }[] {
    const doc = folderRead(owner).doc
    return names.map((name) => ({ tuple: rowsOf(owner).find((row) => row[0] === name) as Row, folder: folderOf(doc, name) }))
}

function copy(owner: OwnerKey, names: string[], cut: boolean): void {
    const result = copyToClipboard(service, { owner, label: owner === M1 ? 'M1' : 'A', cut, rows: picked(owner, names) })
    expect(result.ok).toBe(true)
}

const asked: number[] = []

const loopDeps: LoopDeps = {
    getMarkCount: () => loop.marks,
    getCommittedMarkCount: () => loop.committed,
    afterNextCommit: (callback) => { loop.callbacks.add(callback) },
    requestSaveNow: () => { loop.requests += 1; if (loop.requestRaisesMark) loop.marks += 1 },
    isStopped: () => loop.stopped,
    onStopped: () => () => {},
    isCharacterUnsavable: (chaId) => loop.unsavable.has(chaId),
    moduleCommitVerdict: () => loop.verdict,
}

function pasteArgs(target: OwnerKey, choice: ClashChoice | 'cancel' = 'skip'): PasteArgs {
    return {
        target,
        targetLabel: target === M1 ? 'M1' : 'A',
        service,
        existingRows: () => rowsOf(target).map((row, index) => ({ index, name: row[0] })),
        askClash: async (count) => { asked.push(count); return choice },
        commit: loopDeps,
    }
}

beforeEach(() => { asked.length = 0 })

async function pasteIntoModule(choice: ClashChoice | 'cancel' = 'skip') {
    openModule = 'M1'
    const outcome = await pasteClipboard(pasteArgs(M1, choice))
    openModule = null
    return outcome
}

async function finish(move: PendingMove, over: Partial<FinishDeps> = {}): Promise<{ outcome: Promise<FinishOutcome>, settled: () => boolean }> {
    const deps = { ...(await productionFinishDeps(loopDeps, () => service)), ...over }
    let done = false
    const outcome = finishMove(move, deps)
    void outcome.then(() => { done = true })
    return { outcome, settled: () => done }
}

const committedMove = (): PendingMove => {
    const move = getPendingMove()
    expect(move).not.toBeNull()
    expect(move?.committed).toBe(true)
    return move as PendingMove
}

describe('T6d-N1: a Cut removes nothing, and a Move that is never finished leaves the rows in both owners', () => {
    test('Cut, Paste, then nothing finishes it: the source keeps every row, the target holds the pasted ones', async () => {
        const before = JSON.stringify(liveA())
        copy(A, ['smile', 'grin', 'hat'], true)
        expect(JSON.stringify(liveA())).toBe(before)
        const outcome = await pasteIntoModule()
        expect(outcome).toEqual({ ok: true, pasted: 3, skipped: 0 })
        // A forced failure here (no Finish): the source is untouched and the target has the copies.
        expect(JSON.stringify(liveA())).toBe(before)
        expect(namesOf(liveM().assets)).toEqual(['old', 'smile', 'grin', 'hat'])
        expect(service.view(A).done).toHaveLength(0)
    })
})

describe('T6d-N2: Finish removes from the source only after the paste is committed, and both owners were marked', () => {
    test('Cut from character A, Paste into module M, commit, Finish: the rows are in M and gone from A', async () => {
        copy(A, ['smile', 'grin', 'hat'], true)
        await pasteIntoModule()
        // The paste asked for the target's save, and the offer waits for the commit that covers that request.
        expect(loop.requests).toBe(1)
        commit()
        const { outcome } = await finish(committedMove())
        commit()
        expect(await outcome).toEqual({ ok: true, removed: 3, changedInSource: 0, missingInTarget: 0 })
        expect(namesOf(liveA().additionalAssets)).toEqual(['wave', 'cape'])
        expect(namesOf(liveM().assets)).toEqual(['old', 'smile', 'grin', 'hat'])
        // The source was marked by the removal.
        expect(tracker.character).toContain('A')
        // The removal is one step in the source's history, the paste one step in the target's.
        expect(service.view(A).done).toHaveLength(1)
        expect(service.view(M1).done).toHaveLength(1)
    })

    test('the same Finish run before the paste is committed removes nothing and waits', async () => {
        copy(A, ['smile'], true)
        await pasteIntoModule()
        const move = getPendingMove() as PendingMove
        expect(move.committed).toBe(false)
        const { outcome, settled } = await finish(move)
        await drainMicrotasks()
        // Nothing was removed yet: the commit has not come.
        expect(settled()).toBe(false)
        expect(namesOf(liveA().additionalAssets)).toContain('smile')
        commit()
        expect((await outcome).ok).toBe(true)
        expect(namesOf(liveA().additionalAssets)).not.toContain('smile')
    })
})

describe('T6d-N2c: a commit whose snapshot predates the Finish request does not release the removal', () => {
    test('a commit already in flight when Finish asks for its save is not the covering commit', async () => {
        copy(A, ['smile'], true)
        await pasteIntoModule()
        commit()
        const snapshotBefore = loop.marks
        const { outcome, settled } = await finish(committedMove())
        // The commit that was running took its snapshot before Finish's request, then reported.
        loop.committed = snapshotBefore
        for (const callback of [...loop.callbacks]) {
            loop.callbacks.delete(callback)
            callback()
        }
        await drainMicrotasks()
        expect(settled()).toBe(false)
        expect(namesOf(liveA().additionalAssets)).toContain('smile')
        commit()
        expect((await outcome).ok).toBe(true)
        expect(namesOf(liveA().additionalAssets)).not.toContain('smile')
    })
})

describe('T6d-N3: the folder is carried and a name clash is asked', () => {
    test('rows from two folders land in their folders in the target', async () => {
        copy(A, ['smile', 'hat', 'wave'], false)
        await pasteIntoModule()
        const doc = folderRead(M1).doc
        expect(doc.additional.order).toEqual(['Faces', 'Hats'])
        expect(folderOf(doc, 'smile')).toBe('Faces')
        expect(folderOf(doc, 'hat')).toBe('Hats')
        expect(folderOf(doc, 'wave')).toBeNull()
    })

    test('a name that the target already holds is asked once; Rename keeps both, Cancel writes nothing and keeps the clipboard', async () => {
        modules()[0].assets = [[...OLD], assetRow('smile', hashPath('9', 'png'))]
        copy(A, ['smile', 'grin'], false)
        const cancelled = await pasteIntoModule('cancel')
        expect(cancelled).toEqual({ ok: false, reason: 'cancelled' })
        expect(asked).toEqual([1])
        expect(namesOf(liveM().assets)).toEqual(['old', 'smile'])
        expect(getAssetClipboard()).not.toBeNull()
        const renamed = await pasteIntoModule('rename')
        expect(renamed).toEqual({ ok: true, pasted: 2, skipped: 0 })
        expect(namesOf(liveM().assets)).toEqual(['old', 'smile', 'smile (2)', 'grin'])
        expect(folderOf(folderRead(M1).doc, 'smile (2)')).toBe('Faces')
    })

    test('Skip leaves the clashing row where it is and counts it; Replace swaps the file of the target row', async () => {
        modules()[0].assets = [[...OLD], assetRow('smile', hashPath('9', 'png'))]
        copy(A, ['smile', 'grin'], false)
        expect(await pasteIntoModule('skip')).toEqual({ ok: true, pasted: 1, skipped: 1 })
        expect(liveM().assets.find((row) => row[0] === 'smile')?.[1]).toBe(hashPath('9', 'png'))
        expect(await pasteIntoModule('replace')).toMatchObject({ ok: true })
        expect(liveM().assets.find((row) => row[0] === 'smile')?.[1]).toBe(SMILE[1])
    })

    test('a Cut whose clash row was skipped is not offered for removal: the skipped row stays in the source', async () => {
        modules()[0].assets = [[...OLD], assetRow('smile', hashPath('9', 'png'))]
        copy(A, ['smile', 'grin'], true)
        await pasteIntoModule('skip')
        expect(getPendingMove()?.rows).toEqual([{ name: 'grin', path: GRIN[1] }])
    })
})

describe('T6d-N3b: a Cut pasted with Rename is matched in the source by the source name', () => {
    test('the pending rows carry the source names and Finish removes both rows without counting a change', async () => {
        modules()[0].assets = [[...OLD], assetRow('smile', hashPath('9', 'png'))]
        copy(A, ['smile', 'grin'], true)
        expect(await pasteIntoModule('rename')).toEqual({ ok: true, pasted: 2, skipped: 0 })
        expect(namesOf(liveM().assets)).toEqual(['old', 'smile', 'smile (2)', 'grin'])
        // The Finish preview counts these names in the source, so they are the source names.
        expect(getPendingMove()?.rows).toEqual([{ name: 'smile', path: SMILE[1] }, { name: 'grin', path: GRIN[1] }])
        commit()
        const { outcome } = await finish(committedMove())
        commit()
        expect(await outcome).toEqual({ ok: true, removed: 2, changedInSource: 0, missingInTarget: 0 })
        expect(namesOf(liveA().additionalAssets)).toEqual(['wave', 'hat', 'cape'])
    })
})

describe('T6d-N4 data side: a module source cannot Cut', () => {
    test('Cut from a module owner is refused copyOnly and the clipboard is unchanged; Copy works', () => {
        expect(copyToClipboard(service, { owner: M1, label: 'M1', cut: true, rows: picked(M1, ['old']) })).toEqual({ ok: false, reason: 'copyOnly' })
        expect(getAssetClipboard()).toBeNull()
        expect(copyToClipboard(service, { owner: M1, label: 'M1', cut: false, rows: picked(M1, ['old']) }).ok).toBe(true)
        expect(getAssetClipboard()?.cut).toBe(false)
    })
})

describe('T6d-N5: Copy from a module changes neither its rows nor its folder document', () => {
    test('Copy from M1 and Paste into A leaves M1 byte-equal and raises no module mark', async () => {
        modules()[0] = makeModule('M1', { assets: [[...OLD], assetRow('fresh', hashPath('1', 'png'))], [ASSET_FOLDER_KEY]: folderDoc(['Old'], [['old', 'Old']]) })
        const before = JSON.stringify(liveM())
        copy(M1, ['old', 'fresh'], false)
        const requests = loop.requests
        const outcome = await pasteClipboard(pasteArgs(A))
        expect(outcome).toEqual({ ok: true, pasted: 2, skipped: 0 })
        expect(JSON.stringify(liveM())).toBe(before)
        // A Copy starts no move: no offer and no save request of its own.
        expect(loop.requests).toBe(requests)
        expect(getPendingMove()).toBeNull()
        // A Copy stays on the clipboard for another paste.
        expect(getAssetClipboard()).not.toBeNull()
        expect(folderOf(folderRead(A).doc, 'old')).toBe('Old')
    })
})

describe('T6d-N6: a private-licence character is neither pasted into nor copied from', () => {
    beforeEach(() => {
        DBState.db.characters = [makeCharacter('A'), makeCharacter('P', { license: 'private', additionalAssets: [[...OLD]] })] as unknown as typeof DBState.db.characters
    })

    test('Paste into a private character is refused restricted before any question; the clipboard is kept and nothing is written', async () => {
        copy(A, ['smile', 'grin'], false)
        const before = JSON.stringify(characters()[1])
        const marks = loop.marks
        const outcome = await pasteClipboard({ ...pasteArgs(P), existingRows: () => [{ index: 0, name: 'smile' }] })
        expect(outcome).toEqual({ ok: false, reason: 'restricted' })
        expect(asked).toEqual([])
        expect(getAssetClipboard()).not.toBeNull()
        expect(JSON.stringify(characters()[1])).toBe(before)
        expect(loop.marks).toBe(marks)
    })

    test('Copy and Cut out of a private character are refused restricted and leave the clipboard as it was', () => {
        const rows = [{ tuple: characters()[1].additionalAssets[0], folder: null }]
        expect(copyToClipboard(service, { owner: P, label: 'P', cut: false, rows })).toEqual({ ok: false, reason: 'restricted' })
        expect(copyToClipboard(service, { owner: P, label: 'P', cut: true, rows })).toEqual({ ok: false, reason: 'restricted' })
        expect(getAssetClipboard()).toBeNull()
    })
})

describe('T6d-N7: Finish is offered only after the paste mark is committed', () => {
    test('not offered while the save loop is held, offered after the commit', async () => {
        copy(A, ['smile'], true)
        await pasteIntoModule()
        expect(getPendingMove()?.committed).toBe(false)
        await drainMicrotasks()
        expect(getPendingMove()?.committed).toBe(false)
        commit()
        expect(getPendingMove()?.committed).toBe(true)
    })

    test('a commit that does not cover the paste mark keeps the offer hidden and waits for the next', async () => {
        copy(A, ['smile'], true)
        await pasteIntoModule()
        const pasteMark = loop.marks
        loop.committed = pasteMark - 1
        for (const callback of [...loop.callbacks]) {
            loop.callbacks.delete(callback)
            callback()
        }
        expect(getPendingMove()?.committed).toBe(false)
        commit()
        expect(getPendingMove()?.committed).toBe(true)
    })
})

describe('T6d-N8: a source row that changed since the Cut is not removed', () => {
    test('a row renamed, and a row whose file was swapped, are counted as changed in the source', async () => {
        copy(A, ['smile', 'grin', 'hat'], true)
        await pasteIntoModule()
        commit()
        // Between Cut and Finish: smile is renamed, grin keeps its name but points at another file.
        expect(service.assetRename(A, 'additionalAssets', 0, 'smiley').ok).toBe(true)
        liveA().additionalAssets[1][1] = hashPath('7', 'png')
        const { outcome } = await finish(committedMove())
        commit()
        expect(await outcome).toEqual({ ok: true, removed: 1, changedInSource: 2, missingInTarget: 0 })
        expect(namesOf(liveA().additionalAssets)).toEqual(['smiley', 'grin', 'wave', 'cape'])
    })
})

describe('T6d-N9: the clipboard is a detached copy', () => {
    test('editing the source after Copy does not change what is pasted', async () => {
        copy(A, ['smile', 'grin'], false)
        // The list hands Copy the live tuples; the source is edited in place afterwards.
        liveA().additionalAssets[0][0] = 'renamed'
        liveA().additionalAssets[0][1] = hashPath('8', 'png')
        liveA().additionalAssets[1].length = 0
        expect(getAssetClipboard()?.rows.map((row) => row.tuple)).toEqual([SMILE, GRIN])
        await pasteIntoModule()
        expect(liveM().assets.slice(1)).toEqual([SMILE, GRIN])
    })
})

describe('T6d-N10: a paste undone in the target makes Finish remove nothing', () => {
    test('Cut 5, Paste, commit, Undo the paste, Finish: nothing leaves A and 5 are counted as no longer in M', async () => {
        copy(A, ['smile', 'grin', 'wave', 'hat', 'cape'], true)
        await pasteIntoModule()
        commit()
        const move = committedMove()
        openModule = 'M1'
        expect(service.undo(M1).ok).toBe(true)
        openModule = null
        expect(namesOf(liveM().assets)).toEqual(['old'])
        const { outcome } = await finish(move)
        commit()
        expect(await outcome).toEqual({ ok: true, removed: 0, changedInSource: 0, missingInTarget: 5 })
        expect(namesOf(liveA().additionalAssets)).toEqual(['smile', 'grin', 'wave', 'hat', 'cape'])
        expect(service.view(A).done).toHaveLength(0)
    })
})

describe('T6d-N11: a target that is a stub is refused, not read', () => {
    const moveTo = (target: OwnerKey): PendingMove => ({ id: 99, source: A, sourceLabel: 'A', target, targetLabel: 'T', rows: [{ name: 'smile', path: SMILE[1] }], committed: true })

    test('a character put back to its stub: Finish says open it, and nothing is removed', async () => {
        DBState.db.characters = [makeCharacter('A'), makeCharacter('B', { coldstorage: true, additionalAssets: [] })] as unknown as typeof DBState.db.characters
        const { outcome } = await finish(moveTo(B))
        expect(await outcome).toEqual({ ok: false, notice: 'open' })
        expect(loop.requests).toBe(0)
        expect(namesOf(liveA().additionalAssets)).toContain('smile')
    })

    test('a module stub: the same, and the stub is never asked for rows', async () => {
        DBState.db.modules = [stubModule('M1')] as unknown as typeof DBState.db.modules
        const { outcome } = await finish(moveTo(M1))
        expect(await outcome).toEqual({ ok: false, notice: 'open' })
        expect(namesOf(liveA().additionalAssets)).toContain('smile')
    })

    test('a target that is gone, and a character id held twice, are named and remove nothing', async () => {
        expect(await (await finish(moveTo(characterOwnerKey('missing')))).outcome).toEqual({ ok: false, notice: 'gone' })
        DBState.db.characters = [makeCharacter('A'), makeCharacter('B'), makeCharacter('B')] as unknown as typeof DBState.db.characters
        expect(await (await finish(moveTo(B))).outcome).toEqual({ ok: false, notice: 'many' })
        expect(namesOf(liveA().additionalAssets)).toContain('smile')
    })

    test('a target put back to its stub while Finish waits for the commit is refused at the commit', async () => {
        copy(A, ['smile'], true)
        await pasteIntoModule()
        commit()
        const { outcome } = await finish(committedMove())
        DBState.db.modules = [stubModule('M1')] as unknown as typeof DBState.db.modules
        commit()
        expect(await outcome).toEqual({ ok: false, notice: 'open' })
        expect(namesOf(liveA().additionalAssets)).toContain('smile')
    })
})

describe('T6d-N12: Finish waits for a commit that covers the target as it is now', () => {
    test('one row deleted in M after the paste commit: Finish waits for the held loop, then removes 4 and counts 1', async () => {
        copy(A, ['smile', 'grin', 'wave', 'hat', 'cape'], true)
        await pasteIntoModule()
        commit()
        const move = committedMove()
        openModule = 'M1'
        expect(service.assetDelete(M1, 'assets', [3]).ok).toBe(true)
        openModule = null
        const { outcome, settled } = await finish(move)
        await drainMicrotasks()
        expect(settled()).toBe(false)
        expect(namesOf(liveA().additionalAssets)).toHaveLength(5)
        commit()
        expect(await outcome).toEqual({ ok: true, removed: 4, changedInSource: 0, missingInTarget: 1 })
        expect(namesOf(liveA().additionalAssets)).toEqual(['wave'])
    })

    test('a row deleted in M after Finish started and before the covering commit is counted missing and kept in A', async () => {
        copy(A, ['smile', 'grin', 'hat'], true)
        await pasteIntoModule()
        commit()
        const move = committedMove()
        const { outcome, settled } = await finish(move)
        // The request is made; now the target changes before the commit that covers it.
        openModule = 'M1'
        expect(service.assetDelete(M1, 'assets', [2]).ok).toBe(true)
        openModule = null
        expect(namesOf(liveM().assets)).toEqual(['old', 'smile', 'hat'])
        expect(settled()).toBe(false)
        commit()
        expect(await outcome).toEqual({ ok: true, removed: 2, changedInSource: 0, missingInTarget: 1 })
        expect(namesOf(liveA().additionalAssets)).toEqual(['grin', 'wave', 'cape'])
    })

    test('a mark that arrives after the commit snapshot sends Finish to the next commit', async () => {
        copy(A, ['smile', 'grin'], true)
        await pasteIntoModule()
        commit()
        const { outcome, settled } = await finish(committedMove())
        commit(true)
        await drainMicrotasks()
        expect(settled()).toBe(false)
        expect(namesOf(liveA().additionalAssets)).toContain('smile')
        commit()
        expect((await outcome).ok).toBe(true)
        expect(namesOf(liveA().additionalAssets)).toEqual(['wave', 'hat', 'cape'])
    })
})

describe('T6d-N13: a module target is trusted only by a commit that saved it', () => {
    test('a blocked verdict keeps Finish waiting; a later saved commit removes', async () => {
        copy(A, ['smile'], true)
        await pasteIntoModule()
        commit()
        loop.verdict = 'blocked'
        const { outcome, settled } = await finish(committedMove())
        commit()
        await drainMicrotasks()
        expect(settled()).toBe(false)
        expect(namesOf(liveA().additionalAssets)).toContain('smile')
        loop.verdict = 'saved'
        commit()
        expect((await outcome).ok).toBe(true)
        expect(namesOf(liveA().additionalAssets)).not.toContain('smile')
    })

    test('a character target that the save loop reports unsavable or frozen is not trusted either', async () => {
        const move: PendingMove = { id: 98, source: A, sourceLabel: 'A', target: B, targetLabel: 'B', rows: [{ name: 'smile', path: SMILE[1] }], committed: true }
        DBState.db.characters = [makeCharacter('A'), makeCharacter('B')] as unknown as typeof DBState.db.characters
        loop.unsavable.add('B')
        const { outcome, settled } = await finish(move)
        commit()
        await drainMicrotasks()
        expect(settled()).toBe(false)
        loop.unsavable.clear()
        frozenSaveKeysStore.set([{ chaId: 'B', names: [] }])
        commit()
        await drainMicrotasks()
        expect(settled()).toBe(false)
        expect(namesOf(liveA().additionalAssets)).toContain('smile')
        frozenSaveKeysStore.set([])
        commit()
        expect((await outcome).ok).toBe(true)
        expect(namesOf(liveA().additionalAssets)).not.toContain('smile')
    })
})

describe('T6d-N14: a paste of rows from two folders is one step', () => {
    test('one Undo removes the rows and the folder entries from the target', async () => {
        const rowsBefore = JSON.stringify(liveM().assets)
        const docBefore = JSON.stringify(liveM()[ASSET_FOLDER_KEY] ?? null)
        copy(A, ['smile', 'hat', 'wave'], false)
        await pasteIntoModule()
        expect(service.view(M1).done).toHaveLength(1)
        expect(folderRead(M1).doc.additional.order).toEqual(['Faces', 'Hats'])
        openModule = 'M1'
        expect(service.undo(M1).ok).toBe(true)
        expect(JSON.stringify(liveM().assets)).toBe(rowsBefore)
        expect(JSON.stringify(liveM()[ASSET_FOLDER_KEY] ?? null)).toBe(docBefore)
    })
})

describe('A4: a commit wait that cannot be answered ends at once', () => {
    test('a save request that raises no mark ends with the not-saved notice without waiting', async () => {
        copy(A, ['smile'], true)
        await pasteIntoModule()
        commit()
        loop.requestRaisesMark = false
        const { outcome } = await finish(committedMove())
        expect(await outcome).toEqual({ ok: false, notice: 'notSaved' })
        expect(namesOf(liveA().additionalAssets)).toContain('smile')
    })

    test('a stopped save loop ends it at once', async () => {
        copy(A, ['smile'], true)
        await pasteIntoModule()
        commit()
        loop.stopped = true
        const { outcome } = await finish(committedMove())
        expect(await outcome).toEqual({ ok: false, notice: 'notSaved' })
    })

    test('saving that stops during the wait ends it at once and removes nothing', async () => {
        copy(A, ['smile'], true)
        await pasteIntoModule()
        commit()
        const stopped: (() => void)[] = []
        const { outcome, settled } = await finish(committedMove(), { onStopped: (callback) => { stopped.push(callback); return () => {} } })
        expect(stopped).toHaveLength(1)
        expect(settled()).toBe(false)
        stopped[0]()
        expect(await outcome).toEqual({ ok: false, notice: 'notSaved' })
        expect(namesOf(liveA().additionalAssets)).toContain('smile')
        // A commit that comes after the stop changes nothing.
        commit()
        expect(namesOf(liveA().additionalAssets)).toContain('smile')
    })

    test('no commit within the ceiling ends with the same notice and removes nothing', async () => {
        copy(A, ['smile'], true)
        await pasteIntoModule()
        commit()
        const waiting = createFakeClock()
        const { outcome } = await finish(committedMove(), { clock: waiting })
        // The production ceiling is the Studio ack's 120 s.
        expect(waiting.pendingTimers()).toBe(1)
        waiting.tick(119_999)
        expect(waiting.pendingTimers()).toBe(1)
        waiting.tick(1)
        expect(await outcome).toEqual({ ok: false, notice: 'notSaved' })
        expect(namesOf(liveA().additionalAssets)).toContain('smile')
        // A commit that comes late changes nothing.
        commit()
        expect(namesOf(liveA().additionalAssets)).toContain('smile')
    })
})

describe('the clipboard itself', () => {
    test('Paste into the owner the rows came from is refused and the clipboard is kept', async () => {
        copy(A, ['smile'], false)
        expect(await pasteClipboard(pasteArgs(A))).toEqual({ ok: false, reason: 'same-owner' })
        expect(getAssetClipboard()).not.toBeNull()
        clearAssetClipboard()
        expect(await pasteClipboard(pasteArgs(M1))).toEqual({ ok: false, reason: 'empty' })
    })
})
