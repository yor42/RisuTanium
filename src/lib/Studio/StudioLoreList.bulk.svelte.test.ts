// @vitest-environment jsdom
/**
 * Select mode, Copy, Paste, Import from another character and Find and replace of the lorebook list. Pane tests run the
 * real history service, the real clipboard and the real logic layer; the regex worker is the one fake (a `Worker` that runs
 * the same `replaceInTexts` the real worker runs). List-only tests mount the list with a `runOwn` spy to prove what a
 * surface that ended may write. MOCKED: the page store, the save-mark counter and the alert layer.
 */
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/globalApi.svelte', () => ({ getSaveMarkCount: () => 0 }))
vi.mock('src/ts/alert', () => ({ alertMd: vi.fn() }))
vi.mock('src/ts/alertPrompts', () => ({ pageCovered: () => false }))
vi.mock('src/ts/characters', () => ({ updateLorebooks: (book: unknown) => book }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    const state = $state({ db: { characters: [] } as unknown })
    return {
        DBState: state,
        selIdState: { selId: 0 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        ReloadGUIPointer: writable(0),
    }
})

import { language } from 'src/lang'
import { DBState } from 'src/ts/stores.svelte'
import { clearLoreClipboard, readLoreClipboard, setLoreClipboard } from 'src/ts/studio/edit/loreClipboard.svelte'
import { replaceInTexts } from 'src/ts/studio/edit/loreRegexCore'
import type { LoreRegexPort } from 'src/ts/studio/edit/loreRegexClient'
import type { LoreOp } from 'src/ts/studio/edit/loreListOps'
import type { LoreSurface } from 'src/ts/studio/edit/loreListModel'
import { loreStepText } from 'src/ts/studio/edit/objListCopy'
import { toastHost } from 'src/ts/toast/toastHost.svelte'
import { makeCharacter } from '../../ts/studio/history/tests/objService.test-helpers'
import StudioLoreFindReplace from './StudioLoreFindReplace.svelte'
import StudioLoreImportFrom from './StudioLoreImportFrom.svelte'
import StudioLoreList from './StudioLoreList.svelte'
import { click, doneCount, folderRow, lore, mountInto, mountPane, outsideRemove, part, parts, row, setupRig, settle, startCharacter, teardownRig, typeInto } from './StudioLorePane.rig.test-helpers'

// A worker that runs the real replacement function and answers the way the real one does.
class FakeWorker {
    onmessage: ((event: { data: unknown }) => void) | null = null
    onerror: (() => void) | null = null
    onmessageerror: (() => void) | null = null
    postMessage(request: { id: number, texts: string[], pattern: string, flags: string, replacement: string }): void {
        const out = replaceInTexts(request.texts, request)
        const reply = 'invalid' in out ? { id: request.id, kind: 'invalid', message: out.invalid } : { id: request.id, kind: 'done', results: out.results, matchCount: out.matchCount }
        queueMicrotask(() => this.onmessage?.({ data: reply }))
    }
    terminate(): void {}
}

beforeEach(() => {
    vi.stubGlobal('Worker', FakeWorker)
    clearLoreClipboard()
    setupRig()
})
afterEach(async () => {
    vi.unstubAllGlobals()
    await teardownRig()
})

const toasts = () => toastHost.visible.map((toast) => ({ kind: toast.kind, text: toast.text, sub: toast.sub }))
const checks = () => parts('studio-lore-row-check') as HTMLInputElement[]
const countText = () => part('studio-lore-selected-count')?.textContent?.trim()

async function until(condition: () => boolean): Promise<void> {
    for (let attempt = 0; attempt < 100 && !condition(); attempt++) {
        await new Promise<void>((resolve) => setTimeout(resolve, 30))
        flushSync()
    }
    expect(condition()).toBe(true)
}

async function selectMode(): Promise<void> {
    await click(part('studio-lore-select'))
}

async function tick(box: HTMLInputElement | undefined): Promise<void> {
    if (box === undefined) throw new Error('no checkbox')
    await click(box)
}

describe('select mode and Copy', () => {
    test('a row tap picks instead of opening, the checkbox picks too, and Done clears the selection', async () => {
        await startCharacter([row(0), row(1), row(2)])
        await mountPane()
        expect(checks()).toHaveLength(0)
        await selectMode()
        expect(checks()).toHaveLength(3)
        expect(countText()).toBe(language.studioLoreSelectedCount(0))
        await click(part('studio-lore-row-name'))
        expect(part('studio-lore-list')).not.toBeNull()
        expect(checks()[0].checked).toBe(true)
        await tick(checks()[1])
        expect(countText()).toBe(language.studioLoreSelectedCount(2))
        expect(checks()[0].getAttribute('aria-label')).toBe(language.studioLoreRowCheck('Row 0'))
        await click(part('studio-lore-select-done'))
        expect(checks()).toHaveLength(0)
        await selectMode()
        expect(countText()).toBe(language.studioLoreSelectedCount(0))
    })

    test('a folder check picks its whole subtree even while it is collapsed, and unticking drops it', async () => {
        await startCharacter([folderRow('f1', 'Folder'), { ...row(1), folder: 'f1' }, { ...row(2), folder: 'f1' }, row(3)])
        await mountPane()
        await selectMode()
        const folder = checks()[0]
        await tick(folder)
        expect(countText()).toBe(language.studioLoreSelectedCount(2))
        await tick(checks()[0])
        expect(countText()).toBe(language.studioLoreSelectedCount(0))
    })

    test('Select all and Clear', async () => {
        await startCharacter([row(0), row(1), row(2)])
        await mountPane()
        await selectMode()
        await click(part('studio-lore-select-all'))
        expect(countText()).toBe(language.studioLoreSelectedCount(3))
        await click(part('studio-lore-select-none'))
        expect(countText()).toBe(language.studioLoreSelectedCount(0))
    })

    test('a row removed by an outside write drops out of the selection', async () => {
        await startCharacter([row(0), row(1), row(2)])
        await mountPane()
        await selectMode()
        await tick(checks()[1])
        await tick(checks()[2])
        outsideRemove(1)
        await settle()
        expect(countText()).toBe(language.studioLoreSelectedCount(1))
    })

    test('Copy puts plain copies on the clipboard with the owner as source and says how many', async () => {
        await startCharacter([row(0), row(1), row(2)])
        await mountPane()
        await selectMode()
        await tick(checks()[0])
        await tick(checks()[2])
        await click(part('studio-lore-copy'))
        const held = readLoreClipboard()
        expect(held?.entries.map((entry) => entry.comment)).toEqual(['Row 0', 'Row 2'])
        expect(held?.source).toMatchObject({ kind: 'character', chaId: 'A' })
        expect(toasts()).toEqual([{ kind: 'info', text: language.studioLoreCopied(2), sub: undefined }])
        expect(lore()).toHaveLength(3)
        expect(doneCount()).toBe(0)
    })

    test('Copy of a folder with nothing inside says nothing was copied and keeps the old clipboard', async () => {
        await startCharacter([folderRow('f1', 'Empty'), row(1)])
        await mountPane()
        setLoreClipboard({ entries: [row(9)], source: { kind: 'character', chaId: 'Z', label: 'Z' } })
        await selectMode()
        await tick(checks()[0])
        await click(part('studio-lore-copy'))
        expect(toasts()).toEqual([{ kind: 'info', text: language.studioLoreCopyNone, sub: undefined }])
        expect(readLoreClipboard()?.entries).toHaveLength(1)
    })
})

describe('Paste', () => {
    test('Paste shows the clipboard count, is disabled while it is empty, and lands the entries at the end as one step', async () => {
        await startCharacter([row(0), row(1)])
        await mountPane()
        expect(part('studio-lore-paste')!.hasAttribute('disabled')).toBe(true)
        await selectMode()
        await click(part('studio-lore-select-all'))
        await click(part('studio-lore-copy'))
        await click(part('studio-lore-select-done'))
        expect(part('studio-lore-paste')!.textContent).toContain(language.studioLorePaste(2))
        await click(part('studio-lore-paste'))
        expect(lore()).toHaveLength(4)
        expect(lore().slice(2).map((entry) => entry.comment)).toEqual(['Row 0', 'Row 1'])
        expect(doneCount()).toBe(1)
        expect(toasts().at(-1)).toMatchObject({ kind: 'info', text: language.studioLorePasted(2) })
    })

    test('a clipboard from a character that is private now writes nothing and says why', async () => {
        await startCharacter([row(0)])
        await mountPane()
        ;(DBState.db.characters as unknown[]).push({ ...makeCharacter({ chaId: 'B', globalLore: [row(5)] } as never), name: 'Bee', license: 'private' })
        setLoreClipboard({ entries: [row(5)], source: { kind: 'character', chaId: 'B', label: 'Bee' } })
        flushSync()
        await click(part('studio-lore-paste'))
        expect(lore()).toHaveLength(1)
        expect(doneCount()).toBe(0)
        expect(toasts()).toEqual([{ kind: 'warning', text: language.studioLorePasteRestricted, sub: undefined }])
    })
})

describe('Import from another character', () => {
    function addCharacter(chaId: string, name: string, globalLore: unknown[]): void {
        ;(DBState.db.characters as unknown[]).push({ ...makeCharacter({ chaId, globalLore } as never), name })
    }

    test('the dialog lists the other characters, filters them, and imports the ticked entries as one step', async () => {
        await startCharacter([row(0)])
        addCharacter('B', 'Bee', [folderRow('f1', 'Hive'), { ...row(10), folder: 'f1' }, row(11)])
        addCharacter('C', 'Cee', [row(20)])
        await mountPane()
        await click(part('studio-lore-import-from'))
        const sources = () => parts('studio-lore-import-from-source').map((element) => element.dataset.chaId)
        expect(sources()).toEqual(['B', 'C'])
        typeInto(part('studio-lore-import-from-search') as HTMLInputElement, 'bee')
        expect(sources()).toEqual(['B'])
        await click(part('studio-lore-import-from-source'))
        await until(() => parts('studio-lore-import-from-entry').length === 2)
        expect(part('studio-lore-import-from-dialog')!.textContent).toContain('Hive')
        expect(part('studio-lore-import-from-apply')!.hasAttribute('disabled')).toBe(true)
        await click(parts('studio-lore-import-from-entry')[1])
        await click(part('studio-lore-import-from-apply'))
        expect(part('studio-lore-import-from-dialog')).toBeNull()
        expect(lore()).toHaveLength(2)
        expect(lore()[1].comment).toBe('Row 11')
        expect('folder' in lore()[1] && lore()[1].folder !== '').toBe(false)
        expect(doneCount()).toBe(1)
        expect(toasts().at(-1)).toMatchObject({ kind: 'info', text: language.studioLoreImported(1) })
    })

    test('Escape closes the dialog, writes nothing and gives focus back to the Import from button', async () => {
        await startCharacter([row(0)])
        addCharacter('B', 'Bee', [row(10)])
        await mountPane()
        part('studio-lore-import-from')!.focus()
        await click(part('studio-lore-import-from'))
        part('studio-lore-import-from-dialog')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
        await settle()
        expect(part('studio-lore-import-from-dialog')).toBeNull()
        expect(document.activeElement).toBe(part('studio-lore-import-from'))
        expect(doneCount()).toBe(0)
    })

    test('a restricted or failed read shows one plain error line and no entries', async () => {
        const reads = [
            { status: 'restricted' } as const,
            { status: 'failed', reason: 'unreadable' } as const,
        ]
        for (const read of reads) {
            const onimport = vi.fn()
            mountInto(StudioLoreImportFrom, {
                excludeChaId: null,
                onimport,
                onclose: () => {},
                listSources: () => [{ chaId: 'X', name: 'Archived one', archived: true }],
                readSource: () => Promise.resolve(read),
            })
            expect(part('studio-lore-import-from-archived')?.textContent).toBe(language.studioLoreImportFromArchived)
            await click(part('studio-lore-import-from-source'))
            await until(() => part('studio-lore-import-from-error') !== null)
            expect(part('studio-lore-import-from-error')!.textContent).toContain(read.status === 'restricted' ? language.studioLoreImportFromRestricted : language.studioLoreImportFromFailed('unreadable'))
            expect(parts('studio-lore-import-from-entry')).toHaveLength(0)
            expect(onimport).not.toHaveBeenCalled()
            await teardownRig()
            setupRig()
        }
    })

    test('a read still pending when the dialog is dismissed shows nothing and imports nothing', async () => {
        const onimport = vi.fn()
        let release!: (value: { status: 'ok', candidates: [] }) => void
        mountInto(StudioLoreImportFrom, {
            excludeChaId: null,
            onimport,
            onclose: () => {},
            listSources: () => [{ chaId: 'X', name: 'X', archived: false }],
            readSource: () => new Promise((resolve) => { release = resolve }),
        })
        await click(part('studio-lore-import-from-source'))
        expect(part('studio-lore-import-from-busy')).not.toBeNull()
        await click(part('studio-lore-import-from-back'))
        release({ status: 'ok', candidates: [] })
        await settle()
        expect(part('studio-lore-import-from-busy')).toBeNull()
        expect(part('studio-lore-import-from-empty')).toBeNull()
        expect(onimport).not.toHaveBeenCalled()
    })
})

describe('Find and replace', () => {
    async function openReplace(): Promise<void> {
        await click(part('studio-lore-replace-open'))
    }
    async function preview(find: string, withText: string): Promise<void> {
        typeInto(part('studio-lore-replace-find') as HTMLInputElement, find)
        typeInto(part('studio-lore-replace-with') as HTMLInputElement, withText)
        await click(part('studio-lore-replace-preview'))
        await until(() => part('studio-lore-replace-summary') !== null || part('studio-lore-replace-message') !== null)
    }
    const applyDisabled = () => part('studio-lore-replace-apply')!.hasAttribute('disabled')

    test('Preview counts the changes, Replace applies them as one history step, and the History line names the count', async () => {
        await startCharacter([row(0), row(1), row(2)])
        await mountPane()
        await openReplace()
        expect(part('studio-lore-replace-scope')!.textContent).toBe(language.studioLoreReplaceScopeAll)
        expect(applyDisabled()).toBe(true)
        await preview('body', 'text')
        expect(part('studio-lore-replace-summary')!.textContent).toBe(language.studioLoreReplaceSummary(3, 3))
        expect(applyDisabled()).toBe(false)
        await click(part('studio-lore-replace-apply'))
        expect(lore().map((entry) => entry.content)).toEqual(['text 0', 'text 1', 'text 2'])
        expect(part('studio-lore-replace')).toBeNull()
        expect(doneCount()).toBe(1)
        expect(toasts().at(-1)).toMatchObject({ text: language.studioLoreReplaced(3) })
    })

    test('only the ticked fields are searched, and the case flag is honoured', async () => {
        await startCharacter([{ ...row(0), comment: 'Dragon', content: 'dragon lore' }])
        await mountPane()
        await openReplace()
        await preview('dragon', 'wyrm')
        expect(lore()[0].comment).toBe('Dragon')
        expect(part('studio-lore-replace-summary')!.textContent).toBe(language.studioLoreReplaceSummary(1, 1))
        await click(part('studio-lore-replace-flag-i'))
        await click(part('studio-lore-replace-preview'))
        await until(() => part('studio-lore-replace-summary')?.textContent === language.studioLoreReplaceSummary(1, 2))
    })

    test('a changed input invalidates the preview until it runs again', async () => {
        await startCharacter([row(0)])
        await mountPane()
        await openReplace()
        await preview('body', 'text')
        expect(applyDisabled()).toBe(false)
        typeInto(part('studio-lore-replace-with') as HTMLInputElement, 'other')
        await settle()
        expect(applyDisabled()).toBe(true)
        expect(part('studio-lore-replace-summary')).toBeNull()
        await click(part('studio-lore-replace-preview'))
        await until(() => !applyDisabled())
    })

    test('an invalid pattern shows the engine message and keeps Replace off', async () => {
        await startCharacter([row(0)])
        await mountPane()
        await openReplace()
        await preview('(', 'x')
        expect(part('studio-lore-replace-message')!.textContent).toContain(language.studioLoreReplaceInvalid('').trim())
        expect(applyDisabled()).toBe(true)
        expect(lore()[0].content).toBe('body 0')
    })

    test('a pattern with no match says nothing would change and keeps Replace off', async () => {
        await startCharacter([row(0)])
        await mountPane()
        await openReplace()
        await preview('zzz', 'x')
        expect(part('studio-lore-replace-message')!.textContent?.trim()).toBe(language.studioLoreReplaceNone)
        expect(applyDisabled()).toBe(true)
    })

    test('a selection scopes the replacement to the picked entries and the dialog says so', async () => {
        await startCharacter([row(0), row(1), row(2)])
        await mountPane()
        await selectMode()
        await tick(checks()[1])
        await click(part('studio-lore-select-replace'))
        expect(part('studio-lore-replace-scope')!.textContent).toBe(language.studioLoreReplaceScopeSelected(1))
        await preview('body', 'text')
        await click(part('studio-lore-replace-apply'))
        expect(lore().map((entry) => entry.content)).toEqual(['body 0', 'text 1', 'body 2'])
        expect(doneCount()).toBe(1)
    })

    test('text that drifted after the preview refuses the whole step and writes nothing', async () => {
        await startCharacter([row(0), row(1)])
        await mountPane()
        await openReplace()
        await preview('body', 'text')
        lore()[1].content = 'edited elsewhere'
        flushSync()
        await click(part('studio-lore-replace-apply'))
        expect(lore().map((entry) => entry.content)).toEqual(['body 0', 'edited elsewhere'])
        expect(doneCount()).toBe(0)
        expect(part('studio-lore-refusal')).not.toBeNull()
    })

    test('Escape closes the dialog without writing and gives focus back to the opener', async () => {
        await startCharacter([row(0)])
        await mountPane()
        part('studio-lore-replace-open')!.focus()
        await openReplace()
        await preview('body', 'text')
        part('studio-lore-replace')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
        await settle()
        expect(part('studio-lore-replace')).toBeNull()
        expect(document.activeElement).toBe(part('studio-lore-replace-open'))
        expect(lore()[0].content).toBe('body 0')
    })

    test('a preview that runs past its deadline says to simplify the pattern', async () => {
        const port: LoreRegexPort = { post: () => {}, listen: () => {}, terminate: () => {} }
        mountInto(StudioLoreFindReplace, {
            readRows: () => [row(0)],
            readScope: () => null,
            scopeCount: null,
            editable: true,
            onreplace: () => {},
            onclose: () => {},
            runOptions: { spawn: () => port, schedule: (_ms: number, fire: () => void) => { queueMicrotask(fire); return () => {} } },
        })
        typeInto(part('studio-lore-replace-find') as HTMLInputElement, 'body')
        await click(part('studio-lore-replace-preview'))
        await until(() => part('studio-lore-replace-message') !== null)
        expect(part('studio-lore-replace-message')!.textContent).toContain(language.studioLoreReplaceSlow)
        expect(part('studio-lore-replace-apply')!.hasAttribute('disabled')).toBe(true)
    })

    test('the History text of a find and replace step names the entry count', () => {
        expect(loreStepText({ kind: 'obj', list: 'lore', action: 'edit', name: null, count: 3 })).toBe(language.studioLoreStepFindReplace(3, null))
        expect(language.studioLoreStepFindReplace(3, null)).toBe('Replaced text in 3 entries')
        expect(loreStepText({ kind: 'obj', list: 'lore', action: 'edit', name: 'Dragon', count: 1 })).toBe('Replaced text in "Dragon"')
        expect(loreStepText({ kind: 'obj', list: 'lore', action: 'edit', name: 'Dragon', field: 'content' })).toBe(language.studioLoreStepEdit(language.prompt, 'Dragon'))
    })
})

describe('the list alone', () => {
    function mountList(overrides: { editable?: boolean, rows?: unknown[] } = {}) {
        const current = $state({ n: 1 })
        const runOwn = vi.fn((_op: LoreOp, _effect: string, _surface: LoreSurface) => ({ ok: true as const }))
        const rows = overrides.rows ?? [row(0), row(1)]
        const props: Record<string, unknown> = {
            ownerKey: 'character:A',
            ownerId: 'A',
            host: 'character',
            chaId: 'A',
            ownerLabel: 'Alpha',
            readLive: () => rows,
            editable: overrides.editable ?? true,
            bulkEnabling: false,
            expanded: new Set<string>(),
            focusRequest: null,
            surfaceIsLive: (surface: LoreSurface) => surface.token.from === 'list' && surface.token.n === current.n,
            runOwn,
            requestDelete: () => {},
            onexpand: () => {},
            ontoggle: () => {},
            onfocused: () => {},
        }
        Object.defineProperty(props, 'listToken', { enumerable: true, get: () => current.n })
        mountInto(StudioLoreList, props)
        return { current, runOwn }
    }

    test('a read-only list keeps select and Copy, and disables Paste, Import from and Find and replace', async () => {
        mountList({ editable: false })
        setLoreClipboard({ entries: [row(9)], source: { kind: 'character', chaId: 'Z', label: 'Z' } })
        flushSync()
        expect(part('studio-lore-paste')!.hasAttribute('disabled')).toBe(true)
        expect(part('studio-lore-import-from')!.hasAttribute('disabled')).toBe(true)
        expect(part('studio-lore-replace-open')!.hasAttribute('disabled')).toBe(true)
        await selectMode()
        await tick(checks()[0])
        expect(part('studio-lore-select-replace')!.hasAttribute('disabled')).toBe(true)
        await click(part('studio-lore-copy'))
        expect(readLoreClipboard()?.source).toEqual({ kind: 'character', chaId: 'A', label: 'Alpha' })
    })

    test('a dialog whose surface ended closes and writes nothing', async () => {
        const { current, runOwn } = mountList()
        await click(part('studio-lore-replace-open'))
        expect(part('studio-lore-replace')).not.toBeNull()
        current.n = 2
        flushSync()
        await settle()
        expect(part('studio-lore-replace')).toBeNull()
        await click(part('studio-lore-import-from'))
        expect(runOwn).not.toHaveBeenCalled()
    })

    test('a Replace on a surface that ended before the click calls runOwn never', async () => {
        const { current, runOwn } = mountList()
        await click(part('studio-lore-replace-open'))
        typeInto(part('studio-lore-replace-find') as HTMLInputElement, 'body')
        await click(part('studio-lore-replace-preview'))
        await until(() => !part('studio-lore-replace-apply')!.hasAttribute('disabled'))
        current.n = 2
        part('studio-lore-replace-apply')!.click()
        flushSync()
        await settle()
        expect(runOwn).not.toHaveBeenCalled()
    })

    test('a selection ends when the owner changes', async () => {
        const rowsRef = [row(0), row(1)]
        const props: Record<string, unknown> = {
            ownerKey: 'character:A', ownerId: 'A', host: 'character', readLive: () => rowsRef, editable: true, bulkEnabling: false, listToken: 1,
            expanded: new Set<string>(), focusRequest: null, surfaceIsLive: () => true, runOwn: () => ({ ok: true }), requestDelete: () => {}, onexpand: () => {}, ontoggle: () => {}, onfocused: () => {},
        }
        const live = $state({ key: 'character:A' })
        Object.defineProperty(props, 'ownerKey', { enumerable: true, get: () => live.key })
        mountInto(StudioLoreList, props)
        await selectMode()
        await tick(checks()[0])
        expect(countText()).toBe(language.studioLoreSelectedCount(1))
        live.key = 'character:B'
        flushSync()
        await settle()
        expect(part('studio-lore-select-bar')).toBeNull()
    })
})
