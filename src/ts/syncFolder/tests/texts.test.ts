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
import { PUT_UNREADABLE } from '../../drive/sync/syncNative'
import type { SyncAsk, TipChoice } from '../../drive/sync/syncAsk'
import type { CheckReport } from '../../drive/sync/syncCheck'
import type { CleanApplyReply, CleanItem, CleanListReply } from '../../drive/sync/syncNative'
import type { SyncDid, SyncStop, SyncStopCode } from '../../drive/sync/syncRun'
import { askOfResult, didOf, editPreset, LITERAL_KEY, syncedWorld, type RunWorld } from '../../drive/sync/tests/syncNativeFake'
import { MORE_SCENES, SCENES } from '../../drive/sync/tests/syncScenes'
import { language } from '../../../lang'
import {
    askDialog, checkLines, CLEAN_KIND_TEXTS, CLEAN_STOP_TEXTS, cleanConfirm, cleanHeldLine, cleanItemLine, cleanListLine,
    cleanResultLines, diffText, FOLDER_TEXTS, folderText, forgetPrompt, INIT_TEXTS, lowSpacePrompt, MARKER_TEXTS, PICK_WARNINGS,
    PRUNE_TEXTS, resultLines, retryStopText, retryUnlockText, REWRAP_STAGE_TEXTS, rewrapText, SAVED_LIST_TEXTS, savedListErrorText,
    STATUS_TEXTS, STOP_GROUPS, stopText, SWEEP_TEXTS, sweepLine, UNLOCK_TEXTS, unlockText, unsavedPrompt,
    type DialogText, type Formats, type StopAction, type TextContext,
} from '../texts'
import { pickWarnings } from '../setup'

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

const BACKUP = 'Replaced data can\'t be restored from the sync folder. To keep a copy of this device\'s data, cancel and make a backup on this device first. To keep another device\'s data, make a backup on that device before its next Sync.'
const WAIT = 'If your sync app is still working, cancel, wait, and sync again.'
const CHOOSE = 'Choose whose data to keep. The two can\'t be merged.'
const OWN_GONE = 'The sync this device last had is no longer in the folder.'
const sameName = (name: string): string => `"${name}" is also the name of this device. That sync was made here, or on another device with the same name.`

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
        Object.values(PICK_WARNINGS).forEach(list => {
            expect(list().length).toBeGreaterThan(0)
            list().forEach(text => expect(text).not.toBe(''))
        })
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
const replaces = (device: string): string => `${device}'s data replaces the characters, chats and settings on this device.`
const lossAll = (device: string): string => `This device loses everything that isn't in ${device}'s sync, even what it had already synced.`
const keepMine = (list: string, plural = false): string =>
    `This device's data replaces ${list} in the folder. Other devices take it at their next Sync. What only ${plural ? 'those syncs contain' : 'that sync contains'} is lost.`
const MINE_NEW = 'This device\'s data is uploaded as a new, complete sync. Other devices take it at their next Sync.'

describe('T1-COPY: the whole dialog of every case on a real ask', () => {
    test('join', async () => {
        expect(await dialogOf('join')).toEqual({
            title: 'This folder already has data.',
            lines: [CHOOSE],
            choices: [
                CANCEL,
                ['Use Test PC\'s data', 'Synced <1000>', `${replaces('Test PC')} This device loses everything that isn't in Test PC's sync.`],
                ['Keep this device\'s data', null, keepMine('Test PC (<1000>)')],
            ],
            note: BACKUP,
        })
    })

    test('join with no sync that can be read', async () => {
        expect(await dialogOf('join whose only sync is damaged')).toEqual({
            title: 'This folder already has data.',
            lines: ['None of its syncs can be read on this device.', WAIT, '1 file in the folder can\'t be read yet.'],
            choices: [CANCEL, ['Keep this device\'s data', null, MINE_NEW]],
            note: null,
        })
    })

    test('diverged: what changed here, and what is no longer in the other sync, is lost', async () => {
        expect(await dialogOf('diverged')).toEqual({
            title: 'This device and Test PC both changed.',
            lines: [CHOOSE],
            choices: [
                CANCEL,
                [
                    'Use Test PC\'s data', 'Synced <1002>',
                    `${replaces('Test PC')} This device loses everything it changed since its last sync, and everything that is no longer in Test PC\'s sync.`,
                ],
                ['Keep this device\'s data', null, keepMine('Test PC (<1002>)')],
            ],
            note: BACKUP,
        })
    })

    test('superseded: everything that is not in the sync is lost (mutant M46)', async () => {
        expect(await dialogOf('the base replaced')).toEqual({
            title: 'Other data was chosen over the sync this device last had. The folder now has Office\'s sync.',
            lines: ['This device has changes since then.'],
            choices: [
                CANCEL,
                ['Use Office\'s data', 'Synced <1000>', `${replaces('Office')} ${lossAll('Office')}`],
                ['Keep this device\'s data', null, keepMine('Office (<1000>)')],
            ],
            note: BACKUP,
        })
    })

    test('unlinked', async () => {
        expect(await dialogOf('unlinked')).toEqual({
            title: 'Test PC\'s sync doesn\'t continue from the one this device last had.',
            lines: ['The folder may have been changed or restored outside the app.'],
            choices: [
                CANCEL,
                ['Use Test PC\'s data', 'Synced <1000>', `${replaces('Test PC')} ${lossAll('Test PC')}`],
                ['Keep this device\'s data', null, keepMine('Test PC (<1000>)')],
            ],
            note: BACKUP,
        })
    })

    test('competing with the base as a tip, pulled: the base names Laptop and is never called this PC\'s own (M47, M50)', async () => {
        expect(await dialogOf('competing with the base as a tip, pulled')).toEqual({
            title: 'Choose which data to keep.',
            lines: ['The data in the folder and on this device can\'t be merged.', 'The folder has 2 syncs that don\'t build on each other.'],
            choices: [
                CANCEL,
                [
                    'Use the sync this device last had', 'Made by Laptop, synced <1002>',
                    'This device goes back to this sync. Everything that changed on this device since it last had this sync is lost. The other sync in the folder is replaced too: Office (<1000>).',
                ],
                [
                    'Use Office\'s data', 'Synced <1000>',
                    `${replaces('Office')} ${lossAll('Office')} The other sync in the folder is replaced too: the sync this device last had (Laptop, <1002>).`,
                ],
                ['Keep this device\'s data', null, keepMine('Office (<1000>)')],
            ],
            note: BACKUP,
        })
    })

    test('competing with the base as a tip, made here: the same texts name Desktop', async () => {
        const dialog = await dialogOf('competing with the base as a tip, made here')
        expect(dialog.choices[1]).toEqual([
            'Use the sync this device last had', 'Made by Desktop, synced <1000>',
            'This device goes back to this sync. Everything that changed on this device since it last had this sync is lost. The other sync in the folder is replaced too: Office (<1000>).',
        ])
        expect(dialog.choices[2][2]).toBe(
            `${replaces('Office')} ${lossAll('Office')} The other sync in the folder is replaced too: the sync this device last had (Desktop, <1000>).`,
        )
        expect(dialog.choices[3][2]).toBe(keepMine('Office (<1000>)'))
    })

    test('competing with a single tip: no line with a count', async () => {
        expect(await dialogOf('competing with a single tip')).toEqual({
            title: 'Choose which data to keep.',
            lines: [
                'The data in the folder and on this device can\'t be merged.', 'The sync this device last had can\'t be read.',
                `1 file in the folder can't be read yet. ${WAIT}`,
            ],
            choices: [
                CANCEL,
                ['Use Office\'s data', 'Synced <1000>', `${replaces('Office')} ${lossAll('Office')}`],
                ['Keep this device\'s data', null, keepMine('Office (<1000>)')],
            ],
            note: BACKUP,
        })
    })

    test('rolled-back: the folder went back, and every sync there is replaced too (M25)', async () => {
        const tail = 'This older sync replaces the characters, chats and settings on this device. This device loses everything that isn\'t in it, even what it had already synced.'
        expect(await dialogOf('rolled-back', NOBODY)).toEqual({
            title: 'The folder went back to older syncs.',
            lines: [OWN_GONE, WAIT],
            choices: [
                CANCEL,
                ['Use the sync from <1002>', 'Made by Test PC', `${tail} The other sync in the folder is replaced too: Test PC (<1000>).`],
                ['Use the sync from <1000>', 'Made by Test PC', `${tail} The other sync in the folder is replaced too: Test PC (<1002>).`],
                ['Keep this device\'s data', null, keepMine('Test PC (<1002>) and Test PC (<1000>)', true)],
            ],
            note: BACKUP,
        })
    })

    test('rollback', async () => {
        expect(await dialogOf('rollback', NOBODY)).toEqual({
            title: 'The folder went back to an older sync.',
            lines: [OWN_GONE, 'The newest one there was made by Test PC (<1000>).', WAIT],
            choices: [CANCEL, ['Keep this device\'s data', null, keepMine('Test PC (<1000>)')]],
            note: null,
        })
    })

    test('publish after a restore: the sync that is only in the folder is named with its device and time (E13)', async () => {
        expect(await dialogOf('publish with a change over the base')).toEqual({
            title: 'Upload this device\'s data?',
            lines: ['This device\'s data was replaced since its last sync, by a restored backup, a restore point or an interrupted sync.'],
            choices: [
                CANCEL,
                ['Upload this device\'s data', null, 'Other devices take this data at their next Sync. What is only in Test PC\'s sync from <1000> is lost.'],
            ],
            note: null,
        })
        const empty = await dialogOf('publish over an empty folder')
        expect(empty.choices[1][2]).toBe('Other devices take this data at their next Sync.')
    })

    test('own-unreadable', async () => {
        expect(await dialogOf('own-unreadable')).toEqual({
            title: 'The sync this device last had can\'t be read.',
            lines: [WAIT, '1 file in the folder can\'t be read yet.'],
            choices: [CANCEL, ['Keep this device\'s data', null, MINE_NEW]],
            note: null,
        })
    })

    test('broken-sync, missing: one file, singular', async () => {
        expect(await dialogOf('broken-sync', NOBODY)).toEqual({
            title: 'Test PC\'s latest sync is missing 1 file.',
            lines: ['If your sync app is still working, wait and sync again. Otherwise press Sync on Test PC; it uploads the missing files it still has.'],
            choices: [
                CANCEL,
                ['Keep this device\'s data', null, `${keepMine('Test PC (<1002>)')} A device that already has Test PC's data takes this device's data at its next Sync.`],
            ],
            note: null,
        })
    })

    test('restored-pull that can finish', async () => {
        expect(await dialogOf('restored-pull that can finish', NOBODY)).toEqual({
            title: 'A sync was interrupted, and this device\'s data was restored since.',
            lines: ['The interrupted sync was Test PC\'s (<1004>).'],
            choices: [
                CANCEL,
                [
                    'Finish that sync', 'Synced <1004>',
                    'Test PC\'s data replaces the characters, chats and settings on this device, also what was restored. This device loses everything that isn\'t in Test PC\'s sync, even what it had already synced.',
                ],
                ['Keep this device\'s data', null, keepMine('the interrupted sync from Test PC (<1004>)')],
            ],
            note: BACKUP,
        })
    })

    test('neutral that can finish', async () => {
        expect(await dialogOf('neutral that can finish', NOBODY)).toEqual({
            title: 'A sync was interrupted.',
            lines: [
                'The app can\'t tell whether Test PC\'s data was already in place.',
                'This device\'s data may have been restored from a backup, or changed by an interrupted sync.',
            ],
            choices: [
                CANCEL,
                ['Finish that sync', 'Synced <1004>', `${replaces('Test PC')} ${lossAll('Test PC')}`],
                ['Keep this device\'s data', null, keepMine('the interrupted sync from Test PC (<1004>)')],
            ],
            note: BACKUP,
        })
    })

    test('mixed', async () => {
        expect(await dialogOf('mixed', NOBODY)).toEqual({
            title: 'A sync was interrupted, and these items changed since:',
            lines: ['Image or file: custom-one'],
            choices: [
                CANCEL,
                ['Use the synced versions', null, 'The item above is replaced by Test PC\'s version. Your changes to it are lost. Your other changes stay.'],
                ['Keep this device\'s versions', null, keepMine('the interrupted sync from Test PC (<1004>)')],
            ],
            note: BACKUP,
        })
    })

    test('worn', async () => {
        expect(await dialogOf('worn', NOBODY)).toEqual({
            title: 'These items can\'t be replaced on this device:',
            lines: ['Image or file: custom-one', 'The app tried twice.'],
            choices: [
                CANCEL,
                [
                    'Keep this device\'s data', null,
                    `The rest of Test PC's data is already here. This device's versions of these items are uploaded. ${keepMine('the interrupted sync from Test PC (<1004>)')}`,
                ],
            ],
            note: null,
        })
    })

    test('empty-publish', async () => {
        expect(await dialogOf('empty-publish', NOBODY)).toEqual({
            title: 'No characters were found on this device.',
            lines: ['The folder has 2 characters and 4 chats from Test PC (<1000>).', 'If you go on, other devices lose their characters, chats and settings at their next Sync.'],
            choices: [CANCEL, ['Upload the empty data', null, '', 'DANGER']],
            note: null,
        })
    })

    test('held-store, with and without the synced copy', async () => {
        const mine = 'This device\'s copy: replaces the synced one at the next upload.'
        const synced = 'Synced copy: replaces this device\'s, which is lost.'
        expect(await dialogOf('held-store')).toEqual({
            title: "This device's copy of Iris conversations differs from the synced copy and may be older or incomplete.",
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
            ['Decide later', 'This device\'s copy: replaces the synced one at the next upload.', 'Synced copy: replaces this device\'s, which is lost.'],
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
            'The other syncs in the folder are replaced too: Office (<2>) and the sync this device last had (Tablet, <3>).',
        )
    })

    test('three syncs are listed with a comma before the last (M24)', async () => {
        const four = [...THREE, tip('d', 'Attic', 4)]
        const ask = await handmade(() => ({ tips: four, options: { use: four, finish: null, mine: true } }))
        expect(askDialog(ask, NOBODY).choices.at(-1)?.consequence)
            .toBe(keepMine('Laptop (<1>), Office (<2>), and Attic (<4>)', true))
    })

    test.each(['yes', 'possible'] as const)('after a restore (%s) the sync this PC last had is replaced too, and listed last (E13)', async restored => {
        const ask = await handmade(held => ({ tips: THREE, warnings: { ...held.warnings, restored } }))
        expect(askDialog(ask, NOBODY).choices.at(-1)?.consequence)
            .toBe(keepMine('Laptop (<1>), Office (<2>), and the sync this device last had (Tablet, <3>)', true))
    })

    test('a sync without a device name or without a time', async () => {
        const nameless = [tip('a', '', 5), tip('b', 'Office', 0)]
        const ask = await handmade(() => ({ tips: nameless, options: { use: nameless, finish: null, mine: true }, diff: null }))
        const dialog = askDialog(ask, NOBODY)
        expect(dialog.choices[1]).toMatchObject({ label: 'Use the other device\'s data', sub: 'Synced <5>' })
        expect(dialog.choices[1].consequence).toBe(
            'The other device\'s data replaces the characters, chats and settings on this device. This device loses everything that isn\'t in that sync, even what it had already synced. The other sync in the folder is replaced too: Office.',
        )
        expect(dialog.choices[2].sub).toBeNull()
        expect(dialog.choices[3].consequence).toBe(keepMine('a sync from <5> and Office', true))
    })

    test('titles and lines without a device name', async () => {
        const nameless = [tip('a', '', 5, 'newer')]
        const ask = await handmade(() => ({ tips: nameless, options: { use: nameless, finish: null, mine: true } }))
        const titleOf = (kind: SyncAsk['case']) => askDialog({ ...ask, case: kind }, NOBODY).title
        expect(titleOf('diverged')).toBe('This device and another device both changed.')
        expect(titleOf('superseded')).toBe('Other data was chosen over the sync this device last had.')
        expect(titleOf('unlinked')).toBe('That sync doesn\'t continue from the one this device last had.')
        expect(askDialog({ ...ask, case: 'rollback' }, NOBODY).lines).toContain('The newest one there is from <5>.')
        const neutral = { ...ask, case: 'neutral' as const, target: { snapId: 'a', device: null, createdAt: null, settles: [] }, options: { use: nameless, finish: null, mine: true } }
        expect(askDialog(neutral, NOBODY).lines).toContain('The app can\'t tell whether another device\'s data was already in place.')
    })

    test('the broken texts carry the number of files (M48)', async () => {
        const broken = { snapId: 'a', code: 'record-full' as const, device: 'Laptop', createdAt: 1, count: 7 }
        const ask = await handmade(() => ({ case: 'broken-sync', broken, tips: [tip('a', 'Laptop', 1)], options: { use: [], finish: null, mine: true } }))
        expect(askDialog(ask, NOBODY).title).toBe('Laptop\'s latest sync replaces 7 files at once. That is too many for this device.')
        expect(askDialog(ask, NOBODY).lines).toContain('Nothing on this device was replaced.')
        const note = askDialog(await handmade(() => ({
            broken: { ...broken, count: 7 }, tips: [{ ...tip('a', 'Laptop', 1), broken: 'record-full' }],
            options: { use: [{ ...tip('a', 'Laptop', 1), broken: 'record-full' }], finish: null, mine: true },
        })), NOBODY).choices[1].note
        expect(note).toBe('This sync replaces 7 files at once, too many for this device.')
        expect(stopText({ code: 'record-full', device: 'Laptop', count: 2 } as SyncStop, { landed: false, afterQuestion: false }).text)
            .toBe('Laptop\'s sync replaces 2 files at once. That is too many for this device.')
        expect(stopText({ code: 'record-full' } as SyncStop, { landed: false, afterQuestion: false }).text)
            .toBe('The latest sync replaces too many files at once for this device.')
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

    test('the facts: record damaged, own unreadable, gone, interrupted and unreadable syncs, and no line of settled syncs', async () => {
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
            'This device\'s sync history is damaged, so the app can\'t tell what changed here.',
            'The sync this device last had can\'t be read.',
            OWN_GONE,
            'An earlier sync was interrupted before it changed anything.',
            `2 files in the folder can't be read yet. ${WAIT}`,
            '2 syncs in the folder can\'t be read.',
        ]))
        expect(lines.filter(line => line.startsWith('This device\'s sync history'))).toHaveLength(1)
        expect(lines.filter(line => /settles|replaced too/.test(line))).toEqual([])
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
        const half = 'If an item in this list was only partly replaced, Laptop\'s complete copy of it is uploaded instead.'
        const mixed = askDialog(ask, NOBODY)
        expect(mixed.lines).toEqual(['Iris conversations', 'Image or file: x'])
        expect(mixed.choices[1].consequence).toBe(
            'The 2 items above are replaced by Laptop\'s versions. Your changes to them are lost. Your other changes stay.',
        )
        expect(mixed.choices[2].consequence).toBe(`${keepMine('the interrupted sync from Laptop (<1>)')} ${half}`)
        const worn = askDialog({ ...ask, case: 'worn' }, NOBODY)
        expect(worn.choices[1].consequence).toBe(
            `The rest of Laptop's data is already here. This device's versions of these items are uploaded. ${half} ${keepMine('the interrupted sync from Laptop (<1>)')}`,
        )
    })

    test('empty-publish: unknown counts, no counts and a singular', async () => {
        const { ask } = await asked('empty-publish')
        const lineOf = (counts: SyncAsk['counts'], tips = ask.tips) => askDialog({ ...ask, counts, tips }, NOBODY).lines[0]
        expect(lineOf([])).toBe('The folder has syncs that this device can\'t read.')
        expect(lineOf(null)).toBe('The folder has syncs that this device can\'t read.')
        expect(lineOf([{ snapId: 'a', characters: null, chats: null }, { snapId: 'b', characters: 1, chats: 1 }], [tip('a', 'Laptop', 1), tip('b', 'Office', 2)]))
            .toBe('The folder has an unknown number of characters from Laptop (<1>) and 1 character and 1 chat from Office (<2>).')
        expect(lineOf([{ snapId: 'a', characters: 3, chats: 5 }], [tip('a', 'Laptop', 1)]))
            .toBe('The folder has 3 characters and 5 chats from Laptop (<1>).')
        expect(lineOf([{ snapId: 'a', characters: 0, chats: 0 }], [tip('a', '', 3)])).toBe('The folder has 0 characters and 0 chats from a sync from <3>.')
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
        walk({ ...language.syncFolder, andList: null, joinSentences: null })
        // A moved file can be put back within 7 days, so only the two sentences about a move may say it.
        expect(all.filter(text => /can be restored|can be recovered|brought back|get (it|them) back|undo|for \d+ days|keeps (it|them)\b/i.test(text)))
            .toEqual([language.syncFolder.clean.undoMove, language.syncFolder.clean.movedBack])
        // The one sync app that was tested on a phone is named, in one text only.
        expect(all.filter(text => /dropbox|onedrive|google drive|icloud|syncthing|nextcloud|\bmega\b|resilio|pcloud/i.test(text)))
            .toEqual([language.syncFolder.phone.tested])
    })
})

// ---------------------------------------------------------------- T1-RESULT

async function realDid(): Promise<SyncDid> {
    const held = await SCENES.diverged.make()
    const ask = askOfResult(await held.world.sync())
    return didOf(await held.world.sync({ act: 'mine', fingerprint: ask.fingerprint }))
}

const linesOf = (did: SyncDid, more: Partial<Parameters<typeof resultLines>[1]> = {}): string[] =>
    resultLines(did, { landed: false, formats: FORMATS, ...more })

describe('T1-RESULT: every fact of a finished Sync has its line', () => {
    test('the actions, on real results', async () => {
        const world = (await SCENES.diverged.make()).world
        const ask = askOfResult(await world.sync())
        const pulled = didOf(await world.sync({ act: 'use', snapId: ask.tips[0].snapId, fingerprint: ask.fingerprint }))
        expect(linesOf(pulled, { landed: true })[0]).toBe('This device now has Test PC\'s data from <1002>.')
        expect(linesOf({ ...pulled, pulled: null })[0]).toBe('This device now has the folder\'s data.')
        clearLandedPageForTests()
        await editPreset(world.a.backend, 'next')
        expect(linesOf(didOf(await world.sync()))[0]).toBe('This device\'s data was uploaded.')
        expect(linesOf(didOf(await world.sync()))).toEqual(['Up to date.'])
    })

    test('resumed, resolved and the notices', async () => {
        const did = await realDid()
        expect(linesOf({ ...did, action: 'resolved', resumed: true })).toEqual(['This device\'s data was uploaded.', 'An interrupted sync was finished.'])
        expect(linesOf({ ...did, notice: { kind: 'superseded', device: 'Laptop' } }).slice(1)).toEqual([
            'Other data was chosen over the sync this device last had. The folder now has Laptop\'s sync.',
            'What only the earlier sync had is no longer on this device.',
        ])
        expect(linesOf({ ...did, notice: { kind: 'superseded', device: null } }).slice(1)).toEqual([
            'Other data was chosen over the sync this device last had.', 'What only the earlier sync had is no longer on this device.',
        ])
        expect(linesOf({ ...did, notice: { kind: 'unlinked', device: 'Laptop' } }).slice(1)).toEqual([
            'Laptop\'s sync doesn\'t continue from the one this device last had.', 'What only the earlier sync had is no longer on this device.',
        ])
        expect(linesOf({ ...did, notice: { kind: 'unlinked', device: null } }).slice(1)).toEqual([
            'That sync doesn\'t continue from the one this device last had.', 'What only the earlier sync had is no longer on this device.',
        ])
        // Finishing the step left by a "Use" says nothing about an upload.
        expect(linesOf({ ...did, action: 'resolved', resumed: true, superseding: 'published' })).toEqual(['An interrupted sync was finished.'])
        expect(linesOf({ ...did, notice: { kind: 'interrupted', device: null } })[1])
            .toBe('An earlier sync was interrupted before it changed anything.')
        expect(linesOf({ ...did, superseding: 'pending' }, { landed: true })[1]).toBe('One step is left. Sync again after the restart.')
        // Nothing is "up to date" while a step is left.
        expect(linesOf({ ...did, action: 'unchanged', superseding: 'pending' })).toEqual(['The folder isn\'t up to date yet. Sync again.'])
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
            'Not uploaded: 2 files and 1 chat media file. They stay on this device.',
            '3 items changed during the upload. The next Sync sends them.',
        ])
        expect(linesOf({ ...did, omitted: [{ kind: 'side', reason: 'unreadable', count: 1 }] })[1])
            .toBe('Not uploaded: 1 kind of other app data. It stays on this device.')
        expect(linesOf({ ...did, omitted: [{ kind: 'unit', reason: 'changed', count: 1 }] })[1])
            .toBe('1 item changed during the upload. The next Sync sends it.')
    })

    test('what a pull left out: units are missing here, the other parts were kept if this PC had them', async () => {
        const did: SyncDid = {
            ...await realDid(), action: 'pulled',
            omitted: [{ kind: 'unit', reason: 'unreadable', count: 2 }, { kind: 'asset', reason: 'changed', count: 2 }],
            omittedUnits: [{ kind: 'unit', ref: 'u1', reason: 'unreadable' }, { kind: 'unit', ref: 'u2', reason: 'unreadable' }],
        }
        const from = { device: 'Laptop', createdAt: 9 }
        expect(linesOf({ ...did, pulled: from }).slice(1)).toEqual([
            'Laptop\'s sync didn\'t include 2 files. If this device had its own copies, it kept them. Otherwise they are missing here.',
            '2 task presets, alternative replies or saved conversations couldn\'t be read on Laptop. They are missing here now.',
        ])
        expect(linesOf({ ...did, pulled: from, omittedUnits: null }).at(-1))
            .toBe('Some parts were left out of Laptop\'s sync. The list can\'t be read.')
        expect(linesOf({ ...did, omittedUnits: [did.omittedUnits![0]], omitted: [] }).slice(1))
            .toEqual(['1 task preset, alternative reply or saved conversation couldn\'t be read on the other device. It is missing here now.'])
        expect(linesOf({ ...did, pulled: from, omitted: [{ kind: 'asset', reason: 'unreadable', count: 1 }], omittedUnits: [] }).slice(1))
            .toEqual(['Laptop\'s sync didn\'t include 1 file. If this device had its own copy, it kept it. Otherwise it is missing here.'])
        expect(linesOf({ ...did, omitted: [{ kind: 'asset', reason: 'unreadable', count: 2 }], omittedUnits: [] }).slice(1))
            .toEqual(['That sync didn\'t include 2 files. If this device had its own copies, it kept them. Otherwise they are missing here.'])
    })

    test('held stores and repairs', async () => {
        const did = await realDid()
        expect(linesOf({
            ...did,
            held: [{ id: 'side.plugin-safe', state: 'restored' }, { id: 'side.iris', state: 'changed' }, { id: 'side.plugin-safe-ls', state: 'broken' }],
            repair: { repaired: 1, gone: 2, rotted: [] },
        }).slice(1)).toEqual([
            'The synced copy of plugin data replaced this device\'s copy.',
            'You still have to choose which copy of Iris conversations to keep. Sync again.',
            'Plugin settings is still incomplete on this device. Sync again.',
            '1 missing file was uploaded again.',
            '2 files are gone from the folder, and this device doesn\'t have them. Sync on the devices that may still have them.',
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
            .toBe('This folder was set up more than once, probably on two devices at the same time. Old files stay. Set up a new, empty folder on one device, then choose it on the others.')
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

    test('T25 a sweep that answers phone adds no line to the result', async () => {
        const did = await realDid()
        const phone = { stop: 'phone', retention: { stop: 'phone', deleted: 0, failed: 0 }, by: null, gaps: [] } as unknown as SyncDid['sweep']
        expect(sweepLine({ ...did, sweep: phone }, FORMATS)).toBeNull()
        expect(linesOf({ ...did, sweep: phone })).toEqual(linesOf({ ...did, sweep: null }))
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
                { title: 'Changed on this device', lines: ['Playground (3 chats)'] },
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
        expect(setup.forgetPassword).toBe('If you forget this password, the sync folder can\'t be opened. Nobody can recover it. The data on your devices stays.')
        expect(setup.keepOffline).toBe('Keep this folder available offline in your sync app.')
    })

    test('low space', () => {
        expect(lowSpacePrompt(2_500_000_000, 900_000, FORMATS, 'pull')).toEqual({
            title: 'Not enough free space.', lines: ['This sync needs about 2500000000 B on this device. 900000 B is free.'],
            cancel: 'Cancel', confirm: 'Continue', danger: false,
        })
        expect(lowSpacePrompt(10, 5, FORMATS, 'upload').lines)
            .toEqual(['This sync needs about 10 B on the drive of the sync folder. 5 B is free.'])
    })

    test('unsaved changes', () => {
        expect(unsavedPrompt()).toEqual({
            title: 'Some changes on this device aren\'t saved yet.',
            lines: ['They couldn\'t be saved before the sync. If you continue, the synced data replaces them, and they can\'t be restored. If you cancel, nothing is replaced, and the next Sync starts over.'],
            cancel: 'Cancel', confirm: 'Discard changes', danger: true,
        })
    })
})

// ---------------------------------------------------------------- the sentences of every code, written out

const UNSURE = 'The app couldn\'t confirm that all of the new data was saved. Restart the app and sync again. If this happens again, check the free disk space on this device.'
const ERROR = 'Sync stopped because of an error. Sync again.'
const STORAGE = 'Couldn\'t read or write the sync folder. Check that it is available and has free space, then sync again.'
const DISK = 'Couldn\'t save on this device. Check the free disk space, then sync again.'
const CHANGED = 'Your data changed during the sync. Sync again.'
const NEWER = 'The sync folder was written by a newer version of the app. Update the app on this device, then sync again.'
const TWICE = 'This folder was set up more than once, probably on two devices at the same time. Nothing was synced. Set up a new, empty folder on one device, then choose it on the others.'
const IDENTITY = 'The file that identifies the sync folder is missing or damaged. If your sync app is still working, wait, then sync again.'

/** The sentence and the button of each stop, on a page that holds no landed pull and with nothing but the code known. */
const STOP_ROWS: Readonly<Record<SyncStopCode, readonly [string, StopAction]>> = {
    internal: [ERROR, 'ok'], order: [ERROR, 'ok'], 'session-gone': [ERROR, 'ok'], 'not-fast-forward': [ERROR, 'ok'],
    'needs-choice': [ERROR, 'ok'], 'pull-pending': [ERROR, 'ok'], 'base-damaged': [ERROR, 'ok'],
    io: [STORAGE, 'ok'],
    'flush-failed': [DISK, 'ok'], unconfirmed: [DISK, 'ok'], refused: [DISK, 'ok'],
    'store-damaged': ['Part of this device\'s saved data can\'t be read, so nothing was uploaded. Restart the app and sync again.', 'ok'],
    saved: [CHANGED, 'ok'], changed: [CHANGED, 'ok'], moved: [CHANGED, 'ok'], unstable: [CHANGED, 'ok'],
    busy: ['Something else is still running, such as an import or a reply. Wait for it, then sync again.', 'ok'],
    newer: [NEWER, 'ok'],
    'set-up-twice': [TWICE, 'ok'],
    'folder-changed': ['This isn\'t the sync folder this device used before. Another folder may have been chosen, or this one was set up again. To use it, choose "Forget this folder", then choose it again.', 'forget'],
    'not-bound': ['This device has no sync folder. Choose one.', 'choose-folder'],
    'marker-not-ok': [IDENTITY, 'ok'],
    'verify-failed': ['The upload couldn\'t be verified. Sync again to send the missing parts.', 'ok'],
    missing: ['The latest sync isn\'t complete in this folder yet. If your sync app is still working, wait, then sync again.', 'ok'],
    damaged: ['Part of the latest sync is damaged. On the device that made it, open Sync folder and choose "Check and repair".', 'ok'],
    'record-full': ['The latest sync replaces too many files at once for this device.', 'ok'],
    'guard-declined': ['Sync canceled. Nothing was replaced on this device this time.', 'ok'],
    'replace-failed': ['Some files couldn\'t be replaced. Sync again to finish.', 'ok'],
    restart: ['Restart the app, then sync again.', 'restart'],
    canceled: ['Upload canceled. The parts already uploaded are kept for the next Sync.', 'ok'],
    'keys-locked': ["Sync stopped because saved keys can't be read right now. Try again in a moment. If this happens again, restart the app or enter the keys again.", 'ok'],
    'access-lost': ['The app can\'t open the sync folder. If it is on a memory card or USB drive, connect it and try again. Otherwise choose the same folder again. To use a different one, choose "Forget this folder" first.', 'choose-folder'],
}

describe('T1-TABLES: every stop and set-up sentence, written out', () => {
    const at = (code: SyncStopCode, extra: Partial<SyncStop> = {}, landed = false) =>
        stopText({ ...extra, code } as SyncStop, { landed, afterQuestion: false })

    test('the stop codes, not landed and landed', () => {
        expect(sorted(Object.keys(STOP_ROWS))).toEqual(stopCodes())
        for (const [code, [text, action]] of Object.entries(STOP_ROWS) as [SyncStopCode, readonly [string, StopAction]][]) {
            expect(at(code), code).toEqual({ text, action })
            const landed = code === 'restart' ? STOP_ROWS.restart[0]
                : code === 'replace-failed' ? 'Some files couldn\'t be replaced. Restart the app and sync again to finish.' : UNSURE
            expect(at(code, {}, true), `${code} landed`).toEqual({ text: landed, action: 'restart' })
        }
    })

    test('the stops that name a PC or a count', () => {
        expect(at('missing', { device: 'Laptop' }).text)
            .toBe('Laptop\'s sync isn\'t complete in this folder yet. If your sync app is still working, wait, then sync again.')
        expect(at('damaged', { device: 'Laptop', detail: 'invalid' }).text)
            .toBe('Part of Laptop\'s sync is damaged. On Laptop, open Sync folder and choose "Check and repair".')
        expect(at('damaged', { device: 'Laptop', detail: 'key' }).text).toBe('This device can\'t store some file names in Laptop\'s sync.')
        expect(at('damaged', { detail: 'key' }).text).toBe('This device can\'t store some file names in the latest sync.')
        expect(at('record-full', { count: 3 }).text).toBe('The latest sync replaces 3 files at once. That is too many for this device.')
        expect(at('record-full', { device: 'Laptop' }).text).toBe('Laptop\'s sync replaces too many files at once for this device.')
        expect(at('replace-failed', { count: 1 }).text).toBe('1 file couldn\'t be replaced. Sync again to finish.')
        expect(at('replace-failed', { count: 2 }, true).text).toBe('2 files couldn\'t be replaced. Restart the app and sync again to finish.')
    })

    test('a canceled upload after a question says that the next Sync asks again', () => {
        expect(stopText({ code: 'canceled' } as SyncStop, { landed: false, afterQuestion: true }).text)
            .toBe(`${STOP_ROWS.canceled[0]} If there is still something to decide, the next Sync asks again.`)
    })

    test('a folder that overlaps warns in two paragraphs', () => {
        expect(pickWarnings({ driveRoot: false, overlap: true, pageReach: false })).toEqual([
            'This folder overlaps a folder that a workspace or an assistant uses.',
            'The app\'s folder tools can\'t use anything in the sync folder. If a workspace\'s or assistant\'s folder is the sync folder or is inside it, the tools stop working there.',
        ])
    })

    test('the folder, pick, status, set-up and unlock sentences', () => {
        const appData = 'This folder contains the app\'s own data or is inside it. Choose another folder.'
        const unusable = 'This folder can\'t be used. Choose another folder.'
        const saveFailed = 'Couldn\'t save the folder choice. Try again.'
        expect(Object.fromEntries(Object.entries(FOLDER_TEXTS).map(([code, text]) => [code, text()]))).toEqual({
            'folder-unsupported': 'Sync folder works only in the desktop and Android apps.', busy: STOP_ROWS.busy[0], 'app-data': appData,
            'profile-root': appData, 'root-missing': unusable, unusable, io: saveFailed, 'not-honoured': saveFailed,
        })
        const overlap = [
            'This folder overlaps a folder that a workspace or an assistant uses.',
            'The app\'s folder tools can\'t use anything in the sync folder. If a workspace\'s or assistant\'s folder is the sync folder or is inside it, the tools stop working there.',
        ]
        expect(Object.fromEntries(Object.entries(PICK_WARNINGS).map(([flag, list]) => [flag, list()]))).toEqual({
            driveRoot: ['This is a whole drive. A folder made for syncing is safer.'],
            overlap,
            pageReach: ['The app saves downloads in or above this folder. A separate folder is better.'],
        })
        expect(STATUS_TEXTS.unreadable?.()).toBe('This device\'s sync settings can\'t be read. Forget the folder, then choose it again.')
        expect(STATUS_TEXTS.newer?.()).toBe('This device\'s sync settings were written by a newer version of the app. Update the app.')
        expect(Object.fromEntries(Object.entries(INIT_TEXTS).flatMap(([state, text]) => (text === null ? [] : [[state, text()]])))).toEqual({
            leftoverData: 'This folder has sync files but not the file that identifies it. If your sync app is still working, wait and try again. Otherwise choose an empty folder.',
            markerNewer: 'The sync folder was written by a newer version of the app. Update the app on this device, then try again.',
            markerDamaged: 'The file that identifies the sync folder is missing or damaged. If your sync app is still working, wait, then try again.',
            verify: 'Couldn\'t set up the folder. Nothing was written. Try again.',
        })
        const unlockOf = (result: Parameters<typeof unlockText>[0]) => unlockText(result).text
        expect(unlockOf({ kind: 'wrong', damagedPresent: false, extraSlots: false })).toBe('Wrong password.')
        expect(unlockOf({ kind: 'wrong', damagedPresent: false, extraSlots: true })).toBe('Wrong password, or this password\'s key file is damaged.')
        expect(unlockOf({ kind: 'marker', state: 'absent', copies: false }))
            .toBe('The sync folder has no sync data. If your sync app is still working, wait. Otherwise check that you chose the right folder.')
        expect(unlockOf({ kind: 'marker', state: 'absent', copies: true })).toBe(TWICE)
        expect(unlockOf({ kind: 'marker', state: 'newer', copies: false })).toBe(NEWER)
        expect(unlockOf({ kind: 'marker', state: 'damaged', copies: false })).toBe(IDENTITY)
        expect(unlockOf({ kind: 'newer' })).toBe(NEWER)
        expect(unlockOf({ kind: 'slotsDamaged' })).toBe('The key files in the sync folder are damaged, so no password opens it. Another device may still have good copies: let its sync app finish. Otherwise set up a new, empty folder.')
        expect(unlockOf({ kind: 'slotsArriving' })).toBe('The key files haven\'t arrived yet. Let your sync app finish, then try again.')
    })
})

// ---------------------------------------------------------------- what is replaced, beside each choice

describe('T1-COPY: the forms without a name, and what each choice replaces', () => {
    const target = (settles: readonly string[], device: string | null = 'Laptop') =>
        ({ snapId: 'a', device, createdAt: 1, settles })
    const items = [{ kind: 'asset' as const, ref: 'assets/x' }, { kind: 'inlay' as const, ref: 'in-1' }]
    const tablet = 'the sync this device last had (Tablet, <3>)'
    const replaced = `The other syncs in the folder are replaced too: Office (<2>) and ${tablet}.`
    const mineList = keepMine(`Office (<2>), the interrupted sync from Laptop (<1>), and ${tablet}`, true)

    test('mixed, worn and neutral name every sync they replace, the sync this PC last had included, and no button that is not there', async () => {
        const ask = await handmade(() => ({
            case: 'mixed', items, tips: THREE, target: target(['b', 'c']), namedUse: 'a', options: { use: [], finish: null, mine: true },
        }))
        const mixed = askDialog(ask, NOBODY)
        expect(mixed.lines).toEqual(['Image or file: x', 'Chat media: in-1'])
        expect(mixed.choices[1].consequence).toBe(
            `The 2 items above are replaced by Laptop's versions. Your changes to them are lost. Your other changes stay. ${replaced}`,
        )
        expect(mixed.choices[2].consequence).toBe(mineList)
        const worn = askDialog({ ...ask, case: 'worn' }, NOBODY)
        expect(worn.choices[1].consequence)
            .toBe(`The rest of Laptop's data is already here. This device's versions of these items are uploaded. ${mineList}`)
        const neutral = askDialog({ ...ask, case: 'neutral', items: [], options: { use: [], finish: 'a', mine: true } }, NOBODY)
        expect(neutral.choices[1].consequence).toBe(`${replaces('Laptop')} ${lossAll('Laptop')} ${replaced}`)
        expect(neutral.choices[2].consequence).toBe(mineList)
        for (const dialog of [mixed, worn, neutral]) {
            expect(dialog.lines.join(' ')).not.toMatch(/settles|Finishing/)
        }
    })

    test('a restored pull names what finishing replaces, with and without a device name', async () => {
        const ask = await handmade(() => ({
            case: 'restored-pull', tips: THREE, target: target(['b']), options: { use: [], finish: 'a', mine: true },
        }))
        expect(askDialog(ask, NOBODY).choices[1].consequence).toBe(
            `Laptop's data replaces the characters, chats and settings on this device, also what was restored. This device loses everything that isn't in Laptop's sync, even what it had already synced. The other sync in the folder is replaced too: Office (<2>).`,
        )
        const nameless = askDialog({ ...ask, target: target([], null) }, NOBODY)
        expect(nameless.choices[1].consequence).toBe(
            'The other device\'s data replaces the characters, chats and settings on this device, also what was restored. This device loses everything that isn\'t in that sync, even what it had already synced.',
        )
        const gone = askDialog({ ...ask, target: { snapId: 'x', device: null, createdAt: 4, settles: [] }, tips: [tip('x', '', 4)] }, NOBODY)
        expect(gone.choices.at(-1)?.consequence).toBe(keepMine('the interrupted sync from <4>'))
    })

    test('the line under the store choices, only beside a "Use" or "Finish that sync"', async () => {
        const note = 'This choice counts only if you keep this device\'s data. If you use a sync instead, it can replace this device\'s copy too.'
        const beside = (await asked('diverged beside a half-written store')).ask
        expect(askDialog(beside, NOBODY).storesNote).toBe(note)
        const stores = beside.stores
        const mixed = await handmade(() => ({
            case: 'mixed', items, tips: THREE, target: target([]), namedUse: 'a', stores, options: { use: [], finish: null, mine: true },
        }))
        expect(askDialog(mixed, NOBODY).storesNote).toBe('This choice counts only if you keep this device\'s versions.')
        expect(askDialog({ ...mixed, case: 'neutral', options: { use: [], finish: 'a', mine: true } }, NOBODY).storesNote).toBe(note)
        expect(askDialog({ ...mixed, case: 'worn' }, NOBODY).storesNote).toBeNull()
        expect(askDialog((await asked('held-store')).ask, NOBODY).storesNote).toBeNull()
        expect(askDialog((await asked('diverged')).ask, NOBODY).storesNote).toBeNull()
    })

    test('the backup note goes only where a choice replaces a sync or this PC\'s data', async () => {
        const empty = await handmade(() => ({ case: 'join', tips: [], options: { use: [], finish: null, mine: true } }))
        expect(askDialog(empty, NOBODY).note).toBeNull()
        expect(askDialog({ ...empty, tips: [tip('a', 'Laptop', 1)] }, NOBODY).note).toBe(BACKUP)
    })

    test('a folder with no sync at all, and a last sync that is gone from it', async () => {
        const none = await handmade(held => ({
            case: 'join', tips: [], unreadable: [], warnings: { ...held.warnings, recordDamaged: true },
            options: { use: [], finish: null, mine: true },
        }))
        const dialog = askDialog(none, NOBODY)
        expect([dialog.title, dialog.lines]).toEqual([
            'The folder has no syncs.',
            ['This device\'s sync history is damaged, so the app can\'t tell what changed here.', WAIT],
        ])
        const gone = askDialog({ ...none, case: 'own-unreadable', own: 'absent' }, NOBODY)
        expect(gone.title).toBe(OWN_GONE)
    })

    test('a sync whose file names this PC cannot store is not called damaged', async () => {
        const broken = { snapId: 'a', code: 'damaged' as const, detail: 'key' as const, device: 'Laptop', createdAt: 1, count: 1 }
        const held = { ...tip('a', 'Laptop', 1), broken: 'damaged' as const }
        const ask = await handmade(() => ({ case: 'broken-sync', broken, tips: [held], options: { use: [], finish: null, mine: true } }))
        const dialog = askDialog(ask, NOBODY)
        expect([dialog.title, dialog.lines.filter(line => line.includes('repair'))])
            .toEqual(['This device can\'t store some file names in Laptop\'s sync.', []])
        expect(askDialog({ ...ask, case: 'competing', options: { use: [held], finish: null, mine: true } }, NOBODY).choices[1].note)
            .toBe('This device can\'t store some file names in this sync.')
        expect(askDialog({ ...ask, broken: { ...broken, device: null } }, NOBODY).title)
            .toBe('This device can\'t store some file names in the latest sync.')
    })

    test('a publish over more than one sync names what it replaces, not what is lost', async () => {
        const two = [tip('a', 'Laptop', 1), tip('b', 'Office', 2)]
        const ask = await handmade(() => ({ case: 'publish', tips: two, options: { use: [], finish: null, mine: true } }))
        expect(askDialog(ask, NOBODY).choices[1].consequence).toBe(keepMine('Laptop (<1>) and Office (<2>)', true))
        const one = askDialog({ ...ask, tips: [tip('a', '', 1)] }, NOBODY)
        expect(one.choices[1].consequence).toBe('Other devices take this data at their next Sync. What is only in the sync from <1> is lost.')
    })

    test('the rest of the forms without a name', async () => {
        const nameless = [tip('a', '', 5)]
        const ask = await handmade(() => ({ tips: nameless, options: { use: nameless, finish: null, mine: true }, diff: null }))
        const of = (more: Partial<SyncAsk>) => askDialog({ ...ask, ...more }, NOBODY)
        expect(of({ case: 'join' }).choices[1].consequence).toBe(
            'The other device\'s data replaces the characters, chats and settings on this device. This device loses everything that isn\'t in that sync.',
        )
        expect(of({ case: 'diverged' }).choices[1].consequence).toBe(
            'The other device\'s data replaces the characters, chats and settings on this device. This device loses everything it changed since its last sync, and everything that is no longer in the other device\'s sync.',
        )
        const rolled = [tip('a', '', 0, 'older')]
        expect(of({ case: 'rolled-back', tips: rolled, options: { use: rolled, finish: null, mine: true } }).choices[1].label)
            .toBe('Use the older sync')
        const at = target([], null)
        const mixed = of({ case: 'mixed', items, target: at, namedUse: 'a', tips: [], options: { use: [], finish: null, mine: true } })
        expect(mixed.choices[1].consequence).toBe(
            'The 2 items above are replaced by the other device\'s versions. Your changes to them are lost. Your other changes stay.',
        )
        expect(of({ case: 'worn', items, target: at }).choices[1].consequence)
            .toMatch(/^The rest of the other device's data is already here\. This device's versions of these items are uploaded\. /)
        const stores = (await asked('held-store')).ask.stores
        expect(of({ case: 'held-store', stores: [...stores, ...stores.map(store => ({ ...store, id: 'side.plugin-safe' }))] }).title)
            .toBe("This device's copies of some data differ from the synced copies and may be older or incomplete.")
        const broken = (code: 'missing' | 'record-full' | 'damaged') =>
            of({ case: 'broken-sync', broken: { snapId: 'a', code, device: null, createdAt: 1, count: 2 } }).title
        expect([broken('missing'), broken('record-full'), broken('damaged')]).toEqual([
            'The latest sync is missing 2 files.',
            'The latest sync replaces 2 files at once. That is too many for this device.',
            'Part of the latest sync is damaged.',
        ])
    })
})

// ---------------------------------------------------------------- a sync with omissions, pulled and then synced again

test('T1-RESULT: after a pull of a sync that left files out, the next Sync says where they can be', async () => {
    const world = await syncedWorld()
    // The other PC cannot read one of its files, so its sync leaves it out.
    const hash = world.native.hashAssets.bind(world.native)
    await world.pushOnB(async b => {
        vi.spyOn(world.native, 'hashAssets').mockImplementation(async (token, reqs) => (await hash(token, reqs))
            .map((result, at) => (reqs[at].key === LITERAL_KEY ? { status: PUT_UNREADABLE, oid: reqs[at].oid, size: 0 } : result)))
        await editPreset(b.backend, 'two')
    }).finally(() => vi.restoreAllMocks())
    const pulled = didOf(await world.sync())
    expect(pulled.action).toBe('pulled')
    expect(linesOf({ ...pulled, pulled: { device: 'Laptop', createdAt: 9 } }))
        .toContain('Laptop\'s sync didn\'t include 1 file. If this device had its own copy, it kept it. Otherwise it is missing here.')
    clearLandedPageForTests()
    const again = didOf(await world.sync())
    expect(again.action).toBe('unchanged')
    const lines = linesOf(again)
    expect(lines).toEqual([
        'Up to date.', 'The sync this device last had doesn\'t include 1 file. If that sync was made here, it is still on this device. Otherwise it may be only on the device that made it.',
    ])
    expect(linesOf({ ...again, omitted: [{ kind: 'asset', reason: 'unreadable', count: 2 }] }).at(-1))
        .toBe('The sync this device last had doesn\'t include 2 files. If that sync was made here, they are still on this device. Otherwise they may be only on the device that made it.')
    expect(linesOf({ ...again, action: 'resolved', superseding: 'published' }).at(-1)).toBe(lines.at(-1))
    expect(lines.join(' ')).not.toMatch(/Not uploaded|stays? on this device/)
})

// ---------------------------------------------------------------- T1-TABLES and T1-COPY: clean-up, Check, password, forget

const cleanStops = (): string[] => sorted([...unionOf('ts/drive/sync/syncNative.ts', 'SweepStop').filter(code => code !== 'not-verified'), 'record'])

describe('T1-TABLES: clean-up, Check, password change, forget and the saved list', () => {
    test('every clean-up stop, item kind, prune outcome, password stage and saved-list reply has a text', () => {
        expect(read('ts/drive/sync/syncNative.ts')).toContain("export type CleanStop = Exclude<SweepStop, 'not-verified'> | 'record'")
        expect(sorted(Object.keys(CLEAN_STOP_TEXTS))).toEqual(cleanStops())
        Object.entries(CLEAN_STOP_TEXTS).forEach(([code, text]) => expect(text({ by: null }, FORMATS), code).not.toBe(''))
        expect(sorted(Object.keys(CLEAN_KIND_TEXTS))).toEqual(sorted(unionOf('ts/drive/sync/syncNative.ts', 'CleanKind')))
        Object.values(CLEAN_KIND_TEXTS).forEach(text => expect(text(null)).not.toBe(''))
        expect(sorted(Object.keys(PRUNE_TEXTS))).toEqual(sorted(unionOf('ts/drive/sync/syncKeys.ts', 'PruneOutcome')))
        const stages = [...read('ts/drive/sync/syncKeys.ts').split('export type RewrapResult =')[1].split('\n\n')[0]
            .split('stage:')[1].matchAll(/'([a-z-]+)'/g)].map(match => match[1])
        expect(sorted(Object.keys(REWRAP_STAGE_TEXTS))).toEqual(sorted(stages))
        expect(sorted(Object.keys(SAVED_LIST_TEXTS))).toEqual(['cancelled', 'empty', 'saved'])
        expect(Object.entries(SAVED_LIST_TEXTS).filter(([, text]) => text === null).map(([reply]) => reply)).toEqual(['cancelled'])
        for (const code of stopCodes()) {
            expect(retryStopText({ code: code as SyncStopCode } as SyncStop).text, code).not.toBe('')
        }
        expect(retryStopText({ code: 'a-newer-rust-code' } as unknown as SyncStop).text).toBe(language.syncFolder.retry.error)
    })

    test('a clean-up, a Check or a password change never says that a Sync stopped or asks to sync again', () => {
        const stops = stopCodes().filter(code => code !== 'replace-failed' && code !== 'record-full' && code !== 'damaged')
        for (const code of stops) {
            expect(retryStopText({ code: code as SyncStopCode } as SyncStop).text, code).not.toMatch(/sync stopped|sync again|Sync canceled|Upload canceled|nothing was uploaded|Nothing was synced/i)
        }
        for (const result of [
            { kind: 'newer' }, { kind: 'marker', state: 'newer', copies: false }, { kind: 'marker', state: 'damaged', copies: false },
            { kind: 'marker', state: 'absent', copies: true },
        ] as const) {
            expect(retryUnlockText(result).text, JSON.stringify(result)).not.toMatch(/sync again|Nothing was synced/i)
        }
        expect(retryUnlockText({ kind: 'wrong', damagedPresent: false, extraSlots: false })).toEqual({ text: 'Wrong password.', retry: true })
    })

    test('a folder of another set-up offers to forget it; the sentences that were already right are the Sync\'s own', () => {
        const at = (code: SyncStopCode) => retryStopText({ code } as SyncStop)
        expect(at('folder-changed')).toEqual(stopText({ code: 'folder-changed' } as SyncStop, { landed: false, afterQuestion: false }))
        expect(at('folder-changed').action).toBe('forget')
        expect(at('not-bound')).toEqual({ text: 'This device has no sync folder. Choose one.', action: 'choose-folder' })
        expect(at('restart')).toEqual({ text: 'Restart the app, then try again.', action: 'restart' })
        expect(at('internal')).toEqual({ text: 'Couldn\'t finish because of an error. Try again.', action: 'ok' })
        expect(at('busy').text).toBe('Something else is still running, such as an import or a reply. Wait for it, then try again.')
    })
})

const item = (kind: CleanItem['kind'], bytes: number, why: CleanItem['why'] = null): CleanItem =>
    ({ kind, name: `${kind}-file`, size: bytes, bytes, firstSeen: 1, why })

const listed = (more: Partial<CleanListReply> = {}): CleanListReply =>
    ({ stop: null, by: null, items: [], held: [], waiting: { count: 0, bytes: 0 }, gaps: [], ...more })

const applied = (more: Partial<CleanApplyReply> = {}): CleanApplyReply =>
    ({ stop: null, by: null, moved: 0, deleted: 0, failed: 0, skipped: 0, freedBytes: 0, logged: true, ...more })

describe('T1-COPY: the clean-up', () => {
    test('nothing to clean up, nothing yet, and a stop without items and beside them', () => {
        expect(cleanListLine(listed(), FORMATS)).toBe('Nothing to clean up.')
        expect(cleanListLine(listed({ waiting: { count: 1, bytes: 5 } }), FORMATS))
            .toBe('Nothing to clean up yet. 1 file (5 B) isn\'t in use, but is kept for a while in case another device still needs it.')
        expect(cleanListLine(listed({ waiting: { count: 3, bytes: 9 } }), FORMATS))
            .toBe('Nothing to clean up yet. 3 files (9 B) aren\'t in use, but are kept for a while in case another device still needs them.')
        expect(cleanListLine(listed({ stop: 'absence', waiting: null }), FORMATS))
            .toBe('This PC hasn\'t synced for over a week. Sync first, then come back in a day.')
        expect(cleanListLine(listed({ items: [item('root', 1, 'bytes')] }), FORMATS)).toBeNull()
        expect(cleanListLine(listed({ items: [item('root', 1, 'bytes')], stop: 'damaged-root' }), FORMATS))
            .toBe('Nothing can be deleted right now. The folder has files this PC can\'t read, so old files stay.')
        const gaps = [{ snapId: 's', device: 'Laptop', createdAt: 8, count: 2 }]
        expect(cleanListLine(listed({ stop: 'incomplete', gaps }), FORMATS))
            .toBe('Laptop\'s sync from <8> is missing 2 files, so old files stay. Let your sync app finish, or press Sync on Laptop.')
        expect(cleanListLine(listed({ stop: 'clock', by: { snapId: 's', device: 'Laptop', createdAt: 8 } }), FORMATS))
            .toBe('Laptop\'s sync is dated <8>, which is in the future. Old files stay until the clocks agree.')
    })

    test('the confirm says of each part only what is true for the selection', () => {
        const items = [item('pack', 10), item('stray', 5), item('root', 3, 'bytes'), item('root', 4, 'body')]
        const both = cleanConfirm(items, items.slice(0, 3), FORMATS)
        expect(both.title).toBe('Clean up the sync folder?')
        expect([both.cancel, both.confirm, both.danger]).toEqual(['Cancel', 'Clean up', true])
        expect(both.lines).toEqual([
            '2 unused files (15 B) will be deleted.',
            '1 file this PC can\'t read (3 B) will be moved to the folder "risutanium-set-aside". This PC cannot read this file. Another device might. Let your sync app finish first.',
            '1 sync was written by another version of the app. Update this PC first.',
            'This changes the folder for every device. You can undo a move for 7 days: put the file back in the folder shown in the list. Deleted files can\'t be restored.',
        ])
        expect(cleanConfirm(items, [items[0]], FORMATS).lines.at(-1)).toBe('This changes the folder for every device. Deleted files can\'t be restored.')
        expect(cleanConfirm(items, [items[0]], FORMATS).lines[0]).toBe('1 unused file (10 B) will be deleted.')
        expect(cleanConfirm(items, [items[2], items[3]], FORMATS).lines).toEqual([
            '2 files this PC can\'t read (7 B) will be moved to the folder "risutanium-set-aside". This PC cannot read these files. Another device might. Let your sync app finish first.',
            '1 sync was written by another version of the app. Update this PC first.',
            'This changes the folder for every device. You can undo a move for 7 days: put the file back in the folder shown in the list.',
        ])
        expect(cleanConfirm([item('root', 4, 'body'), item('root', 4, 'body')], [], FORMATS).lines)
            .toEqual(['2 syncs were written by another version of the app. Update this PC first.'])
    })

    test('item and held lines', () => {
        expect(cleanItemLine(item('pack', 10), FORMATS)).toBe('Unused data: pack-file (10 B)')
        expect(cleanItemLine(item('root', 2, 'body'), FORMATS)).toBe('Sync from another version of the app: snapshots/root-file (2 B)')
        expect(cleanItemLine(item('root', 2, 'bytes'), FORMATS)).toBe('Unreadable sync: snapshots/root-file (2 B)')
        expect(cleanItemLine(item('index', 2), FORMATS)).toContain(': packs/in/index-file (2 B)')
        expect(cleanHeldLine({ name: 'x', size: 4 }, FORMATS)).toBe('x (4 B). Kept, because it is the only copy known here.')
    })

    test('files that still wait are named beside a stop', () => {
        expect(cleanListLine(listed({ items: [], stop: 'damaged-root', waiting: { count: 1, bytes: 5 } }), FORMATS))
            .toBe('The folder has files this PC can\'t read, so old files stay. Nothing to clean up yet. 1 file (5 B) isn\'t in use, but is kept for a while in case another device still needs it.')
    })

    test('what an apply did', () => {
        const MOVED_BACK = 'To undo a move within 7 days: put a file that ends in .rti back in the folder "packs", in the subfolder named with the first two characters of its name. Put a file that ends in .rts directly in the folder "snapshots".'
        expect(cleanResultLines(applied({ deleted: 2, moved: 1, failed: 1, skipped: 2, freedBytes: 7 }), FORMATS)).toEqual([
            '2 files were deleted. 7 B was freed.',
            '1 file was moved to the folder "risutanium-set-aside".',
            MOVED_BACK,
            '1 file couldn\'t be deleted or moved.',
            '2 files changed since the list, so they were left.',
        ])
        expect(cleanResultLines(applied({ deleted: 1, skipped: 1, freedBytes: 2 }), FORMATS)).toEqual([
            '1 file was deleted. 2 B was freed.', '1 file changed since the list, so it was left.',
        ])
        expect(cleanResultLines(applied({ moved: 2 }), FORMATS)).toEqual(['2 files were moved to the folder "risutanium-set-aside".', MOVED_BACK])
        // Every chosen file was moved, so nothing says that the folder still has files this PC cannot read.
        expect(cleanResultLines(applied({ moved: 1, stop: 'damaged-root' }), FORMATS)).toEqual(['1 file was moved to the folder "risutanium-set-aside".', MOVED_BACK])
        expect(cleanResultLines(applied({ moved: 1, failed: 1, stop: 'damaged-index' }), FORMATS)).toContain('The folder has files this PC can\'t read, so old files stay.')
        expect(cleanResultLines(applied({ moved: 1, skipped: 2, stop: 'damaged-root' }), FORMATS)).toEqual([
            '1 file was moved to the folder "risutanium-set-aside".', MOVED_BACK, '2 chosen files were left as they were.',
            'The folder has files this PC can\'t read, so old files stay.',
        ])
        // A stop for everything counts every chosen item as skipped; no line says they changed.
        expect(cleanResultLines(applied({ skipped: 3, stop: 'record' }), FORMATS))
            .toEqual(['This PC has no readable record of its last sync, so nothing can be cleaned up. Sync first, then try again.'])
        expect(cleanResultLines(applied(), FORMATS)).toEqual(['Nothing was deleted or moved.'])
    })
})

const report = (more: Partial<CheckReport> = {}): CheckReport => ({
    checked: 8, total: 8, cancelled: false, repaired: 0, elsewhere: [], unrepaired: 0, unchecked: 0, incomplete: false, ...more,
})

describe('T1-COPY: Check and repair, the password, forget and the saved list', () => {
    test('a finished Check, each outcome, singular and plural', () => {
        expect(checkLines(report(), FORMATS)).toEqual(['All 8 files are fine.'])
        expect(checkLines(report({ checked: 1, total: 1 }), FORMATS)).toEqual(['1 file is fine.'])
        const elsewhere = [{ snapId: 's', device: 'Laptop', createdAt: 8, count: 2 }]
        expect(checkLines(report({ repaired: 1, elsewhere, unrepaired: 2, unchecked: 1, incomplete: true }), FORMATS)).toEqual([
            '1 damaged or missing file was repaired.',
            'Laptop\'s sync from <8> has 2 missing or damaged files that this device doesn\'t have. Run "Check and repair" on Laptop. If you no longer have Laptop, sync here and, if asked, choose "Keep this device\'s data". Files that only Laptop had are lost.',
            '2 damaged files couldn\'t be repaired. Run "Check and repair" again.',
            '1 file couldn\'t be read now. Let your sync app finish, then check again.',
            'Some files in use couldn\'t be identified, so this check may have missed something.',
        ])
        expect(checkLines(report({ elsewhere: [{ snapId: 's', device: '', createdAt: 8, count: 1 }] }), FORMATS)).toEqual([
            'The sync from <8> has 1 missing or damaged file that this device doesn\'t have. Run "Check and repair" on the device that made it. If you no longer have that device, sync here and, if asked, choose "Keep this device\'s data". Files that only that device had are lost.',
        ])
    })

    test('a canceled Check says what it had done, and never that all files are fine', () => {
        expect(checkLines(report({ cancelled: true, checked: 3 }), FORMATS)).toEqual(['Check canceled.', 'Checked 3 of 8 files.'])
        expect(checkLines(report({ cancelled: true, unrepaired: 1 }), FORMATS))
            .toEqual(['Check canceled.', '1 damaged or missing file wasn\'t repaired. Run "Check and repair" again.'])
    })

    test('a password change: every end, and only a wrong or old current password asks again', () => {
        const ok = (prune: 'done' | 'skipped' | 'failed') => rewrapText({ kind: 'ok', slotId: 's', created: 1n, prune })
        expect(ok('done')).toEqual({ text: 'Password changed. Use the new password on every device.', retry: false })
        const old = 'Password changed. The old password may still open the folder until the next change.'
        expect([ok('skipped').text, ok('failed').text]).toEqual([old, old])
        expect(rewrapText({ kind: 'newer' }))
            .toEqual({ text: 'A newer password exists for this folder. Type the newest password as the current one.', retry: true })
        const failed = (stage: 'created-overflow' | 'verify' | 'publish' | 'readback') => rewrapText({ kind: 'failed', stage }).text
        const current = 'Couldn\'t change the password. The current password still works.'
        const unsure = 'Couldn\'t confirm the new password. Try the new one first, then the old one.'
        expect([failed('created-overflow'), failed('verify'), failed('publish'), failed('readback')]).toEqual([current, current, unsure, unsure])
        expect(rewrapText({ kind: 'unlock', result: { kind: 'wrong', damagedPresent: false, extraSlots: false } }))
            .toEqual({ text: 'Wrong password.', retry: true })
    })

    test('forget, the name hint, and the saved list', () => {
        expect(forgetPrompt()).toEqual({
            title: 'Forget this sync folder?',
            lines: ['This device stops syncing. Its data and the files in the folder stay. To sync again, choose the folder and type its password.'],
            cancel: 'Cancel', confirm: 'Forget', danger: true,
        })
        expect(language.syncFolder.rename.hint).toBe('Older syncs keep the old name.')
        expect([SAVED_LIST_TEXTS.saved?.(), SAVED_LIST_TEXTS.empty?.()]).toEqual(['Saved.', 'Nothing has been deleted yet.'])
        expect(savedListErrorText('app-data')).toBe('That place is inside the app\'s own data. Choose another place.')
        expect(savedListErrorText('folder-unsupported')).toBe('Sync folder works only in the desktop and Android apps.')
        expect([savedListErrorText('io'), savedListErrorText('not-honoured')]).toEqual(['Couldn\'t save the list.', 'Couldn\'t save the list.'])
    })

    test('the controls carry the names that the texts of a Sync use', () => {
        const { tools } = language.syncFolder
        expect([tools.checkRepair, tools.cleanUp, tools.forgetFolder, tools.changePassword, tools.changeName, tools.saveDeletes, tools.more])
            .toEqual(['Check and repair', 'Clean up', 'Forget this folder', 'Change password', 'Change this device\'s name', 'Save the list of deletes', 'More'])
    })
})
