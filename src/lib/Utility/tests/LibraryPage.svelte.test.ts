// @vitest-environment jsdom

/**
 * The skill library page: import outcome mapping, delete with its referencing workspaces and the limits section.
 * (R) = regression reproducer: fails when the rule it names is removed; (G) = guard.
 *
 * REAL: the page, the delete transaction, the limits reader and setter, the config resolver. MOCKED: `DBState` (a `$state`
 * object), the dialogs, the file chooser, the store, and `importLibraryZip` (its own outcomes are covered by the library
 * import tests; here each outcome only has to reach the screen as the right words).
 */
import { writable } from 'svelte/store'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    confirm: vi.fn(async (_message: string) => true),
    select: vi.fn(async (_options: string[], _display?: string, _cancel?: { cancel?: string }) => '0'),
    pickOne: vi.fn(async (_ext: string[]): Promise<File | null> => null),
    importZip: vi.fn(),
    save: vi.fn(),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selectedCharID: writable(-1), selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/alert', () => ({ alertConfirm: h.confirm, alertSelect: h.select }))
vi.mock('src/ts/util', () => ({ selectSingleFileObject: h.pickOne, selectMultipleFileObjects: vi.fn(async () => null) }))
vi.mock('src/ts/globalApi.svelte', () => ({ requestSaveNow: h.save, saveAsset: vi.fn(async () => ''), downloadFile: vi.fn(async () => true) }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => ({ read: async () => ({ bytes: null }) }) }))
vi.mock('src/ts/process/utility/library/libraryImport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/utility/library/libraryImport')>()),
    importLibraryZip: h.importZip,
}))

import { language } from 'src/lang'
import { LIBRARY_LIMIT_RULES } from 'src/ts/process/utility/library/libraryLimits'
import { resolveSkillRefs } from 'src/ts/process/utility/workspace/workspaceConfig'
import { ZIP_UNPACKED_LIMIT } from 'src/ts/process/utility/workspace/workspaceZip'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import LibraryPage from '../LibraryPage.svelte'

const lib = language.utility.library
const page = lib.page
const H1 = 'a'.repeat(64)

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(LibraryPage, { target, props: { onclose: () => {} } })
    mounted.push({ instance, target })
    flushSync()
    return target
}

function byId(root: HTMLElement, testId: string): HTMLElement {
    const found = root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
    if (!found) {
        throw new Error(`no element ${testId}`)
    }
    return found
}

function maybe(root: HTMLElement, testId: string): HTMLElement | null {
    return root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
}

function buttonIn(root: Element, label: string): HTMLButtonElement {
    const found = Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === label)
    if (!found) {
        throw new Error(`no button "${label}"`)
    }
    return found
}

function record(id: string, name: string, bytes = 10): Record<string, unknown> {
    return {
        v: 1, id, kind: 'skill', name, description: 'd', hash: H1, bytes, files: 1, importedAt: 1,
        source: { type: 'zip', name: 'src.zip' }, asset: `assets/sk-${'c'.repeat(64)}.risuskill`,
    }
}

function install(extra: Record<string, unknown> = {}): void {
    DBState.db = { ...extra } as unknown as Database
}

const fields = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>

function zipFile(name = 'skill.zip', size?: number): File {
    const file = new File([new Uint8Array([1, 2, 3])], name)
    if (size !== undefined) {
        Object.defineProperty(file, 'size', { value: size })
    }
    return file
}

async function importWith(root: HTMLElement): Promise<void> {
    h.pickOne.mockResolvedValue(zipFile())
    buttonIn(root, page.importZip).click()
    await vi.waitFor(() => expect(h.importZip).toHaveBeenCalled())
    await vi.waitFor(() => {
        flushSync()
        expect(buttonIn(root, page.importZip).disabled).toBe(false)
    })
}

function limitRow(root: HTMLElement, key: keyof typeof page.limitKey): HTMLElement {
    const label = page.limitKey[key]
    const row = Array.from(root.querySelectorAll<HTMLElement>('[data-testid="library-limit-row"]')).find((item) => item.textContent?.includes(label))
    if (!row) {
        throw new Error(`no limit row ${key}`)
    }
    return row
}

async function setLimit(root: HTMLElement, key: keyof typeof page.limitKey, value: string): Promise<void> {
    const row = limitRow(root, key)
    const input = row.querySelector('input')!
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    buttonIn(row, page.limitSet).click()
    await vi.waitFor(() => {
        flushSync()
        expect(maybe(root, 'library-limit-notice')).not.toBeNull()
    }, { timeout: 300 }).catch(() => {})
    flushSync()
}

beforeEach(() => {
    for (const mock of [h.confirm, h.select, h.pickOne, h.importZip, h.save]) {
        mock.mockReset()
    }
    h.confirm.mockResolvedValue(true)
    h.select.mockResolvedValue('0')
    h.pickOne.mockResolvedValue(null)
    resetPageStorageModeForTests()
    setPageStorageMode({ kind: 'store2' })
    install()
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    resetPageStorageModeForTests()
})

describe('import', () => {
    test('(R) each import outcome reaches the screen as its own words; a cancelled import says nothing', async () => {
        const cases: Array<[unknown, string | null]> = [
            [{ ok: true, record: record('r1', 'fresh'), replaced: false }, page.importDone('fresh')],
            [{ ok: true, record: record('r1', 'fresh'), replaced: true }, page.importReplaced('fresh')],
            [{ ok: false, kind: 'busy' }, page.outcome.busy],
            [{ ok: false, kind: 'restoring' }, page.outcome.restoring],
            [{ ok: false, kind: 'readOnly' }, page.outcome.readOnly],
            [{ ok: false, kind: 'listUnreadable' }, page.outcome.listUnreadable],
            [{ ok: false, kind: 'listChanged' }, page.outcome.listChanged],
            [{ ok: false, kind: 'filesDamaged' }, page.outcome.filesDamaged],
            [{ ok: false, kind: 'keptExisting' }, page.outcome.keptExisting],
            [{ ok: false, kind: 'writeFailed', error: new Error('x') }, page.outcome.writeFailed],
            [{ ok: false, kind: 'overLimit', limit: 'entries' }, page.outcome.entries],
            [{ ok: false, kind: 'overLimit', limit: 'totalBytes' }, page.outcome.totalBytes],
            [{ ok: false, kind: 'entry-too-large-for-store', bytes: 2048, limit: 1024 }, page.refusal['entry-too-large-for-store']('2.0 KiB', '1.0 KiB')],
            [{ ok: false, kind: 'refused', refusal: { reason: 'archive', archive: 'not-a-zip', detail: '' } }, language.utility.workspaces.archive['not-a-zip']],
            [{ ok: false, kind: 'refused', refusal: { reason: 'no-skill-md' } }, page.refusal['no-skill-md']],
            [{ ok: false, kind: 'refused', refusal: { reason: 'bad-layout' } }, page.refusal['bad-layout']],
            [{ ok: false, kind: 'refused', refusal: { reason: 'multiple-skill-md', paths: ['a/SKILL.md', 'b/SKILL.md'] } }, page.refusal['multiple-skill-md']('a/SKILL.md\nb/SKILL.md')],
            [{ ok: false, kind: 'refused', refusal: { reason: 'frontmatter', refusal: 'bad-name' } }, page.frontmatter['bad-name']],
            [{ ok: false, kind: 'refused', refusal: { reason: 'bundled-name', name: 'cbs-basics' } }, page.refusal['bundled-name']('cbs-basics')],
            [{ ok: false, kind: 'refused', refusal: { reason: 'too-many-files', files: 300, limit: 200 } }, page.refusal['too-many-files'](300, 200)],
            [{ ok: false, kind: 'refused', refusal: { reason: 'entry-too-large', bytes: 2048, limit: 1024 } }, page.refusal['entry-too-large']('2.0 KiB', '1.0 KiB')],
            [{ ok: false, kind: 'cancelled' }, null],
        ]
        const root = open()
        for (const [outcome, expected] of cases) {
            h.importZip.mockReset()
            h.importZip.mockResolvedValue(outcome)
            await importWith(root)
            if (expected === null) {
                expect(maybe(root, 'library-notice')).toBeNull()
            } else {
                expect(byId(root, 'library-notice').textContent).toBe(expected)
            }
        }
    })

    test('(R) a refused archive lists each refused member with its reason', async () => {
        h.importZip.mockResolvedValue({
            ok: false,
            kind: 'refused',
            refusal: { reason: 'files-refused', refused: [{ name: 'bin.dat', reason: 'binary', detail: '' }, { name: 'x/y.txt', reason: 'too-large', detail: '' }] },
        })
        const root = open()
        await importWith(root)
        expect(byId(root, 'library-notice').textContent).toBe(page.refusal['files-refused'])
        const listed = byId(root, 'library-refused').textContent ?? ''
        expect(listed).toContain(language.utility.workspaces.refusedLine('bin.dat', language.utility.workspaces.reason.binary))
        expect(listed).toContain(language.utility.workspaces.refusedLine('x/y.txt', language.utility.workspaces.reason['too-large']))
    })

    test('(R) the import carries the file name and bytes, and the same-name question maps replace, keep and cancel', async () => {
        h.importZip.mockImplementation(async (request: { confirmSameName: (existing: { name: string }) => Promise<string> }) => {
            const choice = await request.confirmSameName({ name: 'dup' })
            return { ok: false, kind: choice === 'cancel' ? 'cancelled' : 'keptExisting' }
        })
        const root = open()
        for (const [answer, expected] of [['0', 'replace'], ['1', 'keep'], ['2', 'cancel']] as const) {
            h.importZip.mockClear()
            h.select.mockResolvedValueOnce(answer)
            await importWith(root)
            expect(h.select).toHaveBeenLastCalledWith([page.replace, page.keep, page.cancel], page.replacePrompt('dup'), { cancel: '2' })
            const request = h.importZip.mock.calls[0][0] as { sourceName: string, bytes: Uint8Array, confirmSameName: (e: { name: string }) => Promise<string> }
            expect(request.sourceName).toBe('skill.zip')
            expect(Array.from(request.bytes)).toEqual([1, 2, 3])
            h.select.mockResolvedValueOnce(answer)
            expect(await request.confirmSameName({ name: 'dup' })).toBe(expected)
        }
    })

    test('(R) a file over the unpacked ceiling is refused before it is read', async () => {
        const file = zipFile('big.zip', ZIP_UNPACKED_LIMIT + 1)
        const read = vi.fn(async () => new ArrayBuffer(1))
        file.arrayBuffer = read
        h.pickOne.mockResolvedValue(file)
        const root = open()
        buttonIn(root, page.importZip).click()
        await vi.waitFor(() => {
            flushSync()
            expect(maybe(root, 'library-notice')).not.toBeNull()
        })
        expect(byId(root, 'library-notice').textContent).toBe(language.utility.workspaces.archive['unpacked-too-large'])
        expect(read).not.toHaveBeenCalled()
        expect(h.importZip).not.toHaveBeenCalled()
    })

    test('(R) Import is off while an import runs, so a second tap starts nothing', async () => {
        let release!: (outcome: unknown) => void
        h.importZip.mockImplementation(() => new Promise((resolve) => { release = resolve }))
        h.pickOne.mockResolvedValue(zipFile())
        const root = open()
        buttonIn(root, page.importZip).click()
        await vi.waitFor(() => expect(h.importZip).toHaveBeenCalledTimes(1))
        flushSync()
        expect(buttonIn(root, page.importZip).disabled).toBe(true)
        buttonIn(root, page.importZip).click()
        flushSync()
        expect(h.pickOne).toHaveBeenCalledTimes(1)
        release({ ok: false, kind: 'cancelled' })
        await vi.waitFor(() => {
            flushSync()
            expect(buttonIn(root, page.importZip).disabled).toBe(false)
        })
    })
})

describe('delete (T37)', () => {
    function workspace(id: string, name: string, userId: string): Record<string, unknown> {
        return { id, name, files: [], config: { v: 1, enabledSkills: [{ src: 'user', id: userId, hash: H1, at: 1 }] } }
    }

    test('(R) the confirm lists the referencing workspaces; after the delete their references resolve as missing', async () => {
        install({
            utilityLibrary: [record('r1', 'one'), record('r2', 'two')],
            utilityWorkspaces: [workspace('w1', 'First', 'r1'), workspace('w2', 'Second', 'r2')],
        })
        const root = open()
        buttonIn(root.querySelectorAll('[data-testid="library-entry"]')[0], page.delete).click()
        await vi.waitFor(() => expect(h.confirm).toHaveBeenCalledTimes(1))
        expect(h.confirm).toHaveBeenCalledWith(page.deleteConfirm('one', 'First'))
        expect(h.confirm.mock.calls[0][0]).toContain('First')
        expect(h.confirm.mock.calls[0][0]).not.toContain('Second')
        await vi.waitFor(() => expect((fields().utilityLibrary as unknown[]).length).toBe(1))
        flushSync()
        expect(byId(root, 'library-notice').textContent).toBe(page.deleted)
        const workspaces = fields().utilityWorkspaces as Array<{ config: unknown }>
        expect(resolveSkillRefs(workspaces[0].config, $state.snapshot(fields().utilityLibrary)).map((item) => item.state)).toEqual(['missing'])
        expect(h.save).toHaveBeenCalled()
    })

    test('(R) declining the confirm deletes nothing and saves nothing', async () => {
        install({ utilityLibrary: [record('r1', 'one')] })
        h.confirm.mockResolvedValue(false)
        const root = open()
        buttonIn(root.querySelector('[data-testid="library-entry"]')!, page.delete).click()
        await vi.waitFor(() => expect(h.confirm).toHaveBeenCalled())
        flushSync()
        expect((fields().utilityLibrary as unknown[]).length).toBe(1)
        expect(h.save).not.toHaveBeenCalled()
        expect(maybe(root, 'library-notice')).toBeNull()
    })

    test('(R) an unreadable record is listed as needing a newer version and can be deleted', async () => {
        install({ utilityLibrary: [{ v: 9, id: 'x' }] })
        const root = open()
        expect(byId(root, 'library-entry-unreadable').textContent).toBe(page.unreadable)
        buttonIn(root.querySelector('[data-testid="library-entry"]')!, page.delete).click()
        await vi.waitFor(() => expect((fields().utilityLibrary as unknown[]).length).toBe(0))
    })

    test('(R) a list that is not an array shows a notice', () => {
        install({ utilityLibrary: { not: 'a list' } })
        const root = open()
        expect(byId(root, 'library-list-unreadable').textContent).toBe(page.listUnreadable)
    })
})

describe('limits', () => {
    test('(G) compatibility guard, jsdom has no layout: the label column keeps a flex basis so a narrow row wraps the controls instead of squeezing the label', () => {
        const label = limitRow(open(), 'entries').querySelector('[id^="library-limit-"]')!.parentElement!
        expect(label.className).toContain('basis-40')
        expect(limitRow(open(), 'entries').className).toContain('flex-wrap')
    })

    test('(R) T33: cancelling the loosening confirm writes nothing and leaves no save mark', async () => {
        const root = open()
        h.confirm.mockResolvedValue(false)
        await setLimit(root, 'entries', '300')
        expect(h.confirm).toHaveBeenCalledTimes(1)
        expect(h.confirm.mock.calls[0][0]).toContain(page.limitKey.entries)
        expect(fields().utilityLibraryLimits).toBeUndefined()
        expect(h.save).not.toHaveBeenCalled()
    })

    test('(R) the loosening confirm names storage, .rtb, slow or crashing reads and the hard bounds that stay', async () => {
        const root = open()
        await setLimit(root, 'entries', '300')
        const message = h.confirm.mock.calls[0][0]
        expect(message).toContain('.rtb')
        expect(message).toContain('storage')
        expect(message).toContain('crash')
        expect(message).toContain(page.limitKey.fileBytes)
        expect(message).toContain('100.0 MiB')
        expect(message).toContain('1000')
    })

    test('(R) confirming a raise saves it and shows the persistent loosened line; turning a limit off asks too', async () => {
        const root = open()
        expect(maybe(root, 'library-limits-loosened')).toBeNull()
        await setLimit(root, 'entries', '300')
        expect(fields().utilityLibraryLimits).toEqual({ entries: 300 })
        expect(h.save).toHaveBeenCalled()
        expect(byId(root, 'library-limit-notice').textContent).toBe(page.limitSaved)
        expect(byId(root, 'library-limits-loosened').textContent).toBe(page.limitsLoosened)

        h.confirm.mockClear()
        await setLimit(root, 'totalBytes', '0')
        expect(h.confirm).toHaveBeenCalledTimes(1)
        expect(fields().utilityLibraryLimits).toEqual({ entries: 300, totalBytes: 0 })
    })

    test('(R) lowering a limit asks nothing, saves it and shows no loosened line', async () => {
        const root = open()
        await setLimit(root, 'entries', '50')
        expect(h.confirm).not.toHaveBeenCalled()
        expect(fields().utilityLibraryLimits).toEqual({ entries: 50 })
        expect(maybe(root, 'library-limits-loosened')).toBeNull()
        expect(limitRow(root, 'entries').textContent).toContain(page.limitValue('50', String(LIBRARY_LIMIT_RULES.entries.default)))
    })

    test('(R) a stored 0 and a stored value above the default show the loosened line; one below it does not', () => {
        install({ utilityLibraryLimits: { entries: 0 } })
        expect(maybe(open(), 'library-limits-loosened')).not.toBeNull()
        install({ utilityLibraryLimits: { entries: 150 } })
        expect(maybe(open(), 'library-limits-loosened')).toBeNull()
        install({ utilityLibraryLimits: { fileBytes: 2 * 1024 * 1024 } })
        expect(maybe(open(), 'library-limits-loosened')).not.toBeNull()
    })

    test('(R) a value outside the allowed range, or not a whole number, is refused with its reason and writes nothing', async () => {
        const root = open()
        await setLimit(root, 'entryFiles', '20000')
        expect(byId(root, 'library-limit-notice').textContent).toBe(page.limitRefusal['limit-out-of-range'])
        await setLimit(root, 'entryFiles', 'abc')
        expect(byId(root, 'library-limit-notice').textContent).toBe(page.limitInvalid)
        expect(fields().utilityLibraryLimits).toBeUndefined()
        expect(h.save).not.toHaveBeenCalled()
    })

    test('(R) an unreadable stored container shows the notice, turns the inputs off and is never replaced', async () => {
        install({ utilityLibraryLimits: 'junk' })
        const root = open()
        expect(byId(root, 'library-limits-unreadable').textContent).toBe(page.limitsUnreadable)
        expect(limitRow(root, 'entries').querySelector('input')!.disabled).toBe(true)
        expect(buttonIn(limitRow(root, 'entries'), page.limitSet).disabled).toBe(true)
        expect(fields().utilityLibraryLimits).toBe('junk')
    })

    test('(R) the over-limit line shows when the entries or the total size pass a limit, and not otherwise', () => {
        install({ utilityLibrary: [record('r1', 'one'), record('r2', 'two')] })
        expect(maybe(open(), 'library-limits-over')).toBeNull()
        install({ utilityLibrary: [record('r1', 'one'), record('r2', 'two')], utilityLibraryLimits: { entries: 1 } })
        expect(byId(open(), 'library-limits-over').textContent).toBe(page.limitsOver)
        install({ utilityLibrary: [record('r1', 'one', 5000), record('r2', 'two', 5000)], utilityLibraryLimits: { totalBytes: 2048 } })
        expect(maybe(open(), 'library-limits-over')).not.toBeNull()
    })
})
