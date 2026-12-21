// @vitest-environment jsdom

/**
 * NEW-UNIT: the used-memory footer (T41). REAL: the footer, the conversation writers, the memory container writers, the source
 * rules, `forgetRecalled`. MOCKED: `DBState` only, as a plain object, plus a spy that wraps `resolveUsedMemory`. Each row is red
 * against mutant M41 (a forget button on a row that is not `in`, or a title on a `gone` row).
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('src/ts/process/utility/memory/usedMemoryView', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/ts/process/utility/memory/usedMemoryView')>()
    return { ...actual, resolveUsedMemory: vi.fn(actual.resolveUsedMemory) }
})

import { language } from 'src/lang'
import { rawHash } from 'src/ts/process/memory/chroMemory/records'
import { DBState } from 'src/ts/stores.svelte'
import { createAssistant, setAssistantMemory } from 'src/ts/process/utility/assistants/assistantStore'
import { createNote } from 'src/ts/process/utility/assistants/memoryStore'
import { MAX_SUPPRESSIONS } from 'src/ts/process/utility/assistants/memoryModel'
import type { Conversation, Turn } from 'src/ts/process/utility/conversations/conversationModel'
import {
    appendUserTurn, createConversation, newConversationRecord, resetConversationWriter, setConversationHooks, settleAssistantTurn,
} from 'src/ts/process/utility/conversations/conversationStore'
import type { UsedMemoryItem, UsedMemoryMember } from 'src/ts/process/utility/conversations/usedMemory'
import type { Place } from 'src/ts/process/utility/memory/memorySources'
import { resolveUsedMemory } from 'src/ts/process/utility/memory/usedMemoryView'
import UsedMemory from '../memory/UsedMemory.svelte'

type Db = { utilityConversations?: Conversation[], utilityMemory?: unknown, taskPresets?: unknown[] }
const db = () => DBState.db as unknown as Db

const none: Place = { kind: 'none' }
const mounted: Array<{ instance: object, target: HTMLElement }> = []
let A = ''

function seed(id: string, title = `Title of ${id}`): void {
    const base = newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: `question of ${id}`, at: 1, assistantId: A })
    expect(createConversation({ id, record: { ...base, title }, turns: [] }).ok).toBe(true)
    expect(appendUserTurn(id, { id: `${id}-u`, role: 'user', content: `question of ${id}`, at: 2 } satisfies Turn, null).ok).toBe(true)
    expect(settleAssistantTurn(id, { id: `${id}-a`, role: 'assistant', content: `answer of ${id}`, at: 3, state: 'done' }, 1_000_000).ok).toBe(true)
}

const turnItem = (id: string, which: 'u' | 'a' = 'u'): UsedMemoryItem => ({ k: 'turn', c: id, t: `${id}-${which}`, h: rawHash(which === 'u' ? `question of ${id}` : `answer of ${id}`) })

const member = (...items: UsedMemoryItem[]): UsedMemoryMember => ({ v: 1, owner: { kind: 'assistant', assistantId: A }, total: items.length + 7, items })

function render(m: UsedMemoryMember, askingText = 'question'): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(UsedMemory, { target, props: { member: m, askingText, place: none } })
    mounted.push({ instance, target })
    flushSync()
    return target
}

const byId = (root: HTMLElement, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const allById = (root: HTMLElement, testId: string) => Array.from(root.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`))

function openIt(root: HTMLElement): void {
    byId(root, 'used-memory-toggle')!.click()
    flushSync()
}

beforeEach(() => {
    ;(DBState as unknown as { db: Db }).db = { utilityMemory: { v: 1, legacyChats: { v: 1, choice: 'include', at: 1 } }, taskPresets: [{ id: 'p-1', name: 'One' }] }
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: () => { }, fetchLogRedactor: () => (_field, text) => text })
    A = (createAssistant({ presetId: 'p-1', name: 'A' }) as { id: string }).id
    expect(setAssistantMemory(A, true).ok).toBe(true)
    vi.mocked(resolveUsedMemory).mockClear()
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
})

describe('T41: the used-memory footer', () => {
    test('the count is the stored items, rows are absent and unresolved until the toggle opens', () => {
        seed('s1')
        const root = render(member(turnItem('s1'), turnItem('s1', 'a')))

        const toggle = byId(root, 'used-memory-toggle')!
        expect(toggle.textContent).toBe(language.utility.memory.usedCount(2))
        expect(toggle.getAttribute('aria-expanded')).toBe('false')
        expect(byId(root, 'used-memory-list')).toBeNull()
        expect(resolveUsedMemory).not.toHaveBeenCalled()

        openIt(root)

        expect(toggle.getAttribute('aria-expanded')).toBe('true')
        expect(toggle.getAttribute('aria-controls')).toBe(byId(root, 'used-memory-list')!.id)
        expect(allById(root, 'used-memory-row')).toHaveLength(2)
        expect(resolveUsedMemory).toHaveBeenCalled()
    })

    test('a member with no items renders nothing', () => {
        const root = render(member())

        expect(root.innerHTML.replace(/<!--.*?-->/g, '')).toBe('')
    })

    test('origins read as a message or a reply with the raw title, and matched words show without any recalled text', () => {
        seed('s1')
        const root = render(member(turnItem('s1'), turnItem('s1', 'a')), 'question answer')
        openIt(root)

        const origins = allById(root, 'used-memory-origin').map((node) => node.textContent ?? '')
        expect(origins[0]).toMatch(/^Your message in "Title of s1", /)
        expect(origins[1]).toMatch(/^Reply in "Title of s1", /)
        expect(allById(root, 'used-memory-words').map((node) => node.textContent)).toEqual([
            language.utility.memory.usedMatched('question'),
            language.utility.memory.usedMatched('answer'),
        ])
        expect(root.textContent).not.toContain('of s1 ')
    })

    test('an untitled chat uses the shared untitled label', () => {
        seed('s1', '')
        const root = render(member(turnItem('s1')))
        openIt(root)

        expect(byId(root, 'used-memory-origin')!.textContent).toContain(`"${language.utility.history.untitled}"`)
    })

    test('Forget this is offered on in rows only; a gone row shows only its own text; left-out and off rows show their status', () => {
        seed('s1')
        seed('s2')
        const made = createNote(A, 'The user likes kiwi.') as { ok: true, id: string }
        const note: UsedMemoryItem = { k: 'note', id: made.id, h: rawHash('The user likes kiwi.') }
        const goneItem: UsedMemoryItem = { ...turnItem('s1'), h: rawHash('older text') }
        const m = member(turnItem('s1', 'a'), goneItem, turnItem('s2'), note)
        const root = render(m, 'kiwi question')
        openIt(root)
        const rowsNow = () => allById(root, 'used-memory-row')
        expect(rowsNow().map((row) => row.getAttribute('data-status'))).toEqual(['in', 'gone', 'in', 'in'])

        byId(rowsNow()[2], 'used-memory-forget')!.click()
        flushSync()
        byId(rowsNow()[3], 'used-memory-forget')!.click()
        flushSync()

        const rows = rowsNow()
        expect(rows.map((row) => row.getAttribute('data-status'))).toEqual(['in', 'gone', 'left-out', 'off'])
        expect(rows.map((row) => byId(row, 'used-memory-forget') !== null)).toEqual([true, false, false, false])
        expect(rows[1].textContent?.trim()).toBe(language.utility.memory.usedGone)
        expect(rows[1].textContent).not.toContain('Title of s1')
        expect(byId(rows[2], 'used-memory-status')!.textContent).toBe(language.utility.memory.excludedHeading)
        expect(byId(rows[3], 'used-memory-status')!.textContent).toBe(language.utility.memory.noteOff)
    })

    test('an off note row shows Turned off and no forget button', () => {
        const made = createNote(A, 'The user likes kiwi.') as { ok: true, id: string }
        const root = render(member({ k: 'note', id: made.id, h: rawHash('The user likes kiwi.') }), 'kiwi')
        openIt(root)
        expect(byId(root, 'used-memory-origin')!.textContent).toBe(language.utility.memory.usedNote)

        byId(root, 'used-memory-forget')!.click()
        flushSync()

        expect(byId(root, 'used-memory-status')!.textContent).toBe(language.utility.memory.noteOff)
        expect(byId(root, 'used-memory-forget')).toBeNull()
    })

    test('forgetting a reply of an assistant writes suppressed, the row becomes left-out, and focus returns to the toggle', async () => {
        seed('s1')
        const root = render(member(turnItem('s1', 'a')))
        openIt(root)

        byId(root, 'used-memory-forget')!.click()
        flushSync()
        await Promise.resolve()
        await new Promise((resolve) => setTimeout(resolve, 0))

        const memory = db().utilityMemory as { suppressed?: Array<{ assistantId: string, conversationId: string }> }
        expect(memory.suppressed?.map((entry) => [entry.assistantId, entry.conversationId])).toEqual([[A, 's1']])
        expect(byId(root, 'used-memory-row')!.getAttribute('data-status')).toBe('left-out')
        expect(document.activeElement).toBe(byId(root, 'used-memory-toggle'))
    })

    test('a refusal shows its notice in a polite status line and leaves the row in', () => {
        seed('s1')
        const memory = db().utilityMemory as Record<string, unknown>
        memory.suppressed = Array.from({ length: MAX_SUPPRESSIONS }, (_, at) => ({ v: 1, assistantId: A, conversationId: `other-${at}`, rawHash: 'h', at: 1 }))
        const root = render(member(turnItem('s1')))
        openIt(root)

        byId(root, 'used-memory-forget')!.click()
        flushSync()

        const notice = byId(root, 'used-memory-notice')!
        expect(notice.getAttribute('role')).toBe('status')
        expect(notice.getAttribute('aria-live')).toBe('polite')
        expect(notice.textContent).toBe(language.utility.memory.refusal.fullLeftOut(MAX_SUPPRESSIONS))
        expect(byId(root, 'used-memory-row')!.getAttribute('data-status')).toBe('in')
    })
})
