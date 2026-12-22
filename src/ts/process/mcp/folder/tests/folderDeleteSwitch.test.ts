/**
 * The device-wide delete switch (#2465): the bytes the real writer produces, how a stored value reads, what a failed off-write
 * leaves, and the eligibility of a delete for the tier. The store is an in-memory byte store; each "page" is a fresh copy of the
 * modules. (RR) = regression reproducer; (CG) = compatibility guard.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'
import { newToolLoop, type ToolLoopGrantEntry } from '../../../request/toolLoop'
import type { FolderBinding, FolderTarget } from '../folderApproval'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))

const KEY = 'consent/folder-delete-switch.json'
const EPOCH = '0123456789abcdef0123456789abcdef'
const onBytes = (epoch: string = EPOCH) => JSON.stringify({ v: 1, on: true, epoch })
const text = (bytes: Uint8Array | undefined) => new TextDecoder().decode(bytes)
const enc = (value: string) => new TextEncoder().encode(value)

type Page = typeof import('../folderDeleteSwitch')

async function page(): Promise<Page> {
    vi.resetModules()
    return await import('../folderDeleteSwitch')
}

let store: MemoryByteStore

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('T12 the switch bytes and the reader', () => {
    test('(RR) the writer produces exactly the bytes the gate tests seed', async () => {
        const a = await page()

        expect(await a.setFolderDeleteSwitch(true)).toBe(true)
        expect(text(store.files.get(KEY))).toMatch(/^\{"v":1,"on":true,"epoch":"[0-9a-f]{32}"\}$/)
        expect(await a.setFolderDeleteSwitch(false)).toBe(true)
        expect(text(store.files.get(KEY))).toBe('{"v":1,"on":false}')
    })

    test('(RR) every turn-on mints a fresh epoch, and the page reads the one it wrote', async () => {
        const a = await page()

        expect(await a.setFolderDeleteSwitch(true)).toBe(true)
        const first = JSON.parse(text(store.files.get(KEY))).epoch as string
        expect(await a.readFolderDeleteSwitch()).toBe(first)
        expect(await a.setFolderDeleteSwitch(true)).toBe(true)
        const second = JSON.parse(text(store.files.get(KEY))).epoch as string

        expect(second).not.toBe(first)
        expect(await a.readFolderDeleteSwitch()).toBe(second)
    })

    test.each([
        ['absent', null, null],
        ['on with an epoch', onBytes(), EPOCH],
        ['off', '{"v":1,"on":false}', null],
        ['on without an epoch', '{"v":1,"on":true}', null],
        ['on with a short epoch', onBytes('abc'), null],
        ['on with an upper-case epoch', onBytes(EPOCH.toUpperCase()), null],
        ['on with a non-string epoch', '{"v":1,"on":true,"epoch":5}', null],
        ['empty', '', null],
        ['not JSON', 'not json', null],
        ['an array', '[1,true]', null],
        ['null', 'null', null],
        ['another version', '{"v":2,"on":true,"epoch":"' + EPOCH + '"}', null],
        ['no version', '{"on":true,"epoch":"' + EPOCH + '"}', null],
        ['a string for on', '{"v":1,"on":"true","epoch":"' + EPOCH + '"}', null],
        ['a number for on', '{"v":1,"on":1,"epoch":"' + EPOCH + '"}', null],
        ['an extra key', '{"v":1,"on":true,"epoch":"' + EPOCH + '","x":0}', null],
    ])('(RR) %s reads %s', async (_label, bytes, expected) => {
        if (bytes !== null) {
            store.files.set(KEY, enc(bytes))
        }
        const a = await page()

        expect(await a.readFolderDeleteSwitch()).toBe(expected)
    })

    test('(CG) bytes that are not UTF-8 read off', async () => {
        store.files.set(KEY, new Uint8Array([0xff, 0xfe, 0x7b]))
        const a = await page()

        expect(await a.readFolderDeleteSwitch()).toBeNull()
    })

    test('(CG) a store that cannot be read reads off and the read never throws', async () => {
        store.files.set(KEY, enc(onBytes()))
        store.failRead = () => new Error('unreadable')
        const a = await page()

        expect(await a.readFolderDeleteSwitch()).toBeNull()
    })

    test('(RR) the value is read at every call, never remembered', async () => {
        store.files.set(KEY, enc(onBytes()))
        const a = await page()
        expect(await a.readFolderDeleteSwitch()).toBe(EPOCH)

        store.files.set(KEY, enc('{"v":1,"on":false}'))
        expect(await a.readFolderDeleteSwitch()).toBeNull()
        store.files.set(KEY, enc(onBytes('f'.repeat(32))))
        expect(await a.readFolderDeleteSwitch()).toBe('f'.repeat(32))
    })
})

describe('T5 what a page holds after it turned the switch off', () => {
    test('(RR) an off that could not be saved still reads off here, while another page reads the stored on', async () => {
        store.files.set(KEY, enc(onBytes()))
        const a = await page()
        const b = await page()
        store.failWrite = () => new Error('disk full')

        expect(await b.setFolderDeleteSwitch(false)).toBe(false)

        expect(text(store.files.get(KEY))).toBe(onBytes())
        expect(await b.readFolderDeleteSwitch()).toBeNull()
        expect(await a.readFolderDeleteSwitch()).toBe(EPOCH)
    })

    test('(CG) turning it on from this page after an off brings it back, and a failed on stays off', async () => {
        const a = await page()
        await a.setFolderDeleteSwitch(false)
        expect(await a.readFolderDeleteSwitch()).toBeNull()
        store.failWrite = () => new Error('disk full')

        expect(await a.setFolderDeleteSwitch(true)).toBe(false)
        expect(await a.readFolderDeleteSwitch()).toBeNull()

        store.failWrite = null
        expect(await a.setFolderDeleteSwitch(true)).toBe(true)
        expect(await a.readFolderDeleteSwitch()).not.toBeNull()
    })

    test('(RR) a page that turned it off reads off without reading the store', async () => {
        store.files.set(KEY, enc(onBytes()))
        const a = await page()
        a.noteFolderDeleteSwitchOff()
        const read = store.read.bind(store)
        let reads = 0
        store.read = async (key) => {
            if (key === KEY) {
                reads++
            }
            return await read(key)
        }

        expect(await a.readFolderDeleteSwitch()).toBeNull()
        expect(reads).toBe(0)
    })

    test('(RR) an off that lands while the stored bytes are being read makes that read say off', async () => {
        store.files.set(KEY, enc(onBytes()))
        const a = await page()
        const read = store.read.bind(store)
        let release = () => { }
        const gate = new Promise<void>((done) => { release = done })
        let reached = () => { }
        const inRead = new Promise<void>((done) => { reached = done })
        store.read = async (key) => {
            const result = await read(key)
            if (key === KEY) {
                reached()
                await gate
            }
            return result
        }

        const reading = a.readFolderDeleteSwitch()
        await inRead
        a.noteFolderDeleteSwitchOff()
        release()

        expect(await reading).toBeNull()
    })

    test('(RR) every off moves the generation so a call in flight is not covered after it', async () => {
        const a = await page()
        const before = a.folderDeleteSwitchGeneration()

        a.noteFolderDeleteSwitchOff()

        expect(a.folderDeleteSwitchGeneration()).toBe(before + 1)
    })
})

describe('T13 the clear writer', () => {
    test('(RR) it reports whether the switch was on and leaves the off bytes', async () => {
        const a = await page()
        store.files.set(KEY, enc(onBytes()))
        expect(await a.writeFolderDeleteSwitchOff(store)).toBe(true)
        expect(text(store.files.get(KEY))).toBe('{"v":1,"on":false}')

        expect(await a.writeFolderDeleteSwitchOff(store)).toBe(false)
        store.files.delete(KEY)
        expect(await a.writeFolderDeleteSwitchOff(store)).toBe(false)
        expect(text(store.files.get(KEY))).toBe('{"v":1,"on":false}')
    })

    test('(CG) a store that cannot be read counts as on and is still written; a write that fails throws', async () => {
        const a = await page()
        store.failRead = () => new Error('unreadable')
        expect(await a.writeFolderDeleteSwitchOff(store)).toBe(true)
        expect(text(store.files.get(KEY))).toBe('{"v":1,"on":false}')

        store.failWrite = () => new Error('disk full')
        await expect(a.writeFolderDeleteSwitchOff(store)).rejects.toThrow('disk full')
    })
})

describe('eligibility of a delete', () => {
    const root = { kind: 'root', folder: { workspaceId: 'ws1', canon: 'C:\\work\\proj' } } as FolderTarget
    const grantEntry = (over: Partial<ToolLoopGrantEntry> = {}): ToolLoopGrantEntry => ({
        alias: 'docs', grant: 'g'.repeat(32), handle: 'h'.repeat(32), rights: ['discover', 'read', 'delete'], rootKey: 'r'.repeat(64), sub: { kind: 'assistant', id: 'asst1' }, duration: 'session', ...over,
    })
    const grantOf = (over: Partial<ToolLoopGrantEntry> = {}): FolderTarget => ({ kind: 'grant', entry: grantEntry(over) })
    // A grant without the delete right: the root rules alone would let its delete through.
    const grant = grantOf({ rights: ['discover', 'read'] })
    const binding = (over: Partial<FolderBinding> = {}) => ({ op: 'delete', undo: 'keep', ...over }) as FolderBinding
    const loop = newToolLoop(null)

    test('(CG) only a delete of the delete class with an Undo copy in the workspace folder is eligible', async () => {
        const a = await page()

        expect(a.folderDeleteEligible(root, 'folder-delete', 'folder-delete', binding(), loop)).toBe(true)
        expect(a.folderDeleteEligible(grant, 'folder-delete', 'folder-delete', binding(), loop)).toBe(false)
        expect(a.folderDeleteEligible(root, 'instruction-write', 'folder-delete', binding(), loop)).toBe(false)
        expect(a.folderDeleteEligible(root, 'folder-delete', 'folder-write', binding(), loop)).toBe(false)
        expect(a.folderDeleteEligible(root, 'folder-write', 'folder-write', binding(), loop)).toBe(false)
        expect(a.folderDeleteEligible(root, 'folder-delete', 'folder-delete', binding({ op: 'replace' }), loop)).toBe(false)
        expect(a.folderDeleteEligible(root, 'folder-delete', 'folder-delete', binding({ undo: 'no-copy' }), loop)).toBe(false)
        expect(a.folderDeleteEligible(root, 'folder-delete', 'folder-delete', binding({ undo: 'off' }), loop)).toBe(false)
    })

    test('(CG) a runnable name does not stop a delete, a ceiling that says no does', async () => {
        const a = await page()
        const ceilingNo = newToolLoop(null)
        ceilingNo.authorityCeiling = () => false
        const ceilingThrows = newToolLoop(null)
        ceilingThrows.authorityCeiling = () => { throw new Error('broken') }

        expect(a.folderDeleteEligible(root, 'folder-delete', 'folder-delete', binding({ rels: ['run.bat'] }), loop)).toBe(true)
        expect(a.folderDeleteEligible(root, 'folder-delete', 'folder-delete', binding(), ceilingNo)).toBe(false)
        expect(a.folderDeleteEligible(root, 'folder-delete', 'folder-delete', binding(), ceilingThrows)).toBe(false)
    })

    test('(NR) D-T3a once_never_covered: a Session or Remembered grant with the delete right is eligible, a Once grant never is', async () => {
        const a = await page()

        expect(a.folderDeleteEligible(grantOf(), 'folder-delete', 'folder-delete', binding({ afterBytes: null, rels: ['a.txt'] }), loop)).toBe(true)
        expect(a.folderDeleteEligible(grantOf({ duration: 'remembered' }), 'folder-delete', 'folder-delete', binding({ afterBytes: null, rels: ['a.txt'] }), loop)).toBe(true)
        expect(a.folderDeleteEligible(grantOf({ duration: 'once' }), 'folder-delete', 'folder-delete', binding({ afterBytes: null, rels: ['a.txt'] }), loop)).toBe(false)
    })

    test('(NR) D-T3b runnable_and_no_undo_copy_carded (delete slot): a runnable file, an execute bit, no Undo copy, an instruction file and a missing right each keep the card', async () => {
        const a = await page()
        const clean = binding({ afterBytes: null, rels: ['a.txt'] })

        expect(a.folderDeleteEligible(grantOf(), 'folder-delete', 'folder-delete', clean, loop)).toBe(true)
        expect(a.folderDeleteEligible(grantOf(), 'folder-delete', 'folder-delete', binding({ afterBytes: null, rels: ['x.sh'] }), loop)).toBe(false)
        expect(a.folderDeleteEligible(grantOf(), 'folder-delete', 'folder-delete', binding({ afterBytes: null, rels: ['a.txt'], preMode: 0o755 }), loop)).toBe(false)
        expect(a.folderDeleteEligible(grantOf(), 'folder-delete', 'folder-delete', binding({ afterBytes: null, rels: ['a.txt'], preMode: 0o644 }), loop)).toBe(true)
        expect(a.folderDeleteEligible(grantOf(), 'folder-delete', 'folder-delete', binding({ afterBytes: null, rels: ['a.txt'], undo: 'no-copy' }), loop)).toBe(false)
        expect(a.folderDeleteEligible(grantOf(), 'instruction-write', 'folder-delete', clean, loop)).toBe(false)
        expect(a.folderDeleteEligible(grantOf({ rights: ['discover', 'read', 'modify'] }), 'folder-delete', 'folder-delete', clean, loop)).toBe(false)
    })

    test('(NR) the ceiling of a grant delete is asked for the grant scope', async () => {
        const a = await page()
        const asked: string[] = []
        const ceiling = newToolLoop(null)
        ceiling.authorityCeiling = (request) => {
            asked.push(request.ws)
            return false
        }

        expect(a.folderDeleteEligible(grantOf(), 'folder-delete', 'folder-delete', binding({ afterBytes: null, rels: ['a.txt'] }), ceiling)).toBe(false)
        expect(asked).toEqual([`grant:${'g'.repeat(32)}`])
    })
})

describe('the permissions of one assistant folder grant', () => {
    test('(NR) ending one grant ends its file-changes and delete permissions in every run and leaves another grant and the workspace ones', async () => {
        const a = await page()
        const allowance = await import('../../toolAllowance.svelte')
        const tier = await import('../folderTier')
        const one = newToolLoop(null)
        const two = newToolLoop(null)
        const keys = (grant: string) => [tier.folderTierAllowanceKey(tier.folderGrantScope(grant)), a.folderDeleteAllowanceKey(tier.folderGrantScope(grant))]
        for (const loop of [one, two]) {
            for (const key of [...keys('g1'), ...keys('g2'), a.folderDeleteAllowanceKey('ws1')]) allowance.grantAllowance(loop, key)
        }

        a.endFolderGrantAllowances('g1', 'folder-write')
        expect(allowance.hasAllowance(one, keys('g1')[0])).toBe(false)
        expect(allowance.hasAllowance(one, keys('g1')[1])).toBe(true)

        a.endFolderGrantAllowances('g1')
        for (const loop of [one, two]) {
            expect(keys('g1').map((key) => allowance.hasAllowance(loop, key))).toEqual([false, false])
            expect(keys('g2').map((key) => allowance.hasAllowance(loop, key))).toEqual([true, true])
            expect(allowance.hasAllowance(loop, a.folderDeleteAllowanceKey('ws1'))).toBe(true)
        }
    })
})

describe('D-T5d switch_off_reports_native_clear (off the desktop app)', () => {
    test('(NR) off the desktop app the off succeeds without loading the grants module', async () => {
        const loaded: string[] = []
        vi.doMock('../folderGrants', () => {
            loaded.push('folderGrants')
            return { clearFolderGrantsDeleteAlways: async () => ({ ok: false, code: 'io' }) }
        })
        try {
            const a = await page()

            expect(await a.setFolderDeleteSwitch(false)).toBe(true)
            expect(loaded).toEqual([])
        } finally {
            vi.doUnmock('../folderGrants')
        }
    })
})

describe('the permission held for a reply', () => {
    test('(RR) ending the class ends the delete permission in every workspace and leaves the file-changes one', async () => {
        const a = await page()
        const allowance = await import('../../toolAllowance.svelte')
        const loop = newToolLoop(null)
        allowance.grantAllowance(loop, a.folderDeleteAllowanceKey('ws1'))
        allowance.grantAllowance(loop, a.folderDeleteAllowanceKey('ws2'))
        allowance.grantAllowance(loop, allowance.allowanceKey('ws1', 'folder-write', 'internal:folder'))

        a.endFolderDeleteCover()

        expect(allowance.hasAllowance(loop, a.folderDeleteAllowanceKey('ws1'))).toBe(false)
        expect(allowance.hasAllowance(loop, a.folderDeleteAllowanceKey('ws2'))).toBe(false)
        expect(allowance.allowanceClasses(loop)).toEqual(['folder-write'])
        allowance.grantAllowance(loop, a.folderDeleteAllowanceKey('ws1'))
        expect(allowance.hasAllowance(loop, a.folderDeleteAllowanceKey('ws1'))).toBe(true)
    })

    test('(RR) reading another epoch than the last one seen ends it, and reading the same one keeps it', async () => {
        const a = await page()
        const allowance = await import('../../toolAllowance.svelte')
        const loop = newToolLoop(null)
        store.files.set(KEY, enc(onBytes()))
        expect(await a.readFolderDeleteSwitch()).toBe(EPOCH)
        allowance.grantAllowance(loop, a.folderDeleteAllowanceKey('ws1'))

        expect(await a.readFolderDeleteSwitch()).toBe(EPOCH)
        expect(allowance.hasAllowance(loop, a.folderDeleteAllowanceKey('ws1'))).toBe(true)

        const before = a.folderDeleteSwitchGeneration()
        store.files.set(KEY, enc(onBytes('f'.repeat(32))))
        expect(await a.readFolderDeleteSwitch()).toBe('f'.repeat(32))

        expect(allowance.hasAllowance(loop, a.folderDeleteAllowanceKey('ws1'))).toBe(false)
        expect(a.folderDeleteSwitchGeneration()).toBe(before + 1)
    })

    test('(CG) a turn-on from this page ends the permissions held under the earlier epoch', async () => {
        const a = await page()
        const allowance = await import('../../toolAllowance.svelte')
        const loop = newToolLoop(null)
        expect(await a.setFolderDeleteSwitch(true)).toBe(true)
        allowance.grantAllowance(loop, a.folderDeleteAllowanceKey('ws1'))

        expect(await a.setFolderDeleteSwitch(true)).toBe(true)

        expect(allowance.hasAllowance(loop, a.folderDeleteAllowanceKey('ws1'))).toBe(false)
    })
})
