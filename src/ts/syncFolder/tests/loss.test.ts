// @vitest-environment node
/**
 * T1-LOSS: the sentence a "Use" shows beside what it really takes from this PC, for each relation the offered sync can have.
 * This PC holds a character that only the sync it last had carries and a later edit. Synthetic data only. The engine half is a
 * compatibility guard that passes before and after; the sentence is new.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { clearLandedPageForTests } from '../../drive/sync/pullCommit'
import type { SyncAsk, SyncCase } from '../../drive/sync/syncAsk'
import { askOfResult, didOf, editPreset, editShards, manifestBodyOf, runWorld, type RunWorld } from '../../drive/sync/tests/syncNativeFake'
import {
    baseAsTip, baseDiverged, baseDivergedRemoved, baseDivergedThirdRemoved, baseReplaced, baseRolledBack, baseUnlinked, hasKeptCharacter, KEPT_CHARACTER, LATER_NOTE,
    type LossScene,
} from '../../drive/sync/tests/syncScenes'
import { answerFor } from '../answers'
import { askDialog, type Formats } from '../texts'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

afterEach(() => {
    clearLandedPageForTests()
    vi.restoreAllMocks()
})

const FORMATS: Formats = { time: ms => `<${ms}>`, size: bytes => `${bytes} B` }

/** The note of the first task preset of this PC, which `editPreset` writes. */
async function noteOf(world: RunWorld): Promise<string | null> {
    const { decodeFrame, keyOfTail } = await import('src/ts/storage/store2/format')
    const manifest = await manifestBodyOf(world)
    const key = keyOfTail((manifest.fixed.taskPresets ?? [])[0][0])
    const frame = decodeFrame((await world.a.backend.readUnits([key])).get(key) as Uint8Array)
    if (frame.status !== 'ok') {
        throw new Error('The preset does not parse.')
    }
    return (JSON.parse(new TextDecoder().decode(frame.payload)) as { note?: string }).note ?? null
}

/** Presses the "Use" of `device` and reads what was shown beside it and what is left. */
async function press(world: RunWorld, asked: SyncAsk, device: string) {
    const choice = askDialog(asked, { thisName: null, formats: FORMATS }).choices
        .find(held => held.option.kind === 'use' && held.option.device === device)
    if (choice === undefined) {
        throw new Error(`No "Use" of ${device}.`)
    }
    expect(didOf(await world.sync(answerFor(asked, choice.option) ?? undefined)).action).toBe('pulled')
    return {
        sentence: choice.consequence,
        character: await hasKeptCharacter(world) ? 'kept' : 'gone',
        edit: await noteOf(world) === LATER_NOTE ? 'kept' : 'gone',
    }
}

const since = (device: string): string => `This device loses everything it changed since its last sync, and everything that is no longer in ${device}'s sync.`
const all = (device: string): string => `This device loses everything that isn't in ${device}'s sync, even what it had already synced.`
const replaces = (device: string): string => `${device}'s data replaces the characters, chats and settings on this device.`
const BACK = 'This device goes back to this sync. Everything that changed on this device since it last had this sync is lost.'
const OLDER = 'This older sync replaces the characters, chats and settings on this device. This device loses everything that isn\'t in it, even what it had already synced.'
const others = (list: string): string => `The other sync in the folder is replaced too: ${list}.`

type Loss = { readonly character: 'kept' | 'gone', readonly edit: 'kept' | 'gone', readonly sentence: string }

const LOSSES: readonly (readonly [string, () => Promise<LossScene>, string, SyncCase, Loss])[] = [
    ['newer, diverged', baseDiverged, 'Laptop', 'diverged', { character: 'kept', edit: 'gone', sentence: `${replaces('Laptop')} ${since('Laptop')}` }],
    ['newer, diverged, removed there', baseDivergedRemoved, 'Laptop', 'diverged', {
        character: 'gone', edit: 'gone', sentence: `${replaces('Laptop')} ${since('Laptop')}`,
    }],
    ['newer, diverged, removed by a third PC', baseDivergedThirdRemoved, 'Laptop', 'diverged', {
        character: 'gone', edit: 'gone', sentence: `${replaces('Laptop')} ${since('Laptop')}`,
    }],
    ['newer, superseded', baseReplaced, 'Office', 'superseded', { character: 'gone', edit: 'gone', sentence: `${replaces('Office')} ${all('Office')}` }],
    ['separate, unlinked', baseUnlinked, 'Office', 'unlinked', { character: 'gone', edit: 'gone', sentence: `${replaces('Office')} ${all('Office')}` }],
    ['older, rolled-back', baseRolledBack, 'Office', 'rolled-back', {
        character: 'gone', edit: 'gone', sentence: `${OLDER} ${others('Laptop (<1002>)')}`,
    }],
    ['separate, competing, base pulled', () => baseAsTip('pulled'), 'Office', 'competing', {
        character: 'gone', edit: 'gone', sentence: `${replaces('Office')} ${all('Office')} ${others('the sync this device last had (Laptop, <1002>)')}`,
    }],
    ['separate, competing, base made here', () => baseAsTip('made here'), 'Office', 'competing', {
        character: 'gone', edit: 'gone', sentence: `${replaces('Office')} ${all('Office')} ${others('the sync this device last had (Desktop, <1000>)')}`,
    }],
    ['own, the base pulled from Laptop', () => baseAsTip('pulled'), 'Laptop', 'competing', {
        character: 'kept', edit: 'gone', sentence: `${BACK} ${others('Office (<1000>)')}`,
    }],
    ['own, the base made here', () => baseAsTip('made here'), 'Desktop', 'competing', {
        character: 'kept', edit: 'gone', sentence: `${BACK} ${others('Office (<1000>)')}`,
    }],
]

describe('T1-LOSS: what a "Use" takes from this PC, beside the sentence shown', () => {
    test.each(LOSSES)('%s', async (_name, make, device, expected, loss) => {
        const held = await make()
        const asked = askOfResult(await held.world.sync())
        expect(asked.case).toBe(expected)
        expect(await noteOf(held.world)).toBe(LATER_NOTE)
        expect(await hasKeptCharacter(held.world)).toBe(true)
        expect(await press(held.world, asked, device)).toEqual(loss)
    })

    test('older, rolled-back, on the sync that holds the character: it stays', async () => {
        const held = await baseRolledBack()
        const asked = askOfResult(await held.world.sync())
        expect(await press(held.world, asked, 'Laptop'))
            .toMatchObject({ character: 'kept', edit: 'gone', sentence: `${OLDER} ${others('Office (<1000>)')}` })
    })

    test('separate, join, with no base: everything only on this PC is gone', async () => {
        const world = await runWorld()
        await editShards(world.a.backend, entries => [...entries, { ...structuredClone(entries[0]), chaId: KEPT_CHARACTER }])
        await editPreset(world.a.backend, LATER_NOTE)
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('join')
        expect(await press(world, asked, 'Test PC')).toEqual({
            character: 'gone', edit: 'gone',
            sentence: `${replaces('Test PC')} This device loses everything that isn't in Test PC's sync.`,
        })
    })
})
