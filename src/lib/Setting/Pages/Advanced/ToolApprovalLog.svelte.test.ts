// @vitest-environment jsdom

/**
 * The Settings list of the tool approval log (#1265 S4). REAL: the component and the language table. MOCKED: `DBState`, the
 * confirm dialog and the log module, a small in-memory list so a clear is seen to change what is listed next.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { AuditEntry } from 'src/ts/process/mcp/toolAudit'

const h = vi.hoisted(() => ({
    entries: [] as unknown[],
    clearable: true,
    clearResult: true,
    confirm: true,
    confirmAsked: [] as string[],
}))

vi.mock('src/ts/process/mcp/toolAudit', () => ({
    listAudit: vi.fn(async () => [...h.entries]),
    auditClearAllowed: vi.fn(async () => h.clearable),
    clearAudit: vi.fn(async () => {
        if (h.clearResult) {
            h.entries = []
        }
        return h.clearResult
    }),
}))
vi.mock('src/ts/alert', () => ({
    alertConfirm: vi.fn(async (message: string) => {
        h.confirmAsked.push(message)
        return h.confirm
    }),
}))
vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: { utilityWorkspaces: [{ id: 'ws-a', name: 'Alpha' }] } as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})

import { language } from 'src/lang'
import { clearAudit } from 'src/ts/process/mcp/toolAudit'
import ToolApprovalLog from './ToolApprovalLog.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

const entry = (seq: number, patch: Partial<AuditEntry>): AuditEntry => ({
    t: Date.UTC(2026, 10, 20, 12, seq), seq, launch: 'L', run: null, conv: null, mode: null, ws: null, cap: null,
    tool: 'write_file', srv: 'internal:workspace', dec: 'once', src: 'dialog', why: null, tgt: null, n: null, ...patch,
} as AuditEntry)

async function settle() {
    for (let i = 0; i < 6; i++) {
        await Promise.resolve()
        flushSync()
    }
}

async function open(): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(ToolApprovalLog, { target }), target })
    await settle()
    return target
}

const all = (root: HTMLElement, id: string) => [...root.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)]
const clearButton = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-testid="tool-audit-clear"]')!.closest('button')!

beforeEach(() => {
    h.entries = []
    h.clearable = true
    h.clearResult = true
    h.confirm = true
    h.confirmAsked.length = 0
    vi.mocked(clearAudit).mockClear()
})

afterEach(() => {
    for (const { instance, target } of mounted.splice(0)) {
        unmount(instance)
        target.remove()
    }
})

describe('ToolApprovalLog', () => {
    test('an empty log shows the empty text and no filter', async () => {
        const root = await open()
        expect(all(root, 'tool-audit-empty')[0].textContent).toBe(language.utility.toolAudit.empty)
        expect(all(root, 'tool-audit-filter')).toHaveLength(0)
    })

    test('rows keep the order given (newest first), name the tool and the decision, and show the target', async () => {
        h.entries = [
            entry(2, { tool: 'move_file', dec: 'deny', tgt: 'a.md -> b.md' }),
            entry(1, { tool: 'write_file', dec: 'covered', src: 'grant' }),
        ]
        const root = await open()
        expect(all(root, 'tool-audit-tool').map((node) => node.textContent)).toEqual(['move_file', 'write_file'])
        expect(all(root, 'tool-audit-decision')[0].textContent).toContain(language.utility.toolAudit.decision.deny)
        expect(all(root, 'tool-audit-decision')[1].textContent).toContain(language.utility.toolAudit.source.grant)
        expect(all(root, 'tool-audit-target').map((node) => node.textContent)).toEqual(['a.md -> b.md'])
    })

    test('a question nobody answered is shown as No answer in time, with no source', async () => {
        h.entries = [entry(1, { tool: 'write_file', dec: 'unanswered', src: null })]
        const root = await open()
        expect(all(root, 'tool-audit-decision').map((node) => node.textContent)).toEqual([language.utility.toolAudit.decision.unanswered])
        expect(language.utility.toolAudit.decision.unanswered).toBe('No answer in time')
    })

    test('(NR) W24 an undo is shown as Undone, and its own source is not repeated', async () => {
        h.entries = [entry(1, { tool: 'write_file', dec: 'undone', src: 'undo' })]
        const root = await open()
        const t = language.utility.toolAudit
        expect(all(root, 'tool-audit-decision').map((node) => node.textContent)).toEqual([t.decision.undone])
        expect(t.decision.undone).toBe('Undone')
    })

    test('(NR) E-T6b approval_log_labels_auto_create: a new file added without asking is labelled and names no source word', async () => {
        h.entries = [entry(1, { tool: 'folder_write', dec: 'auto-create', src: null } as Partial<AuditEntry>)]
        const root = await open()

        expect(all(root, 'tool-audit-decision').map((node) => node.textContent)).toEqual([language.utility.toolAudit.decision.autoCreate])
        expect(language.utility.toolAudit.decision.autoCreate).toBe('New file allowed without asking')
    })

    test('reproducer (T15): a program started for this session shows its own label, apart from once and always', async () => {
        h.entries = [
            entry(3, { tool: null, dec: 'always', src: 'dialog' }),
            entry(2, { tool: null, dec: 'session', src: 'dialog' }),
            entry(1, { tool: null, dec: 'once', src: 'dialog' }),
        ]
        const root = await open()
        const t = language.utility.toolAudit.decision
        const lines = all(root, 'tool-audit-decision').map((node) => node.textContent ?? '')
        expect(t.session).toBeTruthy()
        expect(lines[1]).toContain(t.session)
        expect(lines[1]).not.toBe('')
        expect(new Set([t.once, t.session, t.always]).size).toBe(3)
    })

    test('a cover names its own source, and a source that repeats the decision is left out', async () => {
        h.entries = [
            entry(3, { dec: 'expired', src: 'grant' }),
            entry(2, { dec: 'covered', src: 'run' }),
            entry(1, { dec: 'covered', src: 'grant' }),
        ]
        const root = await open()
        const lines = all(root, 'tool-audit-decision').map((node) => node.textContent ?? '')
        const t = language.utility.toolAudit
        expect(lines[1]).toBe(`${t.decision.covered} (${t.source.run})`)
        expect(lines[1]).toContain(t.source.run)
        expect(lines[1]).not.toContain(t.source.grant)
        expect(lines[2]).toBe(`${t.decision.covered} (${t.source.grant})`)
        expect(lines[0]).toBe(t.decision.expired)
    })

    test('a refusal by a hook names the hook as its reason, apart from the deny-list reason', async () => {
        h.entries = [
            entry(2, { dec: 'deny', src: 'dialog', why: 'hook' }),
            entry(1, { dec: 'deny', src: 'dialog', why: 'deny-list' }),
        ]
        const root = await open()
        const lines = all(root, 'tool-audit-decision').map((node) => node.textContent ?? '')
        expect(language.utility.toolAudit.why.hook).not.toBe('')
        expect(lines[0]).toContain(language.utility.toolAudit.why.hook)
        expect(lines[0]).not.toContain(language.utility.toolAudit.why.denyList)
        expect(lines[1]).toContain(language.utility.toolAudit.why.denyList)
        expect(lines[1]).not.toContain(language.utility.toolAudit.why.hook)
    })

    test('a refusal for a missing folder shows its own reason, apart from the floor reason', async () => {
        h.entries = [
            entry(2, { dec: 'deny', src: 'dialog', why: 'folder-missing' }),
            entry(1, { dec: 'deny', src: 'dialog', why: 'floor' }),
        ]
        const root = await open()
        const lines = all(root, 'tool-audit-decision').map((node) => node.textContent ?? '')
        expect(language.utility.toolAudit.why.folderMissing).toBe('folder unavailable')
        expect(lines[0]).toContain(language.utility.toolAudit.why.folderMissing)
        expect(lines[1]).toContain(language.utility.toolAudit.why.floor)
        expect(lines[1]).not.toContain(language.utility.toolAudit.why.folderMissing)
    })

    test('A-T9L approval_log_labels_folder_changed: a refusal for changed folder access shows its own reason, apart from a missing folder', async () => {
        h.entries = [
            entry(2, { dec: 'refused', src: null, why: 'folder-changed' }),
            entry(1, { dec: 'refused', src: null, why: 'folder-missing' }),
        ]
        const root = await open()
        const lines = all(root, 'tool-audit-decision').map((node) => node.textContent ?? '')
        expect(language.utility.toolAudit.why.folderChanged).toBe('folder access changed')
        expect(lines[0]).toContain(language.utility.toolAudit.why.folderChanged)
        expect(lines[1]).not.toContain(language.utility.toolAudit.why.folderChanged)
    })

    test('the workspace filter narrows the rows, and a deleted workspace is named as such', async () => {
        h.entries = [entry(2, { ws: 'ws-a', tool: 'in-a' }), entry(1, { ws: 'ws-gone', tool: 'in-gone' })]
        const root = await open()
        const select = all(root, 'tool-audit-filter')[0] as HTMLSelectElement
        expect([...select.options].map((option) => option.textContent)).toEqual([
            language.utility.toolAudit.filterAll, 'Alpha', `${language.utility.toolAudit.deletedWorkspace} (ws-gone)`,
        ])
        select.value = 'ws-a'
        select.dispatchEvent(new Event('change', { bubbles: true }))
        await settle()
        expect(all(root, 'tool-audit-tool').map((node) => node.textContent)).toEqual(['in-a'])
    })

    test('two deleted workspaces get distinct filter options, and a spaced target keeps words whole', async () => {
        h.entries = [
            entry(2, { ws: 'gone-1111-aaaa', tgt: 'some long folder name/file.md' }),
            entry(1, { ws: 'gone-2222-bbbb' }),
        ]
        const root = await open()
        const select = all(root, 'tool-audit-filter')[0] as HTMLSelectElement
        const labels = [...select.options].map((option) => option.textContent)
        expect(new Set(labels).size).toBe(labels.length)
        expect(labels[1]).toContain('gone-111')
        const target = all(root, 'tool-audit-target')[0]
        expect(target.className).not.toContain('break-all')
        expect(target.className).toContain('break-words')
        expect(target.className).toContain('[overflow-wrap:anywhere]')
    })

    test('Clear log asks first; a refusal clears nothing and a confirm empties the list', async () => {
        h.entries = [entry(1, {})]
        const root = await open()
        h.confirm = false
        clearButton(root).click()
        await settle()
        expect(clearAudit).not.toHaveBeenCalled()
        expect(all(root, 'tool-audit-row')).toHaveLength(1)

        h.confirm = true
        clearButton(root).click()
        await settle()
        expect(h.confirmAsked).toEqual([language.utility.toolAudit.clearConfirm, language.utility.toolAudit.clearConfirm])
        expect(clearAudit).toHaveBeenCalledTimes(1)
        expect(all(root, 'tool-audit-row')).toHaveLength(0)
    })

    test('an unreadable or newer file disables Clear log with its reason', async () => {
        h.entries = [entry(1, {})]
        h.clearable = false
        const root = await open()
        expect(clearButton(root).disabled).toBe(true)
        expect(all(root, 'tool-audit-blocked')[0].textContent).toBe(language.utility.toolAudit.clearBlocked)
    })

    test('a clear that fails says so and keeps the rows', async () => {
        h.entries = [entry(1, {})]
        h.clearResult = false
        const root = await open()
        clearButton(root).click()
        await settle()
        expect(all(root, 'tool-audit-failed')).toHaveLength(1)
        expect(all(root, 'tool-audit-row')).toHaveLength(1)
    })
})
