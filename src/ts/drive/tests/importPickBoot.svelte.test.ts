/**
 * The boot picker's content link (#2545, MC-15040): the real `loadBackupAtBoot` input arms the host's capture in the same turn
 * as the click, takes the captured link in `onchange` and hands it through the real router to the `.rtb` boot restore. The host
 * channel (`importPickArm`/`importPickTake`), the platform and the transport kind are replaced; the boot restore is replaced
 * by a recorder of the `PickedRtb` it is given. A mocked host says nothing about a real chooser (device row DV3).
 *
 * Labels: B1 (the link reaches the `.rtb` boot restore), B2 (a null capture) and B3 (arm before click) are regression
 * reproducers: on the base the boot input never arms and `loadRtb` gets no link. B4 (the arm is Android-only), B5 (a boot `.bin`
 * carries no link) and B6 (cancel and empty pick) are compatibility guards that pass before and after; the mutant that arms on
 * every platform fails B4.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import type { BootImportEnd, BootImportTarget } from 'src/ts/storage/store2/legacy/bootImport'
import type { PickedRtb } from 'src/ts/drive/rtbRestorePlan'
import { routeBootPickedBackup, type BootRouterDeps } from 'src/ts/drive/backupRouter'
import { loadBackupAtBoot } from 'src/ts/drive/backuplocal'

const box = vi.hoisted(() => ({
    tauri: true,
    kind: 'android',
    armAccepted: true,
    uri: 'content://example.invalid/doc/backup.rtb' as string | null,
    events: [] as string[],
    armed: [] as string[],
    taken: [] as string[],
    picked: [] as PickedRtb[],
}))

vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>(),
    transportKind: () => box.kind,
}))
vi.mock('src/ts/platform', async (importOriginal) => {
    const mod = { ...await importOriginal<typeof import('src/ts/platform')>() }
    Object.defineProperty(mod, 'isTauri', { get: () => box.tauri, enumerable: true })
    return mod
})
vi.mock('src/ts/android/hostBridge', async (importOriginal) => ({
    ...await importOriginal<typeof import('src/ts/android/hostBridge')>(),
    importPickArm: (token: string) => {
        box.events.push('arm')
        box.armed.push(token)
        return box.armAccepted
    },
    importPickTake: async (token: string) => {
        box.taken.push(token)
        return box.uri
    },
}))
vi.mock('src/ts/drive/rtbBootRestore', async (importOriginal) => ({
    ...await importOriginal<typeof import('src/ts/drive/rtbBootRestore')>(),
    runRtbBootRestore: vi.fn(async (picked: PickedRtb): Promise<BootImportEnd> => {
        box.picked.push(picked)
        return { kind: 'cancelled' }
    }),
}))

const RTB_BYTES = new Uint8Array([0x52, 0x54, 0x42, 0x58, 0x0D, 0x0A, 0x1A, 0x0A, 1, 0, 9, 9, 9, 9, 9, 9])
const target = {} as BootImportTarget

beforeEach(() => {
    void h
    box.tauri = true
    box.kind = 'android'
    box.armAccepted = true
    box.uri = 'content://example.invalid/doc/backup.rtb'
    box.events.length = 0
    box.armed.length = 0
    box.taken.length = 0
    box.picked.length = 0
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    vi.restoreAllMocks()
})

/** Opens the real boot picker; the input's click is recorded in the same event list as the arm. */
function openPicker(): { input: HTMLInputElement, ended: Promise<BootImportEnd> } {
    const realCreateElement = document.createElement.bind(document)
    let input: HTMLInputElement | null = null
    const spy = vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
        const element = realCreateElement(tag)
        if (tag === 'input') {
            input = element as HTMLInputElement
            input.click = () => { box.events.push('click') }
        }
        return element
    })
    try {
        const ended = loadBackupAtBoot(target)
        return { input: input as unknown as HTMLInputElement, ended }
    } finally {
        spy.mockRestore()
    }
}

async function pick(input: HTMLInputElement, bytes: Uint8Array, name: string): Promise<void> {
    Object.defineProperty(input, 'files', { value: [new File([bytes as unknown as Uint8Array<ArrayBuffer>], name)], configurable: true })
    await (input.onchange as unknown as () => Promise<void>)()
}

describe('the boot picker arms and forwards the content link', () => {
    test('B1 a captured link reaches the .rtb boot restore as a content link, under the token that was armed (regression reproducer)', async () => {
        const picker = openPicker()
        await pick(picker.input, RTB_BYTES, 'a.rtb')
        await picker.ended
        expect(box.armed).toHaveLength(1)
        expect(box.armed[0]).toMatch(/^[0-9a-f]{32}$/)
        expect(box.taken).toEqual(box.armed)
        expect(box.picked).toHaveLength(1)
        expect(box.picked[0].native).toEqual({ kind: 'contentUri', uri: 'content://example.invalid/doc/backup.rtb' })
    })

    test('B2 an armed pick that captured nothing gives the restore a null link, so it runs the in-page copy (regression reproducer)', async () => {
        box.uri = null
        const picker = openPicker()
        await pick(picker.input, RTB_BYTES, 'a.rtb')
        await picker.ended
        expect(box.taken).toEqual(box.armed)
        expect(box.picked[0].native).toBeNull()
    })

    test('B3 the arm runs before the click, in the caller\'s own turn (regression reproducer)', async () => {
        const picker = openPicker()
        expect(box.events).toEqual(['arm', 'click'])
        picker.input.dispatchEvent(new Event('cancel'))
        await picker.ended
    })

    test('B4 off Android and where Tauri is absent nothing is armed or taken, and the restore carries no link (compatibility guard; passes before and after)', async () => {
        for (const setup of [() => { box.kind = 'desktop' }, () => { box.kind = 'web' }, () => { box.tauri = false }]) {
            box.tauri = true
            box.kind = 'android'
            box.events.length = 0
            box.picked.length = 0
            setup()
            const picker = openPicker()
            expect(box.events).toEqual(['click'])
            await pick(picker.input, RTB_BYTES, 'a.rtb')
            await picker.ended
            expect(box.armed).toHaveLength(0)
            expect(box.taken).toHaveLength(0)
            expect(box.picked[0].native).toBeUndefined()
        }
    })

    test('B4b a host that refuses the arm leaves the restore with no link and takes nothing (compatibility guard)', async () => {
        box.armAccepted = false
        const picker = openPicker()
        await pick(picker.input, RTB_BYTES, 'a.rtb')
        await picker.ended
        expect(box.taken).toHaveLength(0)
        expect(box.picked[0].native).toBeUndefined()
    })
})

describe('what the link does not change (compatibility guards)', () => {
    test('B5 a boot .bin is routed to loadBin with the target only: the .bin boot import stays on the JS route', async () => {
        const loadBin = vi.fn(async (): Promise<BootImportEnd> => ({ kind: 'cancelled' }))
        const loadRtb = vi.fn(async (): Promise<BootImportEnd> => ({ kind: 'cancelled' }))
        const calls: BootRouterDeps = { loadBin, loadRtb }
        const binBytes = new Uint8Array(fs.readFileSync(path.join(process.cwd(), 'src/ts/drive/tests/binGoldens/upstream-full.bin')))
        const file = new File([binBytes as unknown as Uint8Array<ArrayBuffer>], 'a.bin')
        await routeBootPickedBackup(file, target, calls, { kind: 'contentUri', uri: 'content://example.invalid/doc/a.bin' })
        expect(loadBin).toHaveBeenCalledTimes(1)
        expect(loadBin.mock.calls[0]).toHaveLength(2)
        expect(loadRtb).not.toHaveBeenCalled()
    })

    test('B6 a cancel and an empty pick end cancelled and take nothing', async () => {
        const cancelled = openPicker()
        cancelled.input.dispatchEvent(new Event('cancel'))
        expect(await cancelled.ended).toEqual({ kind: 'cancelled' })
        const empty = openPicker()
        Object.defineProperty(empty.input, 'files', { value: [], configurable: true })
        await (empty.input.onchange as unknown as () => Promise<void>)()
        expect(await empty.ended).toEqual({ kind: 'cancelled' })
        expect(box.taken).toHaveLength(0)
        expect(box.picked).toHaveLength(0)
    })
})
