// @vitest-environment jsdom
/**
 * The "Tool approval" control and the header chip over the real choice store: a choice that lets more run is saved only after
 * the warning's confirm button, Ask is saved at once, and the chip shows the choice in effect and switches the chat back.
 */
import { flushSync, mount, unmount, type Component } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { language } from 'src/lang'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))

import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { readAutoApprove, resetAutoApproveForTests, setAutoApprove } from 'src/ts/process/mcp/autoApprove.svelte'
import AutoApproveChip from '../AutoApproveChip.svelte'
import ToolApprovalChoice from '../ToolApprovalChoice.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []
const text = language.utility.autoApprove
const CHAT = { kind: 'chat', id: 'utility:c1' } as const
const ASSISTANT = { kind: 'assistant', id: 'as1' } as const

function open(component: unknown, props: Record<string, unknown>): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(component as Component<Record<string, unknown>>, { target, props }), target })
    flushSync()
    return target
}
const at = <T extends HTMLElement>(root: HTMLElement, id: string) => root.querySelector<T>(`[data-testid="${id}"]`)
const radio = (root: HTMLElement, value: string) => at<HTMLInputElement>(root, `tool-approval-choice-${value}`)!
const settle = async () => { await new Promise((done) => setTimeout(done, 5)); flushSync() }
const saved = async () => await readAutoApprove(CHAT.id, ASSISTANT.id)

beforeEach(() => {
    h.store = createMemoryByteStore()
    resetAutoApproveForTests()
})
afterEach(() => {
    for (const { instance, target } of mounted.splice(0)) {
        void unmount(instance)
        target.remove()
    }
})

describe('the control', () => {
    test('starts at Ask; an automatic choice shows its warning and is saved only by the confirm button', async () => {
        const root = open(ToolApprovalChoice, { chatKey: CHAT.id, assistantId: null })
        await settle()
        expect(radio(root, 'ask').checked).toBe(true)
        expect(at(root, 'tool-approval-choice-follow')).toBeNull()
        radio(root, 'everything').click()
        flushSync()
        const warning = at(root, 'tool-approval-warning')!
        for (const line of text.everythingWarning) {
            expect(warning.textContent).toContain(line)
        }
        await settle()
        expect((await saved()).chat).toBeNull()

        at(root, 'tool-approval-warning-cancel')!.click()
        await settle()
        expect(at(root, 'tool-approval-warning')).toBeNull()
        expect(radio(root, 'ask').checked).toBe(true)
        expect((await saved()).chat).toBeNull()

        radio(root, 'files').click()
        flushSync()
        at(root, 'tool-approval-warning-confirm')!.click()
        await settle()
        expect((await saved()).chat).toBe('files')
        expect(radio(root, 'files').checked).toBe(true)

        radio(root, 'everything').click()
        flushSync()
        expect(at(root, 'tool-approval-warning')).not.toBeNull()
        radio(root, 'ask').click()
        await settle()
        expect(at(root, 'tool-approval-warning')).toBeNull()
        expect((await saved()).chat).toBe('ask')
    })

    test('a chat can follow its assistant, and following one that approves more warns too', async () => {
        await setAutoApprove(ASSISTANT, 'everything')
        await setAutoApprove(CHAT, 'ask')
        const root = open(ToolApprovalChoice, { chatKey: CHAT.id, assistantId: ASSISTANT.id })
        await settle()
        expect(radio(root, 'follow').closest('label')!.textContent).toContain(text.follow(text.everything))
        radio(root, 'follow').click()
        flushSync()
        at(root, 'tool-approval-warning-confirm')!.click()
        await settle()
        expect(await saved()).toEqual({ chat: null, assistant: 'everything' })
    })

    test('without a chat it saves the assistant\'s choice', async () => {
        const root = open(ToolApprovalChoice, { chatKey: null, assistantId: ASSISTANT.id })
        await settle()
        radio(root, 'files').click()
        flushSync()
        at(root, 'tool-approval-warning-confirm')!.click()
        await settle()
        expect(await saved()).toEqual({ chat: null, assistant: 'files' })
    })
})

describe('the chip', () => {
    test('is absent with Ask, shows the assistant\'s choice, and its button gives the chat its own Ask', async () => {
        const root = open(AutoApproveChip, { chatKey: CHAT.id, assistantId: ASSISTANT.id })
        await settle()
        expect(at(root, 'auto-approve-chip')).toBeNull()
        await setAutoApprove(ASSISTANT, 'files')
        await settle()
        expect(at(root, 'auto-approve-chip')!.textContent).toContain(text.chipFiles)
        at(root, 'auto-approve-chip-ask')!.click()
        await settle()
        expect(at(root, 'auto-approve-chip')).toBeNull()
        expect(await saved()).toEqual({ chat: 'ask', assistant: 'files' })
    })
})
