import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import { importSourceOfBytes } from 'src/ts/importSource'
import { verifyRtb } from 'src/ts/drive/rtb/rtbVerify'
import { verifyAndConfirm, type RtbVerifyDeps } from 'src/ts/drive/rtbRestorePlan'
import { writeRtbFile } from 'src/ts/drive/tests/rtb/rtbRestoreFixtures'
import { rangeSourceOfBytes } from 'src/ts/drive/tests/rtb/sparseSource'
import { KNOWN_REQ, UNIT_TYPE } from 'src/ts/storage/store2/format'
import { chatOf, holderOf } from './altSharedWorld'
import { rtbWorld, type RtbWorld } from './rtbFixtures'
import { memoryRecords } from './sharedAltFixture'

/**
 * A `.rtb` of a store the real writer converted, met by a reader that knows only the eight tokens of the releases before
 * the shared form: the set every reader consults is narrowed for the test, and nothing else is replaced. New rule. What
 * those releases do besides is not shown here.
 */

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
// The world fixture's Node-server helper resolves a file URL that the DOM environment's URL class refuses; this file never starts a server.
vi.mock('src/ts/storage/tests/nodeServerFixture', () => ({ startNodeServer: vi.fn() }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} },
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
        MobileGUI: writable(false),
        botMakerMode: writable(false),
        loadedStore: writable(false),
        LoadingStatusState: { text: '' },
        ReloadGUIPointer: writable(0),
        bodyIntercepterStore: writable(null),
        savingStoppedReason: writable(''),
        frozenSaveKeysStore: writable([]),
    } as unknown as typeof import('src/ts/stores.svelte')
})

const TOKEN = 'chat-alt-shared'
const EIGHT = ['chat-alt', 'task-presets', 'module-buckets', 'utility-workspaces', 'chat-drafts', 'utility-conversations', 'skill-library', 'mcp-servers']

let world: RtbWorld

beforeAll(async () => {
    world = await rtbWorld({ layout: 1, database: holderOf(chatOf('chat-rtb', memoryRecords())) as never })
})

afterEach(() => {
    ;(KNOWN_REQ as Set<string>).add(TOKEN)
    vi.restoreAllMocks()
})

/** Narrows the known tokens to the released list until the test ends. */
function asReleasedReader(): void {
    ;(KNOWN_REQ as Set<string>).delete(TOKEN)
    expect([...KNOWN_REQ].sort()).toEqual([...EIGHT].sort())
}

async function restoreOf(bytes: Uint8Array) {
    const errors: string[] = []
    const later = vi.fn()
    const deps: RtbVerifyDeps = {
        verify: verifyRtb,
        password: async () => null,
        assetDeps: () => {
            later('assetDeps')
            return {
                isNodeStore: () => false,
                probePieceStore: async () => { },
                assetLimit: () => Number.MAX_SAFE_INTEGER,
                inlayLimit: () => Number.MAX_SAFE_INTEGER,
                rule: async () => ({ kind: 'tauri', platform: 'posix' }),
                sizedListing: async () => null,
            }
        },
        confirmScale: async () => { later('confirmScale'); return true },
        confirm: async () => { later('confirm'); return true },
        error: (text) => { errors.push(text) },
        wait: () => { },
    }
    const source = importSourceOfBytes('backup.rtb', bytes)
    const end = await verifyAndConfirm({ name: 'backup.rtb', size: bytes.length, lastModified: 1_700_000_000_000, source }, deps, { newerBase: null })
    return { end, errors, later }
}

describe('W17: a converted store as a `.rtb`', () => {
    test('the file is of a converted store, and this build verifies it', async () => {
        expect(world.tree.manifest.req).toContain(TOKEN)
        expect(world.keysOfType(UNIT_TYPE.chatAlt).length).toBeGreaterThan(1)
        const { bytes } = await writeRtbFile({ world })
        expect((await verifyRtb(rangeSourceOfBytes(bytes))).kind).toBe('ok')
        expect((await restoreOf(bytes)).end.kind).toBe('ok')
    })

    // The second file states no token in its section table, so only the manifest unit can refuse it.
    test.each<[string, readonly string[] | undefined]>([
        ['the file as the writer makes it', undefined],
        ['a file whose section table states no token', []],
    ])('the released list refuses %s as newer, before the restore asks or lists anything', async (_name, req) => {
        const { bytes } = await writeRtbFile({ world, req })
        vi.spyOn(console, 'warn').mockImplementation(() => { })
        asReleasedReader()
        expect(await verifyRtb(rangeSourceOfBytes(bytes))).toEqual({ kind: 'newer', item: { why: 'req', tokens: [TOKEN] } })
        const { end, errors, later } = await restoreOf(bytes)
        expect(end).toEqual({ kind: 'ended', outcome: 'nothing-replaced', cause: 'newer' })
        expect(errors).toHaveLength(1)
        expect(errors[0]).toContain(TOKEN)
        expect(errors[0].startsWith(language.rtbRestoreNewer('').slice(0, 12))).toBe(true)
        expect(later).not.toHaveBeenCalled()
    })
})
