// @vitest-environment node
/**
 * The texts of a Sync: a table for every code type of the source, and every question's dialog on a real ask of the shared
 * scenes, sentence by sentence. Synthetic data only. Every row is a compatibility guard: the subject is new, so it has no
 * pre-fix base.
 */
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { clearLandedPageForTests } from '../../drive/sync/pullCommit'
import type { SyncAsk, TipChoice } from '../../drive/sync/syncAsk'
import type { SyncDid, SyncStop, SyncStopCode } from '../../drive/sync/syncRun'
import { askOfResult, didOf, editPreset, type RunWorld } from '../../drive/sync/tests/syncNativeFake'
import { MORE_SCENES, SCENES } from '../../drive/sync/tests/syncScenes'
import { language } from '../../../lang'
import {
    askDialog, diffText, FOLDER_TEXTS, folderText, INIT_TEXTS, lowSpacePrompt, MARKER_TEXTS, PICK_WARNINGS, resultLines,
    STATUS_TEXTS, STOP_GROUPS, stopText, SWEEP_TEXTS, sweepLine, UNLOCK_TEXTS, unlockText, unsavedPrompt,
    type DialogText, type Formats, type TextContext,
} from '../texts'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

afterEach(() => {
    clearLandedPageForTests()
    vi.restoreAllMocks()
})

/** Times read as their number, so that a sentence shows which sync's time it carries. */
const FORMATS: Formats = { time: ms => `<${ms}>`, size: bytes => `${bytes} B` }
const DESKTOP: TextContext = { thisName: 'Desktop', formats: FORMATS }
const NOBODY: TextContext = { thisName: null, formats: FORMATS }

const BACKUP = 'Replaced data can\'t be restored from the sync folder. To keep a copy, cancel and make a backup first.'
const WAIT = 'If your sync app is still working, cancel, wait, and sync again.'
const CHOOSE = 'Choose whose data to keep. The two can\'t be merged.'
const OWN_GONE = 'The sync this PC last had is no longer in the folder.'
const sameName = (name: string): string => `"${name}" is also the name of this PC. That sync was made here, or on another PC with the same name.`

// ---------------------------------------------------------------- T1-TABLES

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const read = (path: string): string => readFileSync(join(SRC, path), 'utf8').replace(/\r/g, '')

/** The string members of the union `name`, read from the source. */
function unionOf(path: string, name: string): string[] {
    const text = read(path).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')
    const found = new RegExp(`export type ${name} =([\\s\\S]*?)(?:\\n\\n|\\nexport |\\nconst |\\ninterface )`).exec(text)
    return [...(found?.[1] ?? '').matchAll(/'([a-z0-9-]+)'|'([a-zA-Z]+)'/g)].map(match => match[1] ?? match[2])
}

const sorted = (values: readonly string[]): string[] => [...new Set(values)].sort()

const stopCodes = (): string[] => sorted([
    ...unionOf('ts/drive/sync/syncPush.ts', 'PushStopCode'), ...unionOf('ts/drive/sync/syncPull.ts', 'PullStopCode'), 'set-up-twice',
])

describe('T1-TABLES: every code type of the source has a text', () => {
    test('the stop codes: each is in a group and gives a text, landed or not; a code in no table gives the error text', () => {
        const codes = stopCodes()
        expect(codes.length).toBeGreaterThan(25)
        expect(sorted(Object.keys(STOP_GROUPS))).toEqual(codes)
        for (const code of codes) {
            for (const landed of [true, false]) {
                const stop = { code: code as SyncStopCode } as SyncStop
                expect(stopText(stop, { landed, afterQuestion: false }).text, `${code} landed ${landed}`).not.toBe('')
            }
        }
        expect(stopText({ code: 'a-newer-rust-code' } as unknown as SyncStop, { landed: false, afterQuestion: false }))
            .toEqual({ text: language.syncFolder.stop.error, action: 'ok' })
    })

    test('the unlock values', () => {
        const kinds = [...read('ts/drive/sync/syncKeys.ts').split('export type NotOpened =')[1].split('export type UnlockResult')[0]
            .matchAll(/kind: '([a-zA-Z]+)'/g)].map(match => match[1])
        expect(sorted(Object.keys(UNLOCK_TEXTS))).toEqual(sorted(kinds))
        expect(sorted(Object.keys(MARKER_TEXTS))).toEqual(['absent', 'damaged', 'newer'])
        const shown = [
            { kind: 'wrong', damagedPresent: false, extraSlots: false }, { kind: 'marker', state: 'absent', copies: false },
            { kind: 'newer' }, { kind: 'slotsDamaged' }, { kind: 'slotsArriving' },
        ] as const
        for (const result of shown) {
            expect(unlockText(result).text).not.toBe('')
        }
        expect(unlockText({ kind: 'later' } as never).text).toBe(language.syncFolder.stop.error)
    })

    test('the folder codes, the pick flags, the folder states and the set-up states', () => {
        const rust = readFileSync(join(SRC, '../src-tauri/src/sync_folder/mod.rs'), 'utf8')
        const codes = [...rust.matchAll(/SyncCode::\w+ => "([a-z-]+)"/g)].map(match => match[1])
        expect(codes).toHaveLength(8)
        expect(sorted(Object.keys(FOLDER_TEXTS))).toEqual(sorted(codes))
        codes.forEach(code => expect(folderText(code)).not.toBe(''))
        expect(folderText('a-newer-rust-code')).toBe(language.syncFolder.stop.error)
        expect(sorted(Object.keys(PICK_WARNINGS))).toEqual(['driveRoot', 'overlap', 'pageReach'])
        Object.values(PICK_WARNINGS).forEach(text => expect(text()).not.toBe(''))
        const states = unionOf('ts/drive/sync/syncNative.ts', 'SyncFolderState')
        expect(sorted(Object.keys(STATUS_TEXTS))).toEqual(sorted(states))
        expect(sorted(Object.entries(STATUS_TEXTS).filter(([, text]) => text === null).map(([state]) => state))).toEqual(['bound', 'none'])
        Object.values(STATUS_TEXTS).forEach(text => text !== null && expect(text()).not.toBe(''))
        const init = sorted([
            ...unionOf('ts/drive/sync/syncNative.ts', 'InitBeginState').filter(state => state !== 'fresh'),
            ...unionOf('ts/drive/sync/syncNative.ts', 'InitCommitState').filter(state => state !== 'created'), 'verify',
        ])
        expect(sorted(Object.keys(INIT_TEXTS))).toEqual(init)
        expect(sorted(Object.entries(INIT_TEXTS).filter(([, text]) => text === null).map(([state]) => state))).toEqual(['joinExisting', 'markerOk'])
        Object.values(INIT_TEXTS).forEach(text => text !== null && expect(text()).not.toBe(''))
    })

    test('the sweep and retention codes: the quiet ones are the listed ones, the others give a line', () => {
        const codes = sorted([
            ...unionOf('ts/drive/sync/syncNative.ts', 'SweepStop'), ...unionOf('ts/drive/sync/syncNative.ts', 'RetentionStop'),
        ])
        expect(sorted(Object.keys(SWEEP_TEXTS))).toEqual(codes)
        const quiet = sorted(Object.entries(SWEEP_TEXTS).filter(([, text]) => text === null).map(([code]) => code))
        expect(quiet).toEqual(sorted(['io', 'blocked', 'vanished', 'no-head', 'arriving', 'absence', 'not-verified']))
        const sweep = { stop: null, retention: { stop: null, deleted: 0, failed: 0 }, by: null, gaps: [] } as never
        Object.entries(SWEEP_TEXTS).forEach(([code, text]) => {
            if (text !== null) {
                expect(text(sweep, false, FORMATS), code).not.toBe('')
            }
        })
    })
})

// ---------------------------------------------------------------- the dialogs of the scenes

const ALL = { ...SCENES, ...MORE_SCENES }

async function asked(name: string): Promise<{ world: RunWorld, ask: SyncAsk }> {
    const held = await ALL[name].make()
    const ask = (held as { asked?: SyncAsk }).asked ?? askOfResult(await held.world.sync())
    expect(ask.case).toBe(ALL[name].case)
    return { world: held.world, ask }
}

/** What a dialog shows, without the lists of differences. */
function shown(dialog: DialogText) {
    return {
        title: dialog.title,
        lines: dialog.lines,
        ...(dialog.stores.length === 0 ? {} : { stores: dialog.stores.map(store => [store.legend, store.picks.map(pick => pick.text), store.note]) }),
        choices: dialog.choices.map(choice => [
            choice.label, choice.sub, choice.consequence, ...(choice.note === null ? [] : [choice.note]),
            ...(choice.danger ? ['DANGER'] : []),
        ]),
        note: dialog.note,
    }
}

async function dialogOf(name: string, context: TextContext = DESKTOP) {
    return shown(askDialog((await asked(name)).ask, context))
}

const CANCEL = ['Cancel', null, '']
const replaces = (device: string): string => `${device}'s data replaces the characters, chats and settings on this PC.`
const lossAll = (device: string): string => `This PC loses everything that isn't in ${device}'s sync, even what it had already synced.`
const keepMine = (list: string, plural = false): string =>
    `This PC's data replaces ${list} in the folder. Other PCs take it at their next Sync. What only ${plural ? 'those syncs contain' : 'that sync contains'} is lost.`
const MINE_NEW = 'This PC\'s data is uploaded as a new, complete sync. Other PCs take it at their next Sync.'

describe('T1-COPY: the whole dialog of every case on a real ask', () => {
    test('join', async () => {
        expect(await dialogOf('join')).toEqual({
            title: 'This folder already has data.',
            lines: [CHOOSE],
            choices: [
                CANCEL,
                ['Use Test PC\'s data', 'Synced <1000>', `${replaces('Test PC')} This PC loses everything that isn't in Test PC's sync.`],
                ['Keep this PC\'s data', null, keepMine('Test PC (<1000>)')],
            ],
            note: BACKUP,
        })
    })

    test('join with no sync that can be read', async () => {
        expect(await dialogOf('join whose only sync is damaged')).toEqual({
            title: 'This folder already has data.',
            lines: ['None of its syncs can be read on this PC.', WAIT, '1 file in the folder can\'t be read yet.'],
            choices: [CANCEL, ['Keep this PC\'s data', null, MINE_NEW]],
            note: BACKUP,
        })
    })

    test('diverged: only what changed since the last sync is lost', async () => {
        expect(await dialogOf('diverged')).toEqual({
            title: 'This PC and Test PC both changed.',
            lines: [CHOOSE],
            choices: [
                CANCEL,
                ['Use Test PC\'s data', 'Synced <1002>', `${replaces('Test PC')} This PC loses everything it changed since its last sync.`],
                ['Keep this PC\'s data', null, keepMine('Test PC (<1002>)')],
            ],
            note: BACKUP,
        })
    })

    test('superseded: everything that is not in the sync is lost (mutant M46)', async () => {
        expect(await dialogOf('the base replaced')).toEqual({
            title: 'Office chose other data over the sync this PC last had.',
            lines: ['This PC has changes since then.'],
            choices: [
                CANCEL,
                ['Use Office\'s data', 'Synced <1000>', `${replaces('Office')} ${lossAll('Office')}`],
                ['Keep this PC\'s data', null, keepMine('Office (<1000>)')],
            ],
            note: BACKUP,
        })
    })

    test('unlinked', async () => {
        expect(await dialogOf('unlinked')).toEqual({
            title: 'Test PC\'s sync doesn\'t continue from the one this PC last had.',
            lines: ['The folder may have been changed or restored outside the app.'],
            choices: [
                CANCEL,
                ['Use Test PC\'s data', 'Synced <1000>', `${replaces('Test PC')} ${lossAll('Test PC')}`],
                ['Keep this PC\'s data', null, keepMine('Test PC (<1000>)')],
            ],
            note: BACKUP,
        })
    })

    test('competing with the base as a tip, pulled: the base names Laptop and is never called this PC\'s own (M47, M50)', async () => {
        expect(await dialogOf('competing with the base as a tip, pulled')).toEqual({
            title: 'Choose which data to keep.',
            lines: ['The data in the folder and on this PC can\'t be merged.', 'The folder has 2 current syncs.'],
            choices: [
                CANCEL,
                [
                    'Use the sync this PC last had', 'Made by Laptop, synced <1002>',
                    'This PC goes back to this sync. Everything that changed on this PC since it last had this sync is lost. The other sync in the folder is replaced too: Office (<1000>).',
                ],
                [
                    'Use Office\'s data', 'Synced <1000>',
                    `${replaces('Office')} ${lossAll('Office')} The other sync in the folder is replaced too: Laptop (<1002>), the sync this PC last had.`,
                ],
                ['Keep this PC\'s data', null, keepMine('Office (<1000>)')],
            ],
            note: BACKUP,
        })
    })

    test('competing with the base as a tip, made here: the same texts name Desktop', async () => {
        const dialog = await dialogOf('competing with the base as a tip, made here')
        expect(dialog.choices[1]).toEqual([
            'Use the sync this PC last had', 'Made by Desktop, synced <1000>',
            'This PC goes back to this sync. Everything that changed on this PC since it last had this sync is lost. The other sync in the folder is replaced too: Office (<1000>).',
        ])
        expect(dialog.choices[2][2]).toBe(
            `${replaces('Office')} ${lossAll('Office')} The other sync in the folder is replaced too: Desktop (<1000>), the sync this PC last had.`,
        )
        expect(dialog.choices[3][2]).toBe(keepMine('Office (<1000>)'))
    })

    test('competing with a single tip: no line with a count', async () => {
        expect(await dialogOf('competing with a single tip')).toEqual({
            title: 'Choose which data to keep.',
            lines: [
                'The data in the folder and on this PC can\'t be merged.', 'The sync this PC last had can\'t be read.',
                `1 file in the folder can't be read yet. ${WAIT}`,
            ],
            choices: [
                CANCEL,
                ['Use Office\'s data', 'Synced <1000>', `${replaces('Office')} ${lossAll('Office')}`],
                ['Keep this PC\'s data', null, keepMine('Office (<1000>)')],
            ],
            note: BACKUP,
        })
    })

    test('rolled-back: the folder went back, and every sync there is replaced too (M25)', async () => {
        const tail = 'This older sync replaces the characters, chats and settings on this PC. This PC loses everything that isn\'t in it, even what it had already synced.'
        expect(await dialogOf('rolled-back', NOBODY)).toEqual({
            title: 'The folder went back to older syncs.',
            lines: [OWN_GONE, WAIT],
            choices: [
                CANCEL,
                ['Use the sync from <1002>', 'Made by Test PC', `${tail} The other sync in the folder is replaced too: Test PC (<1000>).`],
                ['Use the sync from <1000>', 'Made by Test PC', `${tail} The other sync in the folder is replaced too: Test PC (<1002>).`],
                ['Keep this PC\'s data', null, keepMine('Test PC (<1002>) and Test PC (<1000>)', true)],
            ],
            note: BACKUP,
        })
    })

    test('rollback', async () => {
        expect(await dialogOf('rollback', NOBODY)).toEqual({
            title: 'The folder went back to an older sync.',
            lines: [OWN_GONE, 'The newest one there was made by Test PC (<1000>).', WAIT],
            choices: [CANCEL, ['Keep this PC\'s data', null, keepMine('Test PC (<1000>)')]],
            note: null,
        })
    })

    test('publish after a restore: the sync that is only in the folder is named with its device and time (E13)', async () => {
        expect(await dialogOf('publish with a change over the base')).toEqual({
            title: 'Upload this PC\'s data?',
            lines: ['This PC\'s data was replaced since its last sync, by a restored backup, a restore point or an interrupted sync.'],
            choices: [
                CANCEL,
                ['Upload this PC\'s data', null, 'Other PCs take this data at their next Sync. What is only in Test PC\'s sync from <1000> is lost.'],
            ],
            note: null,
        })
        const empty = await dialogOf('publish over an empty folder')
        expect(empty.choices[1][2]).toBe('Other PCs take this data at their next Sync.')
    })

    test('own-unreadable', async () => {
        expect(await dialogOf('own-unreadable')).toEqual({
            title: 'The sync this PC last had can\'t be read.',
            lines: [WAIT, '1 file in the folder can\'t be read yet.'],
            choices: [CANCEL, ['Keep this PC\'s data', null, MINE_NEW]],
            note: null,
        })
    })

    test('broken-sync, missing: one file, singular', async () => {
        expect(await dialogOf('broken-sync', NOBODY)).toEqual({
            title: 'Test PC\'s latest sync is missing 1 file.',
            lines: ['If your sync app is still working, wait and sync again. Otherwise press Sync on Test PC; it uploads the missing files it still has.'],
            choices: [
                CANCEL,
                ['Keep this PC\'s data', null, `${keepMine('Test PC (<1002>)')} A PC that already has Test PC's data takes this PC's data at its next Sync.`],
            ],
            note: null,
        })
    })

    test('restored-pull that can finish', async () => {
        expect(await dialogOf('restored-pull that can finish', NOBODY)).toEqual({
            title: 'A sync was interrupted, and this PC\'s data was restored since.',
            lines: ['The interrupted sync was Test PC\'s (<1004>).'],
            choices: [
                CANCEL,
                [
                    'Finish that sync', 'Synced <1004>',
                    'Test PC\'s data replaces the characters, chats and settings on this PC, also what was restored. This PC loses everything that isn\'t in Test PC\'s sync, even what it had already synced.',
                ],
                ['Keep this PC\'s data', null, keepMine('the interrupted sync from Test PC (<1004>)')],
            ],
            note: BACKUP,
        })
    })

    test('neutral that can finish', async () => {
        expect(await dialogOf('neutral that can finish', NOBODY)).toEqual({
            title: 'A sync was interrupted.',
            lines: [
                'The app can\'t tell whether Test PC\'s data was already in place.',
                'This PC\'s data may have been restored or changed by an interrupted sync.',
            ],
            choices: [
                CANCEL,
                ['Finish that sync', 'Synced <1004>', `${replaces('Test PC')} ${lossAll('Test PC')}`],
                ['Keep this PC\'s data', null, keepMine('the interrupted sync from Test PC (<1004>)')],
            ],
            note: BACKUP,
        })
    })

    test('mixed', async () => {
        expect(await dialogOf('mixed', NOBODY)).toEqual({
            title: 'A sync was interrupted, and these items changed since:',
            lines: ['assets/custom-one'],
            choices: [
                CANCEL,
                ['Use the synced versions', null, 'The item above is replaced by Test PC\'s version. Your changes to it are lost. Your other changes stay.'],
                ['Keep this PC\'s versions', null, keepMine('the interrupted sync from Test PC (<1004>)')],
            ],
            note: BACKUP,
        })
    })

    test('worn', async () => {
        expect(await dialogOf('worn', NOBODY)).toEqual({
            title: 'These items can\'t be replaced on this PC:',
            lines: ['assets/custom-one', 'The app tried twice.'],
            choices: [
                CANCEL,
                [
                    'Keep this PC\'s data', null,
                    `The rest of Test PC's data is already here. This PC's versions of these items are uploaded. ${keepMine('the interrupted sync from Test PC (<1004>)')}`,
                ],
            ],
            note: null,
        })
    })

    test('empty-publish', async () => {
        expect(await dialogOf('empty-publish', NOBODY)).toEqual({
            title: 'This PC has no characters.',
            lines: ['The folder has 2 characters from Test PC (<1000>).', 'If you go on, other PCs lose them at their next Sync.'],
            choices: [CANCEL, ['Upload the empty data', null, '', 'DANGER']],
            note: null,
        })
    })

    test('held-store, with and without the synced copy', async () => {
        const mine = 'This PC\'s copy: replaces the synced one at the next upload.'
        const synced = 'Synced copy: replaces this PC\'s, which is lost.'
        expect(await dialogOf('held-store')).toEqual({
            title: 'Only part of Iris conversations was synced, and there are changes since.',
            lines: [],
            stores: [['Iris conversations', [mine, synced], null]],
            choices: [CANCEL, ['Continue', null, '']],
            note: null,
        })
        expect((await dialogOf('held-store whose whole copy is gone')).stores)
            .toEqual([['Iris conversations', [mine], 'The synced copy is no longer available.']])
    })

    test('a store beside another question offers "Decide later" first', async () => {
        const dialog = askDialog((await asked('diverged beside a half-written store')).ask, NOBODY)
        expect(dialog.stores.map(store => [store.legend, store.picks.map(pick => pick.text), store.initial])).toEqual([[
            'Iris conversations',
            ['Decide later', 'This PC\'s copy: replaces the synced one at the next upload.', 'Synced copy: replaces this PC\'s, which is lost.'],
            'later',
        ]])
    })

    test('the line that something changed comes first, and only when asked for', async () => {
        const { ask } = await asked('diverged')
        expect(askDialog(ask, NOBODY, true).lines[0]).toBe('Something changed since you chose. Look again.')
        expect(askDialog(ask, NOBODY).lines).not.toContain('Something changed since you chose. Look again.')
    })
})

// ---------------------------------------------------------------- shapes the scenes do not make

const tip = (snapId: string, device: string, createdAt: number, relation: TipChoice['relation'] = 'separate'): TipChoice =>
    ({ snapId, device, createdAt, relation, broken: null })

/** A real `competing` ask with its tips and options replaced, as `askOf` shapes them. */
async function handmade(change: (ask: SyncAsk) => Partial<SyncAsk>): Promise<SyncAsk> {
    const { ask } = await asked('competing')
    return { ...ask, ...change(ask) }
}

const THREE = [tip('a', 'Laptop', 1), tip('b', 'Office', 2), tip('c', 'Tablet', 3, 'own')]

describe('T1-COPY: shapes the scenes do not make', () => {
    test('"Keep this PC\'s data" names every sync it replaces and not the one this PC last had (M24, M47)', async () => {
        const ask = await handmade(() => ({ tips: THREE, options: { use: THREE, finish: null, mine: true }, diff: null }))
        const dialog = askDialog(ask, NOBODY)
        expect(dialog.choices.at(-1)?.consequence).toBe(keepMine('Laptop (<1>) and Office (<2>)', true))
        expect(dialog.choices[1].consequence).toContain(
            'The other syncs in the folder are replaced too: Office (<2>) and Tablet (<3>), the sync this PC last had.',
        )
    })

    test('three syncs are listed with a comma before the last (M24)', async () => {
        const four = [...THREE, tip('d', 'Attic', 4)]
        const ask = await handmade(() => ({ tips: four, options: { use: four, finish: null, mine: true } }))
        expect(askDialog(ask, NOBODY).choices.at(-1)?.consequence)
            .toBe(keepMine('Laptop (<1>), Office (<2>), and Attic (<4>)', true))
    })

    test('after a restore the sync this PC last had is replaced too, and listed last (E13)', async () => {
        const ask = await handmade(held => ({ tips: THREE, warnings: { ...held.warnings, restored: 'yes' } }))
        expect(askDialog(ask, NOBODY).choices.at(-1)?.consequence)
            .toBe(keepMine('Laptop (<1>), Office (<2>), and Tablet (<3>), the sync this PC last had', true))
    })

    test('a sync without a device name or without a time', async () => {
        const nameless = [tip('a', '', 5), tip('b', 'Office', 0)]
        const ask = await handmade(() => ({ tips: nameless, options: { use: nameless, finish: null, mine: true }, diff: null }))
        const dialog = askDialog(ask, NOBODY)
        expect(dialog.choices[1]).toMatchObject({ label: 'Use the other PC\'s data', sub: 'Synced <5>' })
        expect(dialog.choices[1].consequence).toBe(
            'The other PC\'s data replaces the characters, chats and settings on this PC. This PC loses everything that isn\'t in that sync, even what it had already synced. The other sync in the folder is replaced too: Office.',
        )
        expect(dialog.choices[2].sub).toBeNull()
        expect(dialog.choices[3].consequence).toBe(keepMine('a sync from <5> and Office', true))
    })

    test('titles and lines without a device name', async () => {
        const nameless = [tip('a', '', 5, 'newer')]
        const ask = await handmade(() => ({ tips: nameless, options: { use: nameless, finish: null, mine: true } }))
        const titleOf = (kind: SyncAsk['case']) => askDialog({ ...ask, case: kind }, NOBODY).title
        expect(titleOf('diverged')).toBe('This PC and another PC both changed.')
        expect(titleOf('superseded')).toBe('Another PC chose other data over the sync this PC last had.')
        expect(titleOf('unlinked')).toBe('That sync doesn\'t continue from the one this PC last had.')
        expect(askDialog({ ...ask, case: 'rollback' }, NOBODY).lines).toContain('The newest one there is from <5>.')
        const neutral = { ...ask, case: 'neutral' as const, target: { snapId: 'a', device: null, createdAt: null, settles: [] }, options: { use: nameless, finish: null, mine: true } }
        expect(askDialog(neutral, NOBODY).lines).toContain('The app can\'t tell whether another PC\'s data was already in place.')
    })

    test('the broken texts carry the number of files (M48)', async () => {
        const broken = { snapId: 'a', code: 'record-full' as const, device: 'Laptop', createdAt: 1, count: 7 }
        const ask = await handmade(() => ({ case: 'broken-sync', broken, tips: [tip('a', 'Laptop', 1)], options: { use: [], finish: null, mine: true } }))
        expect(askDialog(ask, NOBODY).title).toBe('Laptop\'s latest sync replaces 7 files at once. That is too many for this PC.')
        expect(askDialog(ask, NOBODY).lines).toContain('Nothing on this PC was replaced.')
        const note = askDialog(await handmade(() => ({
            broken: { ...broken, count: 7 }, tips: [{ ...tip('a', 'Laptop', 1), broken: 'record-full' }],
            options: { use: [{ ...tip('a', 'Laptop', 1), broken: 'record-full' }], finish: null, mine: true },
        })), NOBODY).choices[1].note
        expect(note).toBe('This sync replaces 7 files at once, too many for this PC.')
        expect(stopText({ code: 'record-full', device: 'Laptop', count: 2 } as SyncStop, { landed: false, afterQuestion: false }).text)
            .toBe('Laptop\'s sync replaces 2 files at once. That is too many for this PC.')
        expect(stopText({ code: 'record-full' } as SyncStop, { landed: false, afterQuestion: false }).text)
            .toBe('The latest sync replaces too many files at once for this PC.')
    })

    test('a broken choice says why, and a damaged broken sync says what to do', async () => {
        const gone = { ...tip('a', 'Laptop', 1), broken: 'missing' as const }
        const ask = await handmade(() => ({ tips: [gone], options: { use: [gone], finish: null, mine: true } }))
        expect(askDialog(ask, NOBODY).choices[1].note).toBe('This sync is missing files.')
        const damaged = { ...gone, broken: 'damaged' as const }
        expect(askDialog({ ...ask, tips: [damaged], options: { use: [damaged], finish: null, mine: true } }, NOBODY).choices[1].note)
            .toBe('This sync is damaged.')
        const broken = { snapId: 'a', code: 'damaged' as const, device: 'Laptop', createdAt: 1, count: 1 }
        const whole = askDialog({ ...ask, case: 'broken-sync', broken }, NOBODY)
        expect(whole.title).toBe('Part of Laptop\'s latest sync is damaged.')
        expect(whole.lines).toContain('On Laptop, open Sync folder and choose "Check and repair".')
    })

    test('the facts: record damaged, own unreadable, gone, interrupted, unreadable syncs and settled syncs', async () => {
        const ask = await handmade(held => ({
            tips: THREE, own: 'absent', interrupted: true,
            warnings: { ...held.warnings, table: true, recordDamaged: true, ownUnreadable: true },
            unreadable: [
                { snapId: 'x', sightings: 1, firstSeen: 1, arriving: true }, { snapId: 'y', sightings: 1, firstSeen: 1, arriving: true },
                { snapId: 'z', sightings: 9, firstSeen: 1, arriving: false }, { snapId: 'w', sightings: 9, firstSeen: 1, arriving: false },
            ],
            target: { snapId: 'b', device: 'Office', createdAt: 2, settles: ['a', 'c'] },
        }))
        const lines = askDialog(ask, NOBODY).lines
        expect(lines).toEqual(expect.arrayContaining([
            'This PC\'s record of its last sync is damaged, so the app can\'t tell what changed here.',
            'The sync this PC last had can\'t be read.',
            OWN_GONE,
            'An earlier sync was interrupted before it changed anything.',
            `2 files in the folder can't be read yet. ${WAIT}`,
            '2 syncs in the folder can\'t be read.',
            'Finishing also settles: Laptop (<1>) and Tablet (<3>), the sync this PC last had.',
        ]))
        expect(lines.filter(line => line.startsWith('This PC\'s record'))).toHaveLength(1)
    })

    test('the line for a sync with this PC\'s name, never for the sync this PC last had', async () => {
        const ask = await handmade(() => ({ tips: [tip('a', 'Desktop', 1)] }))
        expect(askDialog(ask, DESKTOP).lines).toContain(sameName('Desktop'))
        const mine = await handmade(() => ({ tips: [tip('a', 'Desktop', 1, 'own')] }))
        expect(askDialog(mine, DESKTOP).lines).not.toContain(sameName('Desktop'))
    })

    test('the items of mixed and worn: stores by name, HALF only with a store, plural count', async () => {
        const items = [{ kind: 'side' as const, ref: 'side.iris' }, { kind: 'asset' as const, ref: 'assets/x' }]
        const target = { snapId: 'a', device: 'Laptop', createdAt: 1, settles: [] }
        const ask = await handmade(() => ({
            case: 'mixed', items, target, tips: [tip('a', 'Laptop', 1)], namedUse: 'a', options: { use: [], finish: null, mine: true },
        }))
        const half = 'If one of these stores was only partly replaced, Laptop\'s complete copy of it is uploaded instead.'
        const mixed = askDialog(ask, NOBODY)
        expect(mixed.lines).toEqual(['Iris conversations', 'assets/x'])
        expect(mixed.choices[1].consequence).toBe(
            'The 2 items above are replaced by Laptop\'s versions. Your changes to them are lost. Your other changes stay.',
        )
        expect(mixed.choices[2].consequence).toBe(`${keepMine('the interrupted sync from Laptop (<1>)')} ${half}`)
        const worn = askDialog({ ...ask, case: 'worn' }, NOBODY)
        expect(worn.choices[1].consequence).toBe(
            `The rest of Laptop's data is already here. This PC's versions of these items are uploaded. ${half} ${keepMine('the interrupted sync from Laptop (<1>)')}`,
        )
    })

    test('empty-publish: unknown counts, no counts and a singular', async () => {
        const { ask } = await asked('empty-publish')
        const lineOf = (counts: SyncAsk['counts'], tips = ask.tips) => askDialog({ ...ask, counts, tips }, NOBODY).lines[0]
        expect(lineOf([])).toBe('The folder has syncs that this PC can\'t read.')
        expect(lineOf(null)).toBe('The folder has syncs that this PC can\'t read.')
        expect(lineOf([{ snapId: 'a', characters: null, chats: null }, { snapId: 'b', characters: 1, chats: 1 }], [tip('a', 'Laptop', 1), tip('b', 'Office', 2)]))
            .toBe('The folder has an unknown number of characters from Laptop (<1>) and 1 character from Office (<2>).')
        expect(lineOf([{ snapId: 'a', characters: 0, chats: 0 }], [tip('a', '', 3)])).toBe('The folder has 0 characters from a sync from <3>.')
    })

    test('no text promises that lost data comes back (guard only; the reviewed table is the evidence)', () => {
        const all: string[] = []
        const walk = (value: unknown): void => {
            if (typeof value === 'string') {
                all.push(value)
            } else if (typeof value === 'function') {
                all.push(String(value('Laptop', 2, 3, 4, 5)))
            } else if (value !== null && typeof value === 'object') {
                Object.values(value).forEach(walk)
            }
        }
        walk({ ...language.syncFolder, andList: null })
        expect(all.filter(text => /can be restored|can be recovered|brought back|get (it|them) back|undo/i.test(text))).toEqual([])
    })
})

// ---------------------------------------------------------------- T1-RESULT

async function realDid(): Promise<SyncDid> {
    const held = await SCENES.diverged.make()
    const ask = askOfResult(await held.world.sync())
    return didOf(await held.world.sync({ act: 'mine', fingerprint: ask.fingerprint }))
}

const linesOf = (did: SyncDid, more: Partial<Parameters<typeof resultLines>[1]> = {}): string[] =>
    resultLines(did, { from: null, landed: false, formats: FORMATS, ...more })

describe('T1-RESULT: every fact of a finished Sync has its line', () => {
    test('the actions, on real results', async () => {
        const world = (await SCENES.diverged.make()).world
        const ask = askOfResult(await world.sync())
        const pulled = didOf(await world.sync({ act: 'use', snapId: ask.tips[0].snapId, fingerprint: ask.fingerprint }))
        expect(linesOf(pulled, { from: ask.tips[0], landed: true })[0]).toBe('This PC now has Test PC\'s data from <1002>.')
        expect(linesOf(pulled)[0]).toBe('This PC now has the folder\'s data.')
        clearLandedPageForTests()
        await editPreset(world.a.backend, 'next')
        expect(linesOf(didOf(await world.sync()))[0]).toBe('This PC\'s data was uploaded.')
        expect(linesOf(didOf(await world.sync()))).toEqual(['Up to date.'])
    })

    test('resumed, resolved and the notices', async () => {
        const did = await realDid()
        expect(linesOf({ ...did, action: 'resolved', resumed: true })).toEqual(['This PC\'s data was uploaded.', 'An interrupted sync was finished.'])
        expect(linesOf({ ...did, notice: { kind: 'superseded', device: 'Laptop' } })[1])
            .toBe('Laptop chose other data over the sync this PC last had.')
        expect(linesOf({ ...did, notice: { kind: 'superseded', device: null } })[1])
            .toBe('Another PC chose other data over the sync this PC last had.')
        expect(linesOf({ ...did, notice: { kind: 'unlinked', device: 'Laptop' } })[1])
            .toBe('Laptop\'s sync doesn\'t continue from the one this PC last had.')
        expect(linesOf({ ...did, notice: { kind: 'interrupted', device: null } })[1])
            .toBe('An earlier sync was interrupted before it changed anything.')
        expect(linesOf({ ...did, superseding: 'pending' }, { landed: true })[1]).toBe('One step is left. Sync again after the restart.')
        expect(linesOf({ ...did, superseding: 'pending' })[1]).toBe('One step is left. Sync again.')
        expect(linesOf({ ...did, superseding: 'published' })).toHaveLength(1)
    })

    test('what was left out of an upload', async () => {
        const did = await realDid()
        const lines = linesOf({
            ...did,
            omitted: [
                { kind: 'asset', reason: 'unreadable', count: 2 }, { kind: 'inlay', reason: 'too-large', count: 1 },
                { kind: 'asset', reason: 'changed', count: 3 }, { kind: 'unit', reason: 'changed', count: 0 },
            ],
        })
        expect(lines.slice(1)).toEqual([
            'Not uploaded: 2 files and 1 chat media file. They stay on this PC.',
            '3 items changed during the upload. The next Sync sends them.',
        ])
        expect(linesOf({ ...did, omitted: [{ kind: 'side', reason: 'unreadable', count: 1 }] })[1])
            .toBe('Not uploaded: 1 kind of device data. It stays on this PC.')
        expect(linesOf({ ...did, omitted: [{ kind: 'unit', reason: 'changed', count: 1 }] })[1])
            .toBe('1 item changed during the upload. The next Sync sends it.')
    })

    test('what a pull left out: units are missing here, the other parts were kept', async () => {
        const did: SyncDid = {
            ...await realDid(), action: 'pulled',
            omitted: [{ kind: 'unit', reason: 'unreadable', count: 2 }, { kind: 'asset', reason: 'changed', count: 2 }],
            omittedUnits: [{ kind: 'unit', ref: 'u1', reason: 'unreadable' }, { kind: 'unit', ref: 'u2', reason: 'unreadable' }],
        }
        const from = { device: 'Laptop', createdAt: 9 }
        expect(linesOf(did, { from }).slice(1)).toEqual([
            'Laptop\'s sync didn\'t include 2 files. This PC kept its own copies.',
            '2 parts of Laptop\'s data couldn\'t be included in its sync and are missing here now.',
        ])
        expect(linesOf({ ...did, omittedUnits: null }, { from }).at(-1))
            .toBe('Some parts were left out of Laptop\'s sync. The list can\'t be read.')
        expect(linesOf({ ...did, omittedUnits: [did.omittedUnits![0]], omitted: [] }).slice(1))
            .toEqual(['1 part of the other PC\'s data couldn\'t be included in its sync and is missing here now.'])
    })

    test('held stores and repairs', async () => {
        const did = await realDid()
        expect(linesOf({
            ...did,
            held: [{ id: 'side.plugin-safe', state: 'restored' }, { id: 'side.iris', state: 'changed' }, { id: 'side.plugin-safe-ls', state: 'broken' }],
            repair: { repaired: 1, gone: 2, rotted: [] },
        }).slice(1)).toEqual([
            'The synced copy of plugin data replaced this PC\'s copy.',
            'You still have to settle Iris conversations. Sync again.',
            'You still have to settle plugin settings. Sync again.',
            '1 missing file was uploaded again.',
            '2 files are gone from the folder and couldn\'t be uploaded again.',
        ])
    })

    test('the quiet line of the cleaning, and its quiet codes show nothing', async () => {
        const did = await realDid()
        const sweepOf = (more: Record<string, unknown>, ownGap = false): string | null => sweepLine({
            ...did, ownGap,
            sweep: { stop: null, retention: { stop: null, deleted: 0, failed: 0 }, by: null, gaps: [], ...more } as unknown as SyncDid['sweep'],
        }, FORMATS)
        expect(sweepOf({})).toBeNull()
        expect(sweepOf({ retention: { stop: null, deleted: 2, failed: 0 } })).toBe('2 old syncs were deleted from the folder.')
        expect(sweepOf({ retention: { stop: null, deleted: 1, failed: 0 } })).toBe('1 old sync was deleted from the folder.')
        expect(sweepOf({ stop: 'blocked', retention: { stop: null, deleted: 2, failed: 0 } })).toBeNull()
        for (const stop of ['io', 'blocked', 'vanished', 'no-head', 'arriving', 'absence', 'not-verified']) {
            expect(sweepOf({ stop }), stop).toBeNull()
        }
        expect(sweepOf({ stop: 'io', retention: { stop: 'newer', deleted: 0, failed: 0 } })).toBe('Old files stay until this PC\'s app is updated.')
        expect(sweepOf({ stop: 'set-up-twice' }))
            .toBe('This folder was set up more than once, probably on two PCs at the same time. Old files stay. Set up a new, empty folder on one PC, then choose it on the others.')
        expect(sweepOf({ stop: 'clock', by: { snapId: 's', device: 'Laptop', createdAt: 8 } }))
            .toBe('Laptop\'s sync is dated <8>, which is in the future. Old files stay until the clocks agree.')
        const gaps = [{ snapId: 's', device: 'Laptop', createdAt: 8, count: 1 }]
        expect(sweepOf({ stop: 'incomplete', gaps }))
            .toBe('Laptop\'s sync from <8> is missing 1 file, so old files stay. Let your sync app finish, or press Sync on Laptop.')
        expect(sweepOf({ stop: 'incomplete', gaps }, true))
            .toBe('Old files stay, because text in a workspace on this PC looks like a reference to a sync file. The sync is complete.')
        expect(sweepOf({ stop: 'damaged-index' }))
            .toBe('The folder has files this PC can\'t read, so old files stay. Open "Clean up" to see them.')
        expect(sweepLine({ ...did, sweep: { stop: 'io' } }, FORMATS)).toBeNull()
    })
})

// ---------------------------------------------------------------- T1-DIFF and the other texts

describe('T1-DIFF: the list of differences', () => {
    test('groups in their order, unnamed and Playground, chat counts, parts and the rest', () => {
        const character = (chaId: string, name: string, change: 'both' | 'here' | 'there', totalChats: number) =>
            ({ chaId, name, change, chats: [], totalChats })
        const text = diffText({
            unlisted: false, total: 5,
            characters: [
                character('1', 'Ann', 'there', 1), character('2', '', 'both', 0), character('§playground', '', 'here', 3),
            ],
            other: ['settings', 'side.iris', 'assets'],
        }, 'Laptop')
        expect(text).toEqual({
            unlisted: null,
            groups: [
                { title: 'Changed on both', lines: ['Unnamed'] },
                { title: 'Changed on this PC', lines: ['Playground (3 chats)'] },
                { title: 'Changed in Laptop\'s sync', lines: ['Ann (1 chat)'] },
            ],
            other: ['Settings or character order', 'Iris conversations', 'Images and files'],
            more: 'and 2 more',
        })
    })

    test('an unlisted side says so, and a sync without a name is "that sync"', () => {
        expect(diffText({ unlisted: true }, null).unlisted).toBe('The differences can\'t be listed.')
        const only = diffText({ unlisted: false, total: 1, characters: [{ chaId: '1', name: 'Ann', change: 'onlyThere', chats: [], totalChats: 0 }], other: [] }, '')
        expect(only.groups).toEqual([{ title: 'Only in that sync', lines: ['Ann'] }])
    })
})

describe('the set-up, low space and unsaved changes texts', () => {
    test('set-up names no sync app', () => {
        const { setup } = language.syncFolder
        expect(setup.forgetPassword).toBe('If you forget this password, the sync folder can\'t be opened. Nobody can recover it. The data on your PCs stays.')
        expect(setup.keepOffline).toBe('Keep this folder available offline in your sync app.')
    })

    test('low space', () => {
        expect(lowSpacePrompt(2_500_000_000, 900_000, FORMATS)).toEqual({
            title: 'Not enough free space.', lines: ['This sync needs about 2500000000 B. 900000 B is free.'],
            cancel: 'Cancel', confirm: 'Continue', danger: false,
        })
    })

    test('unsaved changes', () => {
        expect(unsavedPrompt()).toEqual({
            title: 'Some changes on this PC aren\'t saved yet.',
            lines: ['They couldn\'t be saved before the sync. If you continue, the synced data replaces them, and they can\'t be restored. If you cancel, nothing is replaced, and you can sync again.'],
            cancel: 'Cancel', confirm: 'Discard changes', danger: true,
        })
    })
})
